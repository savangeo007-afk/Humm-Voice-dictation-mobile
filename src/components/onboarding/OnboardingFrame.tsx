import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {ArrowLeft} from 'lucide-react-native';
import {Theme} from '../../theme';
import {useHaptics} from '../../hooks/useHaptics';
import MorphicButton from '../MorphicButton';
import StepIndicator from './StepIndicator';

export type OnboardingStepProps = {
  step: number;
  totalSteps: number;
  onBack?: () => void;
  busy?: boolean;
  error?: string;
};

type OnboardingFrameProps = OnboardingStepProps & {
  children: React.ReactNode;
  onContinue: () => void;
  continueLabel?: string;
  continueHaptics?: boolean;
  disabled?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  showProgress?: boolean;
  afterContent?: React.ReactNode;
};

export default function OnboardingFrame({
  step,
  totalSteps,
  onBack,
  busy,
  error,
  children,
  onContinue,
  continueLabel = 'Continue',
  continueHaptics = true,
  disabled,
  contentStyle,
  showProgress = true,
  afterContent,
}: OnboardingFrameProps) {
  const playHaptic = useHaptics();

  return (
    <SafeAreaView style={styles.container}>
      {showProgress && (
        <View style={styles.header}>
          <StepIndicator totalSteps={totalSteps} currentStep={step} />
        </View>
      )}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, contentStyle]}
        keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {afterContent}
      <View style={styles.footer}>
        <OnboardingFeedback busy={busy} error={error} />
        <View style={styles.buttonRow}>
          {onBack && (
            <View style={styles.backButton}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                accessibilityState={{disabled: !!busy}}
                style={styles.backArrow}
                onPress={() => {
                  playHaptic();
                  onBack();
                }}
                disabled={busy}>
                <ArrowLeft size={24} color={Theme.colors.textPrimary} />
              </Pressable>
            </View>
          )}
          <View style={styles.nextButton}>
            <MorphicButton
              variant={continueLabel === 'Set up later' ? 'ghost' : 'primary'}
              label={continueLabel}
              onPress={onContinue}
              haptics={continueHaptics}
              disabled={disabled || busy}
            />
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

export function OnboardingFeedback({
  error,
}: Pick<OnboardingStepProps, 'busy' | 'error'>) {
  return (
    <>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Theme.spacing.xl,
    backgroundColor: Theme.colors.background,
  },
  header: {paddingTop: Theme.spacing.lg},
  scrollView: {flex: 1},
  content: {
    flexGrow: 1,
    paddingTop: Theme.spacing.xxl,
    paddingBottom: Theme.spacing.xl,
  },
  footer: {paddingBottom: Theme.spacing.xxl},
  buttonRow: {flexDirection: 'row', gap: Theme.spacing.md},
  backButton: {justifyContent: 'center'},
  backArrow: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextButton: {flex: 2},
  error: {
    color: Theme.colors.error,
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: Theme.spacing.md,
  },
});
