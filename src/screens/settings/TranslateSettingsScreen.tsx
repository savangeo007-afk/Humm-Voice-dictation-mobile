import React, {useState} from 'react';
import {Check, ChevronRight, X} from 'lucide-react-native';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MorphicCard from '../../components/MorphicCard';
import MorphicInput from '../../components/MorphicInput';
import SettingsPage from '../../components/settings/SettingsPage';
import {TRANSLATION_LANGUAGES} from '../../constants/languages';
import {useApp} from '../../context/AppContext';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../../navigation/types';
import {Theme} from '../../theme';

type Direction = 'source' | 'target';

const sourceLanguages = [
  {code: 'auto', name: 'Auto-detect'},
  ...TRANSLATION_LANGUAGES,
];
const languageLabels: Record<Direction, string> = {
  source: 'Translate from',
  target: 'Translate to',
};

export default function TranslateSettingsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Translate'>) {
  const {
    accountReady,
    translationSource,
    translationTarget,
    setTranslationLanguage,
  } = useApp();
  const [picker, setPicker] = useState<Direction | null>(null);
  const [query, setQuery] = useState('');
  const selected = {source: translationSource, target: translationTarget};
  const filter = query.trim().toLowerCase();
  const choices = (picker === 'source' ? sourceLanguages : TRANSLATION_LANGUAGES)
    .filter(
      ({code, name}) =>
        name.toLowerCase().includes(filter) || code.startsWith(filter),
    );

  return (
    <>
      <SettingsPage title="Translate" onBack={navigation.goBack}>
        <View style={styles.list}>
          {(['source', 'target'] as const).map(direction => {
            const name = sourceLanguages.find(
              item => item.code === selected[direction],
            )?.name;
            return (
              <Pressable
                key={direction}
                accessibilityRole="button"
                accessibilityLabel={languageLabels[direction]}
                accessibilityValue={{text: name}}
                accessibilityState={{disabled: !accountReady}}
                disabled={!accountReady}
                onPress={() => {
                  setQuery('');
                  setPicker(direction);
                }}>
                <MorphicCard style={styles.row}>
                  <Text style={[styles.label, styles.copy]}>
                    {languageLabels[direction]}
                  </Text>
                  <Text style={styles.language}>{name}</Text>
                  <ChevronRight size={18} color={Theme.colors.textSecondary} />
                </MorphicCard>
              </Pressable>
            );
          })}
        </View>
      </SettingsPage>
      {picker && (
        <Modal animationType="slide" onRequestClose={() => setPicker(null)}>
          <SafeAreaView style={styles.picker}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>
                {languageLabels[picker]}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close language picker"
                hitSlop={8}
                onPress={() => setPicker(null)}>
                <X size={24} color={Theme.colors.white} />
              </Pressable>
            </View>
            <MorphicInput
              label="Search languages"
              value={query}
              onChangeText={setQuery}
            />
            <FlatList
              data={choices}
              keyboardShouldPersistTaps="handled"
              keyExtractor={item => item.code}
              ListEmptyComponent={
                <Text style={styles.language}>No matching languages</Text>
              }
              renderItem={({item}) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: selected[picker] === item.code,
                  }}
                  onPress={() => {
                    if (item.code !== selected[picker]) {
                      setTranslationLanguage(picker, item.code);
                    }
                    setPicker(null);
                  }}
                  style={styles.choice}>
                  <Text style={styles.label}>{item.name}</Text>
                  {selected[picker] === item.code && (
                    <Check size={18} color={Theme.colors.orange} />
                  )}
                </Pressable>
              )}
            />
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  list: {gap: Theme.spacing.md},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
  },
  copy: {flex: 1},
  language: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
    flexShrink: 1,
  },
  picker: {
    flex: 1,
    backgroundColor: Theme.colors.background,
    paddingHorizontal: Theme.spacing.xl,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: Theme.spacing.lg,
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 24,
    color: Theme.colors.white,
  },
  choice: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Theme.spacing.md,
    borderBottomColor: Theme.colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    color: Theme.colors.white,
  },
});
