import React, {useState, useCallback} from 'react';
import {View, Text, ScrollView, StyleSheet} from 'react-native';
import {Theme} from '../theme';
import {useApp} from '../context/AppContext';
import MorphicButton from '../components/MorphicButton';
import MorphicCard from '../components/MorphicCard';
import MorphicInput from '../components/MorphicInput';
import MorphicBottomSheet from '../components/MorphicBottomSheet';
import DictionaryCard from '../components/DictionaryCard';
import EmptyDictionaryArt from '../components/EmptyDictionaryArt';
import AccountSyncStatus from '../components/settings/AccountSyncStatus';
import type {DictionaryEntry} from '../types';

export function CustomDictionaryContent() {
  const {
    customDictionary,
    dictionaryUnavailable,
    recoveredDictionary,
    dismissRecoveredDictionary,
    saveDictionaryEntry,
    deleteDictionaryEntry,
  } = useApp();
  const [recoveredId, setRecoveredId] = useState<string>();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [deleteSheetVisible, setDeleteSheetVisible] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DictionaryEntry | null>(
    null,
  );
  const [deletingEntry, setDeletingEntry] = useState<DictionaryEntry | null>(
    null,
  );
  const [wrongWord, setWrongWord] = useState('');
  const [correctWord, setCorrectWord] = useState('');

  const handleAdd = useCallback(() => {
    setRecoveredId(undefined);
    setEditingEntry(null);
    setWrongWord('');
    setCorrectWord('');
    setSheetVisible(true);
  }, []);

  const handleEdit = useCallback((entry: DictionaryEntry) => {
    setRecoveredId(undefined);
    setEditingEntry(entry);
    setWrongWord(entry.wrong ?? '');
    setCorrectWord(entry.correct ?? '');
    setSheetVisible(true);
  }, []);

  function reviewSaved(entry: DictionaryEntry & {serverId?: string}) {
    setRecoveredId(entry.id);
    setEditingEntry(
      customDictionary.find(item =>
        entry.serverId
          ? item.id === entry.serverId
          : Boolean(entry.wrong) && item.wrong === entry.wrong,
      ) ?? null,
    );
    setWrongWord(entry.wrong ?? '');
    setCorrectWord(entry.correct ?? '');
    setSheetVisible(true);
  }

  const handleDeletePrompt = useCallback((entry: DictionaryEntry) => {
    setDeletingEntry(entry);
    setDeleteSheetVisible(true);
  }, []);

  const handleDeleteConfirm = useCallback(() => {
    if (deletingEntry) {
      deleteDictionaryEntry(deletingEntry);
    }
    setDeleteSheetVisible(false);
    setDeletingEntry(null);
  }, [deletingEntry, deleteDictionaryEntry]);

  const handleSave = useCallback(() => {
    const wrong = wrongWord.trim();
    const correct = correctWord.trim();
    if (!wrong || !correct) {
      return;
    }
    saveDictionaryEntry({wrong, correct}, editingEntry ?? undefined);
    if (recoveredId) {
      dismissRecoveredDictionary(recoveredId);
      setRecoveredId(undefined);
    }

    setSheetVisible(false);
    setWrongWord('');
    setCorrectWord('');
    setEditingEntry(null);
  }, [
    wrongWord,
    correctWord,
    editingEntry,
    saveDictionaryEntry,
    recoveredId,
    dismissRecoveredDictionary,
  ]);

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Custom Dictionary</Text>
          </View>
          <MorphicButton
            variant="outline"
            compact
            label="Add Word"
            onPress={handleAdd}
          />
        </View>
        <Text style={styles.description}>
          Correct recurring transcription errors.
        </Text>

        <AccountSyncStatus />
        {customDictionary.length === 0 && !dictionaryUnavailable && (
          <MorphicCard style={styles.emptyCard}>
            <View style={styles.emptyContent}>
              <EmptyDictionaryArt />
              <Text style={styles.emptyText}>
                Add words that get transcribed incorrectly
              </Text>
            </View>
          </MorphicCard>
        )}
        {customDictionary.map(entry => (
          <DictionaryCard
            key={entry.id}
            entry={entry}
            onEdit={handleEdit}
            onDelete={handleDeletePrompt}
          />
        ))}
        {recoveredDictionary.length > 0 && (
          <View>
            <Text style={[styles.subtitle, styles.recoveredTitle]}>
              Saved dictionary edits
            </Text>
            {recoveredDictionary.map(entry => (
              <DictionaryCard
                key={entry.id}
                entry={entry}
                onEdit={() => reviewSaved(entry)}
              />
            ))}
          </View>
        )}
        {customDictionary.length === 0 && dictionaryUnavailable && (
          <MorphicCard>
            <Text style={[styles.emptyText, styles.unavailableText]}>
              Dictionary is unavailable right now
            </Text>
          </MorphicCard>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <MorphicBottomSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}>
        <Text style={styles.sheetTitle}>
          {editingEntry ? 'Edit Word' : 'Add Word'}
        </Text>
        <View style={styles.sheetInputs}>
          <MorphicInput
            label="Wrong word"
            value={wrongWord}
            onChangeText={setWrongWord}
            placeholder="e.g. teh"
          />
          <MorphicInput
            label="Correct word"
            value={correctWord}
            onChangeText={setCorrectWord}
            placeholder="e.g. the"
          />
        </View>
        <MorphicButton
          label="Save"
          onPress={handleSave}
          disabled={!wrongWord.trim() || !correctWord.trim()}
        />
      </MorphicBottomSheet>

      <MorphicBottomSheet
        visible={deleteSheetVisible}
        onClose={() => setDeleteSheetVisible(false)}>
        <Text style={styles.sheetTitle}>Delete Entry</Text>
        <Text style={styles.deleteText}>
          Are you sure you want to delete the correction for "
          {deletingEntry?.wrong}"?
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
