import {NativeModules, Platform} from 'react-native';

export type ProfilePhoto = {
  base64: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
};

export function canPickProfilePhoto(): boolean {
  return Platform.OS === 'android' && Boolean(NativeModules.HummProfilePhoto);
}

export async function pickProfilePhoto(): Promise<ProfilePhoto | null> {
  if (!canPickProfilePhoto()) {
    throw new Error('The photo picker is unavailable on this device.');
  }
  return NativeModules.HummProfilePhoto.pick();
}
