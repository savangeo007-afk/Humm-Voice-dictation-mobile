import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {AppState, DeviceEventEmitter, Platform} from 'react-native';
import type {User} from '@supabase/supabase-js';
import {refreshDictationSettings} from '../services/androidDictation';
import {
  dictationHistoryChanged,
  localHistoryEntries,
  mergeTranscriptionHistory,
  publishHistoryChanged,
  queueTranscriptionDeletion,
  resolveCloudHistory,
  syncTranscriptionMutation,
} from '../services/transcriptionHistory';
import {languageCode, translationLanguage} from '../constants/languages';
import {
  CUSTOM_TONE_MAX_LENGTH,
  CUSTOM_TONE_NAME_MAX_LENGTH,
  isPresetToneId,
  parseToneConfiguration,
  readToneConfiguration,
  selectedToneId,
  type CustomTone,
  type ToneConfiguration,
} from '../constants/tones';
import {HapticsEnabledContext} from '../hooks/useHaptics';
import {
  accountProfile,
  accountStats,
  buildProfileMutations,
  fetchAccount,
  fetchCustomDictionary,
  fetchPersonalContexts,
  fetchTranscriptions,
  getProfilePhoto,
  HISTORY_PAGE_SIZE,
  mutateAccount,
  overlayAccount,
  overlayContext,
  overlayDictionary,
  overlayEntries,
  profileColumns,
  languageFields,
  rejectedProfileDraft,
  readContext,
  readDictionary,
  newAccountId,
  profileRevisions as readProfileRevisions,
  subscribeToAccount,
  uploadProfilePhoto,
  type Account,
  type AccountMutation,
  type ProfilePhoto,
  type Revisions,
} from '../services/database';
import {localUserStorage, type UserStorage} from '../services/storage';
import type {
  AppStats,
  DictionaryEntry,
  PersonalContext,
  TranscriptionHistoryItem,
  UserPlan,
  UserProfile,
} from '../types';

type SyncStatus = 'idle' | 'pending' | 'error' | 'conflict';
type AppContextValue = {
  accountId?: string;
  accountReady: boolean;
  accountError?: string;
  userProfile: UserProfile | null;
  profileRevisions: Revisions;
  avatarUrl: string | null;
  googleAvatarUrl: string | null;
  legacyProfileDraft: Partial<UserProfile> | null;
  dismissLegacyProfileDraft: () => void;
  updateUserProfile: (
    patch: Partial<UserProfile>,
    revisions?: Revisions,
  ) => Promise<void>;
  saveAvatar: (photo: ProfilePhoto | null, revision?: number) => Promise<void>;
  flushAccountWrites: () => Promise<UserProfile>;
  syncStatus: SyncStatus;
  syncMessage?: string;
  retrySync: () => void;
  privacyMode: boolean;
  setPrivacyMode: (value: boolean) => void;
  translationSource: string;
  translationTarget: string;
  setTranslationLanguage: (direction: 'source' | 'target', code: string) => void;
  soundEnabled: boolean;
  setSoundEnabled: (value: boolean) => void;
  hapticEnabled: boolean;
  setHapticEnabled: (value: boolean) => void;
  selectedPlan: UserPlan;
  toneConfiguration: ToneConfiguration;
  toneReady: boolean;
  toneRevision: number;
  saveTone: (
    draft: Omit<CustomTone, 'id'>,
    existingId?: string,
    expectedRevision?: number,
  ) => Promise<void>;
  selectTone: (id: string) => Promise<void>;
  recoveredTones: {operationId: string; tone: CustomTone}[];
  dismissRecoveredTone: (operationId: string) => void;
  customDictionary: DictionaryEntry[];
  dictionaryUnavailable: boolean;
  recoveredDictionary: Array<DictionaryEntry & {serverId?: string}>;
  dismissRecoveredDictionary: (id: string) => void;
  saveDictionaryEntry: (
    entry: Omit<DictionaryEntry, 'id'>,
    previous?: DictionaryEntry,
  ) => void;
  deleteDictionaryEntry: (entry: DictionaryEntry) => void;
  personalContexts: PersonalContext[];
  contextsUnavailable: boolean;
  recoveredContexts: Array<PersonalContext & {serverId?: string}>;
  dismissRecoveredContext: (id: string) => void;
  savePersonalContext: (
    entry: Omit<PersonalContext, 'id'>,
    previous?: PersonalContext,
  ) => void;
  deletePersonalContext: (entry: PersonalContext) => void;
  transcriptions: TranscriptionHistoryItem[];
  transcriptionsUnavailable: boolean;
  stats: AppStats;
  hasMoreTranscriptions: boolean;
  loadMoreTranscriptions: () => void;
  deleteTranscriptionItem: (id: string) => void;
};

const AppContext = createContext<AppContextValue | null>(null);

