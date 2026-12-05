import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {Theme} from '../theme';
import MorphicCard from './MorphicCard';

type StatChipProps = {
  label: string;
  value: string | number;
};

export default function StatChip({label, value}: StatChipProps) {
  return (
    <MorphicCard style={styles.card} variant="secondary">
      <View style={styles.content}>
        <Text adjustsFontSizeToFit numberOfLines={1} style={styles.value}>
          {value}
        </Text>
        <Text style={styles.label}>{label}</Text>
      </View>
    </MorphicCard>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.lg,
  },
  content: {
    alignItems: 'center',
  },
  value: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
    maxWidth: '100%',
  },
  label: {
    fontFamily: Theme.typography.inter,
    fontSize: 11,
    color: Theme.colors.white,
    marginTop: Theme.spacing.xs,
  },
});
