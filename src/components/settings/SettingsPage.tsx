import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {ChevronLeft} from 'lucide-react-native';
import {Theme} from '../../theme';

export default function SettingsPage({
  title,
  onBack,
  showBack = true,
  children,
}: React.PropsWithChildren<{title: string; onBack: () => void; showBack?: boolean}>) {
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {showBack && <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          onPress={onBack}
          style={styles.backButton}>
          <ChevronLeft size={24} color={Theme.colors.white} />
        </Pressable>}
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Theme.colors.background},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
    padding: Theme.spacing.xl,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontFamily: Theme.typography.anton,
    fontSize: 24,
    color: Theme.colors.white,
  },
  content: {
    paddingHorizontal: Theme.spacing.xl,
    paddingBottom: Theme.spacing.xl,
  },
});