function conflictError() {
  return Object.assign(
    new Error(
      'A change was saved on another device. Review the saved value before trying again.',
    ),
    {
      code: 'PROFILE_CONFLICT',
    },
  );
}

function canRetry(error: unknown): boolean {
  const code = (error as {code?: string} | null)?.code ?? '';
  return !/^(22|23)/.test(code);
}

function getPhotoFromGoogle(user?: User): string | null {
  const data = user?.user_metadata;
  return (
    [data?.avatar_url, data?.picture].find(
      value => typeof value === 'string' && value.startsWith('https://'),
    ) ?? null
  );
}

function queuedPatch(
  target: AccountMutation['target'],
  previous: {id: string; revisions?: Revisions} | undefined,
  values: Record<string, string | undefined>,
  draft: Record<string, string>,
): AccountMutation {
  const patch = Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  return {
    id: newAccountId(),
    recordId: previous?.id ?? newAccountId(),
    target,
    patch: previous
      ? patch
      : {...patch, platform: Platform.OS === 'ios' ? 'ios' : 'android'},
    expected: {
      ...Object.fromEntries(
        Object.keys(patch).map(key => [key, previous?.revisions?.[key] ?? 0]),
      ),
      __row: previous?.revisions?.__row ?? 0,
    },
    action: previous ? 'update' : 'create',
    draft,
  };
}

function queuedDelete(
  target: AccountMutation['target'],
  item: {id: string; revisions?: Revisions},
): AccountMutation {
  return {
    id: newAccountId(),
    target,
    recordId: item.id,
    action: 'delete',
    patch: {},
    expected: {__row: item.revisions?.__row ?? 0},
  };
}

function isPairMutation(write: AccountMutation) {
  return write.target === 'dictionary' || write.target === 'context';
}

function advanceQueuedRevision(
  queued: AccountMutation,
  acknowledged: AccountMutation,
  record: Record<string, unknown> | null,
  conflicts: string[],
): AccountMutation {
  if (
    !record ||
    acknowledged.action !== 'update' ||
    queued.target !== acknowledged.target ||
    queued.recordId !== acknowledged.recordId
  ) {
    return queued;
  }
  const revisions = (record.account_revisions as Revisions | undefined) ?? {};
  const expected = {...queued.expected};
  let advanced = false;
  for (const [field, value] of Object.entries(acknowledged.patch)) {
    const prior = acknowledged.expected[field];
    const savedValue = record[field];
    const matches = field === 'tone_configuration'
      ? JSON.stringify(parseToneConfiguration(savedValue)) ===
        JSON.stringify(parseToneConfiguration(value))
      : savedValue === value;
    // A retry can return a newer row than the original acknowledgement.
    if (
      !conflicts.includes(field) &&
      !conflicts.includes('__row') &&
      matches &&
      revisions[field] === prior + 1
    ) {
      advanced = true;
      if (expected[field] === prior) {
        expected[field] = revisions[field];
      }
    }
  }
  const priorRow = acknowledged.expected.__row;
  if (
    advanced &&
    !conflicts.length &&
    expected.__row === priorRow &&
    revisions.__row === priorRow + 1
  ) {
    expected.__row = revisions.__row;
  }
  return {...queued, expected};
}

function replacePair<T extends {id: string; revisions?: Revisions}>(
  entries: T[],
  id: string,
  value: T | null,
) {
  if (!value) {
    return entries.filter(entry => entry.id !== id);
  }
  const existing = entries.find(entry => entry.id === id);
  if (!existing) {
    return [...entries, value];
  }
  return (existing.revisions?.__row ?? 0) > (value.revisions?.__row ?? 0)
    ? entries
    : entries.map(entry => (entry.id === id ? value : entry));
}

