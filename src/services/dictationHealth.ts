import {NativeModules, Platform} from 'react-native';
import {
  checkAccessibilityPermission,
  checkOverlayPermission,
} from '../utils/permissions';

export type DictationFeature = 'floatingPill' | 'keyboard';

export type DictationHealth = {
  /** `null` means the check itself could not run. */
  floatingPill: boolean | null;
  /** `null` means the Humm keyboard is not available on this build yet. */
  keyboard: boolean | null;
};

type KeyboardBridge = {
  isKeyboardEnabled?: () => Promise<boolean>;
};

type FloatingPillHealthBridge = {
  syncFloatingPillHealth?: () => Promise<{
    overlay: boolean;
    accessibility: boolean;
    healthy: boolean;
  }>;
};

/**
 * The Humm keyboard ships in a later release. Until the native bridge exposes
 * `isKeyboardEnabled`, the keyboard check reports "unknown" and the keyboard
 * tile stays hidden instead of nagging about something that cannot be fixed.
 */
function bridge(): (KeyboardBridge & FloatingPillHealthBridge) | undefined {
  return NativeModules.HummBridge as
    | (KeyboardBridge & FloatingPillHealthBridge)
    | undefined;
}

/**
 * The floating pill needs both the overlay window and the accessibility
 * service. Android can switch either one off on its own, which leaves the pill
 * invisible even though the app is still installed.
 *
 * The native bridge also posts/clears the "Fix humm floating pill" system
 * notification, so the Home health check and the notification share one
 * native check.
 */
export async function checkFloatingPillEnabled(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  const native = bridge();
  if (native?.syncFloatingPillHealth) {
    const health = await native.syncFloatingPillHealth();
    return health.healthy === true;
  }
  const [overlay, accessibility] = await Promise.all([
    checkOverlayPermission(),
    checkAccessibilityPermission(),
  ]);
  return overlay && accessibility;
}

export async function checkKeyboardEnabled(): Promise<boolean | null> {
  if (Platform.OS !== 'android') {
    return null;
  }
  const native = bridge();
  if (!native?.isKeyboardEnabled) {
    return null;
  }
  try {
    return await native.isKeyboardEnabled();
  } catch {
    return null;
  }
}

export async function getDictationHealth(): Promise<DictationHealth> {
  const [floatingPill, keyboard] = await Promise.all([
    checkFloatingPillEnabled().catch(() => null),
    checkKeyboardEnabled().catch(() => null),
  ]);
  return {floatingPill, keyboard};
}

/** Features Android has switched off and the user needs to turn back on. */
export function disabledFeatures(health: DictationHealth): DictationFeature[] {
  const features: DictationFeature[] = [];
  if (health.floatingPill === false) {
    features.push('floatingPill');
  }
  if (health.keyboard === false) {
    features.push('keyboard');
  }
  return features;
}
