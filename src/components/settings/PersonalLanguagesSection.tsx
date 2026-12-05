import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {View, Text, Pressable, StyleSheet} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {Plus} from 'lucide-react-native';
import {Theme} from '../../theme';
import {useHaptics} from '../../hooks/useHaptics';
import MorphicInput from '../MorphicInput';
import LanguageChip from '../onboarding/LanguageChip';
import {ALL_LANGUAGES} from '../../constants/languages';

type PersonalLanguagesSectionProps = {
  languages: string[];
  onChange: (languages: string[]) => void;
  disabled?: boolean;
};

export default function PersonalLanguagesSection({
  languages,
  onChange,
  disabled = false,
}: PersonalLanguagesSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const playHaptic = useHaptics();

  const selectedSet = useMemo(() => new Set(languages), [languages]);

  const unselectedLanguages = useMemo(() => {
    const query = search.trim().toLowerCase();
    return ALL_LANGUAGES.filter(lang => {
      if (selectedSet.has(lang)) {
        return false;
      }
      if (!query) {
        return true;
      }
      return lang.toLowerCase().includes(query);
    });
  }, [selectedSet, search]);

  const toggleExpanded = useCallback(() => {
    playHaptic();
    setExpanded(prev => {
      if (prev) {
        setSearch('');
      }
      return !prev;
    });
  }, [playHaptic]);

  const toggleLanguage = useCallback(
    (language: string) => {
      if (selectedSet.has(language)) {
        if (languages.length === 1) {
          return;
        }
        onChange(languages.filter(l => l !== language));
      } else {
        onChange([...languages, language]);
      }
    },
    [languages, onChange, selectedSet],
  );

  const plusRotationDeg = useSharedValue(0);

  useEffect(() => {
    plusRotationDeg.value = withSpring(expanded ? 45 : 0, Theme.spring);
  }, [expanded, plusRotationDeg]);

  const plusRotation = useAnimatedStyle(() => ({
    transform: [{rotate: `${plusRotationDeg.value}deg`}],
  }));

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>Languages</Text>
        <Pressable
          onPress={toggleExpanded}
          disabled={disabled}
          accessibilityState={{disabled, expanded}}
          hitSlop={12}
          style={styles.addButton}
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? 'Collapse language list' : 'Add languages'
          }>
          <Animated.View style={plusRotation}>
            <Plus size={20} color={Theme.colors.white} strokeWidth={2} />
          </Animated.View>
        </Pressable>
      </View>

      <View style={styles.chipGrid}>
        {languages.map(language => (
          <View key={language}>
            <LanguageChip
              language={language}
              selected
              disabled={disabled}
              onPress={() => toggleLanguage(language)}
            />
          </View>
        ))}

        {expanded && (
          <>
            <View style={styles.dividerWrap}>
              <View style={styles.divider} />
            </View>

            <View style={styles.searchWrap}>
              <MorphicInput
                label="Search languages"
                value={search}
                onChangeText={setSearch}
                placeholder="Type to filter..."
              />
            </View>

            <View style={styles.unselectedPool}>
              <View style={styles.unselectedChips}>
                {unselectedLanguages.map(language => (
                  <LanguageChip
                    key={language}
                    language={language}
                    selected={false}
                    disabled={disabled}
                    onPress={() => toggleLanguage(language)}
                  />
                ))}
              </View>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: Theme.spacing.xxl,
    marginBottom: Theme.spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Theme.spacing.md,
  },
  label: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    color: Theme.colors.textSecondary,
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: Theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Theme.spacing.sm,
  },
  dividerWrap: {
    width: '100%',
    paddingVertical: Theme.spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: Theme.colors.border,
    width: '100%',
  },
  searchWrap: {
    width: '100%',
    marginBottom: Theme.spacing.sm,
  },
  unselectedPool: {
    width: '100%',
  },
  unselectedChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Theme.spacing.sm,
  },
});
