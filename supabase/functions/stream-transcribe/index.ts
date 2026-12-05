import {
  activateStreamConnection, billingForStreamTicket, BillingError, checkpointStreamUsage,
  readSonioxState, saveSonioxState, settleStreamUsage,
} from '../_shared/billing.ts';
import {json, options} from '../_shared/http.ts';
import {isIndicLanguage, normalizeLanguage} from '../_shared/languages.ts';
import {applyDictionaryAndContexts, countWords, keytermsFrom, sonioxContextFrom} from '../_shared/personalization.ts';
import {polishText, PolishFailedError, translateAndPolishText, TranslationFailedError} from '../_shared/providers.ts';
import {refreshSonioxTranscriptSnapshot, shouldForwardSonioxFrame, shouldSendSonioxEnd} from '../_shared/sonioxReconnect.ts';
import {settingsHash, streamSettings, type StreamSettings, verifyStreamTicket} from '../_shared/streamSession.ts';

type Provider = 'soniox' | 'deepgram';
type Token = {text?: string; is_final?: boolean; translation_status?: string; language?: string; source_language?: string};
type Ticket = NonNullable<Awaited<ReturnType<typeof verifyStreamTicket>>>;
type SonioxState = {
  kind: 'soniox'; reconnectUrl: string; reconnectToken: string; keyFingerprint: string;
  lastSeq: number; attempt: number; confirmed: string; draft: string;
  translatedConfirmed: string; translatedDraft: string; sourceLanguage: string;
  translatedTrack: boolean;
};
const MAX_FRAME_BYTES = 128 * 1024;
const MAX_REPLAY_BYTES = 32 * 1024 * 1024;
const FINAL_DRAIN_MS = 25_000;

async function keyFingerprint(key: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function validSonioxState(value: unknown): value is SonioxState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  if (state.kind !== 'soniox' || typeof state.reconnectToken !== 'string' ||
      typeof state.keyFingerprint !== 'string' || typeof state.reconnectUrl !== 'string' ||
      !Number.isSafeInteger(state.lastSeq) || !Number.isSafeInteger(state.attempt) ||
      typeof state.confirmed !== 'string' || typeof state.draft !== 'string' ||
      typeof state.translatedConfirmed !== 'string' || typeof state.translatedDraft !== 'string' ||
      typeof state.sourceLanguage !== 'string' || typeof state.translatedTrack !== 'boolean') return false;
  try {
    const url = new URL(state.reconnectUrl as string);
    return url.protocol === 'wss:' && url.hostname === 'stt-rt.soniox.com' &&
      url.pathname === '/transcribe-websocket';
  } catch { return false; }
}

function openWebSocket(url: string, protocols: string[]): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, protocols);
    const timeout = setTimeout(() => { socket.close(); reject(new Error('provider_open_timeout')); }, 8_000);
    socket.onopen = () => { clearTimeout(timeout); resolve(socket); };
    socket.onerror = () => { clearTimeout(timeout); reject(new Error('provider_open_failed')); };
    socket.onclose = () => { clearTimeout(timeout); reject(new Error('provider_closed_during_open')); };
  });
}

function providerKeys(provider: Provider): string[] {
  const names = provider === 'soniox' ? ['soniox_api', 'soniox_2', 'soniox_3'] :
    ['deepgram_api', 'deepgram_api_2', 'deepgram_api_3'];
  return names.map(name => Deno.env.get(name)).filter((key): key is string => !!key);
}

