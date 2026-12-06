import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  ToastAndroid,
} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import type {User} from '@supabase/supabase-js';
import Clipboard from '@react-native-clipboard/clipboard';
import MorphicButton from '../src/components/MorphicButton';
import {AppProvider} from '../src/context/AppContext';
import {HomeContent} from '../src/screens/HomeScreen';
import AuthScreen from '../src/screens/onboarding/AuthScreen';
import {googleSignIn} from '../src/services/auth';
import * as database from '../src/services/database';
import * as storage from '../src/services/storage';
import {supabase} from '../src/services/supabase';
import {Theme} from '../src/theme';
import type {TranscriptionHistoryItem} from '../src/types';

jest.mock('../src/components/HummLogo', () => () => null);
jest.mock('../Assests/google-sign-in-logo.png', () => 1);
jest.mock('../src/services/auth', () => ({googleSignIn: jest.fn()}));
jest.mock('../src/services/supabase', () => ({supabase: {from: jest.fn()}}));
jest.mock('lucide-react-native', () => ({
  ChevronDown: () => null,
  ChevronUp: () => null,
  CircleArrowUp: () => null,
  Copy: () => null,
  Languages: () => null,
  Menu: () => null,
  Mic: () => null,
  MoreVertical: () => null,
  Send: () => null,
  Trash2: () => null,
  X: () => null,
}));

jest.mock('react-native-mmkv', () => {
  const stores = new Map<string, Map<string, string | boolean>>();
  return {
    createMMKV({id}: {id: string}) {
      const values = stores.get(id) ?? new Map<string, string | boolean>();
      stores.set(id, values);
      return {
        getString(key: string) {
          const value = values.get(key);
          return typeof value === 'string' ? value : undefined;
        },
        getBoolean(key: string) {
          const value = values.get(key);
          return typeof value === 'boolean' ? value : undefined;
        },
        contains: (key: string) => values.has(key),
        remove: (key: string) => values.delete(key),
        set: (key: string, value: string | boolean) => values.set(key, value),
      };
    },
  };
});

jest.mock('../src/services/database', () => ({
  ...jest.requireActual<typeof import('../src/services/database')>(
    '../src/services/database',
  ),
  fetchAccount: jest.fn(),
  fetchCustomDictionary: jest.fn(async () => []),
  fetchPersonalContexts: jest.fn(async () => []),
  fetchTranscriptions: jest.fn(),
  mutateAccount: jest.fn(),
  subscribeToAccount: jest.fn().mockReturnValue(() => {}),
}));

const savedTranscript: TranscriptionHistoryItem = {
  id: 'legacy-transcript',
  text: 'Saved before the update',
  timestamp: 1,
  wordCount: 4,
  language: 'en',
  status: 'success',
  source: 'floating_icon',
  engineUsed: 'sarvam',
  formatted: true,
  insertionStatus: 'clipboard_only',
  retryCount: 0,
};

