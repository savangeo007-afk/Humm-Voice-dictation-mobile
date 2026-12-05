import React from 'react';
import {AppState, Platform, Text} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import type {User} from '@supabase/supabase-js';
import OnboardingFrame from '../src/components/onboarding/OnboardingFrame';
import {AppProvider, useApp} from '../src/context/AppContext';
import {SplashScreen} from '../src/screens/SplashScreen';
import AccountOnboarding from '../src/screens/onboarding/AccountOnboarding';
import AboutYouScreen from '../src/screens/onboarding/AboutYouScreen';
import CalculateValueScreen from '../src/screens/onboarding/calculatevalue';
import FloatingPillPermissionScreen from '../src/screens/onboarding/FloatingPillPermissionScreen';
import GetStartedScreen from '../src/screens/onboarding/GetStartedScreen';
import KeyboardPermissionScreen from '../src/screens/onboarding/KeyboardPermissionScreen';
import LanguageHubScreen from '../src/screens/onboarding/LanguageHubScreen';
import ReferralScreen from '../src/screens/onboarding/ReferralScreen';
import WelcomeScreen from '../src/screens/onboarding/WelcomeScreen';
import WhatsNewScreen from '../src/screens/onboarding/WhatsNewScreen';
import SubscriptionScreen from '../src/screens/settings/SubscriptionScreen';
import * as database from '../src/services/database';
import type {UserStorage} from '../src/services/storage';
import {getPermissionState} from '../src/utils/permissions';

jest.mock('../src/components/MorphicButton', () => () => null);
jest.mock('../src/components/onboarding/OnboardingFrame', () => () => null);
jest.mock('../src/screens/SplashScreen', () => ({SplashScreen: () => null}));
jest.mock('../src/screens/onboarding/GetStartedScreen', () => () => null);
jest.mock('../src/screens/onboarding/AboutYouScreen', () => () => null);
jest.mock(
  '../src/screens/onboarding/FloatingPillPermissionScreen',
  () => () => null,
);
jest.mock(
  '../src/screens/onboarding/KeyboardPermissionScreen',
  () => () => null,
);
jest.mock('../src/screens/onboarding/LanguageHubScreen', () => () => null);
jest.mock('../src/screens/onboarding/ReferralScreen', () => () => null);
jest.mock('../src/screens/onboarding/WelcomeScreen', () => () => null);
jest.mock('../src/screens/onboarding/WhatsNewScreen', () => () => null);
jest.mock('../src/screens/settings/SubscriptionScreen', () => ({
  __esModule: true,
  default: ({onOnboardingComplete}: {onOnboardingComplete: () => void}) =>
    require('react').createElement(
      require('react-native').Text,
      {onPress: onOnboardingComplete},
      'Subscription',
    ),
}));
jest.mock('react-native-gesture-handler', () => ({
  Gesture: {Pan: () => ({runOnJS: () => ({activeOffsetX: () => ({failOffsetY: () => ({onEnd: jest.fn()})})})})},
  GestureDetector: ({children}: {children: React.ReactNode}) => children,
}));
jest.mock('../src/services/auth', () => ({signOut: jest.fn()}));
jest.mock('../src/services/supabase', () => ({supabase: {}}));
jest.mock('../src/services/database', () => ({
  ...jest.requireActual<typeof import('../src/services/database')>(
    '../src/services/database',
  ),
  fetchAccount: jest.fn(),
  fetchCustomDictionary: jest.fn(async () => []),
  fetchPersonalContexts: jest.fn(async () => []),
  fetchTranscriptions: jest.fn(async () => []),
  fetchAnnouncement: jest.fn(),
  dismissAnnouncement: jest.fn(),
  mutateAccount: jest.fn(),
  subscribeToAccount: jest.fn().mockReturnValue(() => {}),
}));
jest.mock('../src/services/storage', () => ({localUserStorage: {}}));
jest.mock('../src/utils/permissions', () => ({getPermissionState: jest.fn()}));

const account: User = {
  id: 'account-a',
  email: 'first@example.test',
  user_metadata: {full_name: 'First User'},
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-20T00:00:00Z',
};
const anotherAccount = {
  ...account,
  id: 'account-b',
  email: 'second@example.test',
};
const details = {
  name: 'First User',
  age: '32',
  jobTitle: 'Engineer',
  company: 'Humm',
  country: 'IN',
};

