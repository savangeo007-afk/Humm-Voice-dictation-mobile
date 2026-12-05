import React from 'react';
import {StyleSheet, View} from 'react-native';
import MorphicCard from '../MorphicCard';
import {Theme} from '../../theme';

export default function VideoPreview({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <MorphicCard variant="primary">
      <View
        accessible
        accessibilityLabel={label}
        accessibilityRole="image"
        style={styles.frame}>
        {children}
      </View>
    </MorphicCard>
  );
}

const styles = StyleSheet.create({
  frame: {
    aspectRatio: 4 / 3,
    borderRadius: Theme.borderRadius.large,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    overflow: 'hidden',
  },
});
