import React, {useCallback, useEffect} from 'react';
import {StyleSheet, View, type LayoutChangeEvent} from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {ChevronRight} from 'lucide-react-native';
import {Theme} from '../theme';
import {useReducedMotion} from '../hooks/useReducedMotion';

const ACCENT = Theme.colors.orange;
const WAND_COLOR = '#F4F4F4';
const STAGE_WIDTH = 180;
const STAGE_HEIGHT = 140;

// Long, gentle deceleration – reads as expensive and deliberate.
const ENTER_EASING = Easing.bezier(0.16, 1, 0.3, 1);
const CAST_EASING = Easing.inOut(Easing.quad);

// Four-point star with concave sides, matching the wand sparkles.
const SPARKLE_PATH =
  'M12 1.4 C12.9 7.2 16.8 11.1 22.6 12 C16.8 12.9 12.9 16.8 12 22.6 C11.1 16.8 7.2 12.9 1.4 12 C7.2 11.1 11.1 7.2 12 1.4 Z';

const TRIGGER_WIDTHS = [46, 58, 50];
const SNIPPET_WIDTHS = [84, 68, 96];

type AnimationProps = {
  active: boolean;
  reducedMotion: boolean;
};

type EmptyContextsArtProps = {
  /**
   * When the screen becomes visible the wand cast is (re)played. Keeping this
   * in sync with the tab means the animation is never wasted on a hidden tab.
   */
  active?: boolean;
};

type SparkleProps = AnimationProps & {
  left: number;
  top: number;
  size: number;
  rotation: number;
  delay: number;
};

function Sparkle({
  left,
  top,
  size,
  rotation,
  delay,
  active,
  reducedMotion,
}: SparkleProps) {
  const twinkle = useSharedValue(reducedMotion ? 0.55 : 0);

  useEffect(() => {
    if (reducedMotion) {
      twinkle.value = 0.55;
      return;
    }
    if (!active) {
      cancelAnimation(twinkle);
      twinkle.value = 0;
      return;
    }

    twinkle.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {duration: 1800, easing: Easing.inOut(Easing.sin)}),
        -1,
        true,
      ),
    );

    return () => cancelAnimation(twinkle);
  }, [active, delay, reducedMotion, twinkle]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.5 + twinkle.value * 0.5,
    transform: [
      {rotate: `${rotation}deg`},
      {scale: 0.9 + twinkle.value * 0.22},
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.sparkle,
        {left, top, width: size, height: size},
        animatedStyle,
      ]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={SPARKLE_PATH} fill={ACCENT} />
      </Svg>
    </Animated.View>
  );
}

type BurstMoteProps = {
  angle: number;
  distance: number;
  burst: SharedValue<number>;
  reducedMotion: boolean;
};

/**
 * A single spark thrown outwards when the wand finishes its cast.
 */
function BurstMote({angle, distance, burst, reducedMotion}: BurstMoteProps) {
  const animatedStyle = useAnimatedStyle(() => {
    const travel = interpolate(
      burst.value,
      [0.04, 0.6],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity: interpolate(
        travel,
        [0, 0.15, 1],
        [0, 0.9, 0],
        Extrapolation.CLAMP,
      ),
      transform: [
        {translateX: Math.cos(angle) * distance * travel},
        {translateY: Math.sin(angle) * distance * travel},
        {scale: interpolate(travel, [0, 0.2, 1], [0.3, 1, 0.25])},
      ],
    };
  });

  if (reducedMotion) {
    return null;
  }

  return (
    <Animated.View pointerEvents="none" style={[styles.mote, animatedStyle]} />
  );
}

type SkeletonContextCardProps = AnimationProps & {
  index: number;
};

/**
 * A placeholder row shaped exactly like a saved context card, so the empty
 * state already teaches the layout the user is about to fill.
 */
