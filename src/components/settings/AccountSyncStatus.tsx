import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useApp} from '../../context/AppContext';
import {Theme} from '../../theme';
import MorphicButton from '../MorphicButton';

const defaultMessages = {
  pending: 'Syncing changes…',
  error: 'Could not sync changes.',
  conflict: 'A newer version was saved on another device.',
};

export default function AccountSyncStatus() {
  const {syncStatus, syncMessage, retrySync} = useApp();
  if (syncStatus === 'idle') return null;

  return (
    <View style={styles.container}>
      <Text accessibilityLiveRegion="polite" style={styles.message}>
        {syncMessage ?? defaultMessages[syncStatus]}
      </Text>
      {syncStatus === 'error' && (
        <MorphicButton
          compact
          variant="outline"
          label="Retry sync"
          onPress={retrySync}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {gap: Theme.spacing.sm, paddingBottom: Theme.spacing.lg},
  message: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
  },
});
