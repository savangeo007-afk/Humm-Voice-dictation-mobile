import type {Account, AccountMutation} from './database';
import {createMMKV, type MMKV} from 'react-native-mmkv';
import type {
  DictationSource,
  EngineUsed,
  InsertionStatus,
  DictionaryEntry,
  PersonalContext,
  TranscriptionHistoryItem,
  UserPlan,
  UserProfile,
} from '../types';

export const storage = createMMKV({id: 'mmkv.default'});

const KEYS = {
  USER_PROFILE: 'userProfile',
  PRIVACY_MODE: 'privacyMode',
  SOUND_ENABLED: 'soundEnabled',
  HAPTIC_ENABLED: 'hapticEnabled',
  CUSTOM_DICTIONARY: 'customDictionary',
  PERSONAL_CONTEXTS: 'personalContexts',
  SELECTED_PLAN: 'selectedPlan',
  TRANSCRIPTION_HISTORY: 'transcriptionHistory',
  FLOATING_PILL_DEFERRED: 'floatingPillDeferred',
  KEYBOARD_PREVIEW_SEEN: 'keyboardPreviewSeen',
  ONBOARDING_SUBSCRIPTION_PENDING: 'onboardingSubscriptionPending',
} as const;

function createUserStorage(data: MMKV) {
  data.remove('byokKey');

  function getUserProfile(): UserProfile | null {
    const json = data.getString(KEYS.USER_PROFILE);
    if (!json) {
      return null;
    }
    try {
      return JSON.parse(json) as UserProfile;
    } catch {
      return null;
    }
  }

  function setUserProfile(profile: UserProfile): void {
    data.set(KEYS.USER_PROFILE, JSON.stringify(profile));
  }

  function getPrivacyMode(): boolean {
    return data.getBoolean(KEYS.PRIVACY_MODE) ?? true;
  }

  function setPrivacyMode(value: boolean): void {
    data.set(KEYS.PRIVACY_MODE, value);
  }

  function getSoundEnabled(): boolean {
    return data.getBoolean(KEYS.SOUND_ENABLED) ?? true;
  }

  function setSoundEnabled(value: boolean): void {
    data.set(KEYS.SOUND_ENABLED, value);
  }

  function getHapticEnabled(): boolean {
    return data.getBoolean(KEYS.HAPTIC_ENABLED) ?? true;
  }

  function setHapticEnabled(value: boolean): void {
    data.set(KEYS.HAPTIC_ENABLED, value);
  }

  function getCustomDictionary(): DictionaryEntry[] {
    const json = data.getString(KEYS.CUSTOM_DICTIONARY);
    if (!json) {
      return [];
    }
    try {
      return JSON.parse(json) as DictionaryEntry[];
    } catch {
      return [];
    }
  }

  function setCustomDictionary(entries: DictionaryEntry[]): void {
    data.set(KEYS.CUSTOM_DICTIONARY, JSON.stringify(entries));
  }

  function getPersonalContexts(): PersonalContext[] {
    const json = data.getString(KEYS.PERSONAL_CONTEXTS);
    if (!json) {
      return [];
    }
    try {
      return JSON.parse(json) as PersonalContext[];
    } catch {
      return [];
    }
  }

  function setPersonalContexts(contexts: PersonalContext[]): void {
    data.set(KEYS.PERSONAL_CONTEXTS, JSON.stringify(contexts));
  }

  function getSelectedPlan(): UserPlan {
    return (data.getString(KEYS.SELECTED_PLAN) as UserPlan) ?? 'free';
  }

  function setSelectedPlan(plan: UserPlan): void {
    data.set(KEYS.SELECTED_PLAN, plan);
  }

  // ─────────────────────────────────────────────
  // Transcription History  (always local, persists until uninstall)
  // ─────────────────────────────────────────────

  function getTranscriptionHistory(): TranscriptionHistoryItem[] {
    const json = data.getString(KEYS.TRANSCRIPTION_HISTORY);
    if (!json) {
      return [];
    }
    try {
      const parsed = JSON.parse(json) as Partial<TranscriptionHistoryItem>[];
      return parsed.map(item => ({
        id: item.id ?? `${Date.now()}`,
        text: item.text ?? '',
        rawText: item.rawText,
        feature: item.feature,
        timestamp: item.timestamp ?? Date.now(),
        wordCount: item.wordCount ?? 0,
        duration: item.duration,
        language: item.language ?? 'auto',
        status: item.status ?? 'pending',
        appName: item.appName,
        source: (item.source as DictationSource) ?? 'floating_icon',
        engineUsed: (item.engineUsed as EngineUsed) ?? 'local',
        formatted: item.formatted ?? false,
        insertionStatus:
          (item.insertionStatus as InsertionStatus) ?? 'clipboard_only',
        retryCount: item.retryCount ?? 0,
        errorCode: item.errorCode,
        platform: item.platform,
        recovered: item.recovered,
      }));
    } catch {
      return [];
    }
  }

  function setTranscriptionHistory(items: TranscriptionHistoryItem[]): void {
    data.set(KEYS.TRANSCRIPTION_HISTORY, JSON.stringify(items));
  }

  /**
   * Prepends a new transcription to the front of the local history list.
   * Returns the updated list.
   */
  function prependTranscription(
    item: TranscriptionHistoryItem,
  ): TranscriptionHistoryItem[] {
    const existing = getTranscriptionHistory();
    const updated = [item, ...existing];
    setTranscriptionHistory(updated);
    return updated;
  }

  /**
   * Removes a transcription by id from local history.
   * Returns the updated list.
   */
  function removeTranscription(id: string): TranscriptionHistoryItem[] {
    const updated = getTranscriptionHistory().filter(t => t.id !== id);
    setTranscriptionHistory(updated);
    return updated;
  }

  function readAccountCache<T>(key: string, fallback: T): T {
    try {
      const value = data.getString(key);
      return value ? (JSON.parse(value) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  return {
    getAccount: () => readAccountCache<Account | null>('shared.account', null),
    setAccount: (value: Account) =>
      data.set('shared.account', JSON.stringify(value)),
    getAccountMutations: () =>
      readAccountCache<AccountMutation[]>('shared.mutations', []),
    setAccountMutations: (value: AccountMutation[]) =>
      data.set('shared.mutations', JSON.stringify(value)),
    getRejectedMutations: () =>
      readAccountCache<AccountMutation[]>('shared.rejected', []),
    setRejectedMutations: (value: AccountMutation[]) =>
      data.set('shared.rejected', JSON.stringify(value)),
    getLegacyCollection: <T>(name: 'dictionary' | 'context') =>
      readAccountCache<T[] | null>('shared.legacy.' + name, null),
    setLegacyCollection: <T>(name: 'dictionary' | 'context', value: T[]) =>
      data.set('shared.legacy.' + name, JSON.stringify(value)),
    getCloudHistory: () =>
      readAccountCache<TranscriptionHistoryItem[]>('shared.history', []),
    getKnownCloudIds: () =>
      readAccountCache<string[]>('shared.knownCloudIds', []),
    setCloudHistory: (items: TranscriptionHistoryItem[]) => {
      const ids = new Set(
        readAccountCache<string[]>('shared.knownCloudIds', []),
      );
      items.forEach(item => ids.add(item.id));
      data.set('shared.knownCloudIds', JSON.stringify([...ids]));
      data.set('shared.history', JSON.stringify(items));
    },
    getPendingOnboardingWrites: (): Array<{
      id: string;
      patch: Partial<UserProfile>;
    }> => {
      return readAccountCache('onboarding.pendingWrites', []);
    },
    setPendingOnboardingWrites: (
      writes: Array<{id: string; patch: Partial<UserProfile>}>,
    ) => data.set('onboarding.pendingWrites', JSON.stringify(writes)),
    getUserProfile,
    setUserProfile,
    getPrivacyMode,
    setPrivacyMode,
    getSoundEnabled,
    setSoundEnabled,
    getHapticEnabled,
    setHapticEnabled,
    getCustomDictionary,
    setCustomDictionary,
    getPersonalContexts,
    setPersonalContexts,
    getSelectedPlan,
    setSelectedPlan,
    getTranscriptionHistory,
    setTranscriptionHistory,
    prependTranscription,
    removeTranscription,
    isFloatingPillDeferred: () =>
      data.getBoolean(KEYS.FLOATING_PILL_DEFERRED) ?? false,
    deferFloatingPill: () => data.set(KEYS.FLOATING_PILL_DEFERRED, true),
    clearFloatingPillDeferral: () => data.remove(KEYS.FLOATING_PILL_DEFERRED),
    hasSeenKeyboardPreview: () =>
      data.getBoolean(KEYS.KEYBOARD_PREVIEW_SEEN) ?? false,
    markKeyboardPreviewSeen: () => data.set(KEYS.KEYBOARD_PREVIEW_SEEN, true),
    hasPendingOnboardingSubscription: () =>
      data.getBoolean(KEYS.ONBOARDING_SUBSCRIPTION_PENDING) ?? false,
    setPendingOnboardingSubscription: (value: boolean) =>
      data.set(KEYS.ONBOARDING_SUBSCRIPTION_PENDING, value),
    hasDismissedAnnouncement: (id: string) =>
      data.getBoolean('whatsNew.dismissed.' + id) ?? false,
    pendingAnnouncementDismissals: () =>
      data
        .getAllKeys()
        .filter(key => key.startsWith('whatsNew.pending.'))
        .map(key => key.slice('whatsNew.pending.'.length)),
    markAnnouncementDismissed: (id: string) => {
      data.set('whatsNew.pending.' + id, true);
      data.set('whatsNew.dismissed.' + id, true);
    },
    markAnnouncementSynced: (id: string) =>
      data.remove('whatsNew.pending.' + id),
  };
}

export type UserStorage = ReturnType<typeof createUserStorage>;

export const localUserStorage = createUserStorage(storage);
export const {getTranscriptionHistory, setTranscriptionHistory} =
  localUserStorage;

export function openAccountStorage(
  user: {id: string; email?: string; email_confirmed_at?: string},
  namespace?: string,
): UserStorage {
  const prefix = namespace
    ? 'humm.account.' + namespace + '.'
    : 'humm.account.';
  const data = createMMKV({id: prefix + user.id});
  if (namespace) {
    return createUserStorage(data);
  }
  const legacy = localUserStorage.getUserProfile();
  const ownsLegacy = legacy?.id
    ? legacy.id === user.id
    : Boolean(
        user.email_confirmed_at &&
          user.email &&
          legacy?.email?.toLowerCase() === user.email.toLowerCase(),
      );

  if (ownsLegacy && !data.getBoolean('legacyCopied')) {
    for (const key of [
      KEYS.USER_PROFILE,
      KEYS.SELECTED_PLAN,
      KEYS.CUSTOM_DICTIONARY,
      KEYS.PERSONAL_CONTEXTS,
      KEYS.TRANSCRIPTION_HISTORY,
    ]) {
      const value = storage.getString(key);
      if (value !== undefined && !data.contains(key)) {
        data.set(key, value);
      }
    }
    for (const key of [
      KEYS.PRIVACY_MODE,
      KEYS.SOUND_ENABLED,
      KEYS.HAPTIC_ENABLED,
    ]) {
      const value = storage.getBoolean(key);
      if (value !== undefined && !data.contains(key)) {
        data.set(key, value);
      }
    }
    data.set('legacyCopied', true);
  }
  return createUserStorage(data);
}
