import React, {useEffect, useState} from 'react';
import {
  AppState,
  NativeModules,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {CheckCircle, Keyboard, Settings} from 'lucide-react-native';
import {Theme} from '../../theme';
import MorphicCard from '../../components/MorphicCard';
import MorphicButton from '../../components/MorphicButton';
import OnboardingFrame from '../../components/onboarding/OnboardingFrame';
import SettingsPage from '../../components/settings/SettingsPage';

type KeyboardPermissionScreenProps =
  | {
      mode?: 'onboarding';
      step: number;
      totalSteps: number;
      onBack?: () => void;
      onContinue: () => void;
    }
  | {mode: 'repair'; onBack: () => void};

type KeyboardAccessState = 'disabled' | 'enabled' | 'selected' | 'unavailable';

const keyboardCopy: Record<KeyboardAccessState, {
  title: string;
  description: string;
  action?: string;
}> = {
  disabled: {
    title: 'Humm is disabled',
    description: 'Open Android’s keyboard settings and turn on Humm Keyboard.',
    action: 'Enable Humm',
  },
  enabled: {
    title: 'Humm is enabled',
    description: 'Choose Humm Keyboard in the Android picker. Use this button if your phone hides the switch icon.',
    action: 'Switch to Humm',
  },
  selected: {
    title: 'Humm is selected',
    description: 'Tap a text field in any app to open Humm.',
    action: 'Try Humm Keyboard',
  },
  unavailable: {
    title: 'Keyboard setup unavailable',
    description: 'Android keyboard selection is unavailable here.',
  },
};

const manualTileInstructions =
  'Swipe down to open Quick Settings, tap Edit, and add Humm Keyboard.';

export default function KeyboardPermissionScreen(
  props: KeyboardPermissionScreenProps,
) {
  const [state, setState] = useState<KeyboardAccessState>();
  const [error, setError] = useState(false);
  const [tilePending, setTilePending] = useState(false);
  const [tileStatus, setTileStatus] = useState<string>();
  const bridge = NativeModules.HummBridge;
  const supportsTilePrompt = Number(Platform.Version) >= 33;
  const showTile = props.mode === 'repair' && state && state !== 'unavailable';

  useEffect(() => {
    let checkNumber = 0;
    const checkState = async () => {
      const current = ++checkNumber;
      try {
        const next: KeyboardAccessState | undefined =
          await bridge?.getKeyboardAccessState?.();
        if (current === checkNumber) setState(next ?? 'unavailable');
      } catch {
        if (current === checkNumber) setState('unavailable');
      }
    };
    checkState();
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') checkState();
    });
    return () => {
      checkNumber++;
      subscription.remove();
    };
  }, [bridge]);

  async function openSetup() {
    setError(false);
    try {
      const opened = state === 'disabled'
        ? await bridge?.openHummKeyboardSettings?.()
        : await bridge?.openHummKeyboardPicker?.();
      setError(opened !== true);
    } catch {
      setError(true);
    }
  }

  async function addTile() {
    setTilePending(true);
    try {
      const result = await bridge?.addHummKeyboardTile?.();
      if (result === 'added' || result === 'already_added') {
        setTileStatus('Humm Keyboard is in Quick Settings.');
      } else {
        setTileStatus(manualTileInstructions);
      }
    } catch {
      setTileStatus(manualTileInstructions);
    } finally {
      setTilePending(false);
    }
  }

  const copy = state ? keyboardCopy[state] : undefined;
  const isEnabled = state === 'enabled' || state === 'selected';
  const content = (
    <>
      <Text style={styles.subtitle}>
        Dictate or translate directly in the app where you’re typing.
      </Text>

      <MorphicCard style={styles.pathCard}>
        <View style={styles.pathHeader}>
          <Keyboard
            size={22}
            color={isEnabled ? Theme.colors.green : Theme.colors.orange}
            strokeWidth={2}
          />
          <Text accessibilityLiveRegion="polite" style={styles.pathTitle}>
            {copy?.title ?? 'Checking keyboard setup…'}
          </Text>
          {isEnabled && (
            <CheckCircle
              size={24}
              color={Theme.colors.green}
              strokeWidth={2}
              accessible={false}
            />
          )}
        </View>
        {copy && <Text style={styles.pathText}>{copy.description}</Text>}
        {!isEnabled && copy?.action && (
          <MorphicButton
            variant="outline"
            label={copy.action}
            onPress={openSetup}
            style={styles.settingsButton}
          />
        )}
        {error && (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            Open Android Settings and search for “On-screen keyboard” or “Current keyboard.”
          </Text>
        )}
      </MorphicCard>

      {isEnabled && copy?.action && (
        <MorphicButton
          variant="outline"
          label={copy.action}
          onPress={openSetup}
          style={styles.switchButton}
        />
      )}

      {showTile && (
        <MorphicCard style={styles.pathCard}>
          <View style={styles.pathHeader}>
            <Settings size={22} color={Theme.colors.orange} strokeWidth={2} />
            <Text style={styles.pathTitle}>Quick Settings shortcut</Text>
          </View>
          <Text style={styles.pathText}>
            Open the keyboard picker from another app when the switch icon is hidden.
          </Text>
          {supportsTilePrompt && (
            <MorphicButton
              variant="outline"
              label="Add to Quick Settings"
              disabled={tilePending}
              onPress={addTile}
              style={styles.settingsButton}
            />
          )}
          {(!supportsTilePrompt || tileStatus) && (
            <Text accessibilityLiveRegion="polite" style={styles.pathText}>
              {tileStatus ?? manualTileInstructions}
            </Text>
          )}
        </MorphicCard>
      )}
    </>
  );

  if (props.mode === 'repair') {
    return (
      <SettingsPage title="Manage Humm Keyboard" onBack={props.onBack}>
        {content}
      </SettingsPage>
    );
  }

  return (
    <OnboardingFrame
      step={props.step}
      totalSteps={props.totalSteps}
      onBack={props.onBack}
      onContinue={props.onContinue}>
      <Text accessibilityRole="header" style={styles.title}>
        Humm Keyboard
      </Text>
      {content}
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 32,
    color: Theme.colors.textPrimary,
    marginBottom: Theme.spacing.sm,
  },
  subtitle: {
    fontFamily: Theme.typography.inter,
    fontSize: 16,
    color: Theme.colors.textSecondary,
    lineHeight: 24,
    marginBottom: Theme.spacing.xl,
  },
  pathCard: {
    marginBottom: Theme.spacing.md,
  },
  pathHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
    marginBottom: Theme.spacing.md,
  },
  pathTitle: {
    flex: 1,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    color: Theme.colors.textPrimary,
  },
  pathText: {
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    color: Theme.colors.textSecondary,
    lineHeight: 20,
    marginBottom: Theme.spacing.sm,
  },
  settingsButton: {
    marginTop: Theme.spacing.sm,
  },
  switchButton: {
    marginBottom: Theme.spacing.md,
  },
  error: {
    marginTop: Theme.spacing.sm,
    color: Theme.colors.error,
    fontFamily: Theme.typography.inter,
    fontSize: 14,
  },
});
