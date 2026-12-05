import type {NativeStackScreenProps} from '@react-navigation/native-stack';

export type RootStackParamList = {
  MainApp: undefined;
  SettingsHub: undefined;
  Invitations: undefined;
  PersonalDetails: undefined;
  FloatingPillRepair: undefined;
  ManageHummKeyboard: undefined;
  Translate: undefined;
  AdvancedSettings: undefined;
  Billing: undefined;
  Subscription: {onComplete?: () => void} | undefined;
};

type DictationSetupParamList = RootStackParamList & {
  OverlayPermissions:
    | {
        autoContinueOnGranted?: boolean;
      }
    | undefined;
};

export type OverlayPermissionsScreenProps = NativeStackScreenProps<
  DictationSetupParamList,
  'OverlayPermissions'
>;
export type MainAppScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'MainApp'
>;
export type PersonalDetailsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'PersonalDetails'
>;
export type AdvancedSettingsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'AdvancedSettings'
>;
export type BillingScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Billing'
>;

export type SubscriptionScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Subscription'
>;

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
