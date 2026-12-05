import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {CheckCircle} from 'lucide-react-native';
import {Theme} from '../../theme';
import MorphicCard from '../../components/MorphicCard';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';

type WelcomeScreenProps = OnboardingStepProps & {
  name: string;
  languages: string[];
  onContinue: () => void;
};

export default function WelcomeScreen({
  name,
  languages,
  onContinue,
  ...stepProps
}: WelcomeScreenProps) {
  return (
    <OnboardingFrame
      {...stepProps}
      onContinue={onContinue}
      continueLabel="Let's Go"
      contentStyle={styles.content}>
      <View style={styles.checkContainer}>
        <CheckCircle size={80} color={Theme.colors.green} strokeWidth={1.5} />
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        You're All Set!
      </Text>
      <MorphicCard variant="secondary" style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Name</Text>
          <Text style={styles.summaryValue}>{name}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Languages</Text>
          <Text style={styles.summaryValue}>{languages.length} selected</Text>
        </View>
      </MorphicCard>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  content: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkContainer: {
    marginBottom: Theme.spacing.xxl,
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 36,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.sm,
    textAlign: 'center',
  },
  summaryCard: {
    width: '100%',
    marginTop: Theme.spacing.xl,
    padding: Theme.spacing.xl,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
  },
  summaryLabel: {
    flexShrink: 1,
    fontFamily: Theme.typography.inter,
    fontSize: 15,
    color: Theme.colors.textSecondary,
  },
  summaryValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 15,
    color: Theme.colors.textPrimary,
  },
  divider: {
    height: 1,
    backgroundColor: Theme.colors.border,
    marginVertical: Theme.spacing.sm,
  },
});
