import React, {useState} from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Platform,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {
  ChevronRight,
  CreditCard,
  Keyboard,
  Layers,
  SlidersHorizontal,
  User,
} from 'lucide-react-native';
import {Theme} from '../theme';
import MorphicCard from '../components/MorphicCard';
import MorphicButton from '../components/MorphicButton';
import AccountSyncStatus from '../components/settings/AccountSyncStatus';
import SettingsPage from '../components/settings/SettingsPage';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../navigation/types';
import {signOut} from '../services/auth';

type MenuItem = {
  label: string;
  route: keyof RootStackParamList;
  Icon: React.ElementType;
};

const MENU_ITEMS: MenuItem[] = [
  {label: 'Personal Details', route: 'PersonalDetails', Icon: User},
];

if (Platform.OS === 'android') {
  MENU_ITEMS.push(
    {label: 'Floating Pill', route: 'FloatingPillRepair', Icon: Layers},
    {
      label: 'Manage Humm Keyboard',
      route: 'ManageHummKeyboard',
      Icon: Keyboard,
    },
  );
}

MENU_ITEMS.push(
  {
    label: Platform.OS === 'android' ? 'Billing' : 'Billing & Subscriptions',
    route: 'Billing',
    Icon: CreditCard,
  },
  {
    label: 'Advanced Settings',
    route: 'AdvancedSettings',
    Icon: SlidersHorizontal,
  },
);

export default function SettingsHubScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'SettingsHub'>) {
  return <SettingsHubContent onBack={navigation.goBack} />;
}

export function SettingsHubContent({onBack}: {onBack?: () => void}) {
  const navigation = useNavigation();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOut();
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  const settings = (
    <>
      <View style={styles.menuList}>
        {MENU_ITEMS.map(item => (
          <Pressable
            key={item.route}
            accessibilityRole="button"
            onPress={() => navigation.navigate(item.route)}>
            <MorphicCard style={styles.menuCard}>
              <View style={styles.menuRow}>
                <View style={styles.menuLeft}>
                  <View style={styles.iconContainer}>
                    <item.Icon size={20} color={Theme.colors.orange} />
                  </View>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                </View>
                <ChevronRight size={20} color={Theme.colors.textSecondary} />
              </View>
            </MorphicCard>
          </Pressable>
        ))}
      </View>

      <View style={styles.syncSection}>
        <AccountSyncStatus />
      </View>

      <View style={styles.accountSection}>
        {signOutError && (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            Could not sign out. Try again.
          </Text>
        )}
        <MorphicButton
          label={signingOut ? 'Signing out' : 'Sign out'}
          variant="outline"
          disabled={signingOut}
          onPress={handleSignOut}
        />
      </View>
    </>
  );

  return onBack ? (
    <SettingsPage title="Settings" onBack={onBack}>
      {settings}
    </SettingsPage>
  ) : (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>Settings</Text>
      {settings}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Theme.spacing.xl,
    paddingTop: Theme.spacing.lg,
    paddingBottom: Theme.spacing.xl,
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
    marginBottom: Theme.spacing.xxl,
  },
  menuList: {
    gap: Theme.spacing.md,
  },
  menuCard: {
    paddingVertical: Theme.spacing.lg,
    paddingHorizontal: Theme.spacing.lg,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: {
    flexShrink: 1,
    fontFamily: Theme.typography.interMedium,
    fontSize: 16,
    color: Theme.colors.white,
  },
  syncSection: {marginTop: Theme.spacing.lg},
  accountSection: {marginTop: 'auto', paddingTop: Theme.spacing.md},
  error: {color: Theme.colors.error, marginBottom: Theme.spacing.sm},
});
