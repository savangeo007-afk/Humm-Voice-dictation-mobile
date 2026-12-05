import React, {useCallback} from 'react';
import {
  View,
  TextInput,
  Text,
  StyleSheet,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  interpolateColor,
} from 'react-native-reanimated';
import {Theme} from '../theme';

type MorphicInputProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  editable?: boolean;
  maxLength?: number;
  style?: StyleProp<ViewStyle>;
};

const AnimatedView = Animated.View;

export default function MorphicInput({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  keyboardType,
  multiline = false,
  editable = true,
  maxLength,
  style,
}: MorphicInputProps) {
  const focusProgress = useSharedValue(0);

  const handleFocus = useCallback(() => {
    focusProgress.value = withSpring(1, Theme.spring);
  }, [focusProgress]);

  const handleBlur = useCallback(() => {
    focusProgress.value = withSpring(0, Theme.spring);
  }, [focusProgress]);

  const borderStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      focusProgress.value,
      [0, 1],
      [Theme.colors.border, Theme.colors.orange],
    ),
  }));

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.label}>{label}</Text>
      <AnimatedView style={[styles.inputWrapper, borderStyle]}>
        <TextInput
          accessibilityLabel={label}
          style={[styles.input, multiline && styles.multiline]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Theme.colors.textSecondary}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          multiline={multiline}
          editable={editable}
          maxLength={maxLength}
          onFocus={handleFocus}
          onBlur={handleBlur}
          selectionColor={Theme.colors.orange}
        />
      </AnimatedView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  label: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    color: Theme.colors.textSecondary,
    marginBottom: Theme.spacing.sm,
  },
  inputWrapper: {
    backgroundColor: Theme.colors.surface,
    borderRadius: Theme.borderRadius.default,
    borderWidth: 1,
  },
  input: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  multiline: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
});
