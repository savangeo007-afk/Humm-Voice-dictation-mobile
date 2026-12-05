import {
  AuthRetryableFetchError,
  AuthSessionMissingError,
  type Session,
} from '@supabase/supabase-js';
import {DeviceEventEmitter, NativeModules, Platform} from 'react-native';
import {supabase} from '../src/services/supabase';

jest.mock('../src/services/keyboardHistory', () => ({
  startKeyboardHistory: jest.fn(),
  flushKeyboardHistory: jest.fn(),
}));
jest.mock('../src/services/storage', () => ({
  openAccountStorage: () => ({
    getAccount: () => null,
    getAccountMutations: () => [],
    getCustomDictionary: () => [],
    getPersonalContexts: () => [],
    getPrivacyMode: () => true,
    getHapticEnabled: () => true,
  }),
}));
jest.mock('../src/services/supabase', () => ({
  dictationBackend: {url: 'https://test.invalid', key: 'publishable'},
  supabase: {auth: {getSession: jest.fn(), onAuthStateChange: jest.fn()}},
}));

const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

test('keeps offline session restoration distinct from signing out', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const publish = jest.fn();
  const configure = jest.fn();
  NativeModules.HummBridge = {
    androidDictationEnabled: true,
    configureDictation: configure,
    publishKeyboardAuth: publish,
  };
  const getSession = jest.mocked(supabase.auth.getSession);
  getSession.mockResolvedValueOnce({
    data: {session: null},
    error: new AuthRetryableFetchError('Network unavailable', 0),
  });
  jest.mocked(supabase.auth.onAuthStateChange).mockImplementation(callback => {
    void callback('INITIAL_SESSION', null);
    return {data: {subscription: {id: 'test', callback, unsubscribe: jest.fn()}}};
  });

  require('../src/services/androidDictation').startAndroidDictation();
  await nextTurn();
  expect(publish.mock.calls.flat()).toEqual(['restoring', 'network_error']);
  expect(configure).not.toHaveBeenCalled();

  const session: Session = {
    access_token: 'access',
    refresh_token: 'refresh',
    token_type: 'bearer',
    expires_in: 3600,
    user: {id: 'account-a', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: ''},
  };
  getSession.mockResolvedValueOnce({data: {session}, error: null});
  DeviceEventEmitter.emit('HummDictationAuthorize');
  await nextTurn();
  expect(publish).toHaveBeenLastCalledWith('ready');
  expect(configure).toHaveBeenLastCalledWith(
    'account-a', 'https://test.invalid', 'publishable', 'access', 0, expect.any(String),
  );
  expect(configure.mock.invocationCallOrder[0]).toBeLessThan(
    publish.mock.invocationCallOrder.at(-1) ?? 0,
  );

  getSession.mockResolvedValueOnce({
    data: {session: null},
    error: new AuthSessionMissingError(),
  });
  DeviceEventEmitter.emit('HummDictationAuthorize');
  await nextTurn();
  expect(publish).toHaveBeenLastCalledWith('signed_out');
  expect(configure.mock.calls.at(-1)?.[0]).toBeNull();
});
