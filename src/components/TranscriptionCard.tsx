import React, {useState, useCallback} from 'react';
import {View, Text, Pressable, StyleSheet} from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutUp,
  FadeOut,
  LinearTransition,
} from 'react-native-reanimated';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  MoreVertical,
  Trash2,
} from 'lucide-react-native';
import {Theme} from '../theme';
import {useSpringPress} from '../hooks/useSpringPress';
import MorphicCard from './MorphicCard';
import type {TranscriptionHistoryItem} from '../types';

type TranscriptionCardProps = {
  item: TranscriptionHistoryItem;
  onCopy: (
    item: TranscriptionHistoryItem,
    text: string,
    original?: boolean,
  ) => void;
  onDelete: (item: TranscriptionHistoryItem) => void;
};

const platformLabels = {
  android: 'Android',
  ios: 'iOS',
  mac: 'macOS',
  web: 'Web',
  windows: 'Windows',
};

export default function TranscriptionCard({
  item,
  onCopy,
  onDelete,
}: TranscriptionCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const {animatedStyle, onPressIn, onPressOut} = useSpringPress(0.98);
  const feature = item.feature ?? 'transcription';
  const hasText = Boolean(item.text?.trim());
  const canExpand = hasText && item.status !== 'failed';
  const originalText = item.rawText?.trim() ? item.rawText : undefined;
  const Chevron = expanded ? ChevronUp : ChevronDown;

  const handleCopy = useCallback(() => {
    onCopy(item, item.text);
    setMenuOpen(false);
  }, [item, onCopy]);

  const handleDelete = useCallback(() => {
    onDelete(item);
    setMenuOpen(false);
  }, [item, onDelete]);

  const timeString = new Date(item.timestamp).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const platform = item.source === 'keyboard_toolbar'
    ? 'Humm Keyboard'
    : item.platform && platformLabels[item.platform];
  const details = [
    item.language,
    platform,
    item.recovered ? 'Recovered on this device' : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  const statusColor =
    item.status === 'failed' ? Theme.colors.error : Theme.colors.orange;
  const previewText = hasText
    ? item.text
    : item.status === 'pending'
    ? 'Transcript pending.'
    : 'undefined';

  return (
    <Animated.View
      style={animatedStyle}
      layout={LinearTransition.springify()
        .damping(Theme.spring.damping)
        .stiffness(Theme.spring.stiffness)}
      entering={FadeInDown.duration(Theme.motion.duration.short)}
      exiting={FadeOutUp.duration(Theme.motion.duration.short)}>
      <MorphicCard style={styles.card}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {item.status !== 'success' && (
              <View
                style={[styles.statusDot, {backgroundColor: statusColor}]}
              />
            )}
            <Text style={styles.time}>{timeString}</Text>
            <Text style={styles.wordCount}>{item.wordCount} words</Text>
          </View>
          <View style={styles.actions}>
            {canExpand && (
              <Pressable
                onPress={() => setExpanded(current => !current)}
                accessibilityRole="button"
                accessibilityLabel={`${
                  expanded ? 'Hide' : 'Show'
                } full ${feature}`}
                accessibilityState={{expanded}}
                hitSlop={4}
                style={styles.menuButton}>
                <Chevron size={18} color={Theme.colors.textSecondary} />
              </Pressable>
            )}
            <Pressable
              onPress={() => setMenuOpen(current => !current)}
              accessibilityRole="button"
              accessibilityLabel={
                feature === 'translation'
                  ? 'Translation actions'
                  : 'Transcription actions'
              }
              accessibilityState={{expanded: menuOpen}}
              hitSlop={4}
              style={styles.menuButton}>
              <MoreVertical size={18} color={Theme.colors.textSecondary} />
            </Pressable>
          </View>
        </View>
        {hasText ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={`Copies the ${feature}`}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            onPress={handleCopy}>
            <Text style={styles.text} numberOfLines={expanded ? undefined : 3}>
              {previewText}
            </Text>
          </Pressable>
        ) : (
          <Text style={styles.text}>{previewText}</Text>
        )}
        {details ? <Text style={styles.language}>{details}</Text> : null}
        {expanded && canExpand && (
          <View style={styles.disclosure}>
            <Text style={styles.originalLabel}>Original text</Text>
            {originalText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={`Copies the original ${feature}`}
                onPress={() => onCopy(item, originalText, true)}>
                <Text style={styles.text}>{originalText}</Text>
              </Pressable>
            ) : (
              <Text style={styles.text}>undefined</Text>
            )}
          </View>
        )}
        {menuOpen && (
          <Animated.View
            entering={FadeInDown.duration(
              Theme.motion.duration.short,
            ).withInitialValues({
              transform: [{translateY: -Theme.motion.lift.md}],
            })}
            exiting={FadeOut.duration(100)}
            style={styles.disclosure}>
            {hasText && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy"
                style={styles.menuItem}
                onPress={handleCopy}>
                <Copy size={16} color={Theme.colors.white} />
                <Text style={styles.menuItemText}>Copy</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete"
              style={styles.menuItem}
              onPress={handleDelete}>
              <Trash2 size={16} color={Theme.colors.error} />
              <Text style={[styles.menuItemText, {color: Theme.colors.error}]}>
                Delete
              </Text>
            </Pressable>
          </Animated.View>
        )}
      </MorphicCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: Theme.spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Theme.spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    flexWrap: 'wrap',
    gap: Theme.spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  time: {
    fontFamily: Theme.typography.inter,
    fontSize: 12,
    color: Theme.colors.textSecondary,
  },
  wordCount: {
    fontFamily: Theme.typography.inter,
    fontSize: 12,
    color: Theme.colors.textSecondary,
  },
  text: {
    fontFamily: Theme.typography.inter,
    fontSize: 15,
    color: Theme.colors.white,
    lineHeight: 22,
  },
  language: {
    fontFamily: Theme.typography.inter,
    fontSize: 11,
    color: Theme.colors.textSecondary,
    marginTop: Theme.spacing.sm,
  },
  menuButton: {
    padding: Theme.spacing.xs,
  },
  disclosure: {
    marginTop: Theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
    paddingTop: Theme.spacing.md,
    gap: Theme.spacing.sm,
  },
  originalLabel: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 12,
    color: Theme.colors.textSecondary,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
    paddingVertical: Theme.spacing.sm,
  },
  menuItemText: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    color: Theme.colors.white,
  },
});
