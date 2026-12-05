import React, {useEffect, useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {Theme} from '../theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

type FloatIconProps = {
  size?: number;
  /** Expanded split-pill layout (listening / recording UI). */
  active?: boolean;
  listening?: boolean;
  voiceLevel?: number;
};

function clamp(value: number, min: number, max: number) {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

function smoothLevel(level: number) {
  'worklet';
  const gated = level > 0.06 ? level : 0;
  return gated * gated * (3 - 2 * gated);
}

function buildVoicePath(
  width: number,
  height: number,
  level: number,
  phase: number,
  phaseOffset: number,
) {
  'worklet';

  const midY = height / 2;
  const leftPad = 5;
  const rightPad = width - 5;
  const amplitude = smoothLevel(level) * height * 0.24;
  const span = rightPad - leftPad;
  const segments = 8;
  const theta = (phase + phaseOffset) * Math.PI * 2;

  if (amplitude <= 0.35) {
    return `M ${leftPad} ${midY} L ${rightPad} ${midY}`;
  }

  let path = `M ${leftPad} ${midY}`;

  for (let index = 1; index <= segments; index += 1) {
    const progress = index / segments;
    const x = leftPad + span * progress;
    const wobble =
      Math.sin(theta + progress * 7.1) * 0.72 +
      Math.sin(theta * 1.37 + progress * 11.4) * 0.28;
    const y = midY + wobble * amplitude;
    const controlX = leftPad + span * (progress - 0.5 / segments);
    const controlWobble =
      Math.sin(theta * 0.91 + progress * 9.6) * 0.68 +
      Math.cos(theta * 1.18 + progress * 14.2) * 0.22;
    const controlY = midY + controlWobble * amplitude * 0.88;

    path += ` Q ${controlX} ${controlY} ${x} ${y}`;
  }

  return path;
}

const WAVE_SPRING = {
  damping: 18,
  stiffness: 220,
  mass: 0.45,
};

const IDLE_SPRING = {
  damping: 22,
  stiffness: 180,
  mass: 0.5,
};

export default function FloatIcon({
  size = 48,
  active = false,
  listening = false,
  voiceLevel = 0,
}: FloatIconProps) {
  const splitProgress = useSharedValue(active ? 1 : 0);
  const wavePhase = useSharedValue(0);
  const wavePhaseAlt = useSharedValue(0.33);
  const displayLevel = useSharedValue(0);

  useEffect(() => {
    splitProgress.value = withSpring(active ? 1 : 0, active ? WAVE_SPRING : IDLE_SPRING);
  }, [active, splitProgress]);

  useEffect(() => {
    if (!listening) {
      cancelAnimation(wavePhase);
      cancelAnimation(wavePhaseAlt);
      cancelAnimation(displayLevel);
      displayLevel.value = withTiming(0, {
        duration: 340,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }

    const normalizedLevel = Math.min(Math.max(voiceLevel, 0), 1);
    const targetLevel = Math.max(normalizedLevel, 0.14);
    displayLevel.value = withSpring(targetLevel, {
      ...WAVE_SPRING,
      stiffness: 160,
    });
  }, [listening, voiceLevel, displayLevel]);

  useEffect(() => {
    if (!listening) {
      wavePhase.value = withTiming(0, {
        duration: 420,
        easing: Easing.out(Easing.cubic),
      });
      wavePhaseAlt.value = withTiming(0, {
        duration: 420,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }

    cancelAnimation(wavePhase);
    cancelAnimation(wavePhaseAlt);

    wavePhase.value = withRepeat(
      withTiming(1, {
        duration: 2800,
        easing: Easing.linear,
      }),
      -1,
      false,
    );

    wavePhaseAlt.value = withRepeat(
      withTiming(1, {
        duration: 3600,
        easing: Easing.linear,
      }),
      -1,
      false,
    );
  }, [listening, wavePhase, wavePhaseAlt]);

  const expandedWidth = useMemo(() => Math.round(size * 2.5), [size]);
  const expandedHeight = useMemo(() => Math.round(size * 1.08), [size]);
  const sideWidth = useMemo(() => Math.round(size * 0.54), [size]);
  const centerWidth = useMemo(() => Math.round(size * 1.04), [size]);
  const segmentHeight = useMemo(() => Math.round(size * 0.92), [size]);
  const centerHeight = useMemo(() => Math.round(size * 0.96), [size]);
  const voiceWidth = useMemo(() => Math.round(size * 0.48), [size]);
  const voiceHeight = useMemo(() => Math.round(size * 0.22), [size]);

  const leftStyle = useAnimatedStyle(() => ({
    transform: [
      {translateX: -splitProgress.value * size * 0.56},
      {scale: 0.82 + splitProgress.value * 0.18},
    ],
    opacity: 0.18 + splitProgress.value * 0.82,
  }));

  const rightStyle = useAnimatedStyle(() => ({
    transform: [
      {translateX: splitProgress.value * size * 0.56},
      {scale: 0.82 + splitProgress.value * 0.18},
    ],
    opacity: 0.18 + splitProgress.value * 0.82,
  }));

  const centerStyle = useAnimatedStyle(() => ({
    transform: [{scale: 1 - splitProgress.value * 0.02}],
  }));

  const voiceAnimatedProps = useAnimatedProps(() => ({
    d: buildVoicePath(
      voiceWidth,
      voiceHeight,
      clamp(displayLevel.value, 0, 1),
      wavePhase.value,
      0,
    ),
  }));

  const voiceGhostAnimatedProps = useAnimatedProps(() => ({
    d: buildVoicePath(
      voiceWidth,
      voiceHeight,
      clamp(displayLevel.value * 0.72, 0, 1),
      wavePhaseAlt.value,
      0.18,
    ),
  }));

  const straightLineStyle = useAnimatedStyle(() => {
    const waveMix = clamp(displayLevel.value * 4, 0, 1);
    return {opacity: 1 - waveMix};
  });

  const activeLineStyle = useAnimatedStyle(() => {
    const waveMix = clamp((displayLevel.value - 0.05) * 3.2, 0, 1);
    return {opacity: waveMix};
  });

  return (
    <View
      pointerEvents="none"
      style={[
        styles.root,
        {
          width: expandedWidth,
          height: expandedHeight,
        },
      ]}>
      <Animated.View
        style={[
          styles.sideSegment,
          {
            width: sideWidth,
            height: segmentHeight,
            borderRadius: segmentHeight / 2,
            left: (expandedWidth - sideWidth) / 2,
          },
          leftStyle,
        ]}>
        <View style={styles.segmentCore} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sideSegment,
          {
            width: sideWidth,
            height: segmentHeight,
            borderRadius: segmentHeight / 2,
            left: (expandedWidth - sideWidth) / 2,
          },
          rightStyle,
        ]}>
        <View style={styles.segmentCore} />
      </Animated.View>

      <Animated.View
        style={[
          styles.centerSegment,
          {
            width: centerWidth,
            height: centerHeight,
            borderRadius: centerHeight / 2,
            left: (expandedWidth - centerWidth) / 2,
            top: (expandedHeight - centerHeight) / 2,
          },
          centerStyle,
        ]}>
        <View
          style={[
            styles.voiceWrap,
            {
              width: voiceWidth,
              height: voiceHeight,
              marginTop: size * 0.06,
            },
          ]}>
          <Animated.View style={[styles.lineLayer, straightLineStyle]}>
            <Svg
              width={voiceWidth}
              height={voiceHeight}
              viewBox={`0 0 ${voiceWidth} ${voiceHeight}`}>
              <Path
                d={`M 5 ${voiceHeight / 2} L ${voiceWidth - 5} ${
                  voiceHeight / 2
                }`}
                stroke="#F4F2EC"
                strokeWidth={2}
                strokeLinecap="round"
                opacity={0.9}
              />
            </Svg>
          </Animated.View>

          <Animated.View style={[styles.lineLayer, activeLineStyle]}>
            <Svg
              width={voiceWidth}
              height={voiceHeight}
              viewBox={`0 0 ${voiceWidth} ${voiceHeight}`}>
              <AnimatedPath
                animatedProps={voiceGhostAnimatedProps}
                stroke="#F4F2EC"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                opacity={0.32}
              />
              <AnimatedPath
                animatedProps={voiceAnimatedProps}
                stroke="#F4F2EC"
                strokeWidth={2.1}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </Svg>
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  sideSegment: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#181818',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: {width: 0, height: 5},
    elevation: 2,
  },
  centerSegment: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#151515',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: Theme.colors.orange,
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: {width: 0, height: 6},
    elevation: 4,
  },
  segmentCore: {
    width: '24%',
    height: '24%',
    borderRadius: 999,
    backgroundColor: 'rgba(244, 242, 236, 0.18)',
  },

  voiceWrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  lineLayer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
