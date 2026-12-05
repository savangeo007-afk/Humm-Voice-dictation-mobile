import React, {useEffect, useState} from 'react';
import {
  Alert,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {usePreventRemove} from '@react-navigation/native';
import {ChevronLeft} from 'lucide-react-native';
import {Theme} from '../../theme';
import {useApp} from '../../context/AppContext';
import MorphicButton from '../../components/MorphicButton';
import MorphicInput from '../../components/MorphicInput';
import AccountSyncStatus from '../../components/settings/AccountSyncStatus';
import CountryField from '../../components/settings/CountryField';
import PersonalLanguagesSection from '../../components/settings/PersonalLanguagesSection';
import {findCountry} from '../../constants/countries';
import {
  canPickProfilePhoto,
  pickProfilePhoto,
} from '../../modules/profilePhoto';
import type {PersonalDetailsScreenProps} from '../../navigation/types';
import {languageFields} from '../../services/database';
import type {UserProfile} from '../../types';
import {
  ageFromDateOfBirth,
  isApplicableAnswer,
  isValidAge,
} from '../../utils/profileDetails';

type Fields = {
  name: string;
  age: string;
  dateOfBirth: string;
  jobTitle: string;
  company: string;
  country: string;
  languages: string[];
};

type Draft = {
  values: Partial<Fields>;
  revisions: Record<string, number>;
};

const emptyDraft: Draft = {values: {}, revisions: {}};

const labels: Record<keyof Fields, string> = {
  name: 'Name',
  age: 'Age',
  dateOfBirth: 'Date of birth',
  jobTitle: 'Job title',
  company: 'Company',
  country: 'Country',
  languages: 'Languages',
};

function fieldRevisionKeys(field: keyof Fields): readonly string[] {
  return field === 'languages' ? languageFields : [field];
}

function isProfileConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'PROFILE_CONFLICT'
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function sameValue(
  value: string | string[],
  current: string | string[],
): boolean {
  if (typeof value === 'string' || typeof current === 'string') {
    return value === current;
  }
  return (
    value.length === current.length &&
    value.every((item, index) => item === current[index])
  );
}

export default function PersonalDetailsScreen({
  navigation,
}: PersonalDetailsScreenProps) {
  const {
    userProfile,
    profileRevisions,
    avatarUrl,
    googleAvatarUrl,
    saveAvatar,
    updateUserProfile,
    syncStatus,
    legacyProfileDraft,
    dismissLegacyProfileDraft,
  } = useApp();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [failedAvatars, setFailedAvatars] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [photoError, setPhotoError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const [reviewingLegacy, setReviewingLegacy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const saved: Fields = {
    name: userProfile?.name ?? '',
    age: userProfile?.age ?? '',
    dateOfBirth: userProfile?.dateOfBirth ?? '',
    jobTitle: userProfile?.jobTitle ?? '',
    company: userProfile?.company ?? '',
    country:
      findCountry(userProfile?.country)?.code ?? userProfile?.country ?? '',
    languages: userProfile?.languages ?? [],
  };
  const values = {...saved, ...draft.values};
  const ageFromBirth = ageFromDateOfBirth(values.dateOfBirth.trim());
  const displayAge =
    ageFromBirth !== null &&
    (draft.values.age === undefined || draft.values.dateOfBirth !== undefined)
      ? String(ageFromBirth)
      : values.age;
  const dirty = Object.keys(draft.values).length > 0;
  const conflictingFields = conflict
    ? (Object.keys(labels) as Array<keyof Fields>).filter(field =>
        fieldRevisionKeys(field).some(
          key =>
            draft.revisions[key] !== undefined &&
            draft.revisions[key] !== (profileRevisions[key] ?? 0),
        ),
      )
    : [];
  const avatar = [avatarUrl, googleAvatarUrl].find(
    url => url && !failedAvatars.includes(url),
  );
  const identity = saved.name || userProfile?.email || 'Humm';
  const initials = identity
    .trim()
    .split(/[\s@]+/, 2)
    .map(part => part[0]?.toUpperCase())
    .join('');

  useEffect(() => {
    if (!dirty) {
      setConflict(false);
      setReviewingLegacy(false);
    }
  }, [dirty]);

  usePreventRemove(dirty, ({data}) => {
    if (saving) return;
    Keyboard.dismiss();
    Alert.alert('Discard unsaved changes?', undefined, [
      {text: 'Keep editing', style: 'cancel'},
      {
        text: 'Discard changes',
        style: 'destructive',
        onPress: () => navigation.dispatch(data.action),
      },
    ]);
  });

  function change<K extends keyof Fields>(field: K, value: Fields[K]) {
    if (saving) return;
    setSubmitted(false);
    setError(undefined);
    const unchanged = sameValue(value, saved[field]);
    setDraft(previous => {
      const next = {...previous.values, [field]: value};
      const revisions = {...previous.revisions};
      if (unchanged) {
        delete next[field];
        if (field !== 'age' || next.dateOfBirth === undefined) {
          fieldRevisionKeys(field).forEach(key => delete revisions[key]);
        }
        if (field === 'dateOfBirth' && next.age === undefined) {
          delete revisions.age;
        }
      } else {
        fieldRevisionKeys(field).forEach(key => {
          revisions[key] ??= profileRevisions[key] ?? 0;
        });
        if (field === 'dateOfBirth') {
          revisions.age ??= profileRevisions.age ?? 0;
        }
      }
      return {values: next, revisions};
    });
  }

  function reviewSavedEdits() {
    if (!legacyProfileDraft) return;
    const recovered: Partial<Fields> = {
      name: legacyProfileDraft.name,
      age: legacyProfileDraft.age,
      dateOfBirth: legacyProfileDraft.dateOfBirth ?? undefined,
      jobTitle: legacyProfileDraft.jobTitle ?? undefined,
      company: legacyProfileDraft.company ?? undefined,
      country:
        findCountry(legacyProfileDraft.country)?.code ??
        legacyProfileDraft.country ??
        undefined,
      languages: legacyProfileDraft.languages,
    };
    const next = {...draft.values};
    const revisions = {...draft.revisions};
    let foundEdits = false;
    function importField<K extends keyof Fields>(field: K) {
      const value = recovered[field];
      if (value === undefined || sameValue(value, saved[field])) return;
      foundEdits = true;
      if (next[field] !== undefined) return;
      next[field] = value;
      fieldRevisionKeys(field).forEach(key => {
        revisions[key] = profileRevisions[key] ?? 0;
      });
      if (field === 'dateOfBirth') revisions.age ??= profileRevisions.age ?? 0;
    }
    (Object.keys(recovered) as Array<keyof Fields>).forEach(importField);
    if (!foundEdits) {
      Alert.alert('These saved edits already match your profile.', undefined, [
        {text: 'Keep', style: 'cancel'},
        {text: 'Dismiss saved edits', onPress: dismissLegacyProfileDraft},
      ]);
      return;
    }
    setDraft({values: next, revisions});
    setReviewingLegacy(true);
    setSubmitted(false);
    setError(undefined);
  }

  async function saveDetails(useLatestRevisions = false) {
    if (saving || !dirty) return;
    const patch: Partial<Omit<UserProfile, 'id'>> = {};
    for (const field of ['name', 'jobTitle', 'company'] as const) {
      const value = draft.values[field]?.trim();
      if (value === undefined) continue;
      if (!value || (field !== 'name' && !isApplicableAnswer(value))) {
        setError(
          field === 'name'
            ? 'Enter your name.'
            : 'Enter a job title and company.',
        );
        return;
      }
      patch[field] = value;
    }
    if (draft.values.country !== undefined) {
      const country = findCountry(values.country);
      if (!country) {
        setError('Choose a country.');
        return;
      }
      patch.country = country.code;
    }
    if (draft.values.dateOfBirth !== undefined) {
      const birth = values.dateOfBirth.trim();
      if (birth && ageFromBirth === null) {
        setError('Enter a valid date of birth in YYYY-MM-DD format.');
        return;
      }
      patch.dateOfBirth = birth || null;
      if (ageFromBirth !== null) patch.age = String(ageFromBirth);
    }
    if (!values.dateOfBirth.trim() && draft.values.age !== undefined) {
      const age = values.age.trim();
      if (!isValidAge(age)) {
        setError('Enter a valid age.');
        return;
      }
      patch.age = String(Number(age));
    } else if (
      draft.values.age !== undefined &&
      draft.values.dateOfBirth === undefined
    ) {
      setError(
        'Your saved date of birth now determines your age. Clear it before changing your age.',
      );
      return;
    }
    if (draft.values.languages) {
      if (!draft.values.languages.length) {
        setError('Choose at least one language.');
        return;
      }
      patch.languages = draft.values.languages;
    }

    Keyboard.dismiss();
    setSaving(true);
    setError(undefined);
    try {
      await updateUserProfile(
        patch,
        useLatestRevisions ? profileRevisions : draft.revisions,
      );
      if (reviewingLegacy) dismissLegacyProfileDraft();
      setDraft(emptyDraft);
      setConflict(false);
      setReviewingLegacy(false);
      setSubmitted(true);
    } catch (saveError) {
      setConflict(isProfileConflict(saveError));
      setError(
        errorMessage(saveError, 'Could not save your changes. Try again.'),
      );
    } finally {
      setSaving(false);
    }
  }

  async function changePhoto(remove = false) {
    if (savingPhoto) return;
    setSavingPhoto(true);
    setPhotoError(undefined);
    const revision = profileRevisions.avatarPath;
    try {
      if (remove) {
        await saveAvatar(null, revision);
      } else {
        const photo = await pickProfilePhoto();
        if (photo) await saveAvatar(photo, revision);
      }
    } catch (saveError) {
      setPhotoError(
        errorMessage(
          saveError,
          'Could not update your profile photo. Try again.',
        ),
      );
    } finally {
      setSavingPhoto(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={12}
            style={styles.backButton}>
            <ChevronLeft size={24} color={Theme.colors.white} />
          </Pressable>
          <Text style={styles.title}>Personal Details</Text>
        </View>

        <View style={styles.profile}>
          {avatar ? (
            <Image
              accessibilityLabel="Profile photo"
              source={{uri: avatar}}
              style={styles.avatar}
              onError={() =>
                setFailedAvatars(previous => [...previous, avatar])
              }
            />
          ) : (
            <View accessibilityLabel="Profile initials" style={styles.avatar}>
              <Text style={styles.initials}>{initials}</Text>
            </View>
          )}
          {userProfile?.email && (
            <Text
              accessibilityLabel={`Account email ${userProfile.email}`}
              style={styles.email}>
              {userProfile.email}
            </Text>
          )}
          <View style={styles.photoActions}>
            {canPickProfilePhoto() && (
              <MorphicButton
                compact
                variant="outline"
                label={savingPhoto ? 'Updating photo' : 'Change photo'}
                disabled={savingPhoto}
                onPress={() => void changePhoto()}
              />
            )}
            {userProfile?.avatarPath && (
              <MorphicButton
                compact
                variant="ghost"
                label={
                  googleAvatarUrl ? 'Reset to Google photo' : 'Remove photo'
                }
                disabled={savingPhoto}
                onPress={() => void changePhoto(true)}
              />
            )}
          </View>
          {!!photoError && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {photoError}
            </Text>
          )}
        </View>

        <View style={styles.form}>
          {legacyProfileDraft && !reviewingLegacy && (
            <MorphicButton
              label="Review saved edits"
              variant="outline"
              disabled={saving}
              onPress={reviewSavedEdits}
            />
          )}
          <MorphicInput
            label="Name"
            value={values.name}
            onChangeText={value => change('name', value)}
            placeholder="Your name"
            editable={!saving}
          />
          <MorphicInput
            label="Date of birth"
            value={values.dateOfBirth}
            onChangeText={value => change('dateOfBirth', value)}
            placeholder="YYYY-MM-DD"
            editable={!saving}
          />
          <MorphicInput
            label="Age"
            value={displayAge}
            onChangeText={value => change('age', value)}
            placeholder="Your age"
            keyboardType="numeric"
            editable={!saving && !values.dateOfBirth.trim()}
          />
          <MorphicInput
            label="Job title"
            value={values.jobTitle}
            onChangeText={value => change('jobTitle', value)}
            placeholder="Your job title"
            editable={!saving}
          />
          <MorphicInput
            label="Company"
            value={values.company}
            onChangeText={value => change('company', value)}
            placeholder="Your company"
            editable={!saving}
          />
          <CountryField
            value={values.country}
            onChange={value => change('country', value)}
            disabled={saving}
          />
        </View>

        <PersonalLanguagesSection
          languages={values.languages}
          disabled={saving}
          onChange={value => change('languages', value)}
        />
        <View style={styles.form}>
          {!!error && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          )}
          {conflictingFields.map(field => {
            const value = saved[field];
            const display =
              field === 'country'
                ? findCountry(saved.country)?.name ?? saved.country
                : typeof value === 'string'
                ? value
                : value.join(', ');
            return (
              <Text key={field} style={styles.syncStatus}>
                {`${labels[field]} on your account: ${display || 'Empty'}`}
              </Text>
            );
          })}
          {conflict && (
            <MorphicButton
              label="Discard my edits"
              variant="ghost"
              onPress={() => {
                setDraft(emptyDraft);
                setConflict(false);
                setReviewingLegacy(false);
                setError(undefined);
              }}
            />
          )}
          <MorphicButton
            label={
              saving
                ? 'Saving changes'
                : conflict
                ? 'Save my changes anyway'
                : 'Save changes'
            }
            disabled={!dirty || saving}
            onPress={() => void saveDetails(conflict)}
          />
          {!error && <AccountSyncStatus />}
          {submitted && syncStatus === 'idle' && (
            <Text accessibilityLiveRegion="polite" style={styles.syncStatus}>
              Changes saved
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
    paddingBottom: Theme.spacing.xxxl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.lg,
    marginBottom: Theme.spacing.xxl,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: Theme.typography.anton,
    fontSize: 24,
    color: Theme.colors.white,
  },
  form: {
    gap: Theme.spacing.xl,
  },
  profile: {
    alignItems: 'center',
    gap: Theme.spacing.md,
    marginBottom: Theme.spacing.xxl,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: Theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
  },
  email: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
  },
  photoActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Theme.spacing.sm,
  },
  error: {color: Theme.colors.error, fontFamily: Theme.typography.inter},
  syncStatus: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
  },
});