describe('Mobile dictation pause', () => {
  let app: ReactTestRenderer;
  let user: User;
  let deviceStore: storage.UserStorage;
  let accountNumber = 0;

  async function renderHome() {
    await act(async () => {
      app = create(
        <AppProvider user={user} store={deviceStore}>
          <HomeContent />
        </AppProvider>,
      );
    });
  }

  function visibleText() {
    return app.root.findAllByType(Text).map(node => node.props.children);
  }

  function press(label: string, index = 0) {
    const button = app.root
      .findAllByType(Pressable)
      .filter(node => node.props.accessibilityLabel === label)[index];
    expect(button).toBeDefined();
    button?.props.onPress();
  }

  beforeEach(() => {
    jest.clearAllMocks();
    storage.setTranscriptionHistory([]);
    user = {
      id: `auth-${++accountNumber}`,
      email: 'humm@example.test',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-11-20T00:00:00Z',
    };
    deviceStore = storage.openAccountStorage(user);
    jest.mocked(database.fetchAccount).mockResolvedValue({
      profile: {
        id: 'shared-account',
        email: user.email ?? '',
        full_name: 'Humm User',
        age: null,
        dob: null,
        job_title: null,
        company: null,
        country: null,
        avatar_path: null,
        android_referral_source: null,
        android_referral_other: null,
        android_onboarding_completed_at: null,
        account_revisions: {},
        lifetime_words: null,
        lifetime_seconds: null,
        lifetime_apps: null,
        lifetime_languages: null,
      },
      preferences: null,
    });
    jest
      .mocked(database.mutateAccount)
      .mockResolvedValue({record: null, conflicts: []});
    jest.mocked(database.fetchTranscriptions).mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => app.unmount());
    jest.restoreAllMocks();
  });

  it('shows the paused Home state on a fresh install', async () => {
    await renderHome();

    expect(visibleText()).toContain('Dictation is temporarily paused');
    expect(visibleText()).toContain('No saved transcriptions');
    expect(app.root.findAllByType(Pressable)).toHaveLength(0);
  });

  it('scans older language history in non-overlapping pages', async () => {
    const history = Array.from({length: 120}, (_, index) => ({
      ...savedTranscript,
      id: `history-${index}`,
      timestamp: 120 - index,
      language: index === 110 ? 'fr' : 'en',
    }));
    jest.mocked(database.fetchTranscriptions).mockImplementation(
      async (_accountId, limit, offset = 0) => history.slice(offset, offset + limit),
    );

    await renderHome();

    expect(database.fetchTranscriptions).toHaveBeenCalledTimes(3);
    expect(database.fetchTranscriptions).toHaveBeenNthCalledWith(1, 'shared-account', 51);
    expect(database.fetchTranscriptions).toHaveBeenNthCalledWith(2, 'shared-account', 50, 51);
    expect(database.fetchTranscriptions).toHaveBeenNthCalledWith(3, 'shared-account', 50, 101);
  });

  it('requests the correct inclusive ranges for an offset history query', async () => {
    const historyQuery = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      range: jest.fn().mockResolvedValue({data: [], error: null}),
    };
    jest.mocked(supabase.from).mockReturnValue(
      historyQuery as unknown as ReturnType<typeof supabase.from>,
    );
    const actualDatabase = jest.requireActual<typeof database>('../src/services/database');
    await actualDatabase.fetchTranscriptions('shared-account', 300, 51);
    expect(historyQuery.range.mock.calls).toEqual([[51, 300], [301, 350]]);
    await renderHome();
  });

  it('starts with Google sign-in and keeps the welcome screen on cancellation', async () => {
    jest.mocked(googleSignIn).mockResolvedValueOnce({status: 'cancelled'});
    jest.mocked(googleSignIn).mockResolvedValueOnce({status: 'signedIn', user});

    await act(async () => {
      app = create(<AuthScreen />);
    });
    const buttons = app.root.findAllByType(MorphicButton);
    expect(buttons.map(button => button.props.label)).toEqual([
      'Sign in to continue',
    ]);
    const googleButton = app.root
      .findAllByType(Pressable)
      .find(
        button =>
          button.props.accessibilityLabel === 'Sign in with Google to continue',
      );
    expect(StyleSheet.flatten(googleButton?.props.style).backgroundColor).toBe(
      Theme.colors.orange,
    );

    const consent = () =>
      app.root
        .findAllByType(Pressable)
        .find(node => node.props.accessibilityRole === 'checkbox')!;
    expect(consent().props.accessibilityState.checked).toBe(true);
    act(() => consent().props.onPress());
    expect(app.root.findByType(MorphicButton).props.disabled).toBe(true);
    expect(StyleSheet.flatten(googleButton?.props.style).backgroundColor).toBe(
      Theme.colors.border,
    );
    await act(async () => app.root.findByType(MorphicButton).props.onPress());
    expect(googleSignIn).not.toHaveBeenCalled();
    act(() => consent().props.onPress());
    expect(app.root.findByType(MorphicButton).props.disabled).toBe(false);

    await act(async () => buttons[0].props.onPress());
    expect(app.root.findByType(MorphicButton).props.disabled).toBe(false);
    await act(async () => buttons[0].props.onPress());
    expect(googleSignIn).toHaveBeenCalledTimes(2);
    expect(database.fetchAccount).not.toHaveBeenCalled();
    expect(database.mutateAccount).not.toHaveBeenCalled();
  });

  it('keeps legacy local history alongside synced history and allows copy and delete', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
    deviceStore.setTranscriptionHistory([savedTranscript]);
    const remote = {
      ...savedTranscript,
      id: 'cloud-transcript',
      text: 'Synced transcript',
      timestamp: 2,
      engineUsed: 'local' as const,
    };
    jest.mocked(database.fetchTranscriptions).mockResolvedValue([remote]);
    jest.mocked(Clipboard.getString).mockResolvedValue(savedTranscript.text);

    await renderHome();

    expect(deviceStore.getCloudHistory()).toEqual([remote]);
    expect(deviceStore.getTranscriptionHistory()).toEqual([savedTranscript]);
    expect(visibleText()).toContain(savedTranscript.text);
    expect(visibleText()).toContain(remote.text);
    expect(visibleText()).toContain('en · Recovered on this device');

    act(() => press('Transcription actions', 1));
    expect(visibleText()).toContain('Copy');
    expect(visibleText()).toContain('Delete');
    expect(visibleText()).not.toContain('Retry');

    await act(async () => press('Copy'));
    expect(Clipboard.setString).toHaveBeenCalledWith(savedTranscript.text);
    expect(toast).toHaveBeenCalledWith(
      'Transcription copied!',
      ToastAndroid.SHORT,
    );
    expect(visibleText()).not.toContain('Transcription copied!');

    act(() => press('Transcription actions', 1));
    act(() => press('Delete'));
    expect(database.mutateAccount).not.toHaveBeenCalled();
    expect(deviceStore.getTranscriptionHistory()).toEqual([]);
    expect(deviceStore.getCloudHistory()).toEqual([remote]);
    expect(visibleText()).not.toContain(savedTranscript.text);
  });

  it('reveals original text per entry and uses the matching Android copy toast', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
    const translation = {
      id: 'cloud-translation',
      feature: 'translation' as const,
      polished_text: 'Translated text',
      raw_text: '  Original spoken words  ',
      created_at: new Date(2).toISOString(),
      language_input: 'en',
      platform: 'windows',
    };
    const historyQuery = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      range: jest.fn().mockResolvedValue({data: [translation], error: null}),
    };
    jest
      .mocked(supabase.from)
      .mockReturnValue(
        historyQuery as unknown as ReturnType<typeof supabase.from>,
      );
    const actualDatabase = jest.requireActual<typeof database>(
      '../src/services/database',
    );
    jest
      .mocked(database.fetchTranscriptions)
      .mockImplementationOnce(actualDatabase.fetchTranscriptions);
    const transcription = {...savedTranscript, rawText: 'Original local words'};
    deviceStore.setTranscriptionHistory([transcription]);

    await renderHome();
    expect(historyQuery.select).toHaveBeenCalledWith(
      expect.stringContaining('raw_text,feature'),
    );
    expect(visibleText()).not.toContain(translation.raw_text);
    expect(visibleText()).not.toContain(transcription.rawText);
    expect(
      app.root
        .findAllByType(Text)
        .find(node => node.props.children === translation.polished_text)?.props
        .numberOfLines,
    ).toBe(3);

    act(() => press('Show full translation'));
    expect(visibleText()).toContain(translation.raw_text);
    expect(visibleText()).not.toContain(transcription.rawText);
    expect(
      app.root
        .findAllByType(Text)
        .find(node => node.props.children === translation.polished_text)?.props
        .numberOfLines,
    ).toBeUndefined();

    async function copy(hint: string, text: string, message: string) {
      jest.mocked(Clipboard.getString).mockResolvedValueOnce(text);
      const button = app.root
        .findAllByType(Pressable)
        .find(node => node.props.accessibilityHint === hint);
      expect(button).toBeDefined();
      await act(async () => button?.props.onPress());
      expect(Clipboard.setString).toHaveBeenLastCalledWith(text);
      expect(toast).toHaveBeenLastCalledWith(message, ToastAndroid.SHORT);
    }

    await copy(
      'Copies the translation',
      translation.polished_text,
      'Translation copied!',
    );
    await copy(
      'Copies the original translation',
      translation.raw_text,
      'Original translation copied!',
    );
    act(() => press('Hide full translation'));
    expect(visibleText()).not.toContain(translation.raw_text);

    act(() => press('Show full transcription'));
    await copy(
      'Copies the original transcription',
      transcription.rawText,
      'Original transcription copied!',
    );
  });

  it('shows up to four distinct language codes in the Home tile', async () => {
    deviceStore.setTranscriptionHistory(
      ['hi', 'ja', 'zh', 'ko', 'English', 'en'].map((language, index) => ({
        ...savedTranscript,
        id: `language-${index}`,
        language,
        timestamp: index + 1,
      })),
    );
    await renderHome();

    expect(visibleText()).toContain('en, ko, zh, ja');
    expect(visibleText()).not.toContain('Ready');
  });
});

