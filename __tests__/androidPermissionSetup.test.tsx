import React from 'react';
import {
  AppState,
  NativeModules,
  Platform,
  Pressable,
  Text,
  type AppStateStatus,
} from 'react-native';
import {CheckCircle} from 'lucide-react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import MorphicButton from '../src/components/MorphicButton';
import {HapticsEnabledContext} from '../src/hooks/useHaptics';
import FloatingPillPermissionScreen from '../src/screens/onboarding/FloatingPillPermissionScreen';
import KeyboardPermissionScreen from '../src/screens/onboarding/KeyboardPermissionScreen';
import {getPermissionStatus} from '../src/utils/permissions';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  BatteryCharging: () => null,
  Bell: () => null,
  CheckCircle: () => null,
  ChevronLeft: () => null,
  Eye: () => null,
  Keyboard: () => null,
  Layers: () => null,
  Mic: () => null,
  Settings: () => null,
}));
jest.mock('../src/components/HummLogo', () => () => null);
jest.mock('../src/utils/permissions', () => ({
  getPermissionStatus: jest.fn(),
  batterySettingsPath: () => 'App battery settings',
}));

const ready = {
  accessibility: true,
  battery: true,
  microphone: true,
  notifications: true,
  overlay: true,
};

describe('Android onboarding setup', () => {
  let app: ReactTestRenderer;
  let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
  let originalBridge: typeof NativeModules.HummBridge;
  const removeListener = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    originalBridge = NativeModules.HummBridge;
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_, listener) => {
        onAppStateChange = listener as (state: AppStateStatus) => void;
        return {remove: removeListener};
      });
    jest.mocked(getPermissionStatus).mockResolvedValue(ready);
  });

  afterEach(() => {
    act(() => app.unmount());
    jest.restoreAllMocks();
    onAppStateChange = undefined;
    NativeModules.HummBridge = originalBridge;
  });

  function text() {
    return app.root.findAllByType(Text).map(node => node.props.children);
  }

  function button(label: string) {
    const match = app.root.findAllByType(MorphicButton).find(node => node.props.label === label);
    if (!match) throw new Error('Missing button: ' + label);
    return match;
  }

  function press(label: string) {
    act(() => button(label).props.onPress());
  }

  it('refreshes the checks on return from system settings', async () => {
    const onContinue = jest.fn();
    jest
      .mocked(getPermissionStatus)
      .mockResolvedValueOnce({...ready, overlay: false});

    await act(async () => {
      app = create(
        <FloatingPillPermissionScreen
          mode="onboarding"
          step={2}
          totalSteps={5}
          onContinue={onContinue}
        />,
      );
    });

    expect(text()).toContain('4 of 5 ready');
    await act(async () => onAppStateChange?.('active'));
    expect(text()).toContain('5 of 5 ready');
    press('Continue');
    expect(onContinue).toHaveBeenCalledWith(false);
  });

  it('allows deferring setup when the battery check is unavailable', async () => {
    const onContinue = jest.fn();
    jest
      .mocked(getPermissionStatus)
      .mockResolvedValue({...ready, battery: null});

    await act(async () => {
      app = create(
        <FloatingPillPermissionScreen
          mode="onboarding"
          onContinue={onContinue}
        />,
      );
    });

    expect(text()).toContain('Unable to check');
    expect(text()).toContain('4 of 5 ready');
    press('Set up later');
    expect(onContinue).toHaveBeenCalledWith(true);
  });

  it('lets users exit repair with settings still missing', async () => {
    const onContinue = jest.fn();
    jest
      .mocked(getPermissionStatus)
      .mockResolvedValue({...ready, battery: false});

    await act(async () => {
      app = create(
        <FloatingPillPermissionScreen mode="repair" onContinue={onContinue} />,
      );
    });

    expect(text()).toContain('Floating Pill');
    press('Done');
    expect(onContinue).toHaveBeenCalledWith(true);
  });

  it('continues from keyboard setup without requesting a permission', async () => {
    const onContinue = jest.fn();

    await act(async () => {
      app = create(
        <KeyboardPermissionScreen
          step={1}
          totalSteps={4}
          onContinue={onContinue}
        />,
      );
    });

    expect(text()).toContain('Humm Keyboard');
    press('Continue');
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(getPermissionStatus).not.toHaveBeenCalled();
  });

  it('rechecks enablement and confirms selection after returning to Humm', async () => {
    const getKeyboardAccessState = jest.fn()
      .mockResolvedValueOnce('disabled')
      .mockResolvedValueOnce('enabled')
      .mockResolvedValueOnce('selected');
    const openHummKeyboardPicker = jest.fn().mockResolvedValue(true);
    NativeModules.HummBridge = {...originalBridge, getKeyboardAccessState, openHummKeyboardPicker};

    await act(async () => {
      app = create(<KeyboardPermissionScreen mode="repair" onBack={jest.fn()} />);
    });
    expect(text()).toContain('Humm is disabled');
    expect(app.root.findAllByType(CheckCircle)).toHaveLength(0);
    expect(button('Enable Humm')).toBeDefined();
    await act(async () => onAppStateChange?.('active'));
    expect(text()).toContain('Humm is enabled');
    expect(app.root.findAllByType(CheckCircle)).toHaveLength(1);
    expect(app.root.findAllByType(MorphicButton).some(
      node => node.props.label === 'Enable Humm',
    )).toBe(false);
    await act(async () => button('Switch to Humm').props.onPress());
    expect(openHummKeyboardPicker).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Humm is enabled');
    await act(async () => onAppStateChange?.('active'));
    expect(text()).toContain('Humm is selected');
    expect(app.root.findAllByType(CheckCircle)).toHaveLength(1);
  });

  it('offers the tile through the Android 13+ prompt only after the user taps', async () => {
    const addHummKeyboardTile = jest.fn().mockResolvedValue('added');
    NativeModules.HummBridge = {
      ...originalBridge,
      getKeyboardAccessState: jest.fn().mockResolvedValue('enabled'),
      addHummKeyboardTile,
    };
    await act(async () => {
      app = create(<KeyboardPermissionScreen mode="repair" onBack={jest.fn()} />);
    });
    expect(addHummKeyboardTile).not.toHaveBeenCalled();
    await act(async () => button('Add to Quick Settings').props.onPress());
    expect(addHummKeyboardTile).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Humm Keyboard is in Quick Settings.');
  });

  it('shows manual tile instructions on Android versions older than 13', async () => {
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(32);
    NativeModules.HummBridge = {
      ...originalBridge,
      getKeyboardAccessState: jest.fn().mockResolvedValue('enabled'),
    };
    await act(async () => {
      app = create(<KeyboardPermissionScreen mode="repair" onBack={jest.fn()} />);
    });
    expect(text()).toContain('Swipe down to open Quick Settings, tap Edit, and add Humm Keyboard.');
    expect(app.root.findAllByType(MorphicButton).some(
      node => node.props.label === 'Add to Quick Settings',
    )).toBe(false);
  });

  it.each([true, false])(
    'opens Android keyboard settings from repair with haptics set to %s',
    async enabled => {
      const onBack = jest.fn();
      const openHummKeyboardSettings = jest.fn().mockResolvedValue(true);
      NativeModules.HummBridge = {
        ...originalBridge,
        getKeyboardAccessState: jest.fn().mockResolvedValue('disabled'),
        openHummKeyboardSettings,
      };

      await act(async () => {
        app = create(
          <HapticsEnabledContext.Provider value={enabled}>
            <KeyboardPermissionScreen mode="repair" onBack={onBack} />
          </HapticsEnabledContext.Provider>,
        );
      });

      expect(text()).toContain('Manage Humm Keyboard');
      const buttons = app.root.findAllByType(Pressable);
      const shortcut = buttons.find(
        node => node.props.accessibilityLabel === 'Enable Humm',
      );
      expect(shortcut).toBeDefined();
      await act(async () => shortcut?.props.onPress());
      expect(openHummKeyboardSettings).toHaveBeenCalledTimes(1);
      expect(ReactNativeHapticFeedback.trigger).toHaveBeenCalledTimes(
        enabled ? 1 : 0,
      );

      const back = buttons.find(
        node => node.props.accessibilityLabel === 'Back',
      );
      expect(back).toBeDefined();
      act(() => back?.props.onPress());
      expect(onBack).toHaveBeenCalledTimes(1);
    },
  );
});
