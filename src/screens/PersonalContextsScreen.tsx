import React, {useState, useCallback} from 'react';
import {View, Text, ScrollView, StyleSheet} from 'react-native';
import {Theme} from '../theme';
import {useApp} from '../context/AppContext';
import MorphicButton from '../components/MorphicButton';
import MorphicCard from '../components/MorphicCard';
import MorphicInput from '../components/MorphicInput';
import MorphicBottomSheet from '../components/MorphicBottomSheet';
import ContextCard from '../components/ContextCard';
import EmptyContextsArt from '../components/EmptyContextsArt';
import AccountSyncStatus from '../components/settings/AccountSyncStatus';
import type {PersonalContext} from '../types';

type PersonalContextsContentProps = {
  /** True while the Contexts tab is the visible tab. */
  active?: boolean;
};

export function PersonalContextsContent({
  active = true,
}: PersonalContextsContentProps = {}) {
  const {
    personalContexts,
    contextsUnavailable,
    recoveredContexts,
    dismissRecoveredContext,
    savePersonalContext,
    deletePersonalContext,
  } = useApp();
  const [recoveredId, setRecoveredId] = useState<string>();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [deleteSheetVisible, setDeleteSheetVisible] = useState(false);
  const [editingContext, setEditingContext] = useState<PersonalContext | null>(
    null,
  );
  const [deletingContext, setDeletingContext] =
    useState<PersonalContext | null>(null);
  const [triggerPhrase, setTriggerPhrase] = useState('');
  const [snippet, setSnippet] = useState('');

  const handleAdd = useCallback(() => {
    setRecoveredId(undefined);
    setEditingContext(null);
    setTriggerPhrase('');
    setSnippet('');
    setSheetVisible(true);
  }, []);

  const handleEdit = useCallback((ctx: PersonalContext) => {
    setRecoveredId(undefined);
    setEditingContext(ctx);
    setTriggerPhrase(ctx.trigger ?? '');
    setSnippet(ctx.snippet ?? '');
    setSheetVisible(true);
  }, []);

  function reviewSaved(ctx: PersonalContext & {serverId?: string}) {
    setRecoveredId(ctx.id);
    setEditingContext(
      personalContexts.find(item =>
        ctx.serverId
          ? item.id === ctx.serverId
          : Boolean(ctx.trigger) && item.trigger === ctx.trigger,
      ) ?? null,
    );
    setTriggerPhrase(ctx.trigger ?? '');
    setSnippet(ctx.snippet ?? '');
    setSheetVisible(true);
  }

  const handleDeletePrompt = useCallback((ctx: PersonalContext) => {
    setDeletingContext(ctx);
    setDeleteSheetVisible(true);
  }, []);

  const handleDeleteConfirm = useCallback(() => {
    if (deletingContext) {
      deletePersonalContext(deletingContext);
    }
    setDeleteSheetVisible(false);
    setDeletingContext(null);
  }, [deletingContext, deletePersonalContext]);

  const handleSave = useCallback(() => {
    const trigger = triggerPhrase.trim();
    const trimmedSnippet = snippet.trim();
    if (!trigger || !trimmedSnippet) {
      return;
    }
    savePersonalContext(
      {trigger, snippet: trimmedSnippet},
      editingContext ?? undefined,
    );
    if (recoveredId) {
      dismissRecoveredContext(recoveredId);
      setRecoveredId(undefined);
    }

    setSheetVisible(false);
    setTriggerPhrase('');
    setSnippet('');
    setEditingContext(null);
  }, [
    triggerPhrase,
    snippet,
    editingContext,
    savePersonalContext,
    recoveredId,
    dismissRecoveredContext,
  ]);

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Personal Contexts</Text>
          </View>
          <MorphicButton
            variant="outline"
            compact
            label="Add Context"
            onPress={handleAdd}
          />
        </View>
        <Text style={styles.description}>
          Map trigger phrases to text snippets.
        </Text>

        <AccountSyncStatus />
        {personalContexts.length === 0 && !contextsUnavailable && (
          <View style={styles.emptyContainer}>
            <EmptyContextsArt active={active} />
            <Text style={styles.emptyTitle}>No personal contexts yet</Text>
            <Text style={styles.emptyText}>
              Add phrases like "my email" to auto-replace with your actual email
            </Text>
          </View>
        )}
        {personalContexts.map(ctx => (
          <ContextCard
            key={ctx.id}
            context={ctx}
            onEdit={handleEdit}
            onDelete={handleDeletePrompt}
          />
        ))}
        {recoveredContexts.length > 0 && (
          <View>
            <Text style={[styles.subtitle, styles.recoveredTitle]}>
              Saved context edits
            </Text>
            {recoveredContexts.map(ctx => (
              <ContextCard
                key={ctx.id}
                context={ctx}
                onEdit={() => reviewSaved(ctx)}
              />
            ))}
          </View>
        )}
        {personalContexts.length === 0 && contextsUnavailable && (
          <MorphicCard>
            <Text style={[styles.emptyText, styles.unavailableText]}>
              Personal contexts are unavailable right now
            </Text>
          </MorphicCard>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <MorphicBottomSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}>
        <Text style={styles.sheetTitle}>
          {editingContext ? 'Edit Context' : 'Add Context'}
        </Text>
        <View style={styles.sheetInputs}>
          <MorphicInput
            label="Trigger phrase"
            value={triggerPhrase}
            onChangeText={setTriggerPhrase}
            placeholder='e.g. "my email"'
          />
          <MorphicInput
            label="Snippet"
            value={snippet}
            onChangeText={setSnippet}
            placeholder="e.g. john@example.com"
            multiline
          />
        </View>
        <MorphicButton
          label="Save"
          onPress={handleSave}
          disabled={!triggerPhrase.trim() || !snippet.trim()}
        />
      </MorphicBottomSheet>

      <MorphicBottomSheet
        visible={deleteSheetVisible}
        onClose={() => setDeleteSheetVisible(false)}>
        <Text style={styles.sheetTitle}>Delete Context</Text>
        <Text style={styles.deleteText}>
          Are you sure you want to delete the context for "
          {deletingContext?.trigger}"?
        </Text>
        <View style={styles.deleteActions}>
          <MorphicButton
            variant="ghost"
            label="Cancel"
            onPress={() => setDeleteSheetVisible(false)}
            compact
          />
          <MorphicButton label="Delete" onPress={handleDeleteConfirm} compact />
        </View>
      </MorphicBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  recoveredTitle: {marginBottom: Theme.spacing.sm},
  unavailableText: {textAlign: 'left'},
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Theme.spacing.xl,
    paddingTop: Theme.spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Theme.spacing.md,
  },
  headerText: {
    flex: 1,
    marginRight: Theme.spacing.lg,
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
    marginBottom: Theme.spacing.xs,
  },
  description: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 14,
    lineHeight: 21,
    color: Theme.colors.textSecondary,
    marginBottom: Theme.spacing.xxl,
  },
  subtitle: {
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    color: Theme.colors.textSecondary,
  },
  emptyContainer: {
    paddingTop: Theme.spacing.md,
    paddingBottom: Theme.spacing.xxxl,
    alignItems: 'center',
  },
  emptyTitle: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    color: Theme.colors.white,
    textAlign: 'center',
    marginTop: Theme.spacing.xl,
    marginBottom: Theme.spacing.xs,
  },
  emptyText: {
    fontFamily: Theme.typography.inter,
    fontSize: 15,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 300,
  },
  bottomSpacer: {
    height: 100,
  },
  sheetTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 22,
    color: Theme.colors.white,
    marginBottom: Theme.spacing.xl,
  },
  sheetInputs: {
    gap: Theme.spacing.lg,
    marginBottom: Theme.spacing.xl,
  },
  deleteText: {
    fontFamily: Theme.typography.inter,
    fontSize: 15,
    color: Theme.colors.textSecondary,
    marginBottom: Theme.spacing.xl,
    lineHeight: 22,
  },
  deleteActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Theme.spacing.md,
  },
});
