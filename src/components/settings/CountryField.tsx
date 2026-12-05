import React, {useState} from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Check, ChevronDown, X} from 'lucide-react-native';
import {countries, findCountry} from '../../constants/countries';
import {Theme} from '../../theme';

export default function CountryField({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (countryCode: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = findCountry(value);
  const search = query.trim().toLowerCase();
  const exact = search ? findCountry(search) : undefined;
  const choices = search
    ? countries.filter(
        country =>
          country.code === exact?.code ||
          country.code.toLowerCase().startsWith(search) ||
          country.name.toLowerCase().includes(search),
      )
    : countries;

  function openPicker() {
    setQuery('');
    setOpen(true);
  }

  return (
    <View>
      <Text style={styles.label}>Country</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Country"
        accessibilityValue={{
          text: selected?.name ?? (value || 'Choose country'),
        }}
        accessibilityState={{disabled, expanded: open}}
        disabled={disabled}
        onPress={openPicker}
        style={styles.field}>
        <Text style={value ? styles.value : styles.placeholder}>
          {selected?.name ?? (value || 'Choose country')}
        </Text>
        <ChevronDown size={18} color={Theme.colors.textSecondary} />
      </Pressable>
      <Modal
        visible={open}
        animationType="slide"
        onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.sheet}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              Choose country
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close country picker"
              hitSlop={8}
              onPress={() => setOpen(false)}>
              <X size={24} color={Theme.colors.white} />
            </Pressable>
          </View>
          <TextInput
            accessibilityLabel="Search countries"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder="Search countries"
            placeholderTextColor={Theme.colors.textSecondary}
            selectionColor={Theme.colors.orange}
            style={styles.search}
            value={query}
          />
          <FlatList
            data={choices}
            keyboardShouldPersistTaps="handled"
            keyExtractor={country => country.code}
            ListEmptyComponent={
              <Text style={styles.empty}>No matching countries</Text>
            }
            renderItem={({item}) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{selected: selected?.code === item.code}}
                onPress={() => {
                  onChange(item.code);
                  setOpen(false);
                }}
                style={styles.choice}>
                <Text style={styles.value}>{item.name}</Text>
                {selected?.code === item.code && (
                  <Check size={18} color={Theme.colors.orange} />
                )}
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    color: Theme.colors.textSecondary,
    marginBottom: Theme.spacing.sm,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: Theme.borderRadius.default,
    backgroundColor: Theme.colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  value: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.white,
  },
  placeholder: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.textSecondary,
  },
  sheet: {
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
  search: {
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: Theme.borderRadius.default,
    backgroundColor: Theme.colors.surface,
    color: Theme.colors.white,
    fontSize: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: Theme.spacing.sm,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Theme.spacing.md,
    borderBottomColor: Theme.colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  empty: {
    color: Theme.colors.textSecondary,
    paddingVertical: Theme.spacing.md,
  },
});
