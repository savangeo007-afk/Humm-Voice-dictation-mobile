import React, {useEffect} from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Stop,
  type GProps,
} from 'react-native-svg';
import Animated, {
  Easing,
  interpolate,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {useReducedMotion} from '../hooks/useReducedMotion';

// react-native-svg turns transform props into a native `matrix` prop during
// render, so Reanimated has to animate that six-number matrix directly.
const AnimatedG = Animated.createAnimatedComponent(
  G as unknown as React.ComponentClass<GProps & {matrix?: number[]}>,
);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

const ACCENT = '#FF9500';
const BEAM_CORE = '#FFC46B';
const CACTUS = '#4E6E5C';
const CACTUS_LIGHT = '#6E8F79';

type ArtProps = {
  reducedMotion: boolean;
};

type EmptyTranscriptionsArtProps = {
  width?: number;
  height?: number;
};

/**
 * Looping floating-saucer lights around the rim of the hull.
 */
function SaucerLight({
  cx,
  delay,
  reducedMotion,
}: ArtProps & {cx: number; delay: number}) {
  const pulse = useSharedValue(reducedMotion ? 0.5 : 0);

  useEffect(() => {
    if (reducedMotion) {
      pulse.value = 0.5;
      return;
    }
    pulse.value = 0;
    pulse.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {duration: 1400, easing: Easing.inOut(Easing.quad)}),
        -1,
        true,
      ),
    );
  }, [delay, pulse, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.3, 1]),
  }));

  return (
    <AnimatedG animatedProps={animatedProps}>
      <Circle cx={cx} cy={53} r={3.8} fill={ACCENT} opacity={0.16} />
      <Circle cx={cx} cy={53} r={1.8} fill={ACCENT} />
    </AnimatedG>
  );
}

/**
 * Specks of dust drifting up through the tractor beam.
 */
function BeamMote({
  cx,
  delay,
  reducedMotion,
}: ArtProps & {cx: number; delay: number}) {
  const progress = useSharedValue(reducedMotion ? 0.4 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 0.4;
      return;
    }
    progress.value = 0;
    progress.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {duration: 3000, easing: Easing.linear}),
        -1,
        false,
      ),
    );
  }, [delay, progress, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    cy: interpolate(progress.value, [0, 1], [142, 68]),
    opacity: interpolate(progress.value, [0, 0.12, 0.75, 1], [0, 0.9, 0.5, 0]),
  }));

  return (
    <AnimatedCircle
      animatedProps={animatedProps}
      cx={cx}
      cy={142}
      r={1.6}
      fill={BEAM_CORE}
    />
  );
}

/**
 * A ring of light sweeping down the beam towards the ground.
 */
function BeamRing({reducedMotion}: ArtProps) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, {duration: 3200, easing: Easing.out(Easing.quad)}),
      -1,
      false,
    );
  }, [progress, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    rx: interpolate(progress.value, [0, 1], [8, 40]),
    cy: interpolate(progress.value, [0, 1], [70, 146]),
    opacity: interpolate(progress.value, [0, 0.2, 1], [0, 0.45, 0]),
  }));

  return (
    <AnimatedEllipse
      animatedProps={animatedProps}
      cx={120}
      cy={70}
      ry={1.6}
      fill="none"
      stroke={BEAM_CORE}
      strokeWidth={1.1}
    />
  );
}

/**
 * Tiny desert star that softly twinkles in the night sky.
 */
