import React, {useCallback} from 'react';
import {Pressable, Text, StyleSheet, ViewStyle} from 'react-native';
import Animated from 'react-native-reanimated';
import {Theme} from '../theme';
import {useHaptics} from '../hooks/useHaptics';
import {useSpringPress} from '../hooks/useSpringPress';

type MorphicButtonProps = {
  variant?: 'primary' | 'outline' | 'ghost';
  label: string;
  onPress: () => void;
  disabled?: boolean;
  disabledBackgroundColor?: string;
  compact?: boolean;
  style?: ViewStyle;
  leadingIcon?: React.ReactNode;
  accessibilityLabel?: string;
  haptics?: boolean;
};

export default function MorphicButton({
  variant = 'primary',
  label,
  onPress,
  disabled = false,
  disabledBackgroundColor,
  compact = false,
  style,
  leadingIcon,
  accessibilityLabel = label,
  haptics = true,
}: MorphicButtonProps) {
  const {animatedStyle, onPressIn, onPressOut} = useSpringPress(0.96);
  const playHaptic = useHaptics();

  const handlePress = useCallback(() => {
    if (disabled) {
      return;
    }
    if (haptics) {
      playHaptic();
    }
    onPress();
  }, [disabled, haptics, onPress, playHaptic]);

  const variantStyles = getVariantStyles(variant, disabled);

  return (
    <Animated.View style={[animatedStyle, !compact && styles.fullWidth, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{disabled}}
        onPress={handlePress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        disabled={disabled}
        style={[
          styles.button,
          variantStyles.button,
          disabled && disabledBackgroundColor
            ? {backgroundColor: disabledBackgroundColor, opacity: 1}
            : undefined,
          compact && styles.compact,
        ]}>
        {leadingIcon}
        <Text style={[styles.label, variantStyles.label]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function getVariantStyles(variant: string, disabled: boolean) {
  const opacity = disabled ? 0.4 : 1;

  switch (variant) {
    case 'outline':
      return {
        button: {
          backgroundColor: 'transparent',
          borderWidth: 1.5,
          borderColor: Theme.colors.orange,
          opacity,
        },
        label: {
          color: Theme.colors.orange,
        },
      };
    case 'ghost':
      return {
        button: {
          backgroundColor: 'transparent',
          borderWidth: 0,
          opacity,
        },
        label: {
          color: Theme.colors.white,
        },
      };
    default:
      return {
        button: {
          backgroundColor: Theme.colors.orange,
          borderWidth: 0,
          opacity,
        },
        label: {
          color: Theme.colors.white,
        },
      };
  }
}

const styles = StyleSheet.create({
  fullWidth: {
    width: '100%',
  },
  button: {
    borderRadius: Theme.borderRadius.pill,
    paddingVertical: 14,
    paddingHorizontal: Theme.spacing.xl,
    minHeight: 48,
    flexDirection: 'row',
    gap: Theme.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    alignSelf: 'flex-start',
  },
  label: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    flexShrink: 1,
    textAlign: 'center',
  },
});
