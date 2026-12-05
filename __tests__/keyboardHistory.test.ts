import {mutateAccount, type AccountMutation} from '../src/services/database';
import type {UserStorage} from '../src/services/storage';
import {
  localHistoryEntries,
  mergeTranscriptionHistory,
  queueTranscriptionDeletion,
  syncTranscriptionMutation,
} from '../src/services/transcriptionHistory';
import type {TranscriptionHistoryItem} from '../src/types';

jest.mock('../src/services/database', () => ({
  mutateAccount: jest.fn(),
  newAccountId: () => 'delete-operation',
}));

const accountId = 'account';
const item: TranscriptionHistoryItem = {
  id: 'result',
  text: 'Keyboard result',
  timestamp: 1,
  wordCount: 2,
  language: 'English',
  formatted: true,
  insertionStatus: 'inserted',
  retryCount: 0,
  status: 'success',
  platform: 'android',
  source: 'keyboard_toolbar',
};

test('shows a synced keyboard result only once while retaining its source', () => {
  const cloud = [{...item, source: undefined, text: 'Synced result'}];
  const local = localHistoryEntries([item], [], cloud, true);
  expect(mergeTranscriptionHistory(cloud, local, [], [item])).toEqual([
    expect.objectContaining({text: 'Synced result', source: 'keyboard_toolbar'}),
  ]);
});

test('a keyboard deletion waits for a cloud create already started by Home', async () => {
  const create: AccountMutation = {
    id: 'create-operation',
    target: 'transcription',
    action: 'create',
    recordId: item.id,
    accountId,
    patch: {platform: 'android'},
    expected: {},
  };
  let queued = [create];
  let cloud = [item];
  let finishCreate!: () => void;
  const mutate = jest.mocked(mutateAccount);
  mutate.mockImplementationOnce(() => new Promise(resolve => {
    finishCreate = () => resolve({conflicts: [], record: {id: item.id}});
  })).mockResolvedValueOnce({conflicts: [], record: null});
  const store = {
    getAccountMutations: () => queued,
    setAccountMutations: (writes: AccountMutation[]) => { queued = writes; },
    getCloudHistory: () => cloud,
    setCloudHistory: (items: TranscriptionHistoryItem[]) => { cloud = items; },
    getPrivacyMode: () => false,
    removeTranscription: jest.fn(),
  } as unknown as UserStorage;
  const current = () => true;
  const home = syncTranscriptionMutation(store, accountId, create, current);
  await Promise.resolve();
  queueTranscriptionDeletion(store, accountId, item.id, []);
  expect(queued.map(write => write.action)).toEqual(['delete']);
  const keyboard = syncTranscriptionMutation(store, accountId, queued[0], current);
  await Promise.resolve();
  expect(mutate).toHaveBeenCalledTimes(1);
  finishCreate();
  await Promise.all([home, keyboard]);
  expect(mutate).toHaveBeenLastCalledWith(accountId, expect.objectContaining({
    action: 'delete',
    expected: {__row: 0},
    recordId: item.id,
  }));
  expect(queued).toEqual([]);
  expect(cloud).toEqual([]);
});
