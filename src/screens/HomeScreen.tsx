import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
  useWindowDimensions,
} from 'react-native';
import {CircleArrowUp, Languages, Menu, Send, X} from 'lucide-react-native';
import {Theme} from '../theme';
import {useApp} from '../context/AppContext';
import EmptyTranscriptionsArt from '../components/EmptyTranscriptionsArt';
import HummLogo from '../components/HummLogo';
import MorphicButton from '../components/MorphicButton';
import StatChip from '../components/StatChip';
import MorphicCard from '../components/MorphicCard';
import AccountSyncStatus from '../components/settings/AccountSyncStatus';
import TranscriptionCard from '../components/TranscriptionCard';
import DictationHealthTiles from '../components/DictationHealthTiles';
import {languageCode} from '../constants/languages';
import type {TranscriptionHistoryItem} from '../types';
import {writeAndVerifyClipboard} from '../services/clipboard';
import {androidDictationEnabled} from '../services/androidDictation';
import {navigationRef} from '../navigation/rootNavigation';
import {useReducedMotion} from '../hooks/useReducedMotion';

export function HomeContent({active = true}: {active?: boolean}) {
  const {
    stats,
    transcriptions,
    transcriptionsUnavailable,
    deleteTranscriptionItem,
    hasMoreTranscriptions,
    loadMoreTranscriptions,
  } = useApp();
  const [copyStatus, setCopyStatus] = useState<{
    message: string;
    success: boolean;
  } | null>(null);
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const sidebarProgress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const reducedMotion = useReducedMotion();
  const {width} = useWindowDimensions();
  const sidebarWidth = Math.min(320, width * 0.84);

  const openSidebar = useCallback(() => {
    if (closing.current) {
      return;
    }
    setSidebarVisible(true);
    Animated.timing(sidebarProgress, {
      toValue: 1,
      duration: reducedMotion ? 0 : 220,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, sidebarProgress]);

  const closeSidebar = useCallback(
    (afterClose?: () => void) => {
      if (closing.current) {
        return;
      }
      closing.current = true;
      Animated.timing(sidebarProgress, {
        toValue: 0,
        duration: reducedMotion ? 0 : 180,
        useNativeDriver: true,
      }).start(({finished}) => {
        closing.current = false;
        if (finished) {
          setSidebarVisible(false);
          afterClose?.();
        }
      });
    },
    [reducedMotion, sidebarProgress],
  );

  useEffect(() => {
    if (!active && sidebarVisible) {
      closeSidebar();
    }
  }, [active, sidebarVisible, closeSidebar]);

  const openGesture = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) =>
      Platform.OS === 'android' &&
      active &&
      !sidebarVisible &&
      gesture.x0 < 24 &&
      gesture.dx > 30 &&
      gesture.dx > Math.abs(gesture.dy) * 1.5,
    onPanResponderRelease: () => openSidebar(),
  });
  const closeGesture = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) =>
      gesture.dx < -20 && -gesture.dx > Math.abs(gesture.dy) * 1.5,
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx < -45 || gesture.vx < -0.5) {
        closeSidebar();
      }
    },
  });

  const handleCopy = useCallback(
    async (item: TranscriptionHistoryItem, text: string, original = false) => {
      const {success} = await writeAndVerifyClipboard(text);
      const feature =
        item.feature === 'translation' ? 'Translation' : 'Transcription';
      const copyLabel = original
        ? `Original ${feature.toLowerCase()}`
        : feature;
      const message = success ? `${copyLabel} copied!` : 'Copy failed';

      if (Platform.OS === 'android') {
        ToastAndroid.show(message, ToastAndroid.SHORT);
        return;
      }
      setCopyStatus({message, success});
    },
    [],
  );

  useEffect(() => {
    if (!copyStatus) {
      return;
    }
    const timeout = setTimeout(() => setCopyStatus(null), 1800);
    return () => clearTimeout(timeout);
  }, [copyStatus]);

  const handleDelete = useCallback(
    (item: TranscriptionHistoryItem) => {
      deleteTranscriptionItem(item.id);
    },
    [deleteTranscriptionItem],
  );

  const languageCodes = new Set(
    stats.languagesSpoken
      .map(
        language =>
          languageCode(language.trim().toLowerCase()).split(/[-_]/)[0],
      )
      .filter(code => /^[a-z]{2,3}$/.test(code)),
  );
  const languageLabel = [...languageCodes].slice(0, 4).join(', ') || '--';

  return (
    <View style={styles.container} {...openGesture.panHandlers}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        {Platform.OS === 'android' ? (
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open navigation menu"
              onPress={openSidebar}
              style={styles.menuButton}
              hitSlop={8}>
              <Menu size={24} color={Theme.colors.white} />
            </Pressable>
            <HummLogo width={200} height={80} showText />
          </View>
        ) : (
          <HummLogo width={200} height={80} showText />
        )}

        <DictationHealthTiles />

        <View style={styles.statsGrid}>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <StatChip label="Total Words" value={stats.totalWords} />
            </View>
            <View style={styles.statCell}>
              <StatChip label="Apps" value={stats.appsUsed} />
            </View>
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <StatChip label="WPM" value={stats.wpm} />
            </View>
            <View style={styles.statCell}>
              <StatChip label="Languages" value={languageLabel} />
            </View>
          </View>
        </View>

        <View style={styles.statusRow}>
          <Text style={styles.statusText}>
            {androidDictationEnabled
              ? 'Tap a text field to use the floating Humm button'
              : 'Dictation is temporarily paused'}
          </Text>
        </View>
        {copyStatus ? (
          <Text
            style={[
              styles.copyStatus,
              !copyStatus.success && styles.copyStatusError,
            ]}>
            {copyStatus.message}
          </Text>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Transcriptions</Text>
          <AccountSyncStatus />

          {transcriptions.length === 0 ? (
            <MorphicCard style={styles.emptyCard}>
              <View style={styles.emptyContent}>
                <EmptyTranscriptionsArt />
                <Text style={styles.emptyText}>
                  {transcriptionsUnavailable
                    ? 'Transcriptions are unavailable right now'
                    : 'No saved transcriptions'}
                </Text>
              </View>
            </MorphicCard>
          ) : (
            transcriptions.map(item => (
              <TranscriptionCard
                key={item.id}
                item={item}
                onCopy={handleCopy}
                onDelete={handleDelete}
              />
            ))
          )}
          {hasMoreTranscriptions && (
            <MorphicButton
              label="Load more transcriptions"
              variant="outline"
              onPress={loadMoreTranscriptions}
            />
          )}
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>
      {Platform.OS === 'android' && (
        <Modal
          visible={sidebarVisible}
          transparent
          animationType="none"
          onRequestClose={() => closeSidebar()}>
          <View style={styles.sidebarOverlay} accessibilityViewIsModal>
            <Animated.View
              style={[StyleSheet.absoluteFill, {opacity: sidebarProgress}]}>
              <Pressable
                style={styles.backdrop}
                accessibilityRole="button"
                accessibilityLabel="Close navigation menu"
                onPress={() => closeSidebar()}
              />
            </Animated.View>
            <Animated.View
              {...closeGesture.panHandlers}
              style={[
                styles.sidebar,
                {
                  width: sidebarWidth,
                  transform: [
                    {
                      translateX: sidebarProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-sidebarWidth, 0],
                      }),
                    },
                  ],
                },
              ]}>
              <View style={styles.sidebarHeader}>
                <Text style={styles.sidebarTitle}>Menu</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close menu"
                  onPress={() => closeSidebar()}
                  hitSlop={8}
                  style={styles.closeButton}>
                  <X size={22} color={Theme.colors.white} />
                </Pressable>
              </View>
              {[
                ...(androidDictationEnabled
                  ? [
                      {
                        label: 'Translate',
                        route: 'Translate' as const,
                        Icon: Languages,
                      },
                    ]
                  : []),
                {
                  label: 'Invite a friend and earn',
                  route: 'Invitations' as const,
                  Icon: Send,
                },
                {
                  label: 'Subscription',
                  route: 'Subscription' as const,
                  Icon: CircleArrowUp,
                },
              ].map(({label, route, Icon}) => (
                <Pressable
                  key={route}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  style={styles.sidebarItem}
                  onPress={() =>
                    closeSidebar(() => {
                      if (navigationRef.isReady()) {
                        navigationRef.navigate(route);
                      }
                    })
                  }>
                  <Icon size={21} color={Theme.colors.white} />
                  <Text style={styles.sidebarLabel}>{label}</Text>
                </Pressable>
              ))}
            </Animated.View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1},
  header: {height: 80, alignItems: 'center', justifyContent: 'center'},
  menuButton: {
    position: 'absolute',
    left: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  sidebarOverlay: {flex: 1, flexDirection: 'row'},
  backdrop: {flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.6)'},
  sidebar: {
    flex: 0,
    backgroundColor: Theme.colors.surface,
    paddingHorizontal: Theme.spacing.xl,
    paddingTop: Theme.spacing.xxl,
  },
  sidebarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Theme.spacing.xxl,
  },
  sidebarTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 24,
    color: Theme.colors.white,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarItem: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
  },
  sidebarLabel: {
    flexShrink: 1,
    fontFamily: Theme.typography.interMedium,
    fontSize: 16,
    color: Theme.colors.white,
  },
  scroll: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  scrollContent: {
    paddingHorizontal: Theme.spacing.xl,
    paddingTop: Theme.spacing.lg,
  },
  statsGrid: {
    marginTop: Theme.spacing.xl,
    gap: Theme.spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Theme.spacing.sm,
  },
  statCell: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
    marginTop: Theme.spacing.lg,
    paddingVertical: Theme.spacing.sm,
  },
  statusText: {
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    color: Theme.colors.textSecondary,
  },
  copyStatus: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 12,
    color: Theme.colors.green,
    marginTop: Theme.spacing.sm,
  },
  copyStatusError: {
    color: Theme.colors.error,
  },
  section: {
    marginTop: Theme.spacing.xxl,
  },
  sectionTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 24,
    color: Theme.colors.white,
    marginBottom: Theme.spacing.lg,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: Theme.spacing.lg,
  },
  emptyContent: {
    alignItems: 'center',
    gap: Theme.spacing.md,
  },
  emptyText: {
    fontFamily: Theme.typography.inter,
    fontSize: 15,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
  },
  bottomSpacer: {
    height: 100,
  },
});
