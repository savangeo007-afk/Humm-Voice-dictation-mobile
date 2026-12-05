import React from 'react';
import {AppState, UIManager, type AppStateStatus} from 'react-native';
import {GestureDetector} from 'react-native-gesture-handler';
import {Easing, withTiming} from 'react-native-reanimated';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import OnboardingTutorialCarousel from '../src/components/onboarding/OnboardingTutorialCarousel';

jest.mock('react-native/Libraries/ReactNative/requireNativeComponent', () => ({
  __esModule: true,
  default: (name: string) => name,
}));

jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View, createAnimatedComponent: (component: unknown) => component},
    Easing: {bezier: jest.fn()},
    ReduceMotion: {System: 'system'},
    runOnJS: (callback: Function) => callback,
    useAnimatedStyle: (style: Function) => style(),
    useSharedValue: (value: number) => require('react').useRef({value}).current,
    withTiming: jest.fn(value => value),
  };
});

jest.mock('react-native-gesture-handler', () => {
  const {Gesture} = jest.requireActual('react-native-gesture-handler');
  return {
    Gesture,
    GestureDetector: ({children}: {children: React.ReactNode}) => children,
  };
});

const assetNames = ['humm-pill-tutorial-v2.mp4', 'humm-keyboard-tutorial.mp4'];
const playbackEvent = (playbackId: number) => ({nativeEvent: {playbackId}});

describe('Onboarding tutorial carousel', () => {
  let renderer: ReactTestRenderer;
  let changeAppState: (state: AppStateStatus) => void;
  const initialAppState = AppState.currentState;

  function media(index: number) {
    return renderer.root.findByProps({assetName: assetNames[index]});
  }

  function dot(title: string) {
    return renderer.root.findByProps({
      accessibilityRole: 'button',
      accessibilityLabel: title,
    });
  }

  function carousel(paused = false) {
    return (
      <OnboardingTutorialCarousel
        availableWidth={360}
        availableHeight={500}
        paused={paused}
      />
    );
  }

  beforeEach(() => {
    AppState.currentState = 'active';
    jest.spyOn(UIManager, 'hasViewManagerConfig').mockReturnValue(true);
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_, callback) => {
        changeAppState = callback as (state: AppStateStatus) => void;
        return {remove: jest.fn()};
      });
    jest.mocked(Easing.bezier).mockReturnValue(value => value);
    jest.mocked(withTiming).mockClear();
    act(() => {
      renderer = create(carousel());
    });
  });

  afterEach(() => {
    act(() => renderer.unmount());
    AppState.currentState = initialAppState;
    jest.restoreAllMocks();
  });

  it('advances once when a swipe and the end event arrive together, then loops', () => {
    expect(media(0).props).toMatchObject({playing: true, playbackId: 1});
    expect(media(1).props).toMatchObject({playing: false, playbackId: 0});
    expect(
      dot('Floating pill tutorial').props.accessibilityState.selected,
    ).toBe(true);

    const {handlers} = renderer.root.findByType(GestureDetector).props.gesture;
    act(() => {
      handlers.onBegin();
      media(0).props.onPlaybackEnd(playbackEvent(1));
      handlers.onEnd({translationX: -70, velocityX: -500});
    });
    expect(withTiming).toHaveBeenCalledTimes(1);
    act(() => jest.mocked(withTiming).mock.calls[0][2]?.(true));
    expect(media(0).props).toMatchObject({playing: false, playbackId: 0});
    expect(media(1).props).toMatchObject({playing: true, playbackId: 2});
    expect(dot('Keyboard tutorial').props.accessibilityState.selected).toBe(
      true,
    );

    act(() => {
      dot('Floating pill tutorial').props.onPress();
      media(0).props.onPlaybackEnd(playbackEvent(1));
      media(1).props.onPlaybackEnd(playbackEvent(2));
    });
    expect(withTiming).toHaveBeenCalledTimes(2);
    act(() => jest.mocked(withTiming).mock.calls[1][2]?.(true));
    expect(media(0).props).toMatchObject({playing: true, playbackId: 3});
  });

  it('resumes the same playback session after the app returns to the foreground', () => {
    act(() => changeAppState('background'));
    expect(media(0).props).toMatchObject({playing: false, playbackId: 1});
    act(() => changeAppState('active'));
    expect(media(0).props).toMatchObject({playing: true, playbackId: 1});
    expect(withTiming).not.toHaveBeenCalled();
  });

  it('pauses the visible video while Google sign-in is busy', () => {
    act(() => renderer.update(carousel(true)));
    expect(media(0).props).toMatchObject({playing: false, playbackId: 1});
    act(() => renderer.update(carousel()));
    expect(media(0).props).toMatchObject({playing: true, playbackId: 1});
  });
});
