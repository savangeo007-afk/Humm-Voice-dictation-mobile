import React, {useState} from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {Theme} from '../../theme';
import MorphicInput from '../../components/MorphicInput';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';
import LanguageChip from '../../components/onboarding/LanguageChip';
import {ALL_LANGUAGES} from '../../constants/languages';

const AUTO_DETECT = 'Auto-Detect';
const NAMED_LANGUAGES = ALL_LANGUAGES.filter(
  language => language !== AUTO_DETECT,
);

type LanguageHubScreenProps = OnboardingStepProps & {
  initialValues: string[];
  onContinue: (languages: string[]) => void;
};

export default function LanguageHubScreen({
  initialValues,
  onContinue,
  ...stepProps
}: LanguageHubScreenProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(initialValues);
  const query = search.trim().toLowerCase();
  const filteredLanguages = NAMED_LANGUAGES.filter(language =>
    language.toLowerCase().includes(query),
  );

  const toggleLanguage = (language: string) => {
    setSelected(previous =>
      previous.includes(language)
        ? previous.filter(item => item !== language)
        : [...previous, language],
    );
  };

  return (
    <OnboardingFrame
      {...stepProps}
      onContinue={() => onContinue(selected)}
      disabled={selected.length === 0}
      afterContent={
        selected.length > 0 && (
          <Text accessibilityLiveRegion="polite" style={styles.selectedCount}>
            {selected.length} language{selected.length !== 1 ? 's' : ''}{' '}
            selected
          </Text>
        )
      }>
      <Text accessibilityRole="header" style={styles.title}>
        Language Hub
      </Text>
      <Text style={styles.subtitle}>Select your spoken languages</Text>
      <View style={styles.autoDetect}>
        <LanguageChip
          language={AUTO_DETECT}
          selected={selected.includes(AUTO_DETECT)}
          onPress={() => toggleLanguage(AUTO_DETECT)}
          disabled={stepProps.busy}
        />
      </View>
      <View style={styles.searchContainer}>
        <MorphicInput
          label="Search languages"
          value={search}
          onChangeText={setSearch}
          placeholder="Type to filter..."
          editable={!stepProps.busy}
        />
      </View>
      <View style={styles.chipGrid}>
        {filteredLanguages.map(language => (
          <LanguageChip
            key={language}
            language={language}
            selected={selected.includes(language)}
            onPress={() => toggleLanguage(language)}
            disabled={stepProps.busy}
          />
        ))}
      </View>
      {filteredLanguages.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
          No matching languages
        </Text>
      )}
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 32,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.sm,
  },
  subtitle: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.textSecondary,
    marginBottom: Theme.spacing.lg,
  },
  autoDetect: {
    alignItems: 'flex-start',
    marginBottom: Theme.spacing.lg,
  },
  searchContainer: {
    marginBottom: Theme.spacing.lg,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Theme.spacing.sm,
  },
  selectedCount: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    color: Theme.colors.orange,
    textAlign: 'center',
    paddingVertical: Theme.spacing.sm,
  },
});
