import {
  Linking,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import {
  checkAccessibilityPermission as checkNativeAccessibilityPermission,
  checkOverlayPermission as checkNativeOverlayPermission,
  openAccessibilitySettings as openNativeAccessibilitySettings,
  openOverlaySettings as openNativeOverlaySettings,
} from '../modules/NativeOverlayBridge';

export type PermissionState = {
  microphone: boolean;
  notifications: boolean;
  overlay: boolean;
  accessibility: boolean;
  battery: boolean;
};

const HummBridge = NativeModules.HummBridge as
  | {
      checkBatteryOptimizationDisabled?: () => Promise<boolean>;
      openNotificationSettings?: () => void;
    }
  | undefined;

export async function checkMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  const alreadyGranted = await checkMicrophonePermission();
  if (alreadyGranted) {
    return true;
  }

  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: 'Microphone Access',
      message:
        'Humm needs microphone access to transcribe your voice into text.',
      buttonPositive: 'Grant Access',
      buttonNegative: 'Not Now',
    },
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) {
    return true;
  }
  const alreadyGranted = await checkNotificationPermission();
  if (alreadyGranted) {
    return true;
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    {
      title: 'Notification Access',
      message: 'Humm uses notifications to show recording and transcription status.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    },
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function checkNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  if (Platform.Version < 33) {
    return true;
  }
  return PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
  );
}

export async function openNotificationSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    if (HummBridge?.openNotificationSettings) {
      HummBridge.openNotificationSettings();
    } else {
      await Linking.openSettings();
    }
  }
}

export async function checkOverlayPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  return checkNativeOverlayPermission();
}

export async function openOverlayPermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  openNativeOverlaySettings();
}

export async function checkAccessibilityPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  return checkNativeAccessibilityPermission();
}

export async function checkBatteryOptimizationDisabled(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 23) {
    return true;
  }
  if (!HummBridge?.checkBatteryOptimizationDisabled) {
    throw new Error('Battery optimization status is unavailable');
  }
  return HummBridge.checkBatteryOptimizationDisabled();
}

function batterySettingsMode() {
  const manufacturer =
    Platform.OS === 'android'
      ? Platform.constants.Manufacturer?.toLowerCase()
      : undefined;
  if (manufacturer === 'xiaomi') {
    return 'xiaomi';
  }
  return manufacturer === 'samsung' ? 'samsung' : 'standard';
}

export function batterySettingsPath(): string {
  switch (batterySettingsMode()) {
    case 'xiaomi':
      return 'Settings > Apps > Manage apps > Humm > Battery saver > No restrictions';
    case 'samsung':
      return 'Settings > Apps > Humm > Battery > Unrestricted';
    default:
      return 'Settings > Apps > Humm > App battery usage > Unrestricted';
  }
}

export async function openBatteryOptimization(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  if (batterySettingsMode() === 'standard') {
    try {
      await Linking.sendIntent(
        'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
      );
      return;
    } catch {
      // Some Android builds expose these controls only under app settings.
    }
  }
  await Linking.openSettings();
}

export async function openAccessibilitySettings(): Promise<void> {
  if (Platform.OS === 'android') {
    openNativeAccessibilitySettings();
  }
}

export async function getPermissionStatus() {
  const [microphone, notifications, overlay, accessibility, battery] =
    await Promise.all([
      checkMicrophonePermission().catch(() => null),
      checkNotificationPermission().catch(() => null),
      checkOverlayPermission().catch(() => null),
      checkAccessibilityPermission().catch(() => null),
      checkBatteryOptimizationDisabled().catch(() => null),
    ]);

  return {microphone, notifications, overlay, accessibility, battery};
}

export async function getPermissionState(): Promise<PermissionState> {
  const status = await getPermissionStatus();
  return {
    microphone: status.microphone === true,
    notifications: status.notifications === true,
    overlay: status.overlay === true,
    accessibility: status.accessibility === true,
    battery: status.battery === true,
  };
}
