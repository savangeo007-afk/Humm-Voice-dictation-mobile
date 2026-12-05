import React, {useCallback} from 'react';
import {Pressable, Text, StyleSheet} from 'react-native';
import Animated from 'react-native-reanimated';
import {Theme} from '../../theme';
import {useHaptics} from '../../hooks/useHaptics';
import {useSpringPress} from '../../hooks/useSpringPress';

type LanguageChipProps = {
  language: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
};

export default function LanguageChip({
  language,
  selected,
  onPress,
  disabled = false,
}: LanguageChipProps) {
  const {animatedStyle, onPressIn, onPressOut} = useSpringPress(0.96);
  const playHaptic = useHaptics();

  const handlePress = useCallback(() => {
    playHaptic();
    onPress();
  }, [onPress, playHaptic]);

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={language}
        accessibilityState={{checked: selected, disabled}}
        disabled={disabled}
        onPress={handlePress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}>
        <Animated.View style={[styles.chip, selected && styles.selectedChip]}>
          <Text
            style={[
              styles.label,
              {
                color: selected
                  ? Theme.colors.white
                  : Theme.colors.textSecondary,
              },
            ]}>
            {language}
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: Theme.borderRadius.pill,
    backgroundColor: Theme.colors.surfaceSecondary,
    paddingHorizontal: Theme.spacing.lg,
    paddingVertical: Theme.spacing.sm,
  },
  selectedChip: {
    backgroundColor: Theme.colors.orange,
  },
  label: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
  },
});