function SkeletonContextCard({
  index,
  active,
  reducedMotion,
}: SkeletonContextCardProps) {
  const reveal = useSharedValue(reducedMotion ? 1 : 0);
  const shimmer = useSharedValue(0);
  const cardWidth = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(shimmer);
      reveal.value = 1;
      shimmer.value = 0;
      return;
    }
    if (!active) {
      cancelAnimation(reveal);
      cancelAnimation(shimmer);
      reveal.value = 0;
      shimmer.value = 0;
      return;
    }

    reveal.value = withDelay(
      1020 + index * 140,
      withTiming(1, {duration: 560, easing: ENTER_EASING}),
    );
    shimmer.value = withDelay(
      1500 + index * 140,
      withRepeat(
        withTiming(1, {duration: 1800, easing: Easing.linear}),
        -1,
        false,
      ),
    );

    return () => {
      cancelAnimation(reveal);
      cancelAnimation(shimmer);
    };
  }, [active, index, reducedMotion, reveal, shimmer]);

  const revealStyle = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [
      {translateY: interpolate(reveal.value, [0, 1], [18, 0])},
      {scale: interpolate(reveal.value, [0, 1], [0.97, 1])},
    ],
  }));

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          shimmer.value,
          [0, 1],
          [-80, cardWidth.value + 80],
        ),
      },
      {skewX: '-16deg'},
    ],
  }));

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      cardWidth.value = event.nativeEvent.layout.width;
    },
    [cardWidth],
  );

  return (
    <Animated.View
      onLayout={handleLayout}
      style={[styles.card, revealStyle]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View style={styles.cardRow}>
        <View style={styles.mapping}>
          <View
            style={[
              styles.bar,
              styles.triggerBar,
              {width: TRIGGER_WIDTHS[index]},
            ]}
          />
          <ChevronRight
            size={15}
            color={Theme.colors.textSecondary}
            style={styles.arrow}
          />
          <View
            style={[
              styles.bar,
              styles.snippetBar,
              {width: SNIPPET_WIDTHS[index]},
            ]}
          />
        </View>
        <View style={styles.actions}>
          <View style={[styles.actionDot, styles.actionDotStrong]} />
          <View style={styles.actionDot} />
        </View>
      </View>
      <Animated.View
        pointerEvents="none"
        style={[styles.shimmer, shimmerStyle]}>
        <View style={styles.shimmerCore} />
      </Animated.View>
    </Animated.View>
  );
}

