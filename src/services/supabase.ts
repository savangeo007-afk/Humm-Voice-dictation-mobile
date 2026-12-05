import 'react-native-url-polyfill/auto';
import {createClient} from '@supabase/supabase-js';
import {NativeModules, Platform} from 'react-native';
import {storage} from './storage';

const SUPABASE_URL = 'https://xuywudntgfvuxunkdnlo.supabase.co';
// Use Supabase "publishable" API key (safe for client apps).
// Avoid embedding JWT anon keys in the repo.
const SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_gdA5itChK9NT_BVTx7xq2A_kPMTy-XV';

const MMKVStorageAdapter = {
  getItem: (key: string): string | null => {
    return storage.getString(key) ?? null;
  },
  setItem: (key: string, value: string): void => {
    storage.set(key, value);
  },
  removeItem: (key: string): void => {
    storage.remove(key);
  },
};

const developmentBackend =
  Platform.OS === 'android' ? NativeModules.HummBridge : undefined;

export const developmentAccountNamespace: string | undefined =
  developmentBackend?.developmentSupabaseUrl
    ? new URL(developmentBackend.developmentSupabaseUrl).host
    : undefined;

export const dictationBackend = {
  url: developmentBackend?.developmentSupabaseUrl || SUPABASE_URL,
  key:
    developmentBackend?.developmentSupabasePublishableKey ||
    SUPABASE_PUBLISHABLE_KEY,
};

export const supabase = createClient(
  dictationBackend.url,
  dictationBackend.key,
  {
    auth: {
      storage: MMKVStorageAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);