export function AppProvider({
  children,
  user,
  store = localUserStorage,
}: {
  children: React.ReactNode;
  user?: User;
  store?: UserStorage;
}) {
  const authId = user?.id;
  const [account, setAccountState] = useState(() => store.getAccount());
  const latestAccount = useRef(account);
  const [accountError, setAccountError] = useState<string>();
  const [queue, setQueue] = useState(() => store.getAccountMutations());
  const [dictionary, setDictionary] = useState(() =>
    store.getCustomDictionary(),
  );
  const [contexts, setContexts] = useState(() => store.getPersonalContexts());
  const [dictionaryUnavailable, setDictionaryUnavailable] = useState(false);
  const [contextsUnavailable, setContextsUnavailable] = useState(false);
  const [transcriptionsUnavailable, setTranscriptionsUnavailable] =
    useState(false);
  const [localDictionaryDrafts, setLocalDictionaryDrafts] = useState(
    () => store.getLegacyCollection<DictionaryEntry>('dictionary') ?? [],
  );
  const [localContextDrafts, setLocalContextDrafts] = useState(
    () => store.getLegacyCollection<PersonalContext>('context') ?? [],
  );
  const [cloud, setCloud] = useState(() => store.getCloudHistory());
  const [languageHistory, setLanguageHistory] = useState<
    TranscriptionHistoryItem[]
  >([]);
  const [local, setLocal] = useState(() => store.getTranscriptionHistory());
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const [hasMoreTranscriptions, setHasMoreTranscriptions] = useState(false);
  const [privacyMode, setPrivacyModeState] = useState(() =>
    store.getPrivacyMode(),
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    queue.length ? 'pending' : 'idle',
  );
  const [syncMessage, setSyncMessage] = useState<string>();
  const [legacyDraft, setLegacyDraft] = useState<Partial<UserProfile> | null>(
    () => {
      const writes = store.getPendingOnboardingWrites();
      return writes.length
        ? Object.assign({}, ...writes.map(write => write.patch))
        : null;
    },
  );
  const [rejectedWrites, setRejectedWrites] = useState(() =>
    store.getRejectedMutations(),
  );
  const active = useRef(true);
  const revision = useRef(0);
  const refreshing = useRef<Promise<void> | null>(null);
  const refreshAgain = useRef(false);
  const pairRevision = useRef(0);
  const readingPairs = useRef(false);
  const readPairsAgain = useRef(false);
  const draining = useRef<Promise<void> | null>(null);
  const recovery = useRef(new Map<string, Error>());
  const historyLimitRef = useRef(historyLimit);
  historyLimitRef.current = historyLimit;

  const setAccount = useCallback(
    (next: Account) => {
      latestAccount.current = next;
      store.setAccount(next);
      setAccountState(next);
    },
    [store],
  );

  const refreshPairs = useCallback(
    function revalidatePairs(accountId: string) {
      if (!active.current || latestAccount.current?.profile.id !== accountId) {
        return;
      }
      if (readingPairs.current) {
        readPairsAgain.current = true;
        return;
      }
      readingPairs.current = true;
      const startedAt = pairRevision.current;
      const current = () =>
        active.current &&
        latestAccount.current?.profile.id === accountId &&
        startedAt === pairRevision.current;

      const dictionaryRead = fetchCustomDictionary(accountId).then(
        entries => {
          if (!current()) {
            return;
          }
          if (!store.getLegacyCollection('dictionary')) {
            const recovered = store
              .getCustomDictionary()
              .filter(
                entry =>
                  !entry.revisions &&
                  !entries.some(
                    remote =>
                      remote.id === entry.id ||
                      (remote.wrong === entry.wrong &&
                        remote.correct === entry.correct),
                  ),
              );
            store.setLegacyCollection('dictionary', recovered);
            setLocalDictionaryDrafts(recovered);
          }
          store.setCustomDictionary(entries);
          setDictionary(entries);
          setDictionaryUnavailable(false);
        },
        () => {
          if (current()) {
            setDictionaryUnavailable(true);
          }
        },
      );
      const contextRead = fetchPersonalContexts(accountId).then(
        entries => {
          if (!current()) {
            return;
          }
          if (!store.getLegacyCollection('context')) {
            const recovered = store
              .getPersonalContexts()
              .filter(
                entry =>
                  !entry.revisions &&
                  !entries.some(
                    remote =>
                      remote.id === entry.id ||
                      (remote.trigger === entry.trigger &&
                        remote.snippet === entry.snippet),
                  ),
              );
            store.setLegacyCollection('context', recovered);
            setLocalContextDrafts(recovered);
          }
          store.setPersonalContexts(entries);
          setContexts(entries);
          setContextsUnavailable(false);
        },
        () => {
          if (current()) {
            setContextsUnavailable(true);
          }
        },
      );
      void Promise.allSettled([dictionaryRead, contextRead]).then(() => {
        readingPairs.current = false;
        if (readPairsAgain.current) {
          readPairsAgain.current = false;
          revalidatePairs(accountId);
        }
      });
    },
    [store],
  );

  const refresh = useCallback(
    function revalidate(): Promise<void> {
      if (!authId || !active.current) {
        return Promise.resolve();
      }
      if (refreshing.current) {
        refreshAgain.current = true;
        return refreshing.current;
      }
      const task = async () => {
        const startRevision = revision.current;
        let snapshot: Account;
        try {
          snapshot = await fetchAccount(
            authId,
            latestAccount.current?.profile.id,
          );
        } catch (error) {
          if (active.current) {
            const code = (error as {code?: string} | null)?.code;
            setAccountError(
              code === 'PGRST202' || code === '42703'
                ? 'You are signed in. Humm needs a backend update before it can load your account.'
                : 'Could not load your Humm account. Check your connection and try again.',
            );
          }
          return;
        }
        if (!active.current || startRevision !== revision.current) {
          return;
        }
        setAccountError(undefined);
        setAccount({
          ...snapshot,
          premium: snapshot.premium ?? latestAccount.current?.premium,
        });
        const accountId = snapshot.profile.id;
        const limit = historyLimitRef.current;
        const [historyResult] = await Promise.allSettled([
          fetchTranscriptions(accountId, limit + 1),
        ]);
        if (!active.current || startRevision !== revision.current) {
          return;
        }

        if (historyResult.status === 'fulfilled') {
          const {entries: history, unavailable} = resolveCloudHistory(
            historyResult.value,
            store.getCloudHistory(),
          );
          setTranscriptionsUnavailable(unavailable);
          const entries = history.slice(0, limit);
          store.setCloudHistory(entries);
          setCloud(entries);
          setHasMoreTranscriptions(previous =>
            unavailable ? previous : history.length > limit,
          );
          let languageEntries = history;
          let lastPageSize = history.length;
          let pageSize = limit + 1;
          let nextOffset = history.length;
          const countLanguages = (items: TranscriptionHistoryItem[]) =>
            new Set(
              items
                .filter(item => item.status === 'success')
                .map(item => languageCode(item.language.trim().toLowerCase()).split(/[-_]/)[0])
                .filter(language => /^[a-z]{2,3}$/.test(language) && language !== 'auto'),
            ).size;
          while (
            !unavailable && lastPageSize === pageSize &&
            countLanguages(languageEntries) < 4
          ) {
            try {
              const nextPage = await fetchTranscriptions(
                accountId,
                HISTORY_PAGE_SIZE,
                nextOffset,
              );
              pageSize = HISTORY_PAGE_SIZE;
              lastPageSize = nextPage.length;
              nextOffset += nextPage.length;
              const knownIds = new Set(languageEntries.map(item => item.id));
              languageEntries = [...languageEntries, ...nextPage.filter(item => !knownIds.has(item.id))];
            } catch {
              break;
            }
            if (!active.current || startRevision !== revision.current) {
              return;
            }
          }
          setLanguageHistory(languageEntries);
        } else {
          setTranscriptionsUnavailable(true);
        }
      };
      refreshing.current = task().finally(() => {
        refreshing.current = null;
        if (refreshAgain.current && active.current) {
          refreshAgain.current = false;
          void revalidate();
        }
      });
      return refreshing.current;
    },
    [authId, setAccount, store],
  );

  const flush = useCallback((): Promise<void> => {
    if (draining.current) {
      return draining.current;
    }
    if (!active.current || !latestAccount.current || !authId) {
      return Promise.resolve();
    }
    const accountId = latestAccount.current.profile.id;
    const retainRejected = (mutation: AccountMutation) => {
      const drafts = [...store.getRejectedMutations(), mutation];
      store.setRejectedMutations(drafts);
      setRejectedWrites(drafts);
    };
    const run = async () => {
      let changed = false;
      let pairsChanged = false;
      let issue: Error | undefined;
      while (active.current) {
        const next = store.getAccountMutations()[0];
        if (!next) {
          if (pairsChanged) {
            refreshPairs(accountId);
          }
          if (changed) {
            void refresh();
          }
          if (issue) {
            setSyncStatus(
              (issue as {code?: string}).code === 'PROFILE_CONFLICT'
                ? 'conflict'
                : 'error',
            );
            setSyncMessage(issue.message);
          } else if (changed) {
            setSyncStatus('idle');
            setSyncMessage(undefined);
          }
          return;
        }
        if (next.target === 'transcription') {
          const result = await syncTranscriptionMutation(
            store,
            accountId,
            next,
            () => active.current,
          );
          if (!active.current) return;
          if (result === 'retry') {
            if (pairsChanged) refreshPairs(accountId);
            if (changed) void refresh();
            setSyncStatus('error');
            setSyncMessage(
              'Changes are saved on this phone. Humm will retry when it reconnects.',
            );
            return;
          }
          setRejectedWrites(store.getRejectedMutations());
          if (result === 'conflict') issue = conflictError();
          if (result === 'rejected') issue = new Error('Humm could not save this change.');
          if (result !== 'skipped') {
            changed = true;
            revision.current += 1;
            publishHistoryChanged(authId);
          }
          continue;
        }
        let acknowledged: Awaited<ReturnType<typeof mutateAccount>> | undefined;
        try {
          if (next.accountId && next.accountId !== accountId) {
            throw Object.assign(
              new Error('The original account is no longer active.'),
              {code: '22023'},
            );
          }
          const response = await mutateAccount(accountId, next);
          if (!active.current) {
            return;
          }
          acknowledged = response;
          changed = true;
          revision.current += 1;
          if (
            response.record &&
            (next.target === 'profile' || next.target === 'preferences')
          ) {
            const latest = latestAccount.current!;
            const key = next.target;
            const incoming = response.record as NonNullable<
              Account[typeof key]
            >;
            if (
              (incoming.account_revisions.__row ?? 0) >=
              (latest[key]?.account_revisions.__row ?? 0)
            ) {
              setAccount({...latest, [key]: incoming});
            }
          }
          if (isPairMutation(next) && next.recordId) {
            pairsChanged = true;
            pairRevision.current += 1;
            const id = next.recordId;
            if (next.target === 'dictionary') {
              const entry = response.record
                ? readDictionary(response.record)
                : null;
              if (store.getLegacyCollection('dictionary')) {
                store.setCustomDictionary(
                  replacePair(store.getCustomDictionary(), id, entry),
                );
              }
              setDictionary(previous => replacePair(previous, id, entry));
            } else {
              const entry = response.record
                ? readContext(response.record)
                : null;
              if (store.getLegacyCollection('context')) {
                store.setPersonalContexts(
                  replacePair(store.getPersonalContexts(), id, entry),
                );
              }
              setContexts(previous => replacePair(previous, id, entry));
            }
          }
          if (response.conflicts.length) {
            issue = conflictError();
          }
          if (!response.conflicts.length) {
            recovery.current.delete(next.id);
          } else {
            recovery.current.set(next.id, issue!);
            retainRejected({
              ...next,
              patch: Object.fromEntries(
                Object.entries(next.patch).filter(
                  ([key]) =>
                    response.conflicts.includes(key) ||
                    response.conflicts.includes('__row'),
                ),
              ),
            });
          }
        } catch (error) {
          if (!active.current) {
            return;
          }
          if (canRetry(error)) {
            if (pairsChanged) {
              refreshPairs(accountId);
            }
            if (changed) {
              void refresh();
            }
            setSyncStatus('error');
            setSyncMessage(
              'Changes are saved on this phone. Humm will retry when it reconnects.',
            );
            return;
          }
          issue = new Error(
            'Humm could not save this change. Check the value and try again.',
          );
          recovery.current.set(next.id, issue);
          retainRejected(next);
        }

        const remaining = store
          .getAccountMutations()
          .filter(item => item.id !== next.id)
          .map(item =>
            acknowledged && (isPairMutation(next) || next.target === 'preferences')
              ? advanceQueuedRevision(
                  item,
                  next,
                  acknowledged.record,
                  acknowledged.conflicts,
                )
              : item,
          );
        store.setAccountMutations(remaining);
        setQueue(remaining);
      }
    };
    draining.current = run().finally(() => {
      draining.current = null;
    });
    return draining.current;
  }, [authId, refresh, refreshPairs, setAccount, store]);

  const enqueue = useCallback(
    async (writes: AccountMutation[]) => {
      if (!writes.length) {
        return;
      }
      if (!latestAccount.current || !active.current) {
        throw new Error('Load your account before saving changes.');
      }
      const accountId = latestAccount.current.profile.id;
      const pending = [
        ...store.getAccountMutations(),
        ...writes.map(write => ({...write, accountId})),
      ];
      store.setAccountMutations(pending);
      setQueue(pending);
      setSyncStatus('pending');
      setSyncMessage(undefined);
      await flush();
      for (const write of writes) {
        const error = recovery.current.get(write.id);
        if (error) {
          recovery.current.delete(write.id);
          throw error;
        }
      }
    },
    [flush, store],
  );

  useEffect(() => {
    active.current = true;
    const retry = () => {
      if (latestAccount.current) {
        void flush();
        void refresh();
      } else {
        void refresh().then(flush);
      }
    };
    retry();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        retry();
      }
    });
    const timer = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        (store.getAccountMutations().length || !latestAccount.current)
      ) {
        retry();
      }
    }, 15000);
    const catchUp = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refresh();
      }
    }, 60000);
    return () => {
      active.current = false;
      subscription.remove();
      clearInterval(timer);
      clearInterval(catchUp);
    };
  }, [flush, refresh, store]);

  const accountId = account?.profile.id;
  useEffect(() => {
    if (!accountId || !authId) {
      return;
    }
    const syncPairs = () => refreshPairs(accountId);
    syncPairs();
    const unsubscribe = subscribeToAccount(accountId, target => {
      if (!target || target === 'dictionary' || target === 'context') {
        syncPairs();
      }
      if (target !== 'dictionary' && target !== 'context') {
        void refresh();
      }
    });
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') {
        syncPairs();
      }
    });
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') {
        syncPairs();
      }
    }, 120000);
    return () => {
      unsubscribe();
      foreground.remove();
      clearInterval(poll);
    };
  }, [accountId, authId, refresh, refreshPairs]);

  useEffect(() => {
    let current = true;
    const path = account?.profile.avatar_path;
    setAvatarUrl(null);
    if (!path) {
      return;
    }
    const loadAvatar = () => {
      void getProfilePhoto(path)
        .then(url => {
          if (current) {
            setAvatarUrl(url);
          }
        })
        .catch(() => undefined);
    };
    loadAvatar();
    const timer = setInterval(loadAvatar, 45 * 60 * 1000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account?.profile.avatar_path]);

  async function writeToneConfiguration(
    configuration: ToneConfiguration,
    expectedRevision: number,
    draft?: CustomTone,
  ) {
    const id = newAccountId();
    try {
      await enqueue([{
        id,
        target: 'preferences',
        action: 'update',
        patch: {tone_configuration: configuration},
        expected: {tone_configuration: expectedRevision},
        draft: draft ? {...draft} : undefined,
      }]);
    } catch (error) {
      if (draft && error instanceof Error &&
          store.getRejectedMutations().some(write => write.id === id)) {
        Object.assign(error, {operationId: id, toneId: draft.id});
      }
      throw error;
    }
  }

  function currentTonePreferences() {
    const current = latestAccount.current;
    if (!authId || !current || !active.current) {
      throw new Error('Load your account before saving tones.');
    }
    const visible = overlayAccount(current, store.getAccountMutations());
    return {
      configuration: readToneConfiguration(visible.preferences),
      toneRevision: current.preferences?.account_revisions?.tone_configuration ?? 0,
    };
  }

  async function saveTone(
    draft: Omit<CustomTone, 'id'>,
    existingId?: string,
    expectedRevision?: number,
  ) {
    const name = draft.name.trim();
    const instruction = draft.instruction.trim();
    if (!name || name.length > CUSTOM_TONE_NAME_MAX_LENGTH ||
        !instruction || instruction.length > CUSTOM_TONE_MAX_LENGTH) {
      throw new Error('Enter a tone name and an instruction of up to 400 characters.');
    }

    const {configuration, toneRevision} = currentTonePreferences();
    const id = existingId ?? newAccountId();
    const previous = configuration.customTones.find(tone => tone.id === id);
    if (previous?.name === name && previous.instruction === instruction) return;
    const tone = {id, name, instruction};
    const customTones = previous
      ? configuration.customTones.map(item => item.id === id ? tone : item)
      : [...configuration.customTones, tone];
    await writeToneConfiguration(
      {...configuration, customTones},
      expectedRevision ?? toneRevision,
      tone,
    );
  }

  async function selectTone(id: string) {
    const {configuration, toneRevision} = currentTonePreferences();
    if (selectedToneId(configuration) === id) return;

    if (isPresetToneId(id)) {
      await writeToneConfiguration({...configuration, mode: id}, toneRevision);
    } else if (configuration.customTones.some(tone => tone.id === id)) {
      await writeToneConfiguration(
        {...configuration, mode: 'custom', customToneId: id},
        toneRevision,
      );
    } else {
      throw new Error('This tone is unavailable. Refresh your account and try again.');
    }
  }

  const updateUserProfile = useCallback(
    (patch: Partial<UserProfile>, expected?: Revisions) => {
      const current = latestAccount.current;
      if (!current) {
        return Promise.reject(
          new Error('Load your account before saving changes.'),
        );
      }
      return enqueue(
        buildProfileMutations(patch, expected ?? readProfileRevisions(current)),
      );
    },
    [enqueue],
  );

  const saveAvatar = useCallback(
    async (photo: ProfilePhoto | null, expected?: number) => {
      if (!authId || !latestAccount.current) {
        throw new Error('Sign in before changing your profile photo.');
      }
      const expectedRevision =
        expected ?? readProfileRevisions(latestAccount.current).avatarPath;
      const path = photo ? await uploadProfilePhoto(authId, photo) : null;
      await updateUserProfile(
        {avatarPath: path},
        {avatarPath: expectedRevision},
      );
    },
    [authId, updateUserProfile],
  );

  const flushAccountWrites = useCallback(async () => {
    await flush();
    if (store.getAccountMutations().length || !latestAccount.current) {
      throw new Error('Changes are waiting to sync.');
    }
    return accountProfile(latestAccount.current);
  }, [flush, store]);

  const changeSetting = (
    key: 'android_sound_enabled' | 'android_haptic_enabled' | 'translation_source_language' | 'output_language',
    value: boolean | string,
  ) => {
    const expected =
      latestAccount.current?.preferences?.account_revisions[key] ?? 0;
    void enqueue([
      {
        id: newAccountId(),
        target: 'preferences',
        action: 'update',
        patch: {[key]: value},
        expected: {[key]: expected},
      },
    ]).catch(() => undefined);
  };

  const accountDrafts = rejectedWrites.filter(
    write => !write.accountId || write.accountId === accountId,
  );
  const recoveredDictionary = [
    ...localDictionaryDrafts,
    ...accountDrafts
      .filter(
        write => write.target === 'dictionary' && write.action !== 'delete',
      )
      .map(write => ({
        ...overlayDictionary(
          write,
          dictionary.find(entry => entry.id === write.recordId),
        ),
        id: write.id,
        serverId: write.action === 'update' ? write.recordId : undefined,
      })),
  ];
  const recoveredContexts = [
    ...localContextDrafts,
    ...accountDrafts
      .filter(write => write.target === 'context' && write.action !== 'delete')
      .map(write => ({
        ...overlayContext(
          write,
          contexts.find(entry => entry.id === write.recordId),
        ),
        id: write.id,
        serverId: write.action === 'update' ? write.recordId : undefined,
      })),
  ];

  const recoveredTones = accountDrafts.flatMap(write => {
    const draft = write.draft;
    if (write.target !== 'preferences' || !('tone_configuration' in write.patch) ||
        !draft?.id || !draft.name || !draft.instruction) {
      return [];
    }
    return [{
      operationId: write.id,
      tone: {id: draft.id, name: draft.name, instruction: draft.instruction},
    }];
  });

  const discardRejected = (id: string) => {
    const remaining = store
      .getRejectedMutations()
      .filter(write => write.id !== id);
    store.setRejectedMutations(remaining);
    setRejectedWrites(remaining);
  };

  const visibleDictionary = useMemo(
    () => overlayEntries(dictionary, queue, 'dictionary', overlayDictionary),
    [dictionary, queue],
  );
  const visibleContexts = useMemo(
    () => overlayEntries(contexts, queue, 'context', overlayContext),
    [contexts, queue],
  );
  const visibleAccount = useMemo(
    () => (account ? overlayAccount(account, queue) : null),
    [account, queue],
  );
  const userProfile = useMemo(
    () => (visibleAccount ? accountProfile(visibleAccount) : null),
    [visibleAccount],
  );
  const legacyProfileDraft = useMemo(() => {
    const relevant = rejectedWrites.filter(
      write => !write.accountId || write.accountId === account?.profile.id,
    );
    const saved = account ? rejectedProfileDraft(account, relevant) : {};
    const fields = [
      'name',
      'age',
      'dateOfBirth',
      'jobTitle',
      'company',
      'country',
      'languages',
    ];
    const draft = Object.fromEntries(
      Object.entries({...legacyDraft, ...saved}).filter(([key]) =>
        fields.includes(key),
      ),
    );
    return Object.keys(draft).length ? draft : null;
  }, [account, legacyDraft, rejectedWrites]);
  const revisions = useMemo(
    () => (account ? readProfileRevisions(account) : {}),
    [account],
  );
  const localHistory = useMemo(
    () => localHistoryEntries(local, store.getKnownCloudIds(), cloud, Boolean(authId)),
    [authId, cloud, local, store],
  );
  const transcriptions = useMemo(
    () => mergeTranscriptionHistory(cloud, localHistory, queue, local),
    [cloud, local, localHistory, queue],
  );

  const hapticEnabled =
    visibleAccount?.preferences?.android_haptic_enabled ??
    store.getHapticEnabled();

  useEffect(() => {
    refreshDictationSettings();
  }, [account, dictionary, contexts, queue, hapticEnabled, privacyMode]);

  useEffect(() => {
    if (!authId) return;
    const subscription = DeviceEventEmitter.addListener(dictationHistoryChanged, (id, deletedId?: string) => {
      if (id !== authId) return;
      // Ignore a cloud fetch that started before this history change.
      revision.current += 1;
      setLocal(store.getTranscriptionHistory());
      const cached = store.getCloudHistory().slice(0, historyLimitRef.current);
      setCloud(deletedId ? cached.filter(item => item.id !== deletedId) : cached);
      setQueue(store.getAccountMutations());
      void flush();
    });
    return () => subscription.remove();
  }, [authId, flush, store]);

  return (
    <AppContext.Provider
      value={{
        accountId,
        accountReady: Boolean(account),
        accountError,
        userProfile,
        profileRevisions: revisions,
        avatarUrl,
        googleAvatarUrl: getPhotoFromGoogle(user),
        legacyProfileDraft,
        dismissLegacyProfileDraft: () => {
          const editableFields = [
            'name',
            'age',
            'dateOfBirth',
            'jobTitle',
            'company',
            'country',
            'languages',
          ];
          const remainingLegacy = store
            .getPendingOnboardingWrites()
            .map(write => ({
              ...write,
              patch: Object.fromEntries(
                Object.entries(write.patch).filter(
                  ([field]) => !editableFields.includes(field),
                ),
              ),
            }))
            .filter(write => Object.keys(write.patch).length > 0);
          store.setPendingOnboardingWrites(remainingLegacy);
          setLegacyDraft(null);
          const remaining = store
            .getRejectedMutations()
            .filter(
              write =>
                !(
                  (!write.accountId || write.accountId === accountId) &&
                  ((write.target === 'profile' &&
                    Object.entries(profileColumns).some(
                      ([key, column]) =>
                        editableFields.includes(key) && column in write.patch,
                    )) ||
                    (write.target === 'preferences' &&
                      languageFields.some(key => key in write.patch)))
                ),
            );
          store.setRejectedMutations(remaining);
          setRejectedWrites(remaining);
        },
        updateUserProfile,
        saveAvatar,
        flushAccountWrites,
        syncStatus,
        syncMessage,
        retrySync: () => {
          if (accountId) {
            refreshPairs(accountId);
          }
          void refresh().then(flush);
        },
        privacyMode,
        setPrivacyMode: value => {
          store.setPrivacyMode(value);
          setPrivacyModeState(value);
        },
        translationSource: translationLanguage(visibleAccount?.preferences?.translation_source_language, 'auto'),
        translationTarget: translationLanguage(visibleAccount?.preferences?.output_language, 'en'),
        setTranslationLanguage: (direction, code) => {
          if (direction === 'source') {
            changeSetting('translation_source_language', translationLanguage(code, 'auto'));
          } else {
            changeSetting('output_language', translationLanguage(code, 'en'));
          }
        },
        soundEnabled:
          visibleAccount?.preferences?.android_sound_enabled ??
          store.getSoundEnabled(),
        setSoundEnabled: value => changeSetting('android_sound_enabled', value),
        hapticEnabled,
        setHapticEnabled: value =>
          changeSetting('android_haptic_enabled', value),
        selectedPlan: userProfile?.plan ?? 'free',
        toneConfiguration: readToneConfiguration(visibleAccount?.preferences),
        toneReady: Boolean(authId && account),
        toneRevision: account?.preferences?.account_revisions?.tone_configuration ?? 0,
        saveTone,
        selectTone,
        recoveredTones,
        dismissRecoveredTone: discardRejected,
        customDictionary: visibleDictionary,
        dictionaryUnavailable:
          dictionaryUnavailable || Boolean(accountError && !account),
        recoveredDictionary,
        dismissRecoveredDictionary: id => {
          const remaining = localDictionaryDrafts.filter(
            entry => entry.id !== id,
          );
          store.setLegacyCollection('dictionary', remaining);
          setLocalDictionaryDrafts(remaining);
          discardRejected(id);
        },
        saveDictionaryEntry: (entry, previous) => {
          const write = queuedPatch(
            'dictionary',
            previous,
            {
              trigger_phrase:
                entry.wrong !== previous?.wrong ? entry.wrong : undefined,
              replacement:
                entry.correct !== previous?.correct ? entry.correct : undefined,
            },
            {trigger_phrase: entry.wrong, replacement: entry.correct},
          );
          if (Object.keys(write.patch).length) {
            void enqueue([write]).catch(() => undefined);
          }
        },
        deleteDictionaryEntry: entry => {
          void enqueue([queuedDelete('dictionary', entry)]).catch(
            () => undefined,
          );
        },
        personalContexts: visibleContexts,
        contextsUnavailable:
          contextsUnavailable || Boolean(accountError && !account),
        recoveredContexts,
        dismissRecoveredContext: id => {
          const remaining = localContextDrafts.filter(entry => entry.id !== id);
          store.setLegacyCollection('context', remaining);
          setLocalContextDrafts(remaining);
          discardRejected(id);
        },
        savePersonalContext: (entry, previous) => {
          const write = queuedPatch(
            'context',
            previous,
            {
              trigger_phrase:
                entry.trigger !== previous?.trigger ? entry.trigger : undefined,
              snippet:
                entry.snippet !== previous?.snippet ? entry.snippet : undefined,
            },
            {trigger_phrase: entry.trigger, snippet: entry.snippet},
          );
          if (Object.keys(write.patch).length) {
            void enqueue([write]).catch(() => undefined);
          }
        },
        deletePersonalContext: entry => {
          void enqueue([queuedDelete('context', entry)]).catch(() => undefined);
        },
        transcriptions,
        transcriptionsUnavailable:
          transcriptionsUnavailable || Boolean(accountError && !account),
        stats: accountStats(account, localHistory, [
          ...transcriptions,
          ...languageHistory.filter(
            item =>
              !transcriptions.some(entry => entry.id === item.id) &&
              !queue.some(
                entry =>
                  entry.target === 'transcription' &&
                  entry.recordId === item.id,
              ),
          ),
        ]),
        hasMoreTranscriptions,
        loadMoreTranscriptions: () => {
          if (hasMoreTranscriptions && !refreshing.current) {
            historyLimitRef.current += HISTORY_PAGE_SIZE;
            setHistoryLimit(historyLimitRef.current);
            void refresh();
          }
        },
        deleteTranscriptionItem: id => {
          queueTranscriptionDeletion(store, accountId, id, cloud);
          if (authId) publishHistoryChanged(authId, id);
          else setLocal(store.getTranscriptionHistory());
        },
      }}>
      <HapticsEnabledContext.Provider value={hapticEnabled}>
        {children}
      </HapticsEnabledContext.Provider>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
