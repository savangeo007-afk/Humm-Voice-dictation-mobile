import React from 'react';
import {
  AccessibilityInfo,
  AppState,
  NativeModules,
  Platform,
  Pressable,
  Text,
  type AppStateStatus,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import DictationHealthTiles from '../src/components/DictationHealthTiles';
import {
  checkAccessibilityPermission,
  checkOverlayPermission,
} from '../src/utils/permissions';

jest.mock('@react-navigation/native', () => ({
  useNavigation: jest.fn(),
}));
jest.mock('../src/utils/permissions', () => ({
  checkAccessibilityPermission: jest.fn(),
  checkOverlayPermission: jest.fn(),
}));
jest.mock('lucide-react-native', () => ({
  Keyboard: () => null,
  Layers: () => null,
  X: () => null,
}));

const navigate = jest.fn();

describe('Home dictation health tiles', () => {
  let app: ReactTestRenderer;
  let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
  const removeListener = jest.fn();
  const originalHummBridge = NativeModules.HummBridge;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(false);
    jest
      .spyOn(AccessibilityInfo, 'addEventListener')
      .mockReturnValue({remove: jest.fn()});
    (useNavigation as jest.Mock).mockReturnValue({navigate});
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_, listener) => {
        onAppStateChange = listener as (state: AppStateStatus) => void;
        return {remove: removeListener};
      });
    jest.mocked(checkOverlayPermission).mockResolvedValue(true);
    jest.mocked(checkAccessibilityPermission).mockResolvedValue(true);
    delete NativeModules.HummBridge;
  });

  afterEach(() => {
    act(() => app?.unmount());
    jest.useRealTimers();
    jest.restoreAllMocks();
    NativeModules.HummBridge = originalHummBridge;
    onAppStateChange = undefined;
  });

  function text() {
    return app.root.findAllByType(Text).map(node => node.props.children);
  }

  function press(accessibilityLabel: string) {
    const button = app.root
      .findAllByType(Pressable)
      .find(node => node.props.accessibilityLabel === accessibilityLabel);
    expect(button).toBeDefined();
    act(() => button?.props.onPress());
  }

  async function render() {
    await act(async () => {
      app = create(<DictationHealthTiles />);
    });
  }

  it('shows the floating pill tile when Android switched it off', async () => {
    jest.mocked(checkAccessibilityPermission).mockResolvedValue(false);

    await render();

    expect(text()).toContain('Floating pill is off');
    expect(text()).not.toContain('Humm keyboard is off');

    press('Fix floating pill');
    expect(navigate).toHaveBeenCalledWith('FloatingPillRepair');
  });

  it('renders nothing while both features are working', async () => {
    await render();

    expect(app.toJSON()).toBeNull();
  });

  it('hides a dismissed tile until the app is opened again', async () => {
    jest.useFakeTimers();
    jest.mocked(checkAccessibilityPermission).mockResolvedValue(false);

    await render();
    expect(text()).toContain('Floating pill is off');

    press('Hide floating pill alert');
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(text()).not.toContain('Floating pill is off');

    await act(async () => onAppStateChange?.('active'));
    expect(text()).toContain('Floating pill is off');
  });

  it('clears the tile as soon as the feature works again', async () => {
    jest.mocked(checkAccessibilityPermission).mockResolvedValue(false);

    await render();
    expect(text()).toContain('Floating pill is off');

    jest.mocked(checkAccessibilityPermission).mockResolvedValue(true);
    await act(async () => onAppStateChange?.('active'));

    expect(text()).not.toContain('Floating pill is off');
  });

  it('shows the keyboard tile once the keyboard check exists', async () => {
    const isKeyboardEnabled = jest.fn().mockResolvedValue(false);
    NativeModules.HummBridge = {isKeyboardEnabled};

    await render();

    expect(text()).toContain('Humm keyboard is off');
    expect(text()).not.toContain('Floating pill is off');

    press('Fix Humm keyboard');
    expect(navigate).toHaveBeenCalledWith('ManageHummKeyboard');
  });

  it('keeps the keyboard tile hidden when the keyboard is not available', async () => {
    await render();

    expect(app.toJSON()).toBeNull();
  });
});
