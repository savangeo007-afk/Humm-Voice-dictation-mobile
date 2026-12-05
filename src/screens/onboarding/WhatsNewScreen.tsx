import React from 'react';
import {StyleSheet, Text} from 'react-native';
import MorphicCard from '../../components/MorphicCard';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';
import {Theme} from '../../theme';

type WhatsNewScreenProps = OnboardingStepProps & {
  title: string;
  body: string;
  onContinue: () => void;
};

export default function WhatsNewScreen({
  title,
  body,
  onContinue,
  ...stepProps
}: WhatsNewScreenProps) {
  return (
    <OnboardingFrame {...stepProps} onContinue={onContinue}>
      <Text accessibilityRole="header" style={styles.heading}>
        What's New
      </Text>
      <MorphicCard variant="primary" style={styles.announcement}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
      </MorphicCard>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  heading: {
    fontFamily: Theme.typography.anton,
    fontSize: 32,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.xl,
  },
  announcement: {padding: Theme.spacing.xl},
  title: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 20,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.sm,
  },
  body: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.textPrimary,
  },
});