function decodePcm(base64: unknown): Uint8Array {
  if (typeof base64 !== 'string' || base64.length === 0 || base64.length > MAX_FRAME_BYTES * 2) {
    throw new Error('invalid_audio_frame');
  }
  const binary = atob(base64);
  if (binary.length === 0 || binary.length > MAX_FRAME_BYTES || binary.length % 2 !== 0) {
    throw new Error('invalid_audio_frame');
  }
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

class Stream {
  private settings: StreamSettings | null = null;
  private upstream: WebSocket | null = null;
  private provider: Provider = 'soniox';
  private keyIndex = 0;
  private attempt = 0;
  private nextSample = 0;
  private lastCheckpointSample = -1;
  private replay: Uint8Array[] = [];
  private replayBytes = 0;
  private replayAvailable = true;
  private forwarding = false;
  private switching = false;
  private ended = false;
  private completed = false;
  private checkingSession = false;
  private confirmed = '';
  private draft = '';
  private translatedConfirmed = '';
  private translatedDraft = '';
  private sourceLanguage = 'auto';
  private translatedTrack = false;
  private sonioxState: SonioxState | null = null;
  private sonioxFrameIndex = 0;
  private skipSonioxFrames = 0;
  private sonioxFinished = false;
  private lastSonioxSaveAt = 0;
  private lastSonioxPongAt = Date.now();
  private pingId = 0;
  private providerEvents = Promise.resolve();
  private providerReady: {resolve: () => void; reject: (error: Error) => void} | null = null;
  private drainTimer: ReturnType<typeof setTimeout> | undefined;
  private keepaliveTimer: ReturnType<typeof setInterval> | undefined;
  private startTimer: ReturnType<typeof setTimeout>;
  private attempts: Array<{provider: Provider; error: string}> = [];
  private readonly billing: ReturnType<typeof billingForStreamTicket>;
  readonly completion: Promise<void>;
  private completeWorker!: () => void;

  constructor(private readonly client: WebSocket, private readonly ticket: Ticket) {
    this.billing = billingForStreamTicket(ticket.userId, ticket.usageId, ticket.platform);
    this.completion = new Promise(resolve => { this.completeWorker = resolve; });
    this.startTimer = setTimeout(() => this.fail('start_timeout', 'Streaming did not start.'), 10_000);
  }

  private send(message: Record<string, unknown>) {
    if (this.client.readyState === WebSocket.OPEN) this.client.send(JSON.stringify({
      ...message,
      usageId: this.ticket.usageId,
      generation: this.ticket.generation,
    }));
  }

  private fail(code: string, message: string) {
    if (this.completed) return;
    this.completed = true;
    if (this.drainTimer) clearTimeout(this.drainTimer);
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    clearTimeout(this.startTimer);
    this.send({type: 'error', code, message, provider: this.provider, attempt: this.attempt});
    this.upstream?.close(code === 'stale_generation' ? 4000 : 1000);
    this.client.close(1011, code.slice(0, 100));
    if (this.ticket.platform === 'android') this.clearAudio();
    this.completeWorker();
  }

  async receive(value: unknown) {
    if (this.completed) return;
    if (!value || typeof value !== 'object') throw new Error('invalid_message');
    const message = value as Record<string, unknown>;
    if (message.type === 'start') return await this.start(message);
    if (!this.settings) throw new Error('start_required');
    if (message.usageId !== this.ticket.usageId || message.generation !== this.ticket.generation) {
      throw new Error('session_mismatch');
    }
    if (message.type === 'audio') return this.audio(message);
    if (message.type === 'end') return this.end();
    throw new Error('invalid_message');
  }

  private async start(message: Record<string, unknown>) {
    if (this.settings) throw new Error('already_started');
    const settings = streamSettings(message);
    if (settings.privacyMode || settings.usageId !== this.ticket.usageId || settings.generation !== this.ticket.generation ||
        settings.platform !== this.ticket.platform ||
        await settingsHash(settings) !== this.ticket.settingsHash) throw new Error('session_mismatch');
    clearTimeout(this.startTimer);
    this.settings = settings;
    await activateStreamConnection(this.billing, settings.generation);
    await checkpointStreamUsage(this.billing, settings.generation, 0);
    if (this.completed) return;
    const saved = await readSonioxState(this.billing, settings.generation);
    if (this.completed) return;
    if (validSonioxState(saved)) {
      try {
        await this.reconnectSoniox(saved);
      } catch (err) {
        if (this.completed) return;
        this.attempts.push({provider: 'soniox', error: `reconnect_failed:${err}`});
        await saveSonioxState(this.billing, settings.generation, null);
      }
    }
    try {
      if (this.completed) return;
      if (!this.upstream || this.upstream.readyState !== WebSocket.OPEN) await this.connectProvider('soniox');
    } catch (err) {
      if (this.completed) return;
      this.attempts.push({provider: 'soniox', error: String(err)});
      await saveSonioxState(this.billing, settings.generation, null);
      await this.connectProvider('deepgram');
    }
    if (this.completed) {
      this.upstream?.close(4000);
      return;
    }
    this.send({type: 'started', provider: this.provider, attempt: this.attempt, nextSample: 0});
    this.keepaliveTimer = setInterval(() => {
      if (this.ticket.platform === 'android' && !this.completed && !this.ended && !this.checkingSession) {
        this.checkingSession = true;
        void checkpointStreamUsage(this.billing, this.ticket.generation, this.nextSample)
          .catch(err => this.error(err))
          .finally(() => { this.checkingSession = false; });
      }
      if (this.completed || this.switching || this.forwarding) return;
      if (this.provider === 'soniox' && !this.sonioxFinished) {
        if (Date.now() - this.lastSonioxPongAt > 12_000) {
          this.providerFailure(new Error('soniox_pong_timeout'));
          return;
        }
        if (this.upstream?.readyState === WebSocket.OPEN) {
          this.upstream.send(JSON.stringify({type: 'ping', id: ++this.pingId}));
        }
      } else if (!this.ended && this.upstream?.readyState === WebSocket.OPEN) {
        this.upstream.send(JSON.stringify({type: 'KeepAlive'}));
      }
      this.send({type: 'keepalive'});
    }, 5_000);
  }

  private async connectProvider(provider: Provider, startKeyIndex = 0) {
    const settings = this.settings!;
    const keys = providerKeys(provider);
    if (keys.length === 0) throw new Error(`${provider}_secret_missing`);
    const errors: string[] = [];
    for (let index = startKeyIndex; index < keys.length; index++) {
      try {
        const key = keys[index];
        const url = provider === 'soniox' ? 'wss://stt-rt.soniox.com/transcribe-websocket' :
          this.deepgramUrl(settings);
        const socket = await openWebSocket(url, provider === 'soniox' ? ['soniox-api-key', key] : ['token', key]);
        if (this.completed) {
          socket.close(4000);
          throw new Error('client_disconnected');
        }
        this.provider = provider;
        this.keyIndex = index;
        this.attempt += 1;
        this.upstream = socket;
        this.confirmed = '';
        this.draft = '';
        this.translatedConfirmed = '';
        this.translatedDraft = '';
        this.translatedTrack = false;
        this.sourceLanguage = 'auto';
        this.sonioxState = null;
        this.sonioxFrameIndex = 0;
        this.skipSonioxFrames = 0;
        this.sonioxFinished = false;
        this.lastSonioxPongAt = Date.now();
        this.attachProviderSocket(socket, provider);
        if (provider === 'soniox') {
          const ready = this.waitForProviderReady(6_000);
          const hint = normalizeLanguage(settings.languageHint);
          const translatedTrack = settings.action === 'translate' && hint !== 'auto' &&
            isIndicLanguage(hint) && normalizeLanguage(settings.targetLanguage) === 'en';
          socket.send(JSON.stringify({
            model: 'stt-rt-v6', audio_format: 'pcm_s16le', sample_rate: settings.sampleRate, num_channels: 1,
            enable_language_identification: true, enable_reconnect: true,
            ...(hint !== 'auto' ? {language_hints: [hint]} : {}),
            context: sonioxContextFrom(settings),
            ...(translatedTrack ? {translation: {type: 'one_way', target_language: 'en'}} : {}),
          }));
          this.translatedTrack = translatedTrack;
          await ready;
          if (this.completed) throw new Error('client_disconnected');
        }
        return;
      } catch (err) {
        errors.push(String(err));
        if (this.upstream?.readyState === WebSocket.OPEN) this.upstream.close(4000);
        this.upstream = null;
      }
    }
    throw new Error(`${provider}_connect_failed:${errors.join('|')}`);
  }

  private waitForProviderReady(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.providerReady = null;
        reject(new Error('soniox_reconnect_metadata_timeout'));
      }, timeoutMs);
      this.providerReady = {
        resolve: () => { clearTimeout(timeout); this.providerReady = null; resolve(); },
        reject: error => { clearTimeout(timeout); this.providerReady = null; reject(error); },
      };
    });
  }

  private attachProviderSocket(socket: WebSocket, provider: Provider) {
    socket.onmessage = event => {
      this.providerEvents = this.providerEvents.then(async () => {
        if (socket === this.upstream) await this.providerMessage(event.data, provider);
      }).catch(err => {
        if (socket !== this.upstream) return;
        if (this.providerReady) this.providerReady.reject(err instanceof Error ? err : new Error(String(err)));
        else this.error(err);
      });
    };
    socket.onerror = () => {
      if (socket !== this.upstream) return;
      const error = new Error(`${provider}_socket_error`);
      if (this.providerReady) this.providerReady.reject(error);
      else this.providerFailure(error);
    };
    socket.onclose = event => {
      // Final transcript messages must drain before handling the provider close.
      this.providerEvents = this.providerEvents.then(() => {
        if (socket !== this.upstream || this.completed || this.switching || this.forwarding) return;
        const error = new Error(`${provider}_closed:${event.code}`);
        if (this.providerReady) { this.providerReady.reject(error); return; }
        if (provider === 'soniox' && this.sonioxFinished) return;
        if (this.ended && provider === 'deepgram' && (event.code === 1000 || this.confirmed)) {
          void this.finish();
        } else this.providerFailure(error);
      }).catch(err => this.error(err));
    };
  }

  private async reconnectSoniox(state: SonioxState) {
    const keys = providerKeys('soniox');
    const fingerprints = await Promise.all(keys.map(keyFingerprint));
    const index = fingerprints.indexOf(state.keyFingerprint);
    if (index < 0) throw new Error('soniox_original_key_unavailable');
    const socket = await openWebSocket(state.reconnectUrl, ['soniox-api-key', keys[index]]);
    if (this.completed) {
      socket.close(4000);
      throw new Error('client_disconnected');
    }
    this.provider = 'soniox';
    this.keyIndex = index;
    this.attempt = state.attempt;
    this.upstream = socket;
    this.sonioxState = {...state};
    this.confirmed = state.confirmed;
    this.draft = state.draft;
    this.translatedConfirmed = state.translatedConfirmed;
    this.translatedDraft = state.translatedDraft;
    this.sourceLanguage = state.sourceLanguage;
    this.translatedTrack = state.translatedTrack;
    this.sonioxFrameIndex = 0;
    this.skipSonioxFrames = 0;
    this.sonioxFinished = false;
    this.lastSonioxPongAt = Date.now();
    this.attachProviderSocket(socket, 'soniox');
    const ready = this.waitForProviderReady(5_000);
    socket.send(JSON.stringify({type: 'reconnect', reconnect_token: state.reconnectToken, last_seq: state.lastSeq}));
    try {
      await ready;
      this.preview();
    } catch (err) {
      socket.close(4000);
      this.upstream = null;
      this.sonioxState = null;
      throw err;
    }
  }

  private async persistSonioxState(force = false) {
    if (!this.sonioxState) return;
    this.sonioxState = refreshSonioxTranscriptSnapshot(this.sonioxState, {
      confirmed: this.confirmed, draft: this.draft,
      translatedConfirmed: this.translatedConfirmed, translatedDraft: this.translatedDraft,
      sourceLanguage: this.sourceLanguage, translatedTrack: this.translatedTrack,
    });
    const now = Date.now();
    if (!force && now - this.lastSonioxSaveAt < 1_500) return;
    await saveSonioxState(this.billing, this.ticket.generation, this.sonioxState);
    this.lastSonioxSaveAt = now;
  }

  private deepgramUrl(settings: StreamSettings): string {
    const hint = normalizeLanguage(settings.languageHint);
    const params = new URLSearchParams({
      model: 'nova-3', encoding: 'linear16', sample_rate: String(settings.sampleRate), channels: '1',
      smart_format: 'true', numerals: 'true', interim_results: 'true',
      language: hint === 'auto' ? 'multi' : hint,
    });
    if (settings.platform === 'android') {
      params.set('mip_opt_out', 'true');
      if (!hint.startsWith('en')) return `wss://api.deepgram.com/v1/listen?${params}`;
    }
    for (const term of keytermsFrom(settings.dictionary, settings.contexts,
      [settings.windowTitle, settings.fieldText].filter(Boolean).join(' ')).slice(0, 100)) {
      params.append('keyterm', term);
    }
    return `wss://api.deepgram.com/v1/listen?${params}`;
  }

  private preview() {
    const android = this.ticket.platform === 'android';
    if (android && this.switching) return;
    const confirmed = this.translatedTrack ? this.translatedConfirmed : this.confirmed;
    const draft = this.translatedTrack ? this.translatedDraft : this.draft;
    this.send({
      type: 'preview', provider: this.provider, attempt: this.attempt,
      confirmed,
      draft: android && this.provider === 'deepgram' && confirmed && draft ? ` ${draft}` : draft,
      sourceLanguage: this.sourceLanguage,
    });
  }

  private async providerMessage(raw: unknown, provider: Provider) {
    if (typeof raw !== 'string' || this.completed) return;
    let message: Record<string, unknown>;
    try { message = JSON.parse(raw); } catch { return; }
    if (provider === 'soniox') {
      if (message.type === 'pong') {
        this.lastSonioxPongAt = Date.now();
        return;
      }
      if (message.type === 'reconnect') {
        const state: SonioxState = {
          kind: 'soniox',
          reconnectUrl: String(message.reconnect_url ?? ''),
          reconnectToken: String(message.reconnect_token ?? ''),
          keyFingerprint: await keyFingerprint(providerKeys('soniox')[this.keyIndex]),
          lastSeq: 0, attempt: this.attempt,
          confirmed: '', draft: '', translatedConfirmed: '', translatedDraft: '',
          sourceLanguage: 'auto', translatedTrack: this.translatedTrack,
        };
        if (!validSonioxState(state)) throw new Error('invalid_soniox_reconnect_metadata');
        this.sonioxState = state;
        await saveSonioxState(this.billing, this.ticket.generation, state);
        this.lastSonioxSaveAt = Date.now();
        this.providerReady?.resolve();
        return;
      }
      if (message.type === 'reconnected') {
        if (!this.sonioxState || !Number.isSafeInteger(message.last_request) || Number(message.last_request) < 0 ||
            Number(message.last_request) > 10_000_000 || typeof message.reconnect_token !== 'string') {
          throw new Error('invalid_soniox_reconnected');
        }
        this.skipSonioxFrames = Number(message.last_request);
        this.sonioxFrameIndex = 0;
        this.sonioxState = {...this.sonioxState, reconnectToken: message.reconnect_token};
        await saveSonioxState(this.billing, this.ticket.generation, this.sonioxState);
        this.lastSonioxSaveAt = Date.now();
        this.providerReady?.resolve();
        return;
      }
      if (message.error_code || message.error_type) {
        if (message.error_type === 'connection_replaced') {
          this.fail('stale_generation', 'This recording was resumed elsewhere.');
          return;
        }
        if (this.providerReady) {
          this.providerReady.reject(new Error(`soniox_${String(message.error_type ?? message.error_code)}`));
          return;
        }
        this.providerFailure(new Error(`soniox_${String(message.error_type ?? message.error_code)}`));
        return;
      }
      const tokens = Array.isArray(message.tokens) ? message.tokens as Token[] : [];
      if (message.seq !== undefined || tokens.length || message.finished === true) {
        if (!this.sonioxState || !Number.isSafeInteger(message.seq) || Number(message.seq) < 1) {
          this.providerFailure(new Error('soniox_missing_sequence'));
          return;
        }
        const seq = Number(message.seq);
        if (seq <= this.sonioxState.lastSeq) return;
        if (seq !== this.sonioxState.lastSeq + 1) {
          this.providerFailure(new Error('soniox_sequence_gap'));
          return;
        }
        this.sonioxState.lastSeq = seq;
      }
      let sourceDraft = '';
      let translationDraft = '';
      for (const token of tokens) {
        const text = token.text ?? '';
        const translation = token.translation_status === 'translation';
        if (translation) {
          if (token.is_final) this.translatedConfirmed += text;
          else translationDraft += text;
        } else {
          if (token.is_final) this.confirmed += text;
          else sourceDraft += text;
        }
        const detected = translation ? token.source_language : token.language;
        if (detected) {
          const expected = normalizeLanguage(this.settings?.languageHint);
          if (this.ticket.platform !== 'android' || expected === 'auto' || this.sourceLanguage !== expected) {
            this.sourceLanguage = normalizeLanguage(detected);
          }
        }
      }
      if (tokens.length) {
        this.draft = sourceDraft;
        this.translatedDraft = translationDraft;
      }
      if (message.finished === true) this.sonioxFinished = true;
      if (message.seq !== undefined || tokens.length || message.finished === true) {
        await this.persistSonioxState(message.finished === true);
      }
      if (tokens.length) this.preview();
      if (message.finished === true) {
        this.sonioxFinished = true;
        if (this.ended) void this.finish();
      }
    } else {
      if (message.type === 'Error') {
        this.providerFailure(new Error(`deepgram_${String(message.err_code ?? 'error')}`));
        return;
      }
      if (message.type !== 'Results') return;
      const channel = message.channel as {alternatives?: Array<{transcript?: string; languages?: string[]; words?: Array<{language?: string}>}>} | undefined;
      const alternative = channel?.alternatives?.[0];
      const text = alternative?.transcript?.trim() ?? '';
      if (message.is_final === true) {
        if (text) this.confirmed = this.confirmed ? `${this.confirmed} ${text}` : text;
        this.draft = '';
      } else this.draft = text;
      const language = alternative?.languages?.[0] ?? alternative?.words?.find(word => word.language)?.language;
      if (language) this.sourceLanguage = normalizeLanguage(language);
      this.preview();
    }
  }

  private async audio(message: Record<string, unknown>) {
    if (this.ended || this.completed) throw new Error('stream_ended');
    const offset = message.offset;
    const bytes = decodePcm(message.pcmBase64);
    const samples = bytes.length / 2;
    if (!Number.isSafeInteger(offset) || Number(offset) < 0) throw new Error('invalid_audio_offset');
    if (Number(offset) + samples <= this.nextSample) {
      this.send({type: 'checkpoint', nextSample: this.nextSample, provider: this.provider, attempt: this.attempt});
      return;
    }
    if (offset !== this.nextSample) throw new Error('audio_gap');
    this.nextSample += samples;
    if (this.lastCheckpointSample < 0 || this.nextSample - this.lastCheckpointSample >= 16_000) {
      await checkpointStreamUsage(this.billing, this.ticket.generation, this.nextSample);
      if (this.completed) return;
      this.lastCheckpointSample = this.nextSample;
    }
    if (this.replayAvailable) {
      if (this.replayBytes + bytes.length <= MAX_REPLAY_BYTES) {
        this.replay.push(bytes);
        this.replayBytes += bytes.length;
      } else {
        this.replayAvailable = false;
        this.replay = [];
      }
    }
    if (!this.switching) {
      try { this.sendAudio(bytes); }
      catch (err) { this.providerFailure(err instanceof Error ? err : new Error(String(err))); }
    }
    this.send({type: 'checkpoint', nextSample: this.nextSample, provider: this.provider, attempt: this.attempt});
  }

  private sendAudio(bytes: Uint8Array) {
    if (!this.upstream || this.upstream.readyState !== WebSocket.OPEN) throw new Error('provider_not_ready');
    if (this.provider === 'soniox') {
      const frameIndex = this.sonioxFrameIndex++;
      if (!shouldForwardSonioxFrame(frameIndex, this.skipSonioxFrames)) return;
    }
    if (this.upstream.bufferedAmount > 8 * 1024 * 1024) throw new Error('provider_backpressure');
    this.upstream.send(bytes);
  }

  private async end() {
    if (this.ended) return;
    if (this.nextSample === 0) throw new Error('audio_required');
    await checkpointStreamUsage(this.billing, this.ticket.generation, this.nextSample);
    this.ended = true;
    if (!this.switching) this.endProvider();
    this.drainTimer = setTimeout(() => this.fail('final_timeout', 'Final transcription timed out.'), FINAL_DRAIN_MS);
  }

  private endProvider() {
    if (this.provider === 'soniox' && this.sonioxFinished) {
      void this.finish();
      return;
    }
    if (!this.upstream || this.upstream.readyState !== WebSocket.OPEN) throw new Error('provider_not_ready');
    if (this.provider === 'soniox') {
      if (shouldSendSonioxEnd(this.sonioxFrameIndex, this.skipSonioxFrames)) this.upstream.send('');
    }
    else this.upstream.send(JSON.stringify({type: 'CloseStream'}));
  }

  private providerFailure(error: Error) {
    if (this.completed || this.switching || this.forwarding) return;
    this.attempts.push({provider: this.provider, error: String(error)});
    if (!this.replayAvailable) {
      this.fail('all_providers_failed', 'Something went wrong. Please try again.');
      return;
    }
    if (this.provider === 'soniox' && this.sonioxState &&
        /socket_error|closed:|pong_timeout|request_timeout|service_unavailable/i.test(String(error))) {
      void this.recoverSoniox();
      return;
    }
    const rotateKey = /unauthenticated|unauthorized|forbidden|payment|quota|balance|limit_exceeded|insufficient|api.?key|:401|:402|:403|:429/i.test(String(error)) &&
      this.keyIndex + 1 < providerKeys(this.provider).length;
    if (rotateKey) {
      void this.fallback(this.provider, this.keyIndex + 1);
    } else if (this.provider === 'soniox') {
      void this.fallback('deepgram');
    } else {
      this.fail('all_providers_failed', 'Something went wrong. Please try again.');
    }
  }

  private async recoverSoniox() {
    const state = this.sonioxState;
    if (!state) return;
    this.switching = true;
    this.upstream?.close(4000);
    try {
      await this.reconnectSoniox(state);
      for (const bytes of this.replay) this.sendAudio(bytes);
      this.switching = false;
      this.send({type: 'started', provider: 'soniox', attempt: this.attempt, nextSample: this.nextSample});
      this.preview();
      if (this.ended) this.endProvider();
    } catch (err) {
      this.switching = false;
      if (err instanceof BillingError) {
        this.error(err);
        return;
      }
      this.attempts.push({provider: 'soniox', error: `native_reconnect_failed:${err}`});
      await this.fallback('deepgram');
    }
  }

  private async fallback(provider: Provider, startKeyIndex = 0) {
    this.switching = true;
    const priorProvider = this.provider;
    this.upstream?.close(4000);
    try {
      if (priorProvider === 'soniox') {
        await saveSonioxState(this.billing, this.ticket.generation, null);
        this.sonioxState = null;
      }
      await this.connectProvider(provider, startKeyIndex);
      // The local spool remains authoritative. Replay to the replacement provider
      // before accepting its preview; the attempt id lets Windows discard old drafts.
      let sent = 0;
      while (sent < this.replay.length) this.sendAudio(this.replay[sent++]);
      this.switching = false;
      this.send({type: 'started', provider: this.provider, attempt: this.attempt, nextSample: this.nextSample});
      this.preview();
      if (this.ended) this.endProvider();
    } catch (err) {
      this.switching = false;
      this.fail('all_providers_failed', 'Something went wrong. Please try again.');
      console.error(`[stream-transcribe] fallback failed: ${err}`);
    }
  }

  private async finish() {
    if (this.completed || this.forwarding) return;
    const expected = normalizeLanguage(this.settings!.languageHint);
    const heard = normalizeLanguage(this.sourceLanguage);
    const mismatch = expected !== 'auto' && heard !== 'auto' &&
      (expected === 'or' ? 'od' : expected) !== (heard === 'or' ? 'od' : heard);
    if (this.provider === 'soniox' && this.replayAvailable &&
        (mismatch || !this.confirmed.trim())) {
      this.providerFailure(new Error(mismatch ? `language_mismatch:${expected}:${heard}` : 'empty_transcript'));
      return;
    }
    if (mismatch || (this.ticket.platform === 'android' && !this.confirmed.trim() &&
        this.attempts.some(attempt => attempt.error.includes('language_mismatch:')))) {
      this.fail('language_mismatch', 'The speech language did not match the selected language.');
      return;
    }
    this.forwarding = true;
    if (this.drainTimer) clearTimeout(this.drainTimer);
    const settings = this.settings!;
    try {
      const speechTranslated = this.translatedTrack && this.translatedConfirmed.trim().length > 0;
      const speechText = speechTranslated ? this.translatedConfirmed : this.confirmed;
      const rawText = settings.platform === 'android' ? this.confirmed : speechText;
      const sourceLanguage = normalizeLanguage(settings.languageHint) !== 'auto' ?
        normalizeLanguage(settings.languageHint) : this.sourceLanguage;
      const corrected = applyDictionaryAndContexts(speechText, settings.dictionary, settings.contexts);
      let translatedText: string | undefined;
      let finalText = corrected;
      if (settings.platform === 'android' && !corrected.trim()) {
        finalText = '';
        if (settings.action === 'translate') translatedText = '';
      } else if (settings.action === 'translate') {
        const targetLanguage = normalizeLanguage(settings.targetLanguage);
        if (!speechTranslated) {
          finalText = await translateAndPolishText({...settings, text: corrected, sourceLanguage, targetLanguage});
          translatedText = finalText;
        } else {
          translatedText = corrected;
          finalText = await polishText({...settings, text: corrected, language: targetLanguage});
        }
      } else finalText = await polishText({...settings, text: corrected, language: sourceLanguage});
      const result = {
        rawText, finalText, text: finalText,
        ...(settings.action === 'translate' ? {
          translatedText: settings.platform === 'android' ? finalText : translatedText,
          targetLanguage: normalizeLanguage(settings.targetLanguage),
        } : {}),
        sourceLanguage, providerUsed: this.provider, attempt: this.attempt,
        ...(settings.platform === 'android' ? {} : {attempts: this.attempts}),
        wordCount: countWords(finalText),
      };
      const settled = await settleStreamUsage(this.billing, settings.generation, countWords(finalText), result);
      this.completed = true;
      if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
      this.send({type: 'result', ...settled.result, billing: settled.billing});
      this.upstream?.close();
      this.client.close(1000);
      if (this.ticket.platform === 'android') this.clearAudio();
      this.completeWorker();
    } catch (err) {
      this.forwarding = false;
      if (err instanceof BillingError) {
        this.fail(err.code, err.message);
      } else if (err instanceof TranslationFailedError) {
        this.fail('translation_failed', 'Translation service failed. Please try again shortly.');
      } else if (err instanceof PolishFailedError) {
        this.fail('polish_failed', 'Final cleanup failed. Please try again.');
      } else {
        if (settings.platform === 'android') console.error('[dictation] stream finalization failed');
        else console.error(`[stream-transcribe] finalize failed: ${err}`);
        this.fail('finalize_failed', 'Something went wrong. Please try again.');
      }
    }
  }

  private clearAudio() {
    for (const frame of this.replay) frame.fill(0);
    this.replay = [];
    this.replayBytes = 0;
    this.confirmed = '';
    this.draft = '';
    this.translatedConfirmed = '';
    this.translatedDraft = '';
    this.sonioxState = null;
  }

  close() {
    const interruptedBeforeEnd = !this.ended;
    if (interruptedBeforeEnd) this.completed = true;
    if ((!this.ended || this.completed) && this.drainTimer) clearTimeout(this.drainTimer);
    if ((!this.ended || this.completed) && this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    clearTimeout(this.startTimer);
    // After key-up, continue draining and settling even if Windows loses its
    // socket. The result can then be recovered through stream-session GET.
    if (interruptedBeforeEnd) this.upstream?.close(4000);
    else if (this.completed) this.upstream?.close(1000);
    if (!this.ended || this.completed) {
      if (this.ticket.platform === 'android') this.clearAudio();
      this.completeWorker();
    }
  }

  error(err: unknown) {
    if (err instanceof BillingError) {
      this.fail(err.code, err.message);
      return;
    }
    const code = /^(invalid_|start_required|already_started|session_mismatch|audio_gap|audio_required|stream_ended|stale_generation)/.test(String(err).replace(/^Error: /, '')) ?
      String(err).replace(/^Error: /, '') : 'stream_failed';
    this.fail(code, code === 'stream_failed' ? 'Streaming failed. Please try again.' : code);
  }
}

Deno.serve(async req => {
  const preflight = options(req);
  if (preflight) return preflight;
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({error: 'websocket_required'}, {status: 426});
  const ticket = await verifyStreamTicket(new URL(req.url).searchParams.get('ticket') ?? '');
  if (!ticket) return json({error: 'invalid_ticket'}, {status: 401});
  const {socket, response} = Deno.upgradeWebSocket(req);
  const stream = new Stream(socket, ticket);
  const runtime = globalThis as typeof globalThis & {EdgeRuntime?: {waitUntil(promise: Promise<unknown>): void}};
  runtime.EdgeRuntime?.waitUntil(stream.completion);
  let pending = Promise.resolve();
  socket.onmessage = event => {
    try {
      if (typeof event.data !== 'string') throw new Error('invalid_message');
      const message = JSON.parse(event.data);
      pending = pending.then(() => stream.receive(message)).catch(err => stream.error(err));
    } catch (err) { stream.error(err); }
  };
  socket.onclose = () => stream.close();
  socket.onerror = () => stream.close();
  return response;
});
