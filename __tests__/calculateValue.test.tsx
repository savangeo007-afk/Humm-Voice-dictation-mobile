import React, {useState} from 'react';
import {Pressable, ScrollView, Text} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import OnboardingFrame from '../src/components/onboarding/OnboardingFrame';
import TimeSpoolingArt from '../src/components/onboarding/TimeSpoolingArt';
import {HapticsEnabledContext} from '../src/hooks/useHaptics';
import CalculateValueScreen, {
  DEFAULT_TYPING_HOURS,
} from '../src/screens/onboarding/calculatevalue';

jest.mock(
  '../src/components/onboarding/OnboardingFrame',
  () =>
    ({children}: {children: React.ReactNode}) =>
      children,
);
jest.mock('../src/components/onboarding/TimeSpoolingArt', () => () => null);

describe('Onboarding value calculator', () => {
  let renderer: ReactTestRenderer;
  const triggerHaptic = jest.mocked(ReactNativeHapticFeedback.trigger);
  const onContinue = jest.fn();

  function Calculator({enabled = true, initialHours = DEFAULT_TYPING_HOURS}) {
    const [hours, setHours] = useState(initialHours);
    return (
      <HapticsEnabledContext.Provider value={enabled}>
        <CalculateValueScreen
          step={0}
          totalSteps={1}
          typingHours={hours}
          onTypingHoursChange={setHours}
          onContinue={onContinue}
        />
      </HapticsEnabledContext.Provider>
    );
  }

  const wheel = () => renderer.root.findByType(ScrollView);
  const adjustable = () =>
    renderer.root.findAllByProps({accessibilityRole: 'adjustable'})[0];
  const settledHours = () =>
    renderer.root.findByType(TimeSpoolingArt).props.settledHours;

  function scrollTo(offset: number) {
    act(() =>
      wheel().props.onScroll({nativeEvent: {contentOffset: {y: offset}}}),
    );
  }

  function adjust(actionName: 'increment' | 'decrement') {
    act(() =>
      adjustable().props.onAccessibilityAction({nativeEvent: {actionName}}),
    );
  }

  function expectEstimate(label: string) {
    expect(
      renderer.root.findAllByProps({accessibilityLabel: label}).length,
    ).toBeGreaterThan(0);
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it('shows the default estimates and forwards the CTA', () => {
    act(() => {
      renderer = create(<Calculator />);
    });

    expectEstimate('4 hr 24 min a day');
    expectEstimate('30 hr 48 min a week');
    expectEstimate('132 hr a month');
    expectEstimate('About 67 days a year');
    const frame = renderer.root.findByType(OnboardingFrame);
    expect(frame.props.continueLabel).toBe('Unlock Productivity');
    act(() => frame.props.onContinue());
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(triggerHaptic).not.toHaveBeenCalled();
  });

  it('updates estimates during a fling and settles once at the final hour', () => {
    act(() => {
      renderer = create(<Calculator />);
    });
    const interval = wheel().props.snapToInterval;

    scrollTo(0);
    expect(adjustable().props.accessibilityValue.now).toBe(6);
    act(() => wheel().props.onScrollBeginDrag());
    scrollTo(6 * interval);
    scrollTo(6 * interval + 1);
    expect(adjustable().props.accessibilityValue.now).toBe(7);
    expectEstimate('5 hr 8 min a day');
    expect(settledHours()).toBe(6);
    expect(triggerHaptic).toHaveBeenCalledTimes(1);
    expect(triggerHaptic).toHaveBeenCalledWith('impactLight');

    const endDrag = {nativeEvent: {contentOffset: {y: 6 * interval}}};
    act(() => wheel().props.onScrollEndDrag(endDrag));
    act(() => wheel().props.onMomentumScrollBegin());
    scrollTo(24 * interval);
    expect(adjustable().props.accessibilityValue.now).toBe(24);
    expectEstimate('17 hr 36 min a day');
    expectEstimate('123 hr 12 min a week');
    expectEstimate('528 hr a month');
    expectEstimate('About 268 days a year');
    expect(settledHours()).toBe(6);
    expect(triggerHaptic).toHaveBeenCalledTimes(1);
    act(() =>
      wheel().props.onMomentumScrollEnd({
        nativeEvent: {contentOffset: {y: 23 * interval}},
      }),
    );
    adjust('increment');
    expect(triggerHaptic).toHaveBeenCalledTimes(1);
    expect(settledHours()).toBe(24);

    act(() => wheel().props.onScrollBeginDrag());
    scrollTo(-interval);
    expect(adjustable().props.accessibilityValue.now).toBe(1);
    expectEstimate('44 min a day');
    expectEstimate('5 hr 8 min a week');
    expectEstimate('22 hr a month');
    expectEstimate('About 11 days a year');
    act(() =>
      wheel().props.onScrollEndDrag({nativeEvent: {contentOffset: {y: 0}}}),
    );
    expect(settledHours()).toBe(24);
    act(() => jest.advanceTimersByTime(120));
    expect(settledHours()).toBe(1);
    adjust('decrement');
    expect(triggerHaptic).toHaveBeenCalledTimes(2);
  });

  it('selects tapped and accessibility values while honoring disabled haptics', () => {
    act(() => {
      renderer = create(<Calculator enabled={false} initialHours={8} />);
    });
    expect(wheel().props.contentOffset.y).toBe(
      7 * wheel().props.snapToInterval,
    );

    const neighbor = renderer.root
      .findAllByType(Pressable)
      .find(row => row.findByType(Text).props.children === 9);
    act(() => neighbor!.props.onPress());
    expect(adjustable().props.accessibilityValue.now).toBe(9);
    expect(settledHours()).toBe(9);
    adjust('increment');
    expect(adjustable().props.accessibilityValue.now).toBe(10);
    expect(settledHours()).toBe(10);
    adjust('decrement');
    expect(adjustable().props.accessibilityValue.now).toBe(9);
    act(() => wheel().props.onScrollBeginDrag());
    scrollTo(9 * wheel().props.snapToInterval);
    expect(adjustable().props.accessibilityValue.now).toBe(10);
    expect(triggerHaptic).not.toHaveBeenCalled();
  });
});