function backendAccount(user: User, completed = false): database.Account {
  return {
    profile: {
      id: `humm-${user.id}`,
      email: user.email ?? '',
      full_name: user.user_metadata.full_name,
      age: completed ? Number(details.age) : null,
      dob: null,
      job_title: completed ? details.jobTitle : null,
      company: completed ? details.company : null,
      country: completed ? details.country : null,
      avatar_path: null,
      android_referral_source: completed ? 'youtube' : null,
      android_referral_other: null,
      android_onboarding_completed_at: completed
        ? '2026-11-25T00:00:00Z'
        : null,
      account_revisions: {},
      lifetime_words: null,
      lifetime_seconds: null,
      lifetime_apps: null,
      lifetime_languages: null,
    },
    preferences: completed
      ? {
          primary_language: 'auto',
          secondary_languages: [],
          spoken_language_auto_detect: true,
          spoken_languages_configured: true,
          android_sound_enabled: true,
          android_haptic_enabled: true,
          account_revisions: {},
        }
      : null,
    premium: completed,
  };
}

function makeStore() {
  let deferred = false;
  let previewSeen = false;
  let subscriptionPending = false;
  let savedAccount: database.Account | null = null;
  const dismissed = new Set<string>();
  const legacyCollections = new Map<'dictionary' | 'context', unknown[]>();
  let writes: database.AccountMutation[] = [];
  let rejected: database.AccountMutation[] = [];
  return {
    getAccount: () => savedAccount,
    setAccount: jest.fn((next: database.Account) => {
      savedAccount = next;
    }),
    getAccountMutations: () => writes,
    setAccountMutations: (value: typeof writes) => {
      writes = value;
    },
    getPendingOnboardingWrites: () => [],
    getRejectedMutations: () => rejected,
    setRejectedMutations: (value: typeof rejected) => {
      rejected = value;
    },
    getLegacyCollection: <T,>(name: 'dictionary' | 'context') =>
      (legacyCollections.get(name) as T[] | undefined) ?? null,
    setLegacyCollection: <T,>(name: 'dictionary' | 'context', entries: T[]) => {
      legacyCollections.set(name, entries);
    },
    getCustomDictionary: () => [],
    setCustomDictionary: jest.fn(),
    getPersonalContexts: () => [],
    setPersonalContexts: jest.fn(),
    getCloudHistory: () => [],
    setCloudHistory: jest.fn(),
    getKnownCloudIds: () => [],
    getTranscriptionHistory: () => [],
    getPrivacyMode: () => true,
    getSoundEnabled: () => true,
    getHapticEnabled: () => true,
    isFloatingPillDeferred: () => deferred,
    deferFloatingPill: () => {
      deferred = true;
    },
    clearFloatingPillDeferral: () => {
      deferred = false;
    },
    hasSeenKeyboardPreview: () => previewSeen,
    markKeyboardPreviewSeen: () => {
      previewSeen = true;
    },
    hasPendingOnboardingSubscription: () => subscriptionPending,
    setPendingOnboardingSubscription: (value: boolean) => {
      subscriptionPending = value;
    },
    hasDismissedAnnouncement: (id: string) => dismissed.has(id),
    pendingAnnouncementDismissals: () => [],
    markAnnouncementDismissed: (id: string) => dismissed.add(id),
    markAnnouncementSynced: jest.fn(),
  };
}

