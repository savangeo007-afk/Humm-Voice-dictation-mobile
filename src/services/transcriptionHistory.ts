import {DeviceEventEmitter, NativeModules} from 'react-native';
import {mutateAccount, newAccountId, type AccountMutation} from './database';
import type {UserStorage} from './storage';
import type {TranscriptionHistoryItem} from '../types';

export const dictationHistoryChanged = 'HummDictationHistoryChanged';

export function publishHistoryChanged(authId: string, deletedId?: string) {
  DeviceEventEmitter.emit(dictationHistoryChanged, authId, deletedId);
  NativeModules.HummBridge?.keyboardHistoryChanged?.(authId);
}

export function localHistoryEntries(
  local: TranscriptionHistoryItem[],
  knownCloudIds: string[],
  cloud: TranscriptionHistoryItem[],
  signedIn: boolean,
) {
  const known = new Set([...knownCloudIds, ...cloud.map(item => item.id)]);
  return local
    .filter(item => !known.has(item.id))
    .map(item => ({...item, recovered: signedIn && !item.platform}));
}

export function mergeTranscriptionHistory(
  cloud: TranscriptionHistoryItem[],
  local: TranscriptionHistoryItem[],
  queued: AccountMutation[],
  sourceItems: TranscriptionHistoryItem[],
) {
  const deleted = new Set(
    queued
      .filter(write => write.target === 'transcription' && write.action === 'delete')
      .map(write => write.recordId),
  );
  const sources = new Map(sourceItems.map(item => [item.id, item.source]));
  return [...local, ...cloud]
    .filter(item => !deleted.has(item.id))
    .map(item => ({...item, source: item.source ?? sources.get(item.id)}))
    .sort((first, second) => second.timestamp - first.timestamp);
}

export function resolveCloudHistory(
  fetched: TranscriptionHistoryItem[],
  cached: TranscriptionHistoryItem[],
) {
  const unavailable = fetched.length === 0 && cached.length > 0;
  return {entries: unavailable ? cached : fetched, unavailable};
}

export function queueTranscriptionDeletion(
  store: UserStorage,
  accountId: string | undefined,
  id: string,
  cloud: TranscriptionHistoryItem[],
) {
  const pending = store.getAccountMutations();
  const writes = pending.filter(
    write => write.target === 'transcription' && write.recordId === id,
  );
  const create = writes.find(write => write.action === 'create');
  const item = cloud.find(value => value.id === id);
  if ((item || create) && !writes.some(write => write.action === 'delete')) {
    // A queued create may already have reached the server even without a receipt.
    store.setAccountMutations([
      ...pending.filter(write => write !== create),
      {
        id: newAccountId(),
        target: 'transcription',
        accountId: accountId ?? create?.accountId,
        recordId: id,
        action: 'delete',
        patch: {},
        expected: {__row: item?.revisions?.__row ?? 0},
      },
    ]);
  }
  store.removeTranscription(id);
}

type HistorySyncResult = 'saved' | 'conflict' | 'rejected' | 'retry' | 'skipped';

// Home and the keyboard run in the same JS runtime. Serialize account history
// writes so an in-flight create settles before a delete of that result.
const historyWrites = new Map<string, Promise<HistorySyncResult>>();
const operations = new Map<string, Promise<HistorySyncResult>>();

export function syncTranscriptionMutation(
  store: UserStorage,
  accountId: string,
  write: AccountMutation,
  isCurrent: () => boolean,
): Promise<HistorySyncResult> {
  const key = accountId + ':' + write.id;
  const running = operations.get(key);
  if (running) return running;
  const sync = async (): Promise<HistorySyncResult> => {
    if (!isCurrent() || !store.getAccountMutations().some(item => item.id === write.id)) {
      return 'skipped';
    }
    let result: HistorySyncResult = 'saved';
    const privateCreate = write.action === 'create' &&
      write.patch.platform === 'android' && store.getPrivacyMode();
    try {
      if (write.accountId && write.accountId !== accountId) {
        result = 'rejected';
      } else if (!privateCreate) {
        const response = await mutateAccount(accountId, write);
        result = response.conflicts.length ? 'conflict' : 'saved';
      }
    } catch (error) {
      const code = (error as {code?: string} | null)?.code ?? '';
      if (!/^(22|23)/.test(code)) return 'retry';
      result = 'rejected';
    }
    const pending = store.getAccountMutations();
    if (!pending.some(item => item.id === write.id)) return 'skipped';
    if (result === 'saved' && write.action === 'delete') {
      store.setCloudHistory(store.getCloudHistory().filter(item => item.id !== write.recordId));
    } else if (result === 'conflict' || result === 'rejected') {
      store.setRejectedMutations([...store.getRejectedMutations(), write]);
    }
    store.setAccountMutations(pending.filter(item => item.id !== write.id));
    return result;
  };
  const previous = historyWrites.get(accountId);
  const task = (previous ? previous.then(sync, sync) : Promise.resolve().then(sync))
    .finally(() => {
      operations.delete(key);
      if (historyWrites.get(accountId) === task) historyWrites.delete(accountId);
    });
  operations.set(key, task);
  historyWrites.set(accountId, task);
  return task;
}
