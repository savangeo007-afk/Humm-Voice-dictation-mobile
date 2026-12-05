import React, {useEffect} from 'react';
import Svg, {G, Path, type GProps} from 'react-native-svg';
import Animated, {
  Easing,
  interpolate,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {Theme} from '../theme';
import {useReducedMotion} from '../hooks/useReducedMotion';

// react-native-svg turns transform props into a native `matrix` prop during
// render, so Reanimated has to animate that six-number matrix directly.
const AnimatedG = Animated.createAnimatedComponent(
  G as unknown as React.ComponentClass<GProps & {matrix?: number[]}>,
);

const WHITE = Theme.colors.white;
const SPINE_X = 120;

/**
 * The right-hand page of the book: outline plus a few ruled lines.
 * A mirrored copy of this group is used for the left page, which guarantees
 * that a turned page lands exactly on top of the static left page.
 */
function Page({backdrop}: {backdrop?: string}) {
  return (
    <G>
      <Path
        d="M 120 48 C 142 38 166 37 190 44 L 182 114 C 159 108 138 110 120 119 Z"
        stroke={WHITE}
        strokeWidth={1.2}
        // The turning leaf is filled with the card colour so it hides the
        // static page underneath while it lifts, the way paper would.
        fill={backdrop ?? 'none'}
        opacity={0.75}
      />
      <G
        stroke={WHITE}
        strokeWidth={1}
        strokeLinecap="round"
        fill="none"
        opacity={0.38}>
        <Path d="M 130 61 C 146 56 164 55 181 59" />
        <Path d="M 131 71 C 147 66 165 65 182 69" />
        <Path d="M 132 81 C 148 76 164 75 181 79" />
        <Path d="M 133 91 C 147 87 161 87 175 90" />
        <Path d="M 134 101 C 144 98 154 98 165 100" />
      </G>
    </G>
  );
}

type EmptyDictionaryArtProps = {
  width?: number;
  height?: number;
};

export default function EmptyDictionaryArt({
  width = 220,
  height = 138,
}: EmptyDictionaryArtProps) {
  const reducedMotion = useReducedMotion();
  const turn = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      turn.value = 0;
      return;
    }

    turn.value = 0;
    turn.value = withRepeat(
      withSequence(
        // Hold on the right page, sweep the leaf over, then rest on the left.
        withTiming(0, {duration: 500, easing: Easing.linear}),
        withTiming(1, {duration: 2100, easing: Easing.inOut(Easing.cubic)}),
        withDelay(900, withTiming(0, {duration: 0})),
      ),
      -1,
      false,
    );
  }, [reducedMotion, turn]);

  const pageProps = useAnimatedProps(() => {
    const progress = turn.value;
    const angle = progress * Math.PI;
    const scaleX = Math.cos(angle);
    const lift = -7 * Math.sin(angle);

    return {
      // Horizontal foreshortening around the spine, plus a small lift so the
      // leaf appears to rise off the book as it passes the centre.
      matrix: [scaleX, 0, 0, 1, SPINE_X - SPINE_X * scaleX, lift],
      // Fade at both ends: the leaf is coincident with a static page there,
      // so this hides the instant reset without a visible pop.
      opacity: interpolate(progress, [0, 0.055, 0.945, 1], [0, 1, 1, 0]),
    };
  });

  return (
    <Svg
      accessible
      accessibilityLabel="Animated open dictionary with a page turning by itself"
      width={width}
      height={height}
      viewBox="0 0 240 150">
      {/* Covers */}
      <Path
        d="M 120 42 C 94 30 64 30 36 40 L 46 122 C 74 113 99 115 120 126 Z"
        stroke={WHITE}
        strokeWidth={1.4}
        strokeLinejoin="round"
        fill="none"
        opacity={0.9}
      />
      <Path
        d="M 120 42 C 146 30 176 30 204 40 L 194 122 C 166 113 141 115 120 126 Z"
        stroke={WHITE}
        strokeWidth={1.4}
        strokeLinejoin="round"
        fill="none"
        opacity={0.9}
      />

      {/* Page block under the top leaves */}
      <Path
        d="M 56 118 C 80 112 101 114 120 123"
        stroke={WHITE}
        strokeWidth={1}
        strokeLinecap="round"
        fill="none"
        opacity={0.3}
      />
      <Path
        d="M 184 118 C 160 112 139 114 120 123"
        stroke={WHITE}
        strokeWidth={1}
        strokeLinecap="round"
        fill="none"
        opacity={0.3}
      />

      {/* Static left and right pages */}
      <G transform="matrix(-1 0 0 1 240 0)">
        <Page />
      </G>
      <Page />

      {/* Gutter */}
      <Path
        d="M 120 44 L 120 124"
        stroke={WHITE}
        strokeWidth={1.4}
        strokeLinecap="round"
        opacity={0.9}
      />

      {/* Leaf turning from right to left */}
      <AnimatedG animatedProps={pageProps}>
        <Page backdrop={Theme.colors.surface} />
      </AnimatedG>
    </Svg>
  );
}
