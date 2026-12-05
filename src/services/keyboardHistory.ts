import {DeviceEventEmitter, NativeModules} from 'react-native';
import type {Session} from '@supabase/supabase-js';
import {fetchAccount, fetchTranscriptions, HISTORY_PAGE_SIZE} from './database';
import {developmentAccountNamespace} from './supabase';
import {openAccountStorage, type UserStorage} from './storage';
import {
  dictationHistoryChanged,
  localHistoryEntries,
  mergeTranscriptionHistory,
  publishHistoryChanged,
  queueTranscriptionDeletion,
  resolveCloudHistory,
  syncTranscriptionMutation,
} from './transcriptionHistory';
import type {TranscriptionHistoryItem} from '../types';

type Request = {
  requestId: number;
  accountId: string;
  limit: number;
  deleteId?: string;
};

const activeSync = new Map<string, Promise<void>>();
const scheduledRetries = new Map<string, ReturnType<typeof setTimeout>>();

export function flushKeyboardHistory(
  store: UserStorage,
  authId: string,
  isCurrent: () => boolean,
) {
  const accountId = store.getAccount()?.profile.id;
  if (!accountId || !isCurrent()) return Promise.resolve();
  const running = activeSync.get(authId);
  if (running) return running;
  const retry = scheduledRetries.get(authId);
  if (retry !== undefined) {
    clearTimeout(retry);
    scheduledRetries.delete(authId);
  }
  const task = (async () => {
    let changed = false;
    try {
      while (isCurrent()) {
        const write = store.getAccountMutations().find(item => item.target === 'transcription');
        if (!write) break;
        const result = await syncTranscriptionMutation(store, accountId, write, isCurrent);
        if (result === 'retry') {
          scheduledRetries.set(authId, setTimeout(() => {
            scheduledRetries.delete(authId);
            void flushKeyboardHistory(store, authId, isCurrent);
          }, 15000));
          break;
        }
        changed ||= result !== 'skipped';
      }
    } finally {
      if (changed && isCurrent()) publishHistoryChanged(authId);
    }
  })().catch(() => undefined).finally(() => activeSync.delete(authId));
  activeSync.set(authId, task);
  return task;
}

export function startKeyboardHistory(getSession: () => Session | null) {
  let previous: {accountId: string; entries: TranscriptionHistoryItem[]} | undefined;
  let latestRequest = 0;
  DeviceEventEmitter.addListener(dictationHistoryChanged, (authId: string, deletedId?: string) => {
    if (previous?.accountId === authId && deletedId) {
      previous.entries = previous.entries.filter(item => item.id !== deletedId);
    }
  });
  DeviceEventEmitter.addListener('HummKeyboardHistoryRequest', (request: Request) => {
    const session = getSession();
    if (!session || session.user.id !== request.accountId) return;
    const {accountId, deleteId, requestId} = request;
    const isCurrentAccount = () => getSession()?.user.id === accountId;
    const generation = ++latestRequest;
    const store = openAccountStorage(session.user, developmentAccountNamespace);
    const limit = Number.isSafeInteger(request.limit)
      ? Math.max(HISTORY_PAGE_SIZE, request.limit)
      : HISTORY_PAGE_SIZE;
    const publish = (cloud: TranscriptionHistoryItem[], unavailable: boolean, pending = false) => {
      if (!isCurrentAccount() || generation !== latestRequest) return;
      const local = store.getTranscriptionHistory();
      const items = mergeTranscriptionHistory(
        cloud,
        localHistoryEntries(local, store.getKnownCloudIds(), cloud, true),
        store.getAccountMutations(),
        local,
      );
      NativeModules.HummBridge?.publishKeyboardHistory?.(
        requestId,
        accountId,
        JSON.stringify({items: items.slice(0, limit), hasMore: items.length > limit, unavailable, pending}),
      );
    };
    let cached = previous?.accountId === accountId ? previous.entries : store.getCloudHistory();
    if (deleteId) {
      queueTranscriptionDeletion(store, store.getAccount()?.profile.id, deleteId, cached);
      cached = cached.filter(item => item.id !== deleteId);
      publishHistoryChanged(accountId, deleteId);
    }
    publish(cached, false, true);
    void (async () => {
      try {
        let account = store.getAccount();
        if (!account) {
          account = await fetchAccount(accountId);
          if (!isCurrentAccount()) return;
          if (!store.getAccount()) store.setAccount(account);
        }
        await flushKeyboardHistory(store, accountId, isCurrentAccount);
        if (!isCurrentAccount() || generation !== latestRequest) return;
        const fetched = await fetchTranscriptions(account.profile.id, limit + 1);
        if (!isCurrentAccount() || generation !== latestRequest) return;
        const {entries, unavailable} = resolveCloudHistory(fetched, store.getCloudHistory());
        previous = {accountId, entries};
        publish(entries, unavailable);
      } catch {
        publish(cached, true);
      }
    })();
  });
}
