import React, {useEffect, useRef, useState} from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {Check, Pencil} from 'lucide-react-native';
import MorphicBottomSheet from '../components/MorphicBottomSheet';
import MorphicButton from '../components/MorphicButton';
import MorphicCard from '../components/MorphicCard';
import MorphicInput from '../components/MorphicInput';
import AccountSyncStatus from '../components/settings/AccountSyncStatus';
import {
  CUSTOM_TONE_MAX_LENGTH,
  CUSTOM_TONE_NAME_MAX_LENGTH,
  TONES,
  selectedToneId,
  type CustomTone,
} from '../constants/tones';
import {useApp} from '../context/AppContext';
import {Theme} from '../theme';

type ToneEditor = {
  editing: boolean;
  id?: string;
  revision: number;
  name: string;
  instruction: string;
  recoveryIds: string[];
  failure?: {message: string; conflict: boolean};
};

function ToneCard({
  name,
  description,
  example,
  selected = false,
  onSelect,
  onEdit,
}: {
  name: string;
  description: string;
  example?: string;
  selected?: boolean;
  onSelect?: () => void;
  onEdit?: () => void;
}) {
  const details = (
    <>
      <View style={styles.cardHeading}>
        <Text style={styles.cardTitle}>{name}</Text>
        {selected && <Check size={18} color={Theme.colors.orange} />}
      </View>
      <Text style={styles.bodyText} numberOfLines={3}>
        {description}
      </Text>
      {example && <Text style={styles.example}>{example}</Text>}
    </>
  );

  return (
    <MorphicCard style={[styles.card, selected && styles.selectedCard]}>
      {onSelect ? (
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel={name}
          accessibilityState={{checked: selected}}
          onPress={onSelect}
          style={styles.cardBody}>
          {details}
        </Pressable>
      ) : (
        <View style={styles.cardBody}>{details}</View>
      )}
      {onEdit && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit ${name}`}
          onPress={onEdit}
          style={styles.editButton}>
          <Pencil size={17} color={Theme.colors.textSecondary} />
        </Pressable>
      )}
    </MorphicCard>
  );
}

export function TonesContent({active}: {active?: boolean}) {
  const {
    toneConfiguration,
    toneReady,
    toneRevision,
    saveTone,
    selectTone,
    recoveredTones,
    dismissRecoveredTone,
  } = useApp();
  const [editor, setEditor] = useState<ToneEditor | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const submitting = useRef(false);
  const selected = selectedToneId(toneConfiguration);
  const savedTone = toneConfiguration.customTones.find(
    tone => tone.id === editor?.id,
  );
  const sheetOpen = Boolean(active && editor);

  useEffect(() => {
    if (!sheetOpen) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!submitting.current) setEditor(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [sheetOpen]);

  function openEditor(tone?: CustomTone, recoveryId?: string) {
    setEditor({
      editing: toneConfiguration.customTones.some(item => item.id === tone?.id),
      id: tone?.id,
      revision: toneRevision,
      name: tone?.name ?? '',
      instruction: tone?.instruction ?? '',
      recoveryIds: recoveryId ? [recoveryId] : [],
    });
  }

  async function handleSelect(id: string) {
    setSelectionError(undefined);
    if (id === selected) return;
    try {
      await selectTone(id);
    } catch (error) {
      setSelectionError(
        error instanceof Error
          ? error.message
          : 'Could not select this tone. Try again.',
      );
    }
  }

  async function handleSave() {
    if (!editor || submitting.current) return;
    const name = editor.name.trim();
    const instruction = editor.instruction.trim();
    if (!name || !instruction) return;

    submitting.current = true;
    setSaving(true);
    try {
      const revision = editor.failure?.conflict
        ? toneRevision
        : editor.revision;
      await saveTone({name, instruction}, editor.id, revision);
      editor.recoveryIds.forEach(dismissRecoveredTone);
      setEditor(null);
    } catch (error) {
      const issue = error as
        | {code?: string; operationId?: string; toneId?: string}
        | undefined;
      const conflict = issue?.code === 'PROFILE_CONFLICT';
      setEditor({
        ...editor,
        id: editor.id ?? issue?.toneId,
        recoveryIds: issue?.operationId
          ? [...editor.recoveryIds, issue.operationId]
          : editor.recoveryIds,
        failure: {
          message: conflict
            ? 'Tones changed on another device. Review the saved value before retrying.'
            : error instanceof Error
            ? error.message
            : 'Could not save this tone. Try again.',
          conflict,
        },
      });
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.container}>
      <View
        style={styles.container}
        accessibilityElementsHidden={sheetOpen}
        importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Tones
          </Text>
          <MorphicButton
            compact
            disabled={!toneReady}
            label="Add Tone"
            variant="outline"
            onPress={() => openEditor()}
          />
        </View>
        <ScrollView
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}>
          <AccountSyncStatus />
          {selectionError && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {selectionError}
            </Text>
          )}
          {TONES.map(tone => (
            <ToneCard
              key={tone.id}
              name={tone.label}
              description={tone.description}
              example={tone.example}
              selected={tone.id === selected}
              onSelect={
                toneReady ? () => void handleSelect(tone.id) : undefined
              }
            />
          ))}
          {toneConfiguration.customTones.map(tone => (
            <ToneCard
              key={tone.id}
              name={tone.name}
              description={tone.instruction}
              selected={tone.id === selected}
              onSelect={
                toneReady ? () => void handleSelect(tone.id) : undefined
              }
              onEdit={toneReady ? () => openEditor(tone) : undefined}
            />
          ))}
          {recoveredTones.length > 0 && (
            <View>
              <Text style={styles.recoveredTitle}>Saved tone edits</Text>
              {recoveredTones.map(({operationId, tone}) => (
                <ToneCard
                  key={operationId}
                  name={tone.name}
                  description={tone.instruction}
                  onEdit={
                    toneReady ? () => openEditor(tone, operationId) : undefined
                  }
                />
              ))}
            </View>
          )}
        </ScrollView>
      </View>

      <MorphicBottomSheet
        visible={sheetOpen}
        onClose={() => {
          if (!submitting.current) setEditor(null);
        }}>
        {editor && (
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              {editor.editing ? 'Edit Tone' : 'Add Tone'}
            </Text>
            <View style={styles.fields}>
              <MorphicInput
                label="Tone name"
                value={editor.name}
                maxLength={CUSTOM_TONE_NAME_MAX_LENGTH}
                placeholder="e.g. Team updates"
                editable={!saving}
                onChangeText={name =>
                  setEditor(current => current && {...current, name})
                }
              />
              <MorphicInput
                label="Instructions"
                value={editor.instruction}
                maxLength={CUSTOM_TONE_MAX_LENGTH}
                placeholder="e.g. Use short sentences and a friendly voice."
                multiline
                editable={!saving}
                onChangeText={instruction =>
                  setEditor(current => current && {...current, instruction})
                }
              />
              <Text style={[styles.bodyText, styles.counter]}>
                {editor.instruction.length}/{CUSTOM_TONE_MAX_LENGTH}
              </Text>
              {editor.failure && (
                <View>
                  <Text accessibilityLiveRegion="polite" style={styles.error}>
                    {editor.failure.message}
                  </Text>
                  {editor.failure.conflict && savedTone && (
                    <Text style={styles.bodyText} numberOfLines={3}>
                      {`Saved ${savedTone.name}: ${savedTone.instruction}`}
                    </Text>
                  )}
                </View>
              )}
            </View>
            <MorphicButton
              label={
                saving
                  ? 'Saving…'
                  : editor.failure?.conflict
                  ? 'Retry save'
                  : 'Save'
              }
              disabled={
                saving || !editor.name.trim() || !editor.instruction.trim()
              }
              onPress={() => void handleSave()}
            />
          </ScrollView>
        )}
      </MorphicBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Theme.colors.background},
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Theme.spacing.lg,
    paddingHorizontal: Theme.spacing.xl,
    paddingVertical: Theme.spacing.lg,
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
  },
  list: {paddingHorizontal: Theme.spacing.xl, paddingBottom: Theme.spacing.xl},
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: Theme.spacing.md,
    padding: 0,
  },
  selectedCard: {borderColor: Theme.colors.orange},
  cardBody: {flex: 1, padding: Theme.spacing.lg, gap: Theme.spacing.xs},
  cardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
  },
  cardTitle: {
    flexShrink: 1,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
    color: Theme.colors.white,
  },
  bodyText: {
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    lineHeight: 20,
    color: Theme.colors.textSecondary,
  },
  example: {
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    lineHeight: 20,
    color: Theme.colors.white,
  },
  editButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recoveredTitle: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.interMedium,
    marginBottom: Theme.spacing.sm,
  },
  sheetTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 22,
    color: Theme.colors.white,
    marginBottom: Theme.spacing.xl,
  },
  fields: {gap: Theme.spacing.lg, marginBottom: Theme.spacing.xl},
  counter: {alignSelf: 'flex-end', marginTop: -Theme.spacing.sm},
  error: {
    color: Theme.colors.error,
    fontFamily: Theme.typography.inter,
    marginBottom: Theme.spacing.sm,
  },
});
