import React, {useEffect, useState} from 'react';
import {
  Alert,
  AppState,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  BatteryCharging,
  Bell,
  CheckCircle,
  Eye,
  Layers,
  Mic,
  type LucideIcon,
} from 'lucide-react-native';
import {Theme} from '../../theme';
import FloatingPillAppearance from '../../components/FloatingPillAppearance';
import MorphicButton from '../../components/MorphicButton';
import MorphicCard from '../../components/MorphicCard';
import OnboardingFrame from '../../components/onboarding/OnboardingFrame';
import {
  batterySettingsPath,
  getPermissionStatus,
  openAccessibilitySettings,
  openBatteryOptimization,
  openNotificationSettings,
  openOverlayPermission,
  requestMicrophonePermission,
  requestNotificationPermission,
  type PermissionState,
} from '../../utils/permissions';

type PermissionId = keyof PermissionState;

type PermissionItem = {
  id: PermissionId;
  title: string;
  description: string;
  settingPath: string | (() => string);
  actionLabel: string;
  icon: LucideIcon;
  request: () => Promise<unknown>;
  fallback?: () => Promise<unknown>;
};

const PERMISSIONS: PermissionItem[] = [
  {
    id: 'overlay',
    title: 'Display over other apps',
    description:
      'Allows Humm to show the dictation button above other apps only when a text field is active.',
    settingPath:
      'Settings > Apps > Special app access > Display over other apps > Humm',
    actionLabel: 'Open display settings',
    icon: Layers,
    request: openOverlayPermission,
  },
  {
    id: 'accessibility',
    title: 'Accessibility',
    description:
      'Lets Humm detect active text fields and paste your transcription into the right place.',
    settingPath: 'Settings > Accessibility > Installed apps > Humm',
    actionLabel: 'Open accessibility settings',
    icon: Eye,
    request: openAccessibilitySettings,
  },
  {
    id: 'microphone',
    title: 'Microphone',
    description: 'Allows voice recording when you press the Humm mic button.',
    settingPath: 'Android will ask for microphone access.',
    actionLabel: 'Allow microphone',
    icon: Mic,
    request: requestMicrophonePermission,
  },
  {
    id: 'notifications',
    title: 'Notifications',
    description:
      'Shows recording and transcription status when notifications are available.',
    settingPath: 'Android will ask whether Humm can send notifications.',
    actionLabel: 'Allow notifications',
    icon: Bell,
    request: requestNotificationPermission,
    fallback: openNotificationSettings,
  },
  {
    id: 'battery',
    title: 'Battery optimization',
    description:
      'Choose Unrestricted or No restrictions, if offered, so Android is less likely to stop Humm in the background.',
    settingPath: batterySettingsPath,
    actionLabel: 'Open battery settings',
    icon: BatteryCharging,
    request: openBatteryOptimization,
  },
];

type FloatingPillPermissionScreenProps = {
  mode: 'onboarding' | 'repair';
  step?: number;
  totalSteps?: number;
  onBack?: () => void;
  onContinue: (deferred: boolean) => void;
};

