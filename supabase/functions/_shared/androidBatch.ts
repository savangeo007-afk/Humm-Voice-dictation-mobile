import {
  authenticatedUsage, billingErrorBody, BillingError, claimAndroidUsage, releaseAndroidBatch, settleStreamUsage,
} from './billing.ts';
import {json} from './http.ts';
import {isIndicLanguage, normalizeLanguage} from './languages.ts';
import {applyDictionaryAndContexts, countWords, keytermsFrom} from './personalization.ts';
import {
  AllProvidersFailedError, type AudioPayload, contradictsExpectedLanguage, polishText, PolishFailedError, routeTranscription,
  transcribeSonioxToEnglish, translateAndPolishText, TranslationFailedError,
} from './providers.ts';
import {createPrivateSettlementReceipt, digest, frozenSettingsHash, streamSettings, type StreamSettings} from './streamSession.ts';

const maxAudioBase64Length = Math.ceil((16_000 * 2 * 120 + 44) / 3) * 4;

export async function androidBatch(req: Request, action: StreamSettings['action'], body: unknown) {
  if (!body || typeof body !== 'object') return json({error: 'invalid_settings'}, {status: 400});
  const input = body as Record<string, unknown>;
  let settings: StreamSettings;
  try {
    settings = streamSettings(input);
    if (settings.platform !== 'android' || settings.action !== action) throw new Error('invalid_settings');
  } catch {
    return json({error: 'invalid_settings', message: 'Invalid recording settings.'}, {status: 400});
  }
  if (typeof input.audioBase64 !== 'string' || input.audioBase64.length < 64 || input.mimeType !== 'audio/wav') {
    return json({error: 'audio_required', message: 'No recording was received.'}, {status: 400});
  }
  if (input.audioBase64.length > maxAudioBase64Length) {
    return json({error: 'recording_too_long', message: 'This recording is too long.'}, {status: 413});
  }
  if (!validRecording(input.audioBase64)) {
    return json({error: 'invalid_audio', message: 'The recording could not be read.'}, {status: 400});
  }

  let billing: Awaited<ReturnType<typeof authenticatedUsage>> | undefined;
  let generation: number | undefined;
  try {
    billing = await authenticatedUsage(req, settings.usageId, 'android');
    const frozenHash = await frozenSettingsHash(settings);
    const claim = await claimAndroidUsage(billing, settings.generation, frozenHash, 'batch');
    if (claim.result) return json(claim.result);
    generation = claim.generation;
    const result = await recognize(settings, input.audioBase64);
    if (settings.privacyMode) {
      const settlementReceipt = await createPrivateSettlementReceipt({
        userId: billing.userId, usageId: billing.usageId, mode: billing.mode, generation,
        frozenHash, resultDigest: await digest(JSON.stringify(result)), wordCount: result.wordCount,
      });
      return json({...result, settlementReceipt}, {headers: {'Cache-Control': 'no-store'}});
    }
    const settled = await settleStreamUsage(billing, generation, result.wordCount, result);
    return json({...settled.result, billing: settled.billing});
  } catch (err) {
    if (billing && generation !== undefined) {
      await releaseAndroidBatch(billing, generation).catch(() => console.warn('[dictation] batch lease will expire automatically'));
    }
    if (err instanceof BillingError) return json(billingErrorBody(err), {status: err.status});
    if (err instanceof AllProvidersFailedError) {
      if (err.attempts.some(attempt => attempt.error.startsWith('language_mismatch:'))) {
        return json({error: 'language_mismatch', message: 'The speech language did not match the selected language.'}, {status: 422});
      }
      return json({error: 'all_providers_failed', message: 'Could not process this recording. Try again.'}, {status: 502});
    }
    if (err instanceof TranslationFailedError || err instanceof PolishFailedError) {
      return json({
        error: err instanceof TranslationFailedError ? 'translation_failed' : 'polish_failed',
        message: 'Could not finish this recording. Try again.',
      }, {status: 502});
    }
    return json({error: 'batch_unavailable', message: 'Could not process this recording. Try again.'}, {status: 503});
  }
}

function validRecording(base64: string): boolean {
  try {
    const head = atob(base64.slice(0, 60));
    if (head.slice(0, 4) !== 'RIFF' || head.slice(8, 16) !== 'WAVEfmt ' || head.slice(36, 40) !== 'data') return false;
    const bytes = Uint8Array.from(head, value => value.charCodeAt(0));
    const header = new DataView(bytes.buffer);
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    const size = base64.length / 4 * 3 - padding;
    return header.getUint32(4, true) === size - 8 && header.getUint32(16, true) === 16
      && header.getUint16(20, true) === 1 && header.getUint16(22, true) === 1
      && header.getUint32(24, true) === 16_000 && header.getUint16(34, true) === 16
      && header.getUint32(40, true) === size - 44 && (size - 44) % 2 === 0;
  } catch {
    return false;
  }
}

async function recognize(settings: StreamSettings, audioBase64: string) {
  const keyterms = keytermsFrom(settings.dictionary, settings.contexts, [settings.windowTitle, settings.fieldText].join(' '));
  const audio: AudioPayload = {...settings, audioBase64, mimeType: 'audio/wav', keyterms};
  const sourceHint = normalizeLanguage(settings.languageHint);
  const target = normalizeLanguage(settings.targetLanguage);
  const translate = settings.action === 'translate';
  let recognized;
  let providerTranslated = false;
  if (translate && sourceHint !== 'auto' && isIndicLanguage(sourceHint) && target === 'en') {
    const oneHop = await transcribeSonioxToEnglish(audio).catch(() => null);
    if (oneHop?.text.trim() && !contradictsExpectedLanguage(sourceHint, oneHop.language)) {
      recognized = oneHop;
      providerTranslated = true;
    }
  }
  recognized ??= await routeTranscription(audio);

  const sourceLanguage = sourceHint === 'auto' ? normalizeLanguage(recognized.language) : sourceHint;
  const rawText = recognized.rawText ?? recognized.text;
  const corrected = applyDictionaryAndContexts(recognized.text, settings.dictionary, settings.contexts);
  let finalText = '';
  if (corrected.trim()) {
    if (translate && !providerTranslated) {
      finalText = await translateAndPolishText({...settings, text: corrected, sourceLanguage, targetLanguage: target});
    } else {
      finalText = await polishText({...settings, text: corrected, language: translate ? target : sourceLanguage});
    }
  }
  return {
    rawText, finalText, text: finalText, sourceLanguage, providerUsed: recognized.providerUsed,
    wordCount: countWords(finalText),
    ...(translate ? {translatedText: finalText, targetLanguage: target} : {}),
  };
}