function Star({
  cx,
  cy,
  size,
  delay,
  reducedMotion,
}: ArtProps & {cx: number; cy: number; size: number; delay: number}) {
  const twinkle = useSharedValue(reducedMotion ? 0.5 : 0);

  useEffect(() => {
    if (reducedMotion) {
      twinkle.value = 0.5;
      return;
    }
    twinkle.value = 0;
    twinkle.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {duration: 2400, easing: Easing.inOut(Easing.sin)}),
        -1,
        true,
      ),
    );
  }, [delay, reducedMotion, twinkle]);

  const animatedProps = useAnimatedProps(() => ({
    opacity: interpolate(twinkle.value, [0, 1], [0.18, 0.85]),
  }));

  return (
    <AnimatedG animatedProps={animatedProps}>
      <Path
        d={`M ${cx} ${cy - size} L ${cx} ${cy + size} M ${cx - size} ${cy} L ${
          cx + size
        } ${cy}`}
        stroke="#FFFFFF"
        strokeWidth={0.9}
        strokeLinecap="round"
      />
      <Circle cx={cx} cy={cy} r={0.9} fill="#FFFFFF" />
    </AnimatedG>
  );
}

/**
 * A lone tumbleweed rolling slowly across the empty desert floor.
 */
function Tumbleweed({reducedMotion}: ArtProps) {
  const progress = useSharedValue(reducedMotion ? 0.42 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 0.42;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, {duration: 10000, easing: Easing.linear}),
      -1,
      false,
    );
  }, [progress, reducedMotion]);

  const travelProps = useAnimatedProps(() => {
    const rotation = (progress.value * 720 * Math.PI) / 180;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const dx = progress.value * 42;
    const ox = 22;
    const oy = 147;

    return {
      matrix: [
        cos,
        sin,
        -sin,
        cos,
        ox - cos * ox + sin * oy + dx,
        oy - sin * ox - cos * oy,
      ],
      opacity: interpolate(
        progress.value,
        [0, 0.08, 0.88, 1],
        [0, 0.5, 0.5, 0],
      ),
    };
  });

  return (
    <AnimatedG animatedProps={travelProps}>
      <G transform="translate(22 147)">
        <Circle r={5} fill="none" stroke="#6B6B6B" strokeWidth={1} />
        <Path
          d="M -5 0 H 5 M -3 -4 L 3 4 M 3 -4 L -3 4"
          stroke="#6B6B6B"
          strokeWidth={0.85}
        />
      </G>
    </AnimatedG>
  );
}

