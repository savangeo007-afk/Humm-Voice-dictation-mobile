import React from 'react';
import {View, StyleSheet, useWindowDimensions} from 'react-native';
import {Theme} from '../theme';
import HummLogo from '../components/HummLogo';

export function SplashScreen() {
  const {width} = useWindowDimensions();
  return (
    <View style={styles.container}>
      <HummLogo width={Math.min(320, width - Theme.spacing.xl * 2)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
