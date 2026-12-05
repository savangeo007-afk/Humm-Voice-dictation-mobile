/* global jest */
import 'react-native-gesture-handler/jestSetup';

jest.mock('react-native/Libraries/Components/Pressable/Pressable', () => {
  const pressable = jest.requireActual(
    'react-native/Libraries/Components/Pressable/Pressable',
  );
  // React 19's test renderer reports the inner type of the memoized Pressable.
  return {...pressable, default: pressable.default.type};
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const {View} = require('react-native');
  const AnimatedView = React.forwardRef((props, ref) =>
    React.createElement(View, {...props, ref}),
  );
  const transition = {
    damping: () => transition,
    duration: () => transition,
    springify: () => transition,
    stiffness: () => transition,
    withInitialValues: () => transition,
  };

  return {
    __esModule: true,
    default: {
      View: AnimatedView,
      createAnimatedComponent: Component => Component,
    },
    View: AnimatedView,
    createAnimatedComponent: Component => Component,
    useSharedValue: value => ({value}),
    useAnimatedStyle: fn => fn(),
    useAnimatedProps: fn => fn(),
    withSpring: value => value,
    withTiming: value => value,
    withDelay: (_delay, value) => value,
    withSequence: (...values) => values[values.length - 1],
    withRepeat: value => value,
    cancelAnimation: () => {},
    interpolateColor: () => '#000000',
    interpolate: (_value, _input, output) => output[0],
    Extrapolation: {CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity'},
    runOnJS: fn => fn,
    FadeInDown: transition,
    FadeOut: transition,
    FadeOutUp: transition,
    LinearTransition: transition,
    Easing: {
      out: fn => fn,
      inOut: fn => fn,
      linear: () => 0,
      quad: () => 0,
      sin: () => 0,
      cubic: () => 0,
      bezier: () => 0,
    },
  };
});

jest.mock(
  'react-native/Libraries/Components/AccessibilityInfo/AccessibilityInfo',
  () => ({
    __esModule: true,
    default: {
      isReduceMotionEnabled: jest.fn(() => Promise.resolve(false)),
      isScreenReaderEnabled: jest.fn(() => Promise.resolve(false)),
      addEventListener: jest.fn(() => ({remove: jest.fn()})),
      removeEventListener: jest.fn(),
      setAccessibilityFocus: jest.fn(),
      announceForAccessibility: jest.fn(),
    },
  }),
);

jest.mock('react-native-haptic-feedback', () => ({
  trigger: jest.fn(),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  isCancelledResponse: response => response.type === 'cancelled',
  isErrorWithCode: error => error && typeof error.code === 'string',
  statusCodes: {SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED'},
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn().mockResolvedValue({data: {idToken: 'test-token'}}),
    signOut: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true,
  default: {
    setString: jest.fn(),
    getString: jest.fn().mockResolvedValue(''),
    hasString: jest.fn().mockResolvedValue(false),
  },
}));