it('keeps legacy local data isolated when an account cannot prove ownership', () => {
  const verifiedOwner = {
    id: 'legacy-account-owner',
    email: 'owner@example.test',
    email_confirmed_at: '2026-11-26',
  };
  storage.localUserStorage.setUserProfile({
    name: 'Legacy User',
    age: '32',
    email: verifiedOwner.email,
    plan: 'free',
    languages: ['Auto-Detect'],
  });
  storage.localUserStorage.setPrivacyMode(false);
  storage.setTranscriptionHistory([savedTranscript]);

  const other = storage.openAccountStorage({
    ...verifiedOwner,
    id: 'different-owner',
    email_confirmed_at: undefined,
  });
  const owner = storage.openAccountStorage(verifiedOwner);
  expect(other.getUserProfile()).toBeNull();
  expect(other.getTranscriptionHistory()).toEqual([]);
  expect(other.getPrivacyMode()).toBe(true);
  expect(owner.getTranscriptionHistory()).toEqual([savedTranscript]);
  expect(owner.getPrivacyMode()).toBe(false);

  owner.markKeyboardPreviewSeen();
  expect(
    storage.openAccountStorage(verifiedOwner).hasSeenKeyboardPreview(),
  ).toBe(true);
  expect(other.hasSeenKeyboardPreview()).toBe(false);
  expect(storage.getTranscriptionHistory()).toEqual([savedTranscript]);
});
