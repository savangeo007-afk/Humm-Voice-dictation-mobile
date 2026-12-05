import {DeviceEventEmitter, NativeModules, Platform} from 'react-native';
import {
  isAuthError,
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
  type Session,
} from '@supabase/supabase-js';
import {translationLanguage} from '../constants/languages';
import {
  overlayAccount,
  overlayContext,
  overlayDictionary,
  overlayEntries,
} from './database';
import {
  developmentAccountNamespace,
  dictationBackend,
  supabase,
} from './supabase';
import {openAccountStorage} from './storage';
import {dictationTone, readToneConfiguration} from '../constants/tones';
import type {TranscriptionHistoryItem} from '../types';
import {flushKeyboardHistory, startKeyboardHistory} from './keyboardHistory';
import {publishHistoryChanged} from './transcriptionHistory';

const bridge = NativeModules.HummBridge;
export const androidDictationEnabled =
  Platform.OS === 'android' && bridge?.androidDictationEnabled === true;

type NativeResult = {
  accountId: string;
  usageId: string;
  result: string;
  settings: string;
};

let session: Session | null = null;
let authVersion = 0;
let started = false;
export {dictationHistoryChanged} from './transcriptionHistory';

function publishSession() {
  const store = session
    ? openAccountStorage(session.user, developmentAccountNamespace)
    : undefined;
  const account = store?.getAccount();
  const pending = store?.getAccountMutations() ?? [];
  const preferences = account
    ? overlayAccount(account, pending).preferences
    : null;
  bridge.configureDictation(
    session?.user.id ?? null,
    dictationBackend.url,
    dictationBackend.key,
    session?.access_token ?? '',
    session?.expires_at ?? 0,
    JSON.stringify({
      dictionary: overlayEntries(
        store?.getCustomDictionary() ?? [],
        pending,
        'dictionary',
        overlayDictionary,
      ),
      contexts: overlayEntries(
        store?.getPersonalContexts() ?? [],
        pending,
        'context',
        overlayContext,
      ),
      ...dictationTone(readToneConfiguration(preferences)),
      translationSource: translationLanguage(
        preferences?.translation_source_language,
        'auto',
      ),
      translationTarget: translationLanguage(
        preferences?.output_language,
        'en',
      ),
      privacyMode: store?.getPrivacyMode() ?? true,
      haptics:
        preferences?.android_haptic_enabled ??
        store?.getHapticEnabled() ??
        true,
    }),
  );
}

export function refreshDictationSettings() {
  if (androidDictationEnabled && started) {
    publishSession();
  }
}

