import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {CheckCircle, Circle} from 'lucide-react-native';
import MorphicInput from '../../components/MorphicInput';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';
import {Theme} from '../../theme';
import type {ReferralSource} from '../../types';

const OTHER_WORD_LIMIT = 20;

const sources: {value: ReferralSource; label: string}[] = [
  {value: 'twitter', label: 'Twitter'},
  {value: 'linkedin', label: 'LinkedIn'},
  {value: 'youtube', label: 'YouTube'},
  {value: 'instagram', label: 'Instagram'},
  {value: 'friend_family', label: 'Friend/family'},
  {value: 'other', label: 'Other'},
];

type ReferralScreenProps = OnboardingStepProps & {
  initialSource?: ReferralSource | null;
  initialOther?: string | null;
  onContinue: (source: ReferralSource, other: string | null) => void;
};

function getWords(value: string): string[] {
  return value.match(/\S+/g) ?? [];
}

export default function ReferralScreen({
  initialSource,
  initialOther,
  onContinue,
  ...stepProps
}: ReferralScreenProps) {
  const [selected, setSelected] = useState(initialSource ?? null);
  const [other, setOther] = useState(initialOther ?? '');
  const wordCount = getWords(other).length;
  const canContinue =
    selected !== null &&
    (selected !== 'other' || (wordCount > 0 && wordCount <= OTHER_WORD_LIMIT));

  const save = () => {
    if (selected && canContinue) {
      onContinue(selected, selected === 'other' ? other.trim() : null);
    }
  };

  const updateOther = (text: string) => {
    const words = getWords(text);
    setOther(
      words.length <= OTHER_WORD_LIMIT
        ? text
        : words.slice(0, OTHER_WORD_LIMIT).join(' '),
    );
  };

  return (
    <OnboardingFrame {...stepProps} disabled={!canContinue} onContinue={save}>
      <Text accessibilityRole="header" style={styles.title}>
        Where did you hear about us?
      </Text>
      <View style={styles.options} accessibilityRole="radiogroup">
        {sources.map(({value, label}) => {
          const checked = value === selected;
          const Icon = checked ? CheckCircle : Circle;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{checked, disabled: stepProps.busy}}
              disabled={stepProps.busy}
              onPress={() => setSelected(value)}
              style={({pressed}) => [
                styles.option,
                checked && styles.checked,
                pressed && styles.pressed,
              ]}>
              <Text style={styles.label}>{label}</Text>
              <Icon
                size={20}
                color={
                  checked ? Theme.colors.orange : Theme.colors.textSecondary
                }
              />
            </Pressable>
          );
        })}
      </View>
      {selected === 'other' && (
        <View style={styles.other}>
          <MorphicInput
            label="How did you hear about us?"
            value={other}
            onChangeText={updateOther}
            placeholder="Tell us where"
            editable={!stepProps.busy}
            multiline
          />
          <Text style={styles.count}>
            {wordCount} of {OTHER_WORD_LIMIT} words
          </Text>
        </View>
      )}
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 32,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.xl,
  },
  options: {gap: Theme.spacing.sm},
  option: {
    minHeight: 48,
    backgroundColor: Theme.colors.surface,
    borderColor: Theme.colors.border,
    borderRadius: Theme.borderRadius.default,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.lg,
    paddingVertical: Theme.spacing.sm,
  },
  checked: {borderColor: Theme.colors.orange},
  pressed: {backgroundColor: Theme.colors.surfaceSecondary},
  label: {
    flexShrink: 1,
    color: Theme.colors.textPrimary,
    fontFamily: Theme.typography.interMedium,
    fontSize: 16,
  },
  other: {marginTop: Theme.spacing.xl},
  count: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    textAlign: 'right',
    marginTop: Theme.spacing.sm,
  },
});
