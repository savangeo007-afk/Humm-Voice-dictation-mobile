import React, {useEffect, useState} from 'react';
import {NativeModules, Platform, StyleSheet, Text, View} from 'react-native';
import MorphicCard from '../../components/MorphicCard';
import MorphicSwitch from '../../components/MorphicSwitch';
import AccountSyncStatus from '../../components/settings/AccountSyncStatus';
import SettingsPage from '../../components/settings/SettingsPage';
import {useApp} from '../../context/AppContext';
import type {AdvancedSettingsScreenProps} from '../../navigation/types';
import {Theme} from '../../theme';

function Setting({
  label,
  description,
  value,
  onValueChange,
  disabled,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <MorphicCard style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        {description && <Text style={styles.description}>{description}</Text>}
      </View>
      <MorphicSwitch
        accessibilityLabel={label}
        accessibilityHint={description}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
      />
    </MorphicCard>
  );
}

export default function AdvancedSettingsScreen({
  navigation,
}: AdvancedSettingsScreenProps) {
  const {
    privacyMode,
    setPrivacyMode,
    soundEnabled,
    setSoundEnabled,
    hapticEnabled,
    setHapticEnabled,
  } = useApp();
  const [livePreview, setLivePreview] = useState<boolean | null>(null);
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    if (Platform.OS === 'android' && NativeModules.HummBridge?.getLiveTranscriptionPreview) {
      NativeModules.HummBridge.getLiveTranscriptionPreview().then((value: boolean) => {
        if (active) setLivePreview(value);
      }).catch(() => {
        if (active) setPreviewUnavailable(true);
      });
    } else if (Platform.OS === 'android') {
      setPreviewUnavailable(true);
    }
    return () => { active = false; };
  }, []);
  return (
    <SettingsPage title="Advanced Settings" onBack={navigation.goBack}>
      <AccountSyncStatus />
      <View style={styles.list}>
        <Setting
          label="Privacy Mode"
          description="Humm processes recordings in the cloud and saves new transcript history only on this device."
          value={privacyMode}
          onValueChange={setPrivacyMode}
        />
        <Setting
          label="Sound feedback"
          value={soundEnabled}
          onValueChange={setSoundEnabled}
        />
        <Setting
          label="Haptic feedback"
          value={hapticEnabled}
          onValueChange={setHapticEnabled}
        />
        {Platform.OS === 'android' && (
          <Setting
            label="Live transcription preview"
            description={previewUnavailable
              ? 'Update or restart Humm to use this setting.'
              : 'Show live text above the floating pill while you dictate.'}
            value={livePreview ?? true}
            disabled={livePreview === null}
            onValueChange={value => {
              NativeModules.HummBridge.setLiveTranscriptionPreview(value);
              setLivePreview(value);
            }}
          />
        )}
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  list: {gap: Theme.spacing.md},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
  },
  copy: {flex: 1},
  label: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    color: Theme.colors.white,
  },
  description: {
    marginTop: Theme.spacing.xs,
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    color: Theme.colors.textSecondary,
    lineHeight: 18,
  },
});
