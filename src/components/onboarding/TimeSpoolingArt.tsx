import React, {memo, useEffect, useRef} from 'react';
import Svg, {G, Path, type GProps} from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedProps,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {useReducedMotion} from '../../hooks/useReducedMotion';
import {Theme} from '../../theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedGroup = Animated.createAnimatedComponent(
  G as unknown as React.ComponentClass<GProps & {matrix?: number[]}>,
);
const RIBBON =
  'M-16 104 H57 C89 104 104 88 100 67 C96 47 75 47 69 64 C59 93 107 119 109 155 C111 188 83 209 99 224 C110 234 138 229 162 218';
const RIBBON_LENGTH = 426;
const PAPER = '#F7EEE0';
const PAPER_EDGE = '#DED0BC';
const FOLD = '#B8680E';

function TimeSpoolingArt({settledHours}: {settledHours: number}) {
  const reducedMotion = useReducedMotion();
  const intro = useSharedValue(1);
  const fold = useSharedValue(0);
  const previousHours = useRef(settledHours);
  const playedIntro = useRef(false);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(intro);
      cancelAnimation(fold);
      intro.value = 1;
      fold.value = 0;
    } else if (!playedIntro.current) {
      intro.value = 0;
      intro.value = withTiming(1, {
        duration: 600,
        easing: Easing.out(Easing.cubic),
      });
    }
    playedIntro.current = true;
    return () => {
      cancelAnimation(intro);
      cancelAnimation(fold);
    };
  }, [fold, intro, reducedMotion]);

  useEffect(() => {
    if (previousHours.current !== settledHours && !reducedMotion) {
      cancelAnimation(intro);
      intro.value = 1;
      fold.value = withSequence(
        withTiming(1, {duration: 85, easing: Easing.in(Easing.quad)}),
        withTiming(0, {duration: 135, easing: Easing.out(Easing.cubic)}),
      );
    }
    previousHours.current = settledHours;
  }, [fold, intro, reducedMotion, settledHours]);

  const strokes = useAnimatedProps(() => ({
    opacity: 0.28 + 0.46 * (1 - intro.value),
    matrix: [1, 0, 0, 1, -19 * (1 - intro.value) + 8 * fold.value, 0],
  }));
  const ribbon = useAnimatedProps(() => ({
    strokeDashoffset: RIBBON_LENGTH * (1 - intro.value + 0.12 * fold.value),
  }));
  const calendar = useAnimatedProps(() => {
    const opening = interpolate(intro.value, [0, 0.3, 1], [0, 0, 1]);
    const lift = Math.max(1 - opening, fold.value);
    return {
      matrix: [1 - 0.17 * lift, 0, -0.11 * lift, 1, 73 * lift, -14 * lift],
    };
  });

  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 360 260"
      preserveAspectRatio="none">
      <AnimatedGroup
        animatedProps={strokes}
        fill="none"
        stroke={PAPER}
        strokeLinecap="round"
        strokeWidth="1.4">
        <Path d="M0 66h15m8 0h24m9 0h13m8 0h9 M-6 78h31m8 0h12m8 0h18 M0 91h11m8 0h34m8 0h12 M0 118h24m8 0h24 M-4 130h13m8 0h19m8 0h19 M2 142h25m8 0h16" />
      </AnimatedGroup>
      <AnimatedPath
        animatedProps={ribbon}
        d={RIBBON}
        fill="none"
        stroke={Theme.colors.orange}
        strokeWidth="13"
        strokeDasharray={[RIBBON_LENGTH, RIBBON_LENGTH]}
      />
      <Path
        d="M109 233c22 13 61 13 93 8l71-13 62-19"
        fill="none"
        stroke={Theme.colors.border}
        strokeWidth="1"
      />
      <Path d="M124 51h193l12 17v145l-27 23H124Z" fill={FOLD} />
      <Path d="M115 48h198l10 17v144l-25 24H115Z" fill={PAPER_EDGE} />
      <Path d="M114 45h196v156l-27 27H114Z" fill={PAPER} />
      <AnimatedGroup animatedProps={calendar}>
        <Path d="M114 45h196v156l-27 27H114Z" fill={PAPER} />
        <Path d="M114 45h196v31H114Z" fill={Theme.colors.orange} />
        <Path
          d="M142 37v16m136-16v16"
          stroke={Theme.colors.surfaceSecondary}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <Path d="M283 228v-27h27Z" fill={PAPER_EDGE} />
        <Path
          d="M124 77h176m-176 142h148"
          stroke={PAPER_EDGE}
          strokeWidth="1"
        />
      </AnimatedGroup>
    </Svg>
  );
}

export default memo(TimeSpoolingArt);
