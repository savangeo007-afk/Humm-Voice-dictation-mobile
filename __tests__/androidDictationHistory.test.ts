import {DeviceEventEmitter, NativeModules, Platform} from 'react-native';
import {supabase} from '../src/services/supabase';
import {openAccountStorage} from '../src/services/storage';

jest.mock('../src/services/storage', () => ({openAccountStorage: jest.fn()}));
jest.mock('../src/services/supabase', () => ({
  dictationBackend: {url: 'https://test.invalid', key: 'publishable'},
  supabase: {auth: {getSession: jest.fn(), onAuthStateChange: jest.fn()}},
}));

const account = 'test-account';
const session = {user: {id: account}, access_token: 'session', expires_at: 123};
const acknowledge = jest.fn();
const writeHistory = jest.fn();
const writeCloudQueue = jest.fn();

beforeAll(() => {
  Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
  NativeModules.HummBridge = {
    androidDictationEnabled: true,
    configureDictation: jest.fn(),
    acknowledgeDictationResult: acknowledge,
  };
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({data: {session}});
  (supabase.auth.onAuthStateChange as jest.Mock).mockImplementation(
    callback => {
      callback('INITIAL_SESSION', session);
    },
  );
  prepareStore(false);
  require('../src/services/androidDictation').startAndroidDictation();
});

function prepareStore(privateHistory: boolean) {
  let entries: {id: string}[] = [];
  const store = {
    getTranscriptionHistory: () => entries,
    setTranscriptionHistory: (next: typeof entries) => {
      entries = next;
      writeHistory(next);
    },
    getKnownCloudIds: () => [],
    getAccount: () => ({profile: {id: account}}),
    getAccountMutations: () => [],
    setAccountMutations: writeCloudQueue,
    getPrivacyMode: () => privateHistory,
    getCustomDictionary: () => [],
    getPersonalContexts: () => [],
    getHapticEnabled: () => true,
  };
  (openAccountStorage as jest.Mock).mockReturnValue(store);
  return store;
}

function deliver(
  usageId: string,
  accountId = account,
  text = 'Final text',
  privacyMode = false,
) {
  DeviceEventEmitter.emit('HummDictationResult', {
    usageId,
    accountId,
    result: JSON.stringify({
      finalText: text,
      providerUsed: 'soniox',
      wordCount: text ? 2 : 0,
    }),
    settings: JSON.stringify({action: 'translate', privacyMode}),
  });
}

beforeEach(() => jest.clearAllMocks());

test('persists a recovered result once and acknowledges its replay', () => {
  const store = prepareStore(false);
  deliver('same-usage');
  deliver('same-usage');
  expect(store.getTranscriptionHistory()).toEqual([
    expect.objectContaining({
      id: 'same-usage',
      text: 'Final text',
      feature: 'translation',
    }),
  ]);
  expect(writeHistory).toHaveBeenCalledTimes(1);
  expect(writeCloudQueue).toHaveBeenCalledTimes(1);
  expect(acknowledge).toHaveBeenCalledTimes(2);
});

test('keeps results local when Privacy Mode is enabled and rejects another account’s result', () => {
  const store = prepareStore(true);
  deliver('foreign', 'other-account');
  deliver('silence', account, '');
  expect(store.getTranscriptionHistory()).toEqual([
    expect.objectContaining({
      id: 'silence',
      wordCount: 0,
      errorCode: 'no_speech',
    }),
  ]);
  expect(writeCloudQueue).not.toHaveBeenCalled();
  expect(acknowledge).toHaveBeenCalledTimes(1);
  expect(acknowledge).toHaveBeenCalledWith(account, 'silence');
});

test('keeps a private recording local after Privacy Mode is switched off', () => {
  const store = prepareStore(false);
  deliver('private-recording', account, 'Private text', true);
  expect(store.getTranscriptionHistory()).toEqual([
    expect.objectContaining({id: 'private-recording', text: 'Private text'}),
  ]);
  expect(writeCloudQueue).not.toHaveBeenCalled();
  expect(acknowledge).toHaveBeenCalledWith(account, 'private-recording');
});

test('publishes queued translation preferences to the native capture settings', () => {
  const store = prepareStore(false);
  (openAccountStorage as jest.Mock).mockReturnValue({
    ...store,
    getAccount: () => ({
      profile: {id: account},
      preferences: {translation_source_language: 'hi', output_language: 'en'},
    }),
    getAccountMutations: () => [
      {target: 'preferences', patch: {output_language: 'or'}},
    ],
  });
  require('../src/services/androidDictation').refreshDictationSettings();
  const calls = NativeModules.HummBridge.configureDictation.mock.calls;
  const settings = JSON.parse(calls[calls.length - 1][5]);
  expect(settings).toMatchObject({
    translationSource: 'hi',
    translationTarget: 'od',
  });
});
