import {Platform} from 'react-native';
import {supabase} from './supabase';
import {LANGUAGE_LABELS, languageCode} from '../constants/languages';
import {ageFromDateOfBirth} from '../utils/profileDetails';
import type {
  Announcement,
  AppStats,
  DictionaryEntry,
  PersonalContext,
  TranscriptionHistoryItem,
  UserProfile,
} from '../types';

export type Revisions = Record<string, number>;
export type AccountTarget =
  | 'profile'
  | 'preferences'
  | 'dictionary'
  | 'context'
  | 'transcription';
export type AccountMutation = {
  id: string;
  target: AccountTarget;
  patch: Record<string, unknown>;
  expected: Revisions;
  recordId?: string;
  accountId?: string;
  action?: 'create' | 'update' | 'delete';
  draft?: Record<string, string>;
};

type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  age: number | null;
  dob: string | null;
  job_title: string | null;
  company: string | null;
  country: string | null;
  avatar_path: string | null;
  android_referral_source: UserProfile['referralSource'];
  android_referral_other: string | null;
  android_onboarding_completed_at: string | null;
  account_revisions: Revisions;
  lifetime_words: number | null;
  lifetime_seconds: number | null;
  lifetime_apps: string[] | null;
  lifetime_languages: string[] | null;
};

type PreferenceRow = {
  primary_language: string;
  secondary_languages: string[] | null;
  spoken_language_auto_detect: boolean;
  spoken_languages_configured: boolean | null;
  android_sound_enabled: boolean;
  android_haptic_enabled: boolean;
  translation_source_language?: string | null;
  output_language?: string | null;
  tone?: string | null;
  custom_tone?: string | null;
  tone_configuration?: unknown;
  account_revisions: Revisions;
};

export type Account = {
  profile: ProfileRow;
  preferences: PreferenceRow | null;
  premium?: boolean;
};

function languageLabel(value: string): string {
  return LANGUAGE_LABELS[value.toLowerCase()] ?? value;
}

export const profileColumns = {
  name: 'full_name',
  age: 'age',
  dateOfBirth: 'dob',
  jobTitle: 'job_title',
  company: 'company',
  country: 'country',
  avatarPath: 'avatar_path',
  referralSource: 'android_referral_source',
  referralOther: 'android_referral_other',
  onboardingCompletedAt: 'android_onboarding_completed_at',
} as const;

export const languageFields = [
  'primary_language',
  'secondary_languages',
  'spoken_language_auto_detect',
];

export function accountProfile(account: Account): UserProfile {
  const {profile, preferences} = account;
  const accountAge = profile.dob ? ageFromDateOfBirth(profile.dob) : null;
  const languageValues =
    preferences && preferences.spoken_languages_configured !== false
      ? [
          preferences.primary_language,
          ...(preferences.secondary_languages ?? []),
        ]
          .filter(Boolean)
          .map(languageLabel)
      : [];
  if (preferences?.spoken_language_auto_detect) {
    languageValues.unshift('Auto-Detect');
  }
  return {
    id: profile.id,
    email: profile.email,
    name: profile.full_name ?? '',
    age:
      accountAge != null
        ? String(accountAge)
        : profile.age == null
        ? ''
        : String(profile.age),
    dateOfBirth: profile.dob,
    jobTitle: profile.job_title,
    company: profile.company,
    country: profile.country,
    avatarPath: profile.avatar_path,
    referralSource: profile.android_referral_source,
    referralOther: profile.android_referral_other,
    onboardingCompletedAt: profile.android_onboarding_completed_at,
    languages: [...new Set(languageValues)],
    plan: account.premium ? 'premium' : 'free',
  };
}

export function overlayAccount(
  account: Account,
  writes: AccountMutation[],
): Account {
  let profile = account.profile;
  let preferences = account.preferences;
  for (const write of writes) {
    if (write.target === 'profile') {
      profile = {...profile, ...write.patch};
    } else if (write.target === 'preferences') {
      preferences = {
        primary_language: '',
        secondary_languages: [],
        spoken_language_auto_detect: false,
        spoken_languages_configured: false,
        android_sound_enabled: true,
        android_haptic_enabled: true,
        account_revisions: {},
        ...preferences,
        ...write.patch,
      };
      if (languageFields.some(key => key in write.patch)) {
        preferences.spoken_languages_configured = true;
      }
    }
  }
  return {...account, profile, preferences};
}