export default function EmptyTranscriptionsArt({
  width = 220,
  height = 165,
}: EmptyTranscriptionsArtProps) {
  const reducedMotion = useReducedMotion();
  const hover = useSharedValue(reducedMotion ? 0.5 : 0);
  const beam = useSharedValue(reducedMotion ? 0.5 : 0);

  useEffect(() => {
    if (reducedMotion) {
      hover.value = 0.5;
      beam.value = 0.5;
      return;
    }

    hover.value = 0;
    hover.value = withRepeat(
      withTiming(1, {duration: 2600, easing: Easing.inOut(Easing.sin)}),
      -1,
      true,
    );

    beam.value = 0;
    beam.value = withRepeat(
      withTiming(1, {duration: 2200, easing: Easing.inOut(Easing.sin)}),
      -1,
      true,
    );
  }, [beam, hover, reducedMotion]);

  const ufoProps = useAnimatedProps(() => {
    const rotation =
      (interpolate(hover.value, [0, 1], [-1.2, 1.2]) * Math.PI) / 180;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const dy = interpolate(hover.value, [0, 1], [0, -5]);
    const ox = 120;
    const oy = 52;

    return {
      matrix: [
        cos,
        sin,
        -sin,
        cos,
        ox - cos * ox + sin * oy,
        oy - sin * ox - cos * oy + dy,
      ],
    };
  });

  const beamProps = useAnimatedProps(() => ({
    opacity: interpolate(beam.value, [0, 1], [0.72, 1]),
  }));

  return (
    <Svg
      accessible
      accessibilityLabel="Animated illustration of a UFO shining a beam onto an empty desert with a cactus"
      width={width}
      height={height}
      viewBox="0 0 240 180">
      <Defs>
        <LinearGradient id="hummBeamOuter" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ACCENT} stopOpacity={0.32} />
          <Stop offset="0.55" stopColor={ACCENT} stopOpacity={0.14} />
          <Stop offset="1" stopColor={ACCENT} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="hummBeamInner" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={BEAM_CORE} stopOpacity={0.42} />
          <Stop offset="0.6" stopColor={ACCENT} stopOpacity={0.12} />
          <Stop offset="1" stopColor={ACCENT} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="hummDuneBack" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#1B1B1B" stopOpacity={0} />
          <Stop offset="0.2" stopColor="#1B1B1B" stopOpacity={1} />
          <Stop offset="0.8" stopColor="#1B1B1B" stopOpacity={1} />
          <Stop offset="1" stopColor="#1B1B1B" stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="hummGroundFront" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#282828" stopOpacity={0} />
          <Stop offset="0.14" stopColor="#282828" stopOpacity={1} />
          <Stop offset="0.86" stopColor="#282828" stopOpacity={1} />
          <Stop offset="1" stopColor="#282828" stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="hummGroundRidge" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#3A3A3A" stopOpacity={0} />
          <Stop offset="0.16" stopColor="#3A3A3A" stopOpacity={1} />
          <Stop offset="0.84" stopColor="#3A3A3A" stopOpacity={1} />
          <Stop offset="1" stopColor="#3A3A3A" stopOpacity={0} />
        </LinearGradient>
      </Defs>

      {/* Night sky */}
      <Star cx={28} cy={32} size={3} delay={0} reducedMotion={reducedMotion} />
      <Star
        cx={62}
        cy={62}
        size={2.2}
        delay={520}
        reducedMotion={reducedMotion}
      />
      <Star
        cx={198}
        cy={26}
        size={2.6}
        delay={900}
        reducedMotion={reducedMotion}
      />
      <Star
        cx={214}
        cy={70}
        size={1.8}
        delay={300}
        reducedMotion={reducedMotion}
      />
      <Star
        cx={86}
        cy={20}
        size={1.6}
        delay={1300}
        reducedMotion={reducedMotion}
      />

      {/* Distant dune */}
      <Path
        d="M 0 147 C 20 138 42 143 66 140 C 96 136 118 128 152 135 C 180 141 206 136 240 142 L 240 180 L 0 180 Z"
        fill="url(#hummDuneBack)"
      />

      {/* Foreground ground */}
      <Path
        d="M 0 155 C 18 148 36 151 58 147 C 82 143 102 150 128 151 C 156 152 174 144 198 147 C 216 149 230 151 240 150 L 240 180 L 0 180 Z"
        fill="url(#hummGroundFront)"
      />
      <Path
        d="M 0 155 C 18 148 36 151 58 147 C 82 143 102 150 128 151 C 156 152 174 144 198 147 C 216 149 230 151 240 150"
        stroke="url(#hummGroundRidge)"
        strokeWidth={1}
        fill="none"
      />
      <G stroke="#3A3A3A" strokeWidth={1} strokeLinecap="round" opacity={0.7}>
        <Path d="M 20 162 H 26" />
        <Path d="M 72 158 H 76" />
        <Path d="M 96 166 H 104" />
        <Path d="M 150 160 H 155" />
        <Path d="M 210 156 H 214" />
      </G>

      {/* Tractor beam */}
      <AnimatedG animatedProps={beamProps}>
        <Path
          d="M 100 58 L 140 58 L 164 150 L 76 150 Z"
          fill="url(#hummBeamOuter)"
        />
        <Path
          d="M 109 58 L 131 58 L 146 150 L 94 150 Z"
          fill="url(#hummBeamInner)"
        />
        <Path
          d="M 100 58 L 76 150"
          stroke={ACCENT}
          strokeWidth={1}
          opacity={0.28}
        />
        <Path
          d="M 140 58 L 164 150"
          stroke={ACCENT}
          strokeWidth={1}
          opacity={0.28}
        />
        <Ellipse
          cx={120}
          cy={150}
          rx={38}
          ry={4.5}
          fill={ACCENT}
          opacity={0.12}
        />
        <BeamRing reducedMotion={reducedMotion} />
        <BeamMote cx={108} delay={0} reducedMotion={reducedMotion} />
        <BeamMote cx={120} delay={1000} reducedMotion={reducedMotion} />
        <BeamMote cx={132} delay={2000} reducedMotion={reducedMotion} />
      </AnimatedG>

      {/* Desert props */}
      <Tumbleweed reducedMotion={reducedMotion} />

      <Ellipse cx={84} cy={147} rx={5.5} ry={2.6} fill="#383838" />
      <Ellipse cx={90} cy={148} rx={3.2} ry={1.8} fill="#303030" />
      <Ellipse cx={166} cy={148} rx={4.5} ry={2.2} fill="#383838" />
      <Ellipse cx={34} cy={149} rx={3} ry={1.6} fill="#303030" />

      <G stroke="#4A4A4A" strokeWidth={1.2} strokeLinecap="round" fill="none">
        <Path d="M 52 149 L 52 142" />
        <Path d="M 52 146 L 46 141" />
        <Path d="M 52 147 L 58 142" />
        <Path d="M 52 143 L 49 138" />
        <Path d="M 52 144 L 55 139" />
      </G>

      {/* Lone cactus */}
      <Ellipse
        cx={192}
        cy={150}
        rx={14}
        ry={2.4}
        fill="#000000"
        opacity={0.35}
      />
      <Path
        d="M 192 134 L 184 134 Q 181 134 181 131 L 181 124"
        stroke={CACTUS}
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M 192 128 L 200 128 Q 203 128 203 125 L 203 118"
        stroke={CACTUS}
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M 192 148 L 192 114"
        stroke={CACTUS}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <Path
        d="M 189 143 L 189 118"
        stroke={CACTUS_LIGHT}
        strokeWidth={1.4}
        strokeLinecap="round"
        opacity={0.55}
      />

      {/* UFO */}
      <AnimatedG animatedProps={ufoProps}>
        {/* Glass dome */}
        <Path
          d="M 96 42 C 96 27 104 20 120 20 C 136 20 144 27 144 42 Z"
          fill="#B8C2CC"
        />
        <Path
          d="M 103 37 C 103 29 108 25 114 24"
          stroke="#FFFFFF"
          strokeWidth={2.2}
          strokeLinecap="round"
          fill="none"
          opacity={0.55}
        />

        {/* Hull */}
        <Path
          d="M 74 52 C 74 43 96 37 120 37 C 144 37 166 43 166 52 C 166 61 144 67 120 67 C 96 67 74 61 74 52 Z"
          fill="#E4E4E4"
        />
        <Path
          d="M 78 54 C 85 61 101 66 120 66 C 139 66 155 61 162 54 C 153 60 138 63 120 63 C 102 63 87 60 78 54 Z"
          fill="#A9A9A9"
        />
        <Path
          d="M 82 48 C 90 42 104 39 120 39 C 136 39 150 42 158 48"
          stroke="#FFFFFF"
          strokeWidth={1.6}
          strokeLinecap="round"
          fill="none"
          opacity={0.55}
        />

        {/* Emitter glow */}
        <Ellipse
          cx={120}
          cy={61}
          rx={20}
          ry={3.2}
          fill={ACCENT}
          opacity={0.35}
        />
        <Path
          d="M 97 43 Q 120 49 143 43"
          stroke={ACCENT}
          strokeWidth={1.4}
          fill="none"
          opacity={0.45}
        />

        {/* Rim lights */}
        <SaucerLight cx={90} delay={0} reducedMotion={reducedMotion} />
        <SaucerLight cx={105} delay={180} reducedMotion={reducedMotion} />
        <SaucerLight cx={120} delay={360} reducedMotion={reducedMotion} />
        <SaucerLight cx={135} delay={540} reducedMotion={reducedMotion} />
        <SaucerLight cx={150} delay={720} reducedMotion={reducedMotion} />
      </AnimatedG>
    </Svg>
  );
}