function persistResult(event: NativeResult) {
  if (!session || event.accountId !== session.user.id) {
    return;
  }
  const store = openAccountStorage(session.user, developmentAccountNamespace);
  const result = JSON.parse(event.result);
  const settings = JSON.parse(event.settings);
  const text = String(result.finalText ?? result.text ?? '');
  const current = store.getTranscriptionHistory();
  if (
    current.some(item => item.id === event.usageId) ||
    store.getKnownCloudIds().includes(event.usageId) ||
    store.getAccountMutations().some(write =>
      write.target === 'transcription' &&
      write.action === 'delete' &&
      write.recordId === event.usageId,
    )
  ) {
    bridge.acknowledgeDictationResult(event.accountId, event.usageId);
    return;
  }
  const provider = result.providerUsed;
  const item: TranscriptionHistoryItem = {
    id: event.usageId,
    text,
    rawText: typeof result.rawText === 'string' ? result.rawText : undefined,
    feature: settings.action === 'translate' ? 'translation' : 'transcription',
    timestamp: Number(result.timestamp ?? settings.timestamp) || Date.now(),
    wordCount: Math.max(0, Number(result.wordCount) || 0),
    duration: Math.max(0, Number(result.durationSeconds) || 0),
    language:
      typeof result.sourceLanguage === 'string'
        ? result.sourceLanguage
        : 'auto',
    status: text ? 'success' : 'failed',
    appName:
      typeof settings.appName === 'string' ? settings.appName : undefined,
    platform: 'android',
    source: settings.source === 'keyboard_toolbar' ? 'keyboard_toolbar' : 'floating_icon',
    engineUsed:
      provider === 'soniox' || provider === 'deepgram' ? provider : undefined,
    formatted: Boolean(result.rawText && result.rawText !== text),
    insertionStatus:
      result.insertionStatus === 'inserted' ? 'inserted' : 'failed',
    retryCount: Math.max(0, (Number(result.attempt) || 1) - 1),
    errorCode: text ? undefined : 'no_speech',
  };

  const profile = store.getAccount()?.profile;
  if (settings.privacyMode === false && !store.getPrivacyMode()) {
    if (!profile) return;
    const pending = store.getAccountMutations();
    if (!pending.some(write => write.id === event.usageId)) {
      store.setAccountMutations([
        ...pending,
        {
          id: event.usageId,
          recordId: event.usageId,
          accountId: profile.id,
          target: 'transcription',
          action: 'create',
          expected: {},
          patch: {
            polished_text: item.text,
            raw_text: item.rawText ?? null,
            word_count: item.wordCount,
            audio_duration_seconds: item.duration ?? 0,
            language_input: item.language,
            language_output: result.targetLanguage ?? item.language,
            platform: 'android',
            feature: item.feature,
            created_at: new Date(item.timestamp).toISOString(),
            provider_used: item.engineUsed ?? null,
            tone: settings.tone ?? 'default',
            app_pasted_into: item.appName ?? null,
            insertion_status: item.insertionStatus,
            retry_count: item.retryCount,
            error_code: item.errorCode ?? null,
          },
        },
      ]);
    }
  }
  store.setTranscriptionHistory([item, ...current]);
  bridge.acknowledgeDictationResult(event.accountId, event.usageId);
  publishHistoryChanged(event.accountId);
  if (item.source === 'keyboard_toolbar' && settings.privacyMode === false) {
    void flushKeyboardHistory(store, event.accountId, () => session?.user.id === event.accountId);
  }
}

export function startAndroidDictation() {
  if (!androidDictationEnabled || started) {
    return;
  }
  started = true;
  let hydration: Promise<void> | undefined;

  function applySession(next: Session | null) {
    session = next;
    publishSession();
    bridge.publishKeyboardAuth?.(next ? 'ready' : 'signed_out');
    if (next) {
      const isCurrentAccount = () => session?.user.id === next.user.id;
      // Supabase releases its auth lock after the state change listener returns.
      setTimeout(() => {
        if (!isCurrentAccount()) return;
        const store = openAccountStorage(next.user, developmentAccountNamespace);
        void flushKeyboardHistory(store, next.user.id, isCurrentAccount);
      }, 0);
    }
  }

  function hydrate() {
    if (hydration) return hydration;

    const version = authVersion;
    if (!session) bridge.publishKeyboardAuth?.('restoring');
    hydration = supabase.auth
      .getSession()
      .then(({data, error}) => {
        if (version !== authVersion) return;
        if (error) throw error;
        applySession(data.session);
      })
      .catch((error: unknown) => {
        if (version !== authVersion) return;
        if (
          isAuthSessionMissingError(error) ||
          (isAuthError(error) &&
            [
              'session_expired',
              'refresh_token_not_found',
              'refresh_token_already_used',
              'user_not_found',
              'user_banned',
            ].includes(error.code ?? ''))
        ) {
          applySession(null);
          return;
        }
        bridge.publishKeyboardAuth?.(
          isAuthRetryableFetchError(error) ||
            (isAuthError(error) && (error.status === 429 || (error.status ?? 0) >= 500))
            ? 'network_error'
            : 'unavailable',
        );
      })
      .finally(() => {
        hydration = undefined;
      });
    return hydration;
  }

  DeviceEventEmitter.addListener('HummDictationAuthorize', hydrate);
  startKeyboardHistory(() => session);
  DeviceEventEmitter.addListener(
    'HummDictationResult',
    (event: NativeResult) => {
      try {
        persistResult(event);
      } catch {
        // Without acknowledgement, the encrypted outbox will replay the result.
      }
    },
  );
  supabase.auth.onAuthStateChange((event, next) => {
    // Supabase can emit INITIAL_SESSION with null when refresh has a network error.
    // Let getSession distinguish that case from a missing session.
    if (event === 'INITIAL_SESSION' && !next) return;
    authVersion += 1;
    applySession(next);
  });
  void hydrate();
}
