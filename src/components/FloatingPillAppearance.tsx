import React from 'react';
import {
  Platform,
  requireNativeComponent,
  StyleSheet,
  Text,
  UIManager,
  useWindowDimensions,
  View,
  type ViewProps,
} from 'react-native';
import {Theme} from '../theme';

const componentName = 'HummPillAppearance';
const NativeAppearance = requireNativeComponent<ViewProps>(componentName);

export default function FloatingPillAppearance() {
  const {fontScale} = useWindowDimensions();

  if (
    Platform.OS !== 'android' ||
    !UIManager.hasViewManagerConfig(componentName)
  ) {
    return null;
  }

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>
        Appearance
      </Text>
      <NativeAppearance style={{height: 208 + 2 * Math.ceil(20 * fontScale)}} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Theme.spacing.md,
  },
  title: {
    color: Theme.colors.textPrimary,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 17,
  },
});