export function overlayEntries<T extends {id: string}>(
  entries: T[],
  queue: AccountMutation[],
  target: 'dictionary' | 'context',
  read: (item: AccountMutation, entry?: T) => T,
): T[] {
  const result = new Map(entries.map(entry => [entry.id, entry]));
  for (const item of queue) {
    if (item.target === target && item.recordId) {
      if (item.action === 'delete') {
        result.delete(item.recordId);
      } else if (item.action === 'create' || result.has(item.recordId)) {
        result.set(item.recordId, read(item, result.get(item.recordId)));
      }
    }
  }
  return [...result.values()];
}

export const overlayDictionary = (
  item: AccountMutation,
  entry?: DictionaryEntry,
): DictionaryEntry => ({
  id: item.recordId!,
  wrong:
    (item.patch.trigger_phrase as string | undefined) ??
    entry?.wrong ??
    item.draft?.trigger_phrase ??
    '',
  correct:
    (item.patch.replacement as string | undefined) ??
    entry?.correct ??
    item.draft?.replacement ??
    '',
  revisions: entry?.revisions,
});

export const overlayContext = (
  item: AccountMutation,
  entry?: PersonalContext,
): PersonalContext => ({
  id: item.recordId!,
  trigger:
    (item.patch.trigger_phrase as string | undefined) ??
    entry?.trigger ??
    item.draft?.trigger_phrase ??
    '',
  snippet:
    (item.patch.snippet as string | undefined) ??
    entry?.snippet ??
    item.draft?.snippet ??
    '',
  revisions: entry?.revisions,
});

export function rejectedProfileDraft(
  account: Account,
  writes: AccountMutation[],
): Partial<UserProfile> {
  const values = accountProfile(overlayAccount(account, writes));
  const rejected: Partial<UserProfile> = {};
  for (const [key, column] of Object.entries(profileColumns)) {
    if (
      writes.some(write => write.target === 'profile' && column in write.patch)
    ) {
      Object.assign(rejected, {[key]: values[key as keyof UserProfile]});
    }
  }
  if (
    writes.some(
      write =>
        write.target === 'preferences' &&
        languageFields.some(key => key in write.patch),
    )
  ) {
    rejected.languages = values.languages;
  }
  return rejected;
}

export function profileRevisions(account: Account): Revisions {
  const result: Revisions = {};
  for (const [key, column] of Object.entries(profileColumns)) {
    result[key] = account.profile.account_revisions[column] ?? 0;
  }
  for (const column of languageFields) {
    result[column] = account.preferences?.account_revisions[column] ?? 0;
  }
  return result;
}