export default function FloatingPillPermissionScreen({
  mode,
  step,
  totalSteps,
  onBack,
  onContinue,
}: FloatingPillPermissionScreenProps) {
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof getPermissionStatus>>>();
  const [settingsError, setSettingsError] = useState<
    PermissionId | 'appInfo'
  >();
  const [openingSettings, setOpeningSettings] = useState(false);

  useEffect(() => {
    let refreshGeneration = 0;
    async function refreshPermissions() {
      const generation = ++refreshGeneration;
      const nextStatus = await getPermissionStatus();
      if (generation === refreshGeneration) {
        setStatus(nextStatus);
      }
    }

    refreshPermissions();
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') {
        refreshPermissions();
      }
    });
    return () => {
      refreshGeneration++;
      subscription.remove();
    };
  }, []);

  const permissions = PERMISSIONS.filter(
    permission =>
      permission.id !== 'notifications' ||
      (Platform.OS === 'android' && Platform.Version >= 33),
  );
  const completedCount = permissions.filter(
    permission => status?.[permission.id] === true,
  ).length;
  const isReady = completedCount === permissions.length;
  const isRepair = mode === 'repair';
  const supportsRestrictedSettings =
    Platform.OS === 'android' && Platform.Version >= 33;

  function showAccessibilityDisclosure(permission: PermissionItem) {
    Alert.alert(
      'Allow Humm to use Accessibility?',
      'Humm uses Android Accessibility to detect which app and text field you’re using and show the floating pill.\n\n' +
        'When you dictate, Humm uses the current field text and selection on your device to insert your result. Your existing field text stays on your device. Humm sends the active app’s identifier to its transcription service as context.\n\n' +
        'You can turn off Humm’s access in Android Accessibility settings at any time.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Agree and open Settings',
          onPress: () => requestPermission(permission),
        },
      ],
    );
  }

  async function openHummAppInfo() {
    setOpeningSettings(true);
    setSettingsError(undefined);
    try {
      await Linking.openSettings();
    } catch {
      setSettingsError('appInfo');
    } finally {
      setOpeningSettings(false);
    }
  }

  async function requestPermission(permission: PermissionItem) {
    setOpeningSettings(true);
    setSettingsError(undefined);
    try {
      const result = await permission.request();
      if (permission.fallback && result !== true) {
        await permission.fallback();
      }
    } catch {
      if (permission.fallback) {
        try {
          await permission.fallback();
        } catch {
          setSettingsError(permission.id);
        }
      } else {
        setSettingsError(permission.id);
      }
    } finally {
      setOpeningSettings(false);
    }
  }

  return (
    <OnboardingFrame
      step={step ?? 0}
      totalSteps={totalSteps ?? 1}
      showProgress={!isRepair}
      onBack={isRepair ? undefined : onBack}
      onContinue={() => onContinue(!isReady)}
      continueHaptics={!isRepair}
      continueLabel={isRepair ? 'Done' : isReady ? 'Continue' : 'Set up later'}>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.title}>
          {isRepair ? 'Floating Pill' : 'Floating Pill Setup'}
        </Text>
        <Text style={styles.subtitle}>
          Prepare Android to show the pill beside text fields and insert
          transcriptions when dictation is available.
        </Text>

        <FloatingPillAppearance />
      </View>

      <Text accessibilityLiveRegion="polite" style={styles.progressLabel}>
        {status
          ? `${completedCount} of ${permissions.length} ready`
          : 'Checking Android settings…'}
      </Text>

      <View style={styles.permissionList}>
        {permissions.map(permission => {
          const permissionStatus = status?.[permission.id];
          const isGranted = permissionStatus === true;
          const settingPath =
            typeof permission.settingPath === 'function'
              ? permission.settingPath()
              : permission.settingPath;
          const Icon = permission.icon;

          return (
            <MorphicCard key={permission.id}>
              <View style={styles.permissionHeader}>
                <View style={styles.permissionIcon}>
                  <Icon
                    size={22}
                    color={isGranted ? Theme.colors.green : Theme.colors.orange}
                    strokeWidth={2}
                  />
                </View>
                <View style={styles.permissionText}>
                  <Text style={styles.permissionTitle}>{permission.title}</Text>
                  <Text style={styles.permissionDescription}>
                    {permission.description}
                  </Text>
                  <Text style={styles.permissionStatus}>
                    {getStatusLabel(permissionStatus)}
                  </Text>
                </View>
                {isGranted && (
                  <CheckCircle
                    size={24}
                    color={Theme.colors.green}
                    strokeWidth={2}
                  />
                )}
              </View>

              {status && !isGranted && (
                <>
                  <Text style={styles.settingPath}>{settingPath}</Text>
                  {settingsError === permission.id && (
                    <Text
                      accessibilityRole="alert"
                      style={styles.settingsError}>
                      Couldn’t open Settings. Use the path shown above.
                    </Text>
                  )}
                  <MorphicButton
                    variant="outline"
                    label={permission.actionLabel}
                    disabled={openingSettings}
                    onPress={() => {
                      if (permission.id === 'accessibility') {
                        showAccessibilityDisclosure(permission);
                      } else {
                        requestPermission(permission);
                      }
                    }}
                    style={styles.permissionButton}
                  />
                  {permission.id === 'accessibility' &&
                    supportsRestrictedSettings && (
                      <>
                        <Text
                          style={[
                            styles.permissionDescription,
                            styles.recoveryHint,
                          ]}>
                          If Android says Humm is restricted, open Humm app
                          info. Look for Allow restricted settings at the bottom
                          of the page or in the three-dot menu. Then return here
                          and turn on Humm in Accessibility settings.
                        </Text>
                        {settingsError === 'appInfo' && (
                          <Text
                            accessibilityRole="alert"
                            style={styles.settingsError}>
                            Couldn’t open Humm app info. Find Humm under Apps in
                            Android Settings.
                          </Text>
                        )}
                        <MorphicButton
                          variant="ghost"
                          label="Open Humm app info"
                          disabled={openingSettings}
                          onPress={openHummAppInfo}
                        />
                      </>
                    )}
                </>
              )}
            </MorphicCard>
          );
        })}
      </View>
    </OnboardingFrame>
  );
}

function getStatusLabel(status: boolean | null | undefined): string {
  if (status === true) {
    return 'Ready';
  }
  if (status === false) {
    return 'Needs setup';
  }
  return status === null ? 'Unable to check' : 'Checking…';
}

const styles = StyleSheet.create({
  hero: {
    marginBottom: Theme.spacing.xl,
  },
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
    lineHeight: 24,
    marginBottom: Theme.spacing.lg,
  },
  progressLabel: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 14,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.md,
  },
  permissionList: {
    gap: Theme.spacing.md,
  },
  permissionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Theme.spacing.md,
  },
  permissionIcon: {
    width: 44,
    height: 44,
    borderRadius: Theme.borderRadius.default,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionText: {
    flex: 1,
  },
  permissionTitle: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 15,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.xs,
  },
  permissionDescription: {
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    color: Theme.colors.textSecondary,
    lineHeight: 18,
  },
  permissionStatus: {
    fontFamily: Theme.typography.interSemiBold,
    color: Theme.colors.textPrimary,
    fontSize: 13,
    marginTop: Theme.spacing.xs,
  },
  settingPath: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 12,
    color: Theme.colors.orange,
    lineHeight: 17,
    marginTop: Theme.spacing.md,
  },
  permissionButton: {
    marginTop: Theme.spacing.md,
  },
  recoveryHint: {
    marginTop: Theme.spacing.md,
  },
  settingsError: {
    marginTop: Theme.spacing.md,
    color: Theme.colors.error,
    fontFamily: Theme.typography.inter,
  },
});
