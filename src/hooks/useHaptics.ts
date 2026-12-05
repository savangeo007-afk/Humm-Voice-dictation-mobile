import {createContext, useCallback, useContext} from 'react';
import {NativeModules, Platform} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

export const HapticsEnabledContext = createContext(true);

export function useHaptics() {
  const enabled = useContext(HapticsEnabledContext);

  return useCallback(() => {
    if (enabled) {
      ReactNativeHapticFeedback.trigger('impactLight');
    }
  }, [enabled]);
}

export function usePickerHaptics() {
  const enabled = useContext(HapticsEnabledContext);
  const playHaptic = useHaptics();

  return useCallback(
    (viewTag: number | null) => {
      if (!enabled) {
        return;
      }
      if (
        Platform.OS === 'android' &&
        NativeModules.HummBridge?.performPickerHaptic
      ) {
        if (viewTag !== null) {
          NativeModules.HummBridge.performPickerHaptic(viewTag);
        }
      } else {
        playHaptic();
      }
    },
    [enabled, playHaptic],
  );
}