describe('Account onboarding', () => {
  let renderer: ReactTestRenderer;
  let store: ReturnType<typeof makeStore>;
  let remote: database.Account;
  const renderHome = jest.fn();
  function Home() {
    renderHome();
    return <Text>Home</Text>;
  }
  const screen = (user = account, deviceStore = store) => {
    const accountStore = deviceStore as unknown as UserStorage;
    return (
      <AppProvider key={user.id} user={user} store={accountStore}>
        <AccountOnboarding user={user} store={accountStore}>
          <Home />
        </AccountOnboarding>
      </AppProvider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    remote = backendAccount(account);
    store = makeStore();
    jest
      .mocked(database.fetchAccount)
      .mockImplementation(async authId =>
        authId === account.id ? remote : backendAccount(anotherAccount),
      );
    jest.mocked(database.fetchCustomDictionary).mockResolvedValue([]);
    jest.mocked(database.fetchPersonalContexts).mockResolvedValue([]);
    jest.mocked(database.fetchAnnouncement).mockResolvedValue(null);
    jest.mocked(database.dismissAnnouncement).mockResolvedValue(undefined);
    jest
      .mocked(database.mutateAccount)
      .mockImplementation(async (_, mutation) => {
        remote = database.overlayAccount(remote, [mutation]);
        return {
          record:
            mutation.target === 'profile' ? remote.profile : remote.preferences,
          conflicts: [],
        };
      });
    jest.mocked(getPermissionState).mockResolvedValue({
      overlay: false,
      accessibility: false,
      microphone: false,
      notifications: false,
      battery: false,
    });
  });

  afterEach(() => {
    act(() => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('refreshes pairs on account changes and polling, preserving cached rows on failure', async () => {
    jest.useFakeTimers();
    const previousAppState = AppState.currentState;
    AppState.currentState = 'active';
    let app!: ReturnType<typeof useApp>;
    function Probe() {
      app = useApp();
      return null;
    }
    const dictionary = jest.mocked(database.fetchCustomDictionary);
    const contexts = jest.mocked(database.fetchPersonalContexts);
    const entry = {id: 'pair', wrong: 'hum', correct: 'Humm'};
    const context = {id: 'context', trigger: 'signature', snippet: 'Thanks'};
    try {
      await act(async () => {
        renderer = create(
          <AppProvider user={account} store={store as unknown as UserStorage}>
            <Probe />
          </AppProvider>,
        );
      });
      const [, change] = jest.mocked(database.subscribeToAccount).mock.calls[0];
      dictionary.mockResolvedValueOnce([entry]);
      contexts.mockResolvedValueOnce([context]);
      await act(async () => change('dictionary'));
      expect(app.customDictionary).toEqual([entry]);
      expect(app.personalContexts).toEqual([context]);

      dictionary.mockRejectedValueOnce(new Error('Offline'));
      contexts.mockResolvedValueOnce([{...context, snippet: 'Cheers'}]);
      await act(async () => jest.advanceTimersByTime(120000));
      expect(app.customDictionary).toEqual([entry]);
      expect(app.dictionaryUnavailable).toBe(true);
      expect(app.personalContexts[0].snippet).toBe('Cheers');

      await act(async () => change('context'));
      expect(app.customDictionary).toEqual([]);
      expect(app.dictionaryUnavailable).toBe(false);
      expect(app.personalContexts).toEqual([]);
    } finally {
      AppState.currentState = previousAppState;
      jest.useRealTimers();
    }
  });

  it('uses acknowledged field revisions for successive queued edits and keeps the server merge on conflict', async () => {
    let app!: ReturnType<typeof useApp>;
    function Probe() {
      app = useApp();
      return null;
    }
    const id = 'pair';
    const initial = {id, wrong: 'hum', correct: 'Humm', revisions: {}};
    let cloud = initial;
    jest
      .mocked(database.fetchCustomDictionary)
      .mockImplementation(async () => [cloud]);
    const mutate = jest.mocked(database.mutateAccount);
    let acknowledge!: (
      value: Awaited<ReturnType<typeof database.mutateAccount>>,
    ) => void;
    mutate.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          acknowledge = resolve;
        }),
    );
    mutate.mockImplementationOnce(async (_, operation) => {
      expect(operation.expected.replacement).toBe(1);
      cloud = {
        id,
        wrong: 'hummm',
        correct: 'HUMM',
        revisions: {trigger_phrase: 1, replacement: 2, __row: 3},
      };
      return {
        record: {
          id,
          trigger_phrase: cloud.wrong,
          replacement: cloud.correct,
          account_revisions: cloud.revisions,
        },
        conflicts: ['trigger_phrase'],
      };
    });
    await act(async () => {
      renderer = create(
        <AppProvider user={account} store={store as unknown as UserStorage}>
          <Probe />
        </AppProvider>,
      );
    });
    await act(async () =>
      app.saveDictionaryEntry(
        {wrong: 'hum', correct: 'Humm Voice'},
        app.customDictionary[0],
      ),
    );
    await act(async () =>
      app.saveDictionaryEntry(
        {wrong: 'hmm', correct: 'HUMM'},
        app.customDictionary[0],
      ),
    );
    await act(async () =>
      acknowledge({
        record: {
          id,
          trigger_phrase: 'hum',
          replacement: 'Humm Voice',
          account_revisions: {replacement: 1, __row: 1},
        },
        conflicts: [],
      }),
    );
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(app.customDictionary).toEqual([cloud]);
    expect(app.recoveredDictionary).toEqual([
      expect.objectContaining({serverId: id, wrong: 'hmm', correct: 'HUMM'}),
    ]);
  });

  it('shows the splash until a returning account is ready for Home', async () => {
    store.deferFloatingPill();
    store.markKeyboardPreviewSeen();
    let finishAccount!: (profile: database.Account) => void;
    jest.mocked(database.fetchAccount).mockReturnValueOnce(
      new Promise(resolve => {
        finishAccount = resolve;
      }),
    );

    await act(async () => {
      renderer = create(screen());
    });
    expect(renderer.root.findAllByType(SplashScreen)).toHaveLength(1);
    expect(renderer.root.findAllByType(GetStartedScreen)).toHaveLength(0);
    expect(renderHome).not.toHaveBeenCalled();

    await act(async () => finishAccount(backendAccount(account, true)));
    expect(renderer.root.findAllByType(SplashScreen)).toHaveLength(0);
    expect(renderer.root.findAllByType(GetStartedScreen)).toHaveLength(0);
    expect(renderer.root.findAllByType(CalculateValueScreen)).toHaveLength(0);
    expect(renderHome).toHaveBeenCalledTimes(1);
  });

  it('queues a failed save, advances immediately and resumes after a saved referral', async () => {
    await act(async () => {
      renderer = create(screen());
    });
    const about = renderer.root.findByType(AboutYouScreen);
    expect(about.props.initialValues.name).toBe('First User');
    expect(about.props.totalSteps).toBe(7);
    jest
      .mocked(database.mutateAccount)
      .mockRejectedValueOnce(new Error('offline'));
    await act(async () => about.props.onContinue(details));
    expect(renderer.root.findAllByType(AboutYouScreen)).toHaveLength(0);
    expect(store.getAccountMutations()).toHaveLength(1);
    expect(renderer.root.findByType(LanguageHubScreen).props.error).toMatch(
      /saved on this phone/,
    );
    await act(async () =>
      renderer.root
        .findByType(LanguageHubScreen)
        .props.onContinue(['Auto-Detect']),
    );
    act(() =>
      renderer.root
        .findByType(FloatingPillPermissionScreen)
        .props.onContinue(true),
    );
    act(() =>
      renderer.root.findByType(KeyboardPermissionScreen).props.onContinue(),
    );
    const calculator = renderer.root.findByType(CalculateValueScreen);
    expect(calculator.props.typingHours).toBe(6);
    act(() => calculator.props.onTypingHoursChange(8));
    act(() => calculator.props.onBack());
    act(() =>
      renderer.root.findByType(KeyboardPermissionScreen).props.onContinue(),
    );
    expect(
      renderer.root.findByType(CalculateValueScreen).props.typingHours,
    ).toBe(8);
    act(() =>
      renderer.root.findByType(CalculateValueScreen).props.onContinue(),
    );
    act(() => renderer.root.findByType(ReferralScreen).props.onBack());
    expect(
      renderer.root.findByType(CalculateValueScreen).props.typingHours,
    ).toBe(8);
    act(() =>
      renderer.root.findByType(CalculateValueScreen).props.onContinue(),
    );
    expect(renderHome).not.toHaveBeenCalled();
    await act(async () =>
      renderer.root
        .findByType(ReferralScreen)
        .props.onContinue('other', 'A friend shared Humm'),
    );
    expect(database.mutateAccount).toHaveBeenLastCalledWith(
      remote.profile.id,
      expect.objectContaining({
        target: 'profile',
        patch: {
          android_referral_source: 'other',
          android_referral_other: 'A friend shared Humm',
        },
      }),
    );

    act(() => renderer.unmount());
    await act(async () => {
      renderer = create(screen());
    });
    const resumedCalculator = renderer.root.findByType(CalculateValueScreen);
    expect(resumedCalculator.props.typingHours).toBe(6);
    act(() => resumedCalculator.props.onContinue());
    const final = renderer.root.findByType(WelcomeScreen);
    expect(final.props.totalSteps).toBe(2);
    await act(async () => final.props.onContinue());
    expect(remote.profile.android_onboarding_completed_at).toEqual(
      expect.any(String),
    );
    act(() => renderer.root.findByType(SubscriptionScreen).props.onOnboardingComplete());
    expect(renderer.root.findByType(Text).props.children).toBe('Home');
  });

  it.each(['floating pill', 'keyboard'] as const)(
    'shows the calculator when the %s step is already handled',
    async skipped => {
      remote = backendAccount(account, true);
      remote.profile.android_onboarding_completed_at = null;
      remote.profile.android_referral_source = null;
      if (skipped === 'floating pill') {
        store.deferFloatingPill();
      } else {
        store.markKeyboardPreviewSeen();
      }

      await act(async () => {
        renderer = create(screen());
      });
      if (skipped === 'floating pill') {
        expect(
          renderer.root.findAllByType(FloatingPillPermissionScreen),
        ).toHaveLength(0);
        act(() =>
          renderer.root.findByType(KeyboardPermissionScreen).props.onContinue(),
        );
      } else {
        expect(
          renderer.root.findAllByType(KeyboardPermissionScreen),
        ).toHaveLength(0);
        act(() =>
          renderer.root
            .findByType(FloatingPillPermissionScreen)
            .props.onContinue(false),
        );
      }
      const calculator = renderer.root.findByType(CalculateValueScreen);
      expect(calculator.props.step).toBe(1);
      act(() => calculator.props.onContinue());
      expect(renderer.root.findByType(ReferralScreen).props.step).toBe(2);
    },
  );

  it('keeps Home closed until the completion write finishes', async () => {
    remote = backendAccount(account, true);
    remote.profile.android_onboarding_completed_at = null;
    store.deferFloatingPill();
    store.markKeyboardPreviewSeen();
    await act(async () => {
      renderer = create(screen());
    });
    act(() =>
      renderer.root.findByType(CalculateValueScreen).props.onContinue(),
    );
    let finish = () => {};
    jest.mocked(database.mutateAccount).mockImplementationOnce(
      (_, mutation) =>
        new Promise(resolve => {
          finish = () => {
            remote = database.overlayAccount(remote, [mutation]);
            resolve({record: remote.profile, conflicts: []});
          };
        }),
    );
    act(() => {
      void renderer.root.findByType(WelcomeScreen).props.onContinue();
    });
    await act(async () => {});
    expect(store.getAccountMutations()).toHaveLength(1);
    expect(renderHome).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(store.getAccountMutations()).toHaveLength(0);
    act(() => renderer.root.findByType(SubscriptionScreen).props.onOnboardingComplete());
    expect(renderHome).toHaveBeenCalled();
  });

  it('retries a failed profile fetch without treating it as a new profile', async () => {
    remote = backendAccount(account, true);
    store.deferFloatingPill();
    store.markKeyboardPreviewSeen();
    jest
      .mocked(database.fetchAccount)
      .mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      renderer = create(screen());
    });
    const retry = renderer.root.findByType(OnboardingFrame);
    expect(retry.props.error).toMatch(/Could not load/);
    expect(renderHome).not.toHaveBeenCalled();
    await act(async () => retry.props.onContinue());
    expect(renderHome).toHaveBeenCalledTimes(1);
    expect(database.mutateAccount).not.toHaveBeenCalled();
    expect(store.setAccount).toHaveBeenCalledWith(remote);
  });

  it('only shows the fetched announcement once per account and installation', async () => {
    remote = backendAccount(account, true);
    store.deferFloatingPill();
    store.markKeyboardPreviewSeen();
    jest.mocked(database.fetchAnnouncement).mockResolvedValue({
      id: 'campaign',
      title: 'New in Humm',
      body: 'An update',
    });
    await act(async () => {
      renderer = create(screen());
    });
    expect(database.fetchAnnouncement).toHaveBeenCalledWith(
      account.id,
      account.created_at,
      expect.anything(),
    );
    await act(async () =>
      renderer.root.findByType(WhatsNewScreen).props.onContinue(),
    );
    expect(database.dismissAnnouncement).toHaveBeenCalledWith(
      account.id,
      'campaign',
    );
    expect(renderHome).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
    await act(async () => {
      renderer = create(screen());
    });
    expect(renderer.root.findAllByType(WhatsNewScreen)).toHaveLength(0);
  });

  it('ignores an old account response when the signed-in account changes', async () => {
    let finishOldProfile: (profile: database.Account) => void = () => {};
    const secondStore = makeStore();
    jest.mocked(database.fetchAccount).mockReturnValueOnce(
      new Promise(resolve => {
        finishOldProfile = resolve;
      }),
    );
    await act(async () => {
      renderer = create(screen());
    });
    await act(async () => renderer.update(screen(anotherAccount, secondStore)));
    await act(async () => finishOldProfile(backendAccount(account, true)));
    expect(store.setAccount).not.toHaveBeenCalled();
    expect(secondStore.getAccount()?.profile.id).toBe(
      `humm-${anotherAccount.id}`,
    );
    expect(
      renderer.root.findByType(AboutYouScreen).props.initialValues.age,
    ).toBe('');
    expect(renderHome).not.toHaveBeenCalled();
  });
});