export default function EmptyContextsArt({
  active = true,
}: EmptyContextsArtProps) {
  const reducedMotion = useReducedMotion();
  const intro = useSharedValue(0);
  const tilt = useSharedValue(0);
  const lift = useSharedValue(0);
  const float = useSharedValue(0);
  const burst = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(intro);
      cancelAnimation(tilt);
      cancelAnimation(lift);
      cancelAnimation(float);
      cancelAnimation(burst);
      intro.value = 1;
      tilt.value = 0;
      lift.value = 0;
      float.value = 0;
      burst.value = 1;
      return;
    }

    if (!active) {
      cancelAnimation(intro);
      cancelAnimation(tilt);
      cancelAnimation(lift);
      cancelAnimation(float);
      cancelAnimation(burst);
      intro.value = 0;
      tilt.value = 0;
      lift.value = 0;
      float.value = 0;
      burst.value = 0;
      return;
    }

    // 1. The wand drifts in.
    intro.value = withTiming(1, {duration: 460, easing: ENTER_EASING});

    // 2. A two-beat flourish: draw back, sweep towards the cards, then a
    //    springy settle. Separate lift adds depth to the arc.
    tilt.value = withDelay(
      420,
      withSequence(
        withTiming(-9, {duration: 240, easing: CAST_EASING}),
        withTiming(12, {duration: 260, easing: CAST_EASING}),
        withSpring(0, {damping: 10, stiffness: 150, mass: 0.7}),
      ),
    );
    lift.value = withDelay(
      420,
      withSequence(
        withTiming(-5, {duration: 240, easing: CAST_EASING}),
        withTiming(4, {duration: 260, easing: CAST_EASING}),
        withSpring(0, {damping: 10, stiffness: 150, mass: 0.7}),
      ),
    );

    // 3. The spell lands: glow flare, expanding rings, escaping sparks.
    burst.value = withDelay(
      860,
      withTiming(1, {duration: 1100, easing: Easing.out(Easing.cubic)}),
    );

    // 4. A slow, weightless float keeps the scene alive without looping the
    //    full cast (which would feel restless).
    float.value = withDelay(
      2000,
      withRepeat(
        withTiming(1, {duration: 3200, easing: Easing.inOut(Easing.sin)}),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(intro);
      cancelAnimation(tilt);
      cancelAnimation(lift);
      cancelAnimation(float);
      cancelAnimation(burst);
    };
  }, [active, burst, float, intro, lift, reducedMotion, tilt]);

  const wandStyle = useAnimatedStyle(() => ({
    opacity: intro.value,
    transform: [
      {translateY: lift.value + float.value * 3},
      {rotate: `${tilt.value + float.value * 1.6}deg`},
      {scale: interpolate(intro.value, [0, 1], [0.86, 1])},
    ],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity:
      intro.value *
      interpolate(burst.value, [0, 0.12, 0.5, 1], [0.6, 1, 0.72, 0.6]),
    transform: [{scale: interpolate(burst.value, [0, 0.3, 1], [0.9, 1.15, 1])}],
  }));

  const ringOneStyle = useAnimatedStyle(() => {
    const travel = interpolate(
      burst.value,
      [0, 0.5],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity: interpolate(
        travel,
        [0, 0.1, 1],
        [0, 0.55, 0],
        Extrapolation.CLAMP,
      ),
      transform: [{scale: interpolate(travel, [0, 1], [0.35, 1.75])}],
    };
  });

  const ringTwoStyle = useAnimatedStyle(() => {
    const travel = interpolate(
      burst.value,
      [0.12, 0.7],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity: interpolate(
        travel,
        [0, 0.12, 1],
        [0, 0.32, 0],
        Extrapolation.CLAMP,
      ),
      transform: [{scale: interpolate(travel, [0, 1], [0.3, 2.05])}],
    };
  });

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Animated magic wand casting personal context cards into place"
      style={styles.container}>
      <View style={styles.stage}>
        <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]}>
          <Svg
            width={STAGE_WIDTH}
            height={STAGE_HEIGHT}
            viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}>
            <Defs>
              <RadialGradient id="hummContextsGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={ACCENT} stopOpacity={0.22} />
                <Stop offset="0.45" stopColor={ACCENT} stopOpacity={0.08} />
                <Stop offset="1" stopColor={ACCENT} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle
              cx={STAGE_WIDTH / 2}
              cy={STAGE_HEIGHT / 2}
              r={STAGE_WIDTH / 2}
              fill="url(#hummContextsGlow)"
            />
          </Svg>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.ring, ringOneStyle]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.ring, styles.ringTwo, ringTwoStyle]}
        />

        {!reducedMotion &&
          [0, 1, 2, 3, 4, 5].map(index => (
            <BurstMote
              key={index}
              angle={(Math.PI * 2 * index) / 6 - Math.PI / 2}
              distance={38 + (index % 3) * 7}
              burst={burst}
              reducedMotion={reducedMotion}
            />
          ))}

        <Animated.View style={[styles.wandWrap, wandStyle]}>
          <Svg
            width={STAGE_WIDTH}
            height={STAGE_HEIGHT}
            viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}>
            <G transform={`rotate(-45 ${STAGE_WIDTH / 2} ${STAGE_HEIGHT / 2})`}>
              {/* Wand body */}
              <Rect
                x={52}
                y={62}
                width={76}
                height={16}
                rx={8}
                stroke={WAND_COLOR}
                strokeWidth={6.5}
                fill="none"
              />
              {/* Filled tip */}
              <Rect
                x={108}
                y={62}
                width={20}
                height={16}
                rx={8}
                fill={WAND_COLOR}
              />
              {/* Band between body and tip */}
              <Line
                x1={108}
                y1={62}
                x2={108}
                y2={78}
                stroke={Theme.colors.background}
                strokeWidth={3.5}
              />
              {/* Faint accent glint */}
              <Line
                x1={64}
                y1={70}
                x2={80}
                y2={70}
                stroke={ACCENT}
                strokeWidth={2.4}
                strokeLinecap="round"
                opacity={0.5}
              />
            </G>
          </Svg>
        </Animated.View>

        <Sparkle
          left={36}
          top={22}
          size={26}
          rotation={-8}
          delay={120}
          active={active}
          reducedMotion={reducedMotion}
        />
        <Sparkle
          left={128}
          top={94}
          size={22}
          rotation={6}
          delay={420}
          active={active}
          reducedMotion={reducedMotion}
        />
        <Sparkle
          left={142}
          top={30}
          size={12}
          rotation={12}
          delay={260}
          active={active}
          reducedMotion={reducedMotion}
        />
        <Sparkle
          left={30}
          top={104}
          size={9}
          rotation={0}
          delay={600}
          active={active}
          reducedMotion={reducedMotion}
        />
      </View>

      <View style={styles.cards}>
        {[0, 1, 2].map(index => (
          <SkeletonContextCard
            key={index}
            index={index}
            active={active}
            reducedMotion={reducedMotion}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
  },
  stage: {
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    alignSelf: 'center',
  },
  glow: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  wandWrap: {
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
  },
  sparkle: {
    position: 'absolute',
  },
  ring: {
    position: 'absolute',
    left: (STAGE_WIDTH - 76) / 2,
    top: (STAGE_HEIGHT - 76) / 2,
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1.5,
    borderColor: ACCENT,
  },
  ringTwo: {
    borderWidth: 1,
  },
  mote: {
    position: 'absolute',
    left: STAGE_WIDTH / 2 - 3,
    top: STAGE_HEIGHT / 2 - 3,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: ACCENT,
  },
  cards: {
    marginTop: Theme.spacing.md,
    gap: Theme.spacing.md,
  },
  card: {
    minHeight: 52,
    justifyContent: 'center',
    paddingVertical: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.lg,
    borderRadius: Theme.borderRadius.default,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
    overflow: 'hidden',
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mapping: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
  },
  arrow: {
    opacity: 0.5,
  },
  bar: {
    height: 11,
    borderRadius: 6,
  },
  triggerBar: {
    backgroundColor: 'rgba(255,149,0,0.32)',
  },
  snippetBar: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.md,
    marginLeft: Theme.spacing.md,
  },
  actionDot: {
    width: 14,
    height: 14,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  actionDotStrong: {
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  shimmer: {
    position: 'absolute',
    top: -12,
    bottom: -12,
    width: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.045)',
  },
  shimmerCore: {
    flex: 1,
    marginHorizontal: 14,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
});
