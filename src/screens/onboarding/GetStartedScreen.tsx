import React, {useState} from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Theme} from '../../theme';
import HummLogo from '../../components/HummLogo';
import MorphicButton from '../../components/MorphicButton';
import OnboardingTutorialCarousel, {
  tutorialBackgroundColor,
} from '../../components/onboarding/OnboardingTutorialCarousel';
import StepIndicator from '../../components/onboarding/StepIndicator';
import {OnboardingFeedback} from '../../components/onboarding/OnboardingFrame';

type GetStartedScreenProps = {
  onSignIn: () => void;
  busy?: boolean;
  error?: string;
  actionLabel?: string;
  signUp?: boolean;
  showTutorials?: boolean;
};

export default function GetStartedScreen({
  onSignIn,
  busy,
  error,
  actionLabel,
  signUp = false,
  showTutorials = false,
}: GetStartedScreenProps) {
  const {width, height} = useWindowDimensions();
  const [agreed, setAgreed] = useState(true);
  const [viewport, setViewport] = useState({width: 0, height: 0});
  const [introHeight, setIntroHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);

  const footer = (
    <View
      style={[styles.footer, showTutorials && styles.tutorialFooter]}
      onLayout={
        showTutorials
          ? event => setFooterHeight(event.nativeEvent.layout.height)
          : undefined
      }>
      <OnboardingFeedback busy={busy} error={error} />
      <View style={styles.consentRow}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="Agree to the terms and privacy policy"
          accessibilityState={{checked: agreed, disabled: !!busy}}
          disabled={busy}
          onPress={() => setAgreed(value => !value)}
          style={styles.checkboxTarget}>
          <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
            {agreed && <Text style={styles.checkmark}>✓</Text>}
          </View>
        </Pressable>
        <Text style={styles.consentText}>
          {signUp ? 'By signing up' : 'By signing in'} you agree with the{' '}
          <Text
            accessibilityRole="link"
            style={styles.link}
            onPress={() => Linking.openURL('https://humm.co.in/terms')}>
            terms
          </Text>{' '}
          and{' '}
          <Text
            accessibilityRole="link"
            style={styles.link}
            onPress={() => Linking.openURL('https://humm.co.in/privacy')}>
            privacy policy
          </Text>
          .
        </Text>
      </View>
      <MorphicButton
        label={
          actionLabel ??
          (signUp ? 'Sign up with Google' : 'Sign in to continue')
        }
        accessibilityLabel={
          actionLabel ??
          (signUp ? 'Sign up with Google' : 'Sign in with Google to continue')
        }
        onPress={() => {
          if (agreed && !busy) onSignIn();
        }}
        disabled={busy || !agreed}
        disabledBackgroundColor={!agreed ? Theme.colors.border : undefined}
        leadingIcon={
          actionLabel ? undefined : (
            <View style={styles.googleBadge} accessible={false}>
              <Image
                source={require('../../../Assests/google-sign-in-logo.png')}
                style={styles.googleIcon}
                resizeMode="contain"
              />
            </View>
          )
        }
      />
    </View>
  );

  if (showTutorials) {
    return (
      <SafeAreaView style={[styles.container, styles.tutorialBackground]}>
        <ScrollView
          contentContainerStyle={styles.tutorialPage}
          onLayout={event => {
            const {width: layoutWidth, height: layoutHeight} =
              event.nativeEvent.layout;
            setViewport({width: layoutWidth, height: layoutHeight});
          }}>
          <View
            style={styles.tutorialIntro}
            onLayout={event => setIntroHeight(event.nativeEvent.layout.height)}>
            <HummLogo width={132} height={52} animated={!signUp} />
            <Text accessibilityRole="header" style={styles.tutorialTitle}>
              Speak naturally, Type effortlessly
            </Text>
          </View>
          <OnboardingTutorialCarousel
            key={signUp ? 'sign-up' : 'sign-in'}
            availableWidth={viewport.width || width - Theme.spacing.xl * 2}
            availableHeight={
              (viewport.height || height) - introHeight - footerHeight
            }
            paused={!!busy}
          />
          {footer}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <StepIndicator
          totalSteps={1}
          currentStep={0}
          accessibilityLabel={signUp ? 'Sign up' : 'Welcome'}
        />
      </View>
      <View style={styles.logoContainer}>
        <HummLogo
          width={Math.min(300, width - Theme.spacing.xl * 2)}
          animated={!signUp}
        />
      </View>
      {footer}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
    paddingHorizontal: Theme.spacing.xl,
  },
  header: {
    paddingTop: Theme.spacing.lg,
  },
  logoContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tutorialPage: {flexGrow: 1},
  tutorialBackground: {backgroundColor: tutorialBackgroundColor},
  tutorialIntro: {
    alignItems: 'center',
    paddingTop: Theme.spacing.sm,
    paddingBottom: Theme.spacing.md,
    gap: Theme.spacing.sm,
  },
  tutorialTitle: {
    color: Theme.colors.white,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 21,
    textAlign: 'center',
  },
  footer: {
    paddingBottom: Theme.spacing.xxl,
  },
  tutorialFooter: {
    paddingTop: Theme.spacing.sm,
    paddingBottom: Theme.spacing.lg,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Theme.spacing.md,
  },
  checkboxTarget: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Theme.colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: Theme.colors.orange,
    borderColor: Theme.colors.orange,
  },
  checkmark: {color: Theme.colors.white, fontSize: 16},
  consentText: {
    flex: 1,
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    lineHeight: 20,
    color: Theme.colors.textSecondary,
  },
  link: {color: Theme.colors.orange, textDecorationLine: 'underline'},
  googleBadge: {
    backgroundColor: Theme.colors.white,
    borderRadius: Theme.borderRadius.pill,
    padding: 3,
  },
  googleIcon: {width: 18, height: 18},
});
