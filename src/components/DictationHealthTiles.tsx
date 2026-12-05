import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {Keyboard, Layers, X, type LucideIcon} from 'lucide-react-native';
import {Theme} from '../theme';
import {useDictationHealth} from '../hooks/useDictationHealth';
import {useHaptics} from '../hooks/useHaptics';
import {useReducedMotion} from '../hooks/useReducedMotion';
import {useSpringPress} from '../hooks/useSpringPress';
import type {RootStackParamList} from '../navigation/types';
import type {DictationFeature} from '../services/dictationHealth';

type TileCopy = {
  title: string;
  description: string;
  route: keyof RootStackParamList;
  Icon: LucideIcon;
  fixLabel: string;
  fixAccessibilityLabel: string;
  dismissAccessibilityLabel: string;
};

const TILE_COPY: Record<DictationFeature, TileCopy> = {
  floatingPill: {
    title: 'Floating pill is off',
    description:
      'Turn the Humm button back on so it can appear over your apps.',
    route: 'FloatingPillRepair',
    Icon: Layers,
    fixLabel: 'Fix it',
    fixAccessibilityLabel: 'Fix floating pill',
    dismissAccessibilityLabel: 'Hide floating pill alert',
  },
  keyboard: {
    title: 'Humm keyboard is off',
    description: 'Turn the Humm keyboard back on to type with your voice.',
    route: 'ManageHummKeyboard',
    Icon: Keyboard,
    fixLabel: 'Fix it',
    fixAccessibilityLabel: 'Fix Humm keyboard',
    dismissAccessibilityLabel: 'Hide keyboard alert',
  },
};

const ENTER_DURATION = 220;
const EXIT_DURATION = 140;
const STAGGER_MS = 60;
const ENTER_OFFSET = -8;
const EXIT_OFFSET = -6;

function enterEasing() {
  return Easing.bezier(...Theme.motion.easing.outCubic);
}

type DictationHealthTileProps = {
  feature: DictationFeature;
  index: number;
  onDismiss: () => void;
  onFix: () => void;
};

export function DictationHealthTile({
  feature,
  index,
  onDismiss,
  onFix,
}: DictationHealthTileProps) {
  const copy = TILE_COPY[feature];
  const reducedMotion = useReducedMotion();
  const playHaptic = useHaptics();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(ENTER_OFFSET);
  const [exiting, setExiting] = useState(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    animatedStyle: pressStyle,
    onPressIn,
    onPressOut,
  } = useSpringPress(0.94);

  useEffect(() => {
    const delay = reducedMotion ? 0 : index * STAGGER_MS;
    const duration = reducedMotion ? 0 : ENTER_DURATION;
    const easing = enterEasing();
    opacity.value = withDelay(delay, withTiming(1, {duration, easing}));
    translateY.value = withDelay(delay, withTiming(0, {duration, easing}));
  }, [index, opacity, reducedMotion, translateY]);

  useEffect(
    () => () => {
      if (exitTimer.current) {
        clearTimeout(exitTimer.current);
      }
    },
    [],
  );

  const handleDismiss = useCallback(() => {
    if (exiting) {
      return;
    }
    setExiting(true);
    playHaptic();
    const duration = reducedMotion ? 0 : EXIT_DURATION;
    opacity.value = withTiming(0, {duration});
    translateY.value = withTiming(EXIT_OFFSET, {duration});
    exitTimer.current = setTimeout(onDismiss, duration);
  }, [exiting, onDismiss, opacity, playHaptic, reducedMotion, translateY]);

  const handleFix = useCallback(() => {
    playHaptic();
    onFix();
  }, [onFix, playHaptic]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{translateY: translateY.value}],
  }));

  const Icon = copy.Icon;

  return (
    <Animated.View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[styles.tile, animatedStyle]}>
      <View style={styles.iconWrap}>
        <Icon size={17} color={Theme.colors.textPrimary} strokeWidth={2} />
      </View>

      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.title}>
          {copy.title}
        </Text>
        <Text numberOfLines={2} style={styles.description}>
          {copy.description}
        </Text>
      </View>

      <Animated.View style={pressStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.fixAccessibilityLabel}
          hitSlop={4}
          onPress={handleFix}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          style={styles.fixButton}>
          <Text style={styles.fixLabel}>{copy.fixLabel}</Text>
        </Pressable>
      </Animated.View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.dismissAccessibilityLabel}
        hitSlop={6}
        onPress={handleDismiss}
        style={({pressed}) => [
          styles.dismissButton,
          pressed && styles.dismissButtonPressed,
        ]}>
        <X size={13} color={Theme.colors.textSecondary} strokeWidth={2.5} />
      </Pressable>
    </Animated.View>
  );
}

export default function DictationHealthTiles() {
  const {issues, dismiss} = useDictationHealth();

  if (issues.length === 0) {
    return null;
  }

  return <DictationHealthList issues={issues} onDismiss={dismiss} />;
}

function DictationHealthList({
  issues,
  onDismiss,
}: {
  issues: DictationFeature[];
  onDismiss: (feature: DictationFeature) => void;
}) {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <View accessibilityLiveRegion="polite" style={styles.list}>
      {issues.map((feature, index) => (
        <DictationHealthTile
          key={feature}
          feature={feature}
          index={index}
          onDismiss={() => onDismiss(feature)}
          onFix={() => navigation.navigate(TILE_COPY[feature].route)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    marginTop: Theme.spacing.lg,
    gap: Theme.spacing.lg,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
    paddingVertical: 10,
    paddingLeft: Theme.spacing.md,
    paddingRight: 10,
    minHeight: 72,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
    ...Theme.shadows.morphicOuter,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.surfaceSecondary,
  },
  copy: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 13,
    color: Theme.colors.textPrimary,
  },
  description: {
    fontFamily: Theme.typography.inter,
    fontSize: 12,
    lineHeight: 16,
    color: Theme.colors.textSecondary,
  },
  dismissButton: {
    position: 'absolute',
    top: -9,
    right: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Theme.shadows.morphicInner,
  },
  dismissButtonPressed: {
    backgroundColor: Theme.colors.border,
  },
  fixButton: {
    height: 28,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.borderRadius.pill,
    backgroundColor: Theme.colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixLabel: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 12,
    color: Theme.colors.background,
  },
});
