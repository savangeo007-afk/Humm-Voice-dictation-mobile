import {NativeModules, Platform} from 'react-native';

const {HummBridge} = NativeModules;

/* ------------------------------------------------------------------ */
/*  Permission helpers                                                */
/* ------------------------------------------------------------------ */

export type OverlayPermissions = {
  overlay: boolean;
  accessibility: boolean;
  allGranted: boolean;
};

export async function checkOverlayPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return HummBridge.checkOverlayPermission();
}

export async function checkAccessibilityPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return HummBridge.checkAccessibilityPermission();
}

export async function checkAllOverlayPermissions(): Promise<OverlayPermissions> {
  if (Platform.OS !== 'android') {
    return {overlay: false, accessibility: false, allGranted: false};
  }
  return HummBridge.checkAllPermissions();
}

export function openOverlaySettings(): void {
  if (Platform.OS === 'android') HummBridge.openOverlaySettings();
}

export function openAccessibilitySettings(): void {
  if (Platform.OS === 'android') HummBridge.openAccessibilitySettings();
}