export function newAccountId(): string {
  const bytes = new Uint8Array(16);
  const {crypto} = globalThis as typeof globalThis & {
    crypto?: {getRandomValues?: (values: Uint8Array) => Uint8Array};
  };
  if (crypto?.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value =>
    value.toString(16).padStart(2, '0'),
  ).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

export function buildProfileMutations(
  patch: Partial<UserProfile>,
  revisions: Revisions,
): AccountMutation[] {
  const values: Record<string, unknown> = {};
  const expected: Revisions = {};
  for (const [name, column] of Object.entries(profileColumns)) {
    const key = name as keyof typeof profileColumns;
    if (patch[key] !== undefined) {
      values[column] =
        key === 'age' ? (patch.age ? Number(patch.age) : null) : patch[key];
      expected[column] = revisions[key] ?? 0;
    }
  }
  if (patch.dateOfBirth !== undefined) {
    expected.age = revisions.age ?? 0;
  }
  const writes: AccountMutation[] = [];
  if (Object.keys(values).length) {
    writes.push({
      id: newAccountId(),
      target: 'profile',
      patch: values,
      expected,
    });
  }
  if (patch.languages !== undefined) {
    const languages = [...new Set(patch.languages.map(languageCode))];
    const named = languages.filter(language => language !== 'auto');
    writes.push({
      id: newAccountId(),
      target: 'preferences',
      patch: {
        primary_language: named[0] ?? 'auto',
        secondary_languages: named.slice(1),
        spoken_language_auto_detect: languages.includes('auto'),
      },
      expected: Object.fromEntries(
        languageFields.map(key => [key, revisions[key] ?? 0]),
      ),
    });
  }
  return writes;
}

async function readEntitlement(authId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const {data, error} = await supabase
    .from('subscription_agreements')
    .select('status,paid_through_at')
    .eq('user_id', authId)
    .eq('mode', 'live')
    .lte('period_start', now)
    .or('and(provider.eq.paypal,status.not.in.(revoked,refunded,reversed)),and(provider.eq.google_play,status.in.(active,cancelled))')
    .gt('paid_through_at', now)
    .limit(1);
  if (error) {
    throw error;
  }
  return Boolean(data?.length);
}

export async function fetchAccount(
  authId: string,
  accountId?: string,
): Promise<Account> {
  const entitlement = readEntitlement(authId).catch(() => undefined);
  if (!accountId) {
    const {data, error} = await supabase.rpc('account_bootstrap', {
      p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    if (error) {
      throw error;
    }
    if (!data?.profile || data.profile.supabase_auth_uid !== authId) {
      throw new Error('ACCOUNT_CHANGED');
    }
    return {...data, premium: await entitlement};
  }
  const [profile, preferences] = await Promise.all([
    supabase
      .from('users')
      .select('*')
      .eq('id', accountId)
      .eq('supabase_auth_uid', authId)
      .maybeSingle(),
    supabase
      .from('user_preferences')
      .select('*')
      .eq('user_id', accountId)
      .maybeSingle(),
  ]);
  if (profile.error || preferences.error) {
    throw profile.error ?? preferences.error;
  }
  if (!profile.data) {
    return fetchAccount(authId);
  }
  return {
    profile: profile.data,
    preferences: preferences.data,
    premium: await entitlement,
  };
}

export async function mutateAccount(
  accountId: string,
  mutation: AccountMutation,
) {
  const {data, error} = await supabase.rpc('account_mutate', {
    p_account_id: accountId,
    p_operation_id: mutation.id,
    p_target: mutation.target,
    p_patch: mutation.patch,
    p_expected: mutation.expected,
    p_record_id: mutation.recordId,
    p_action: mutation.action,
  });
  if (error) {
    throw error;
  }
  return data as {record: Record<string, unknown> | null; conflicts: string[]};
}

export function subscribeToAccount(
  accountId: string,
  onChange: (target?: AccountTarget) => void,
) {
  const channel = supabase
    .channel('account:' + accountId, {config: {private: true}})
    .on('broadcast', {event: 'changed'}, ({payload}) =>
      onChange(payload?.target),
    )
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        onChange();
      }
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}

export type ProfilePhoto = {
  base64: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
};

export async function uploadProfilePhoto(authId: string, photo: ProfilePhoto) {
  const fileType = photo.contentType.split('/')[1];
  const path = authId + '/' + newAccountId() + '.' + fileType;
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const base64 = photo.base64.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor((base64.length * 6) / 8));
  let bits = 0;
  let buffer = 0;
  let offset = 0;
  for (const character of base64) {
    const value = alphabet.indexOf(character);
    if (value < 0) {
      throw new Error('Invalid profile photo');
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = (buffer >>> bits) & 255;
    }
  }
  const {error} = await supabase.storage
    .from('account-avatars')
    .upload(path, bytes.buffer, {
      contentType: photo.contentType,
    });
  if (error) {
    throw error;
  }
  return path;
}

export async function getProfilePhoto(path: string) {
  const {data, error} = await supabase.storage
    .from('account-avatars')
    .createSignedUrl(path, 3600);
  if (error) {
    throw error;
  }
  return data.signedUrl;
}

const pairPageSize = 500;

async function fetchPairs(
  table: 'custom_dictionary' | 'personal_contexts',
  valueColumn: 'replacement' | 'snippet',
  accountId: string,
): Promise<Record<string, unknown>[]> {
  const rows = new Map<string, Record<string, unknown>>();
  for (let offset = 0; ; offset += pairPageSize) {
    const {data, error} = await supabase
      .from(table)
      .select(`id,trigger_phrase,${valueColumn},account_revisions`)
      .eq('user_id', accountId)
      .order('created_at')
      .order('id')
      .range(offset, offset + pairPageSize - 1);
    if (error) {
      throw error;
    }
    for (const row of data) {
      rows.set(row.id, row);
    }
    if (data.length < pairPageSize) {
      return [...rows.values()];
    }
  }
}

function pairText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function readDictionary(row: Record<string, unknown>): DictionaryEntry {
  return {
    id: row.id as string,
    wrong: pairText(row.trigger_phrase),
    correct: pairText(row.replacement),
    revisions: (row.account_revisions as Revisions | undefined) ?? {},
  };
}

export function readContext(row: Record<string, unknown>): PersonalContext {
  return {
    id: row.id as string,
    trigger: pairText(row.trigger_phrase),
    snippet: pairText(row.snippet),
    revisions: (row.account_revisions as Revisions | undefined) ?? {},
  };
}

export async function fetchCustomDictionary(
  accountId: string,
): Promise<DictionaryEntry[]> {
  return (await fetchPairs('custom_dictionary', 'replacement', accountId)).map(
    readDictionary,
  );
}

export async function fetchPersonalContexts(
  accountId: string,
): Promise<PersonalContext[]> {
  return (await fetchPairs('personal_contexts', 'snippet', accountId)).map(
    readContext,
  );
}

export const HISTORY_PAGE_SIZE = 50;

export async function fetchTranscriptions(
  accountId: string,
  limit: number,
  startOffset = 0,
): Promise<TranscriptionHistoryItem[]> {
  const maximumPageSize = 250;
  const pages = await Promise.all(
    Array.from(
      {length: Math.ceil(limit / maximumPageSize)},
      async (_, page) => {
        const offset = startOffset + page * maximumPageSize;
        const {data, error} = await supabase
          .from('transcriptions')
          .select(
            'id,polished_text,raw_text,feature,created_at,word_count,audio_duration_seconds,language_input,platform,provider_used,app_pasted_into,insertion_status,retry_count,error_code,account_revisions',
          )
          .eq('user_id', accountId)
          .order('created_at', {ascending: false})
          .order('id', {ascending: false})
          .range(offset, Math.min(offset + maximumPageSize, startOffset + limit) - 1);
        if (error) {
          throw error;
        }
        return data;
      },
    ),
  );
  const data = [...new Map(pages.flat().map(row => [row.id, row])).values()];
  return data.map(row => ({
    id: row.id,
    text: pairText(row.polished_text),
    rawText: row.raw_text ?? undefined,
    feature: row.feature === 'translation' ? 'translation' : 'transcription',
    timestamp: Date.parse(row.created_at),
    wordCount: row.word_count ?? 0,
    duration: row.audio_duration_seconds ?? undefined,
    language: languageLabel(row.language_input ?? 'auto'),
    status: row.error_code ? 'failed' : 'success',
    appName: row.app_pasted_into ?? undefined,
    platform: row.platform,
    source: row.platform === 'windows' ? 'windows_hotkey' : undefined,
    engineUsed: row.provider_used ?? undefined,
    formatted: Boolean(row.raw_text && row.raw_text !== row.polished_text),
    insertionStatus: row.insertion_status ?? 'clipboard_only',
    retryCount: row.retry_count ?? 0,
    errorCode: row.error_code ?? undefined,
    revisions: row.account_revisions,
  }));
}

export function accountStats(
  account: Account | null,
  local: TranscriptionHistoryItem[],
  history: TranscriptionHistoryItem[] = local,
): AppStats {
  const successful = local.filter(item => item.status === 'success');
  const profile = account?.profile;
  const totalWords =
    Number(profile?.lifetime_words ?? 0) +
    successful.reduce((total, item) => total + item.wordCount, 0);
  const totalSeconds =
    Number(profile?.lifetime_seconds ?? 0) +
    successful.reduce((total, item) => total + (item.duration ?? 0), 0);
  return {
    totalWords,
    appsUsed: new Set([
      ...(profile?.lifetime_apps ?? []),
      ...successful.flatMap(item => (item.appName ? [item.appName] : [])),
    ]).size,
    wpm: totalSeconds ? Math.round((totalWords * 60) / totalSeconds) : 0,
    languagesSpoken: history
      .filter(item => item.status === 'success')
      .sort((first, second) => second.timestamp - first.timestamp)
      .map(item => item.language),
  };
}

export async function fetchAnnouncement(
  userId: string,
  accountCreatedAt: string,
  signal: AbortSignal,
): Promise<Announcement | null> {
  const {data, error} = await supabase
    .from('whats_new_announcements')
    .select('id,title,body')
    .eq('is_active', true)
    .gt('published_at', accountCreatedAt)
    .abortSignal(signal)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const dismissal = await supabase
    .from('whats_new_dismissals')
    .select('announcement_id')
    .eq('user_id', userId)
    .eq('announcement_id', data.id)
    .abortSignal(signal)
    .maybeSingle();
  return dismissal.error || dismissal.data ? null : data;
}

export async function dismissAnnouncement(
  userId: string,
  id: string,
): Promise<void> {
  const {error} = await supabase
    .from('whats_new_dismissals')
    .upsert(
      {user_id: userId, announcement_id: id},
      {onConflict: 'user_id,announcement_id', ignoreDuplicates: true},
    );
  if (error) {
    throw error;
  }
}
