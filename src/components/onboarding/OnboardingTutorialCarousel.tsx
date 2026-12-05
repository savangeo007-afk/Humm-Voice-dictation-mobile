import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  Image,
  Pressable,
  requireNativeComponent,
  StyleSheet,
  UIManager,
  View,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {Theme} from '../../theme';

export const tutorialBackgroundColor = '#10120F';

const tutorials = [
  {
    title: 'Floating pill tutorial',
    assetName: 'humm-pill-tutorial-v2.mp4',
    poster: require('../../../Assests/humm-pill-tutorial-poster.jpg'),
  },
  {
    title: 'Keyboard tutorial',
    assetName: 'humm-keyboard-tutorial.mp4',
    poster: require('../../../Assests/humm-keyboard-tutorial-poster.jpg'),
  },
];

type PlaybackEvent = NativeSyntheticEvent<{playbackId: number}>;
type TutorialVideoProps = ViewProps & {
  assetName: string;
  playing: boolean;
  playbackId: number;
  onFirstFrame: (event: PlaybackEvent) => void;
  onPlaybackEnd: (event: PlaybackEvent) => void;
  onPlaybackError: (event: PlaybackEvent) => void;
};

const nativeViewName = 'HummTutorialVideo';
const NativeTutorialVideo =
  requireNativeComponent<TutorialVideoProps>(nativeViewName);

function TutorialSlide({
  index,
  width,
  position,
  playbackId,
  playing,
  onComplete,
}: {
  index: number;
  width: number;
  position: SharedValue<number>;
  playbackId: number;
  playing: boolean;
  onComplete: (playbackId: number) => void;
}) {
  const tutorial = tutorials[index];
  const [visiblePlaybackId, setVisiblePlaybackId] = useState(0);
  const slideStyle = useAnimatedStyle(() => {
    const distance = (index - (position.value % 2) + 2) % 2;
    return {
      transform: [
        {translateX: (distance > 1 ? distance - 2 : distance) * width},
      ],
    };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, slideStyle]}>
      {UIManager.hasViewManagerConfig(nativeViewName) && (
        <NativeTutorialVideo
          style={StyleSheet.absoluteFill}
          assetName={tutorial.assetName}
          playing={playing}
          playbackId={playbackId}
          onFirstFrame={({nativeEvent}) => {
            if (nativeEvent.playbackId === playbackId) {
              setVisiblePlaybackId(playbackId);
            }
          }}
          onPlaybackEnd={({nativeEvent}) => onComplete(nativeEvent.playbackId)}
          onPlaybackError={({nativeEvent}) => {
            if (nativeEvent.playbackId === playbackId) {
              setVisiblePlaybackId(0);
            }
          }}
        />
      )}
      {(playbackId === 0 || playbackId !== visiblePlaybackId) && (
        <Image
          source={tutorial.poster}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
        />
      )}
    </Animated.View>
  );
}

export default function OnboardingTutorialCarousel({
  availableWidth,
  availableHeight,
  paused,
}: {
  availableWidth: number;
  availableHeight: number;
  paused: boolean;
}) {
  const currentStep = useRef(0);
  const transitioning = useRef(false);
  const gesturePlaybackId = useRef(0);
  const position = useSharedValue(0);
  const [step, setStep] = useState(0);
  const [foreground, setForeground] = useState(
    () => AppState.currentState === 'active',
  );
  const [paginationHeight, setPaginationHeight] = useState(76);
  const activeIndex = step % tutorials.length;
  const width = Math.min(
    availableWidth,
    (Math.min(560, Math.max(220, availableHeight - paginationHeight)) * 9) / 16,
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state =>
      setForeground(state === 'active'),
    );
    setForeground(AppState.currentState === 'active');
    return () => subscription.remove();
  }, []);

  const commit = useCallback((nextStep: number) => {
    currentStep.current = nextStep;
    setStep(nextStep);
    transitioning.current = false;
  }, []);

  const advance = useCallback(
    (playbackId: number) => {
      if (transitioning.current || playbackId !== currentStep.current + 1) {
        return;
      }
      transitioning.current = true;
      const nextStep = currentStep.current + 1;
      position.value = withTiming(
        nextStep,
        {
          duration: Theme.motion.duration.screen,
          easing: Easing.bezier(...Theme.motion.easing.outCubic),
          reduceMotion: ReduceMotion.System,
        },
        finished => {
          if (finished) {
            runOnJS(commit)(nextStep);
          }
        },
      );
    },
    [commit, position],
  );

  const swipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX(-14)
    .failOffsetY([-16, 16])
    .onBegin(() => {
      gesturePlaybackId.current = currentStep.current + 1;
    })
    .onEnd(({translationX, velocityX}) => {
      if (
        translationX < -Math.min(56, width / 4) ||
        (translationX < -18 && velocityX < -450)
      ) {
        advance(gesturePlaybackId.current);
      }
    });

  return (
    <View style={styles.carousel}>
      <GestureDetector gesture={swipe}>
        <View
          collapsable={false}
          accessible
          accessibilityRole="image"
          accessibilityLabel={tutorials[activeIndex].title}
          style={[styles.stage, {width}]}>
          {tutorials.map(({assetName}, index) => (
            <TutorialSlide
              key={assetName}
              index={index}
              width={width}
              position={position}
              playbackId={index === activeIndex ? step + 1 : 0}
              playing={index === activeIndex && foreground && !paused}
              onComplete={advance}
            />
          ))}
        </View>
      </GestureDetector>
      <View
        onLayout={event =>
          setPaginationHeight(event.nativeEvent.layout.height)
        }>
        <View style={styles.dots}>
          {tutorials.map(({title}, index) => (
            <Pressable
              key={title}
              accessibilityRole="button"
              accessibilityLabel={title}
              accessibilityState={{selected: index === activeIndex}}
              onPress={() => {
                if (index !== currentStep.current % tutorials.length) {
                  advance(step + 1);
                }
              }}
              style={({pressed}) => [
                styles.dotTarget,
                pressed && styles.pressed,
              ]}>
              <View
                style={[
                  styles.dot,
                  index === activeIndex && styles.selectedDot,
                ]}
              />
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  carousel: {flexGrow: 1, alignItems: 'center', justifyContent: 'center'},
  stage: {
    aspectRatio: 9 / 16,
    borderRadius: 20,
    overflow: 'hidden',
  },
  dots: {flexDirection: 'row', justifyContent: 'center', gap: 0},
  dotTarget: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {opacity: 0.6},
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Theme.colors.textSecondary,
  },
  selectedDot: {width: 19, backgroundColor: Theme.colors.orange},
});
