import React, {useEffect, useRef, useState} from 'react';
import {BackHandler, Platform, StyleSheet, Text} from 'react-native';
import {NavigationIndependentTree, NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import type {User} from '@supabase/supabase-js';
import MorphicButton from '../../components/MorphicButton';
import OnboardingFrame from '../../components/onboarding/OnboardingFrame';
import {useApp} from '../../context/AppContext';
import {
  getOnboardingSteps,
  type OnboardingStep,
} from '../../navigation/onboarding';
import {signOut} from '../../services/auth';
import {dismissAnnouncement, fetchAnnouncement} from '../../services/database';
import type {UserStorage} from '../../services/storage';
import type {Announcement, UserProfile} from '../../types';
import {getPermissionState} from '../../utils/permissions';
import {SplashScreen} from '../SplashScreen';
import AboutYouScreen, {type AboutYouValues} from './AboutYouScreen';
import CalculateValueScreen, {DEFAULT_TYPING_HOURS} from './calculatevalue';
import FloatingPillPermissionScreen from './FloatingPillPermissionScreen';
import KeyboardPermissionScreen from './KeyboardPermissionScreen';
import LanguageHubScreen from './LanguageHubScreen';
import ReferralScreen from './ReferralScreen';
import WelcomeScreen from './WelcomeScreen';
import WhatsNewScreen from './WhatsNewScreen';
import SubscriptionScreen from '../settings/SubscriptionScreen';
import AndroidBillingScreen from '../settings/AndroidBillingScreen';
import type {RootStackParamList} from '../../navigation/types';
import {Theme} from '../../theme';

const OnboardingStack = createNativeStackNavigator<RootStackParamList>();

type Flow = {
  announcement: Announcement | null;
  steps: OnboardingStep[];
};

function syncDismissal(userId: string, store: UserStorage, id: string) {
  void dismissAnnouncement(userId, id)
    .then(() => store.markAnnouncementSynced(id))
    .catch(() => undefined);
}

export default function AccountOnboarding({
  user,
  store,
  children,
  isScreenFocused,
}: {
  user: User;
  store: UserStorage;
  children: React.ReactNode;
  isScreenFocused?: () => boolean;
}) {
  const {
    accountReady,
    accountError,
    userProfile,
    profileRevisions,
    updateUserProfile,
    flushAccountWrites,
    retrySync,
    syncMessage,
  } = useApp();
  const [flow, setFlow] = useState<Flow>();
  const [index, setIndex] = useState(0);
  const [typingHours, setTypingHours] = useState(DEFAULT_TYPING_HOURS);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<Partial<UserProfile>>({});
  const [subscriptionPending, setSubscriptionPending] = useState(false);
  const draftRevisions = useRef<{
    step?: OnboardingStep;
    values: Record<string, number>;
  }>({values: {}});
  const live = useRef(true);
  const latestProfile = useRef(userProfile);
  latestProfile.current = userProfile;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    if (!accountReady) {
      return;
    }
    let active = true;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    const android = Platform.OS === 'android';
    const permissions = android
      ? getPermissionState().catch(() => null)
      : Promise.resolve(null);
    const announcement = Promise.race([
      fetchAnnouncement(user.id, user.created_at, controller.signal).catch(
        () => null,
      ),
      new Promise<null>(resolve => {
        timeout = setTimeout(() => {
          controller.abort();
          resolve(null);
        }, 2500);
      }),
    ]);
    void Promise.all([permissions, announcement])
      .then(([device, candidate]) => {
        if (!active) {
          return;
        }
        const ready = device && Object.values(device).every(Boolean);
        if (ready) {
          store.clearFloatingPillDeferral();
        }
        const visible =
          candidate && !store.hasDismissedAnnouncement(candidate.id)
            ? candidate
            : null;
        const steps = getOnboardingSteps({
          profile: latestProfile.current,
          needsPillSetup: android && !ready && !store.isFloatingPillDeferred(),
          needsKeyboardPreview: android && !store.hasSeenKeyboardPreview(),
          includeValueCalculator: android,
          hasAnnouncement: Boolean(visible),
        });
        const pendingSubscription = android && store.hasPendingOnboardingSubscription();
        setSubscriptionPending(pendingSubscription);
        setFlow({
          announcement: visible,
          steps: pendingSubscription ? [...steps, 'allSet'] : steps,
        });
        store
          .pendingAnnouncementDismissals()
          .forEach(id => syncDismissal(user.id, store, id));
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [accountReady, store, user.created_at, user.id]);

  const step = flow?.steps[index];
  if (step !== draftRevisions.current.step) {
    draftRevisions.current = {step, values: profileRevisions};
  }
  useEffect(() => {
    if (!step || index === 0 || (step === 'allSet' && subscriptionPending)) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (isScreenFocused?.() === false) return false;
        if (!busy) {
          setError(undefined);
          setIndex(previous => previous - 1);
        }
        return true;
      },
    );
    return () => subscription.remove();
  }, [busy, index, step, subscriptionPending, isScreenFocused]);

  function advance() {
    setError(undefined);
    setIndex(previous => previous + 1);
  }

  function save(patch: Partial<UserProfile>) {
    setSubmitted(previous => ({...previous, ...patch}));
    advance();
    void updateUserProfile(patch, draftRevisions.current.values).catch(
      reason => {
        if (!live.current) {
          return;
        }
        setSubmitted(previous => {
          const next = {...previous};
          (Object.keys(patch) as Array<keyof UserProfile>).forEach(key => {
            if (next[key] === patch[key]) {
              delete next[key];
            }
          });
          return next;
        });
        setError(
          reason instanceof Error
            ? reason.message
            : 'Humm could not save these details. Try again.',
        );
      },
    );
  }

  async function finish() {
    if (busy || !flow) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const canonical = await flushAccountWrites();
      const missing = getOnboardingSteps({
        profile: canonical,
        needsPillSetup: false,
        needsKeyboardPreview: false,
        hasAnnouncement: false,
      }).filter(requiredStep => requiredStep !== 'allSet');
      if (!live.current) {
        return;
      }
      if (missing.length) {
        const earliest = flow.steps.indexOf(missing[0]);
        if (earliest === -1) {
          setFlow({...flow, steps: [...missing, 'allSet']});
        }
        setIndex(Math.max(0, earliest));
        setError('Finish the required details before continuing.');
        return;
      }
      if (!canonical.onboardingCompletedAt) {
        await updateUserProfile({
          onboardingCompletedAt: new Date().toISOString(),
        });
        const saved = await flushAccountWrites();
        if (!saved.onboardingCompletedAt) {
          throw new Error('Could not sync your onboarding progress.');
        }
      }
      if (live.current) {
        if (Platform.OS === 'android') {
          store.setPendingOnboardingSubscription(true);
          setSubscriptionPending(true);
          setFlow(current => current ? {...current, steps: [...current.steps, 'allSet']} : current);
        }
        advance();
      }
    } catch {
      if (live.current) {
        setError(
          'Could not sync your changes. Check your connection and try again.',
        );
      }
    } finally {
      if (live.current) {
        setBusy(false);
      }
    }
  }

  function saveDetails(details: AboutYouValues) {
    const patch: Partial<AboutYouValues> = {};
    (Object.keys(details) as Array<keyof AboutYouValues>).forEach(key => {
      if (
        details[key] !== userProfile?.[key] &&
        !(key === 'age' && userProfile?.dateOfBirth)
      ) {
        patch[key] = details[key];
      }
    });
    save(patch);
  }

  async function useAnotherAccount() {
    setBusy(true);
    try {
      await signOut();
    } catch {
      setError('Could not sign out. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!flow) {
    if (error || accountError) {
      return (
        <OnboardingFrame
          step={0}
          totalSteps={1}
          busy={busy}
          error={error ?? accountError}
          continueLabel="Retry"
          onContinue={() => {
            setError(undefined);
            retrySync();
          }}>
          <Text accessibilityRole="header" style={styles.title}>
            Get started with Humm
          </Text>
          <MorphicButton
            label="Use another account"
            variant="outline"
            disabled={busy}
            onPress={useAnotherAccount}
          />
        </OnboardingFrame>
      );
    }
    return <SplashScreen />;
  }

  const props = {
    step: index,
    totalSteps: flow.steps.length,
    onBack:
      index > 0
        ? () => {
            setError(undefined);
            setIndex(index - 1);
          }
        : undefined,
    busy,
    error: error ?? syncMessage,
  };
  const profile = {...userProfile, ...submitted};
  switch (step) {
    case 'aboutYou': {
      const displayName: unknown = user.user_metadata.full_name;
      return (
        <AboutYouScreen
          {...props}
          initialValues={{
            name:
              profile?.name ||
              (typeof displayName === 'string' ? displayName : ''),
            age: profile?.age || '',
            jobTitle: profile?.jobTitle || '',
            company: profile?.company || '',
            country: profile?.country || '',
          }}
          ageLocked={Boolean(profile.dateOfBirth)}
          onContinue={saveDetails}
        />
      );
    }
    case 'languages':
      return (
        <LanguageHubScreen
          {...props}
          initialValues={profile.languages ?? []}
          onContinue={languages => save({languages})}
        />
      );
    case 'floatingPill':
      return (
        <FloatingPillPermissionScreen
          {...props}
          mode="onboarding"
          onContinue={deferred => {
            if (deferred) {
              store.deferFloatingPill();
            } else {
              store.clearFloatingPillDeferral();
            }
            advance();
          }}
        />
      );
    case 'keyboard':
      return (
        <KeyboardPermissionScreen
          {...props}
          onContinue={() => {
            store.markKeyboardPreviewSeen();
            advance();
          }}
        />
      );
    case 'calculateValue':
      return (
        <CalculateValueScreen
          {...props}
          typingHours={typingHours}
          onTypingHoursChange={setTypingHours}
          onContinue={advance}
        />
      );
    case 'referral':
      return (
        <ReferralScreen
          {...props}
          initialSource={profile?.referralSource}
          initialOther={profile?.referralOther}
          onContinue={(referralSource, referralOther) =>
            save({referralSource, referralOther})
          }
        />
      );
    case 'whatsNew': {
      const announcement = flow.announcement!;
      return (
        <WhatsNewScreen
          {...props}
          title={announcement.title}
          body={announcement.body}
          onContinue={() => {
            store.markAnnouncementDismissed(announcement.id);
            syncDismissal(user.id, store, announcement.id);
            advance();
          }}
        />
      );
    }
    case 'allSet':
      if (subscriptionPending) {
        return (
          <NavigationIndependentTree>
            <NavigationContainer>
              <OnboardingStack.Navigator screenOptions={{headerShown: false, contentStyle: {backgroundColor: Theme.colors.background}}}>
                <OnboardingStack.Screen name="Subscription">
                  {screenProps => (
                    <SubscriptionScreen
                      {...screenProps}
                      isParentScreenFocused={isScreenFocused}
                      onOnboardingComplete={() => {
                        store.setPendingOnboardingSubscription(false);
                        setSubscriptionPending(false);
                        setIndex(flow.steps.length);
                      }}
                    />
                  )}
                </OnboardingStack.Screen>
                <OnboardingStack.Screen name="Billing" component={AndroidBillingScreen} />
              </OnboardingStack.Navigator>
            </NavigationContainer>
          </NavigationIndependentTree>
        );
      }
      return (
        <WelcomeScreen
          {...props}
          name={profile?.name ?? ''}
          languages={profile?.languages ?? []}
          onContinue={finish}
        />
      );
    default:
      return <>{children}</>;
  }
}

const styles = StyleSheet.create({
  title: {
    color: Theme.colors.white,
    fontFamily: Theme.typography.anton,
    fontSize: 32,
    marginBottom: Theme.spacing.xl,
  },
});
