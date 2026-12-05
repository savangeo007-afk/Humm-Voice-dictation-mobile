import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import MorphicInput from '../../components/MorphicInput';
import CountryField from '../../components/settings/CountryField';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';
import {findCountry} from '../../constants/countries';
import {Theme} from '../../theme';
import {isApplicableAnswer, isValidAge} from '../../utils/profileDetails';

export type AboutYouValues = {
  name: string;
  age: string;
  jobTitle: string;
  company: string;
  country: string;
};

type AboutYouScreenProps = OnboardingStepProps & {
  initialValues: AboutYouValues;
  ageLocked?: boolean;
  onContinue: (values: AboutYouValues) => void;
};

const fields = [
  {key: 'name', label: 'Your Name', placeholder: 'Enter your name'},
  {key: 'age', label: 'Your Age', placeholder: 'Enter your age'},
  {key: 'jobTitle', label: 'Job Title', placeholder: 'Enter your job title'},
  {key: 'company', label: 'Company', placeholder: 'Enter your company'},
] as const;

export default function AboutYouScreen({
  initialValues,
  ageLocked = false,
  onContinue,
  ...stepProps
}: AboutYouScreenProps) {
  const [edits, setEdits] = useState<Partial<AboutYouValues>>({});
  const values = {...initialValues, ...edits};
  const country = findCountry(values.country);
  const canContinue =
    Boolean(values.name.trim()) &&
    isValidAge(values.age.trim()) &&
    isApplicableAnswer(values.jobTitle.trim()) &&
    isApplicableAnswer(values.company.trim()) &&
    Boolean(country);

  const save = () => {
    if (!canContinue || !country) return;
    onContinue({
      name: values.name.trim(),
      age: values.age.trim(),
      jobTitle: values.jobTitle.trim(),
      company: values.company.trim(),
      country: country.code,
    });
  };

  return (
    <OnboardingFrame {...stepProps} disabled={!canContinue} onContinue={save}>
      <Text accessibilityRole="header" style={styles.title}>
        About You
      </Text>
      <Text style={styles.subtitle}>Tell us a bit about yourself</Text>
      {fields.map(({key, label, placeholder}) => (
        <View key={key} style={styles.inputContainer}>
          <MorphicInput
            label={label}
            value={values[key]}
            onChangeText={value =>
              setEdits(previous => ({...previous, [key]: value}))
            }
            placeholder={placeholder}
            keyboardType={key === 'age' ? 'number-pad' : 'default'}
            editable={!stepProps.busy && (key !== 'age' || !ageLocked)}
          />
        </View>
      ))}
      <CountryField
        value={values.country}
        disabled={stepProps.busy}
        onChange={countryCode =>
          setEdits(previous => ({...previous, country: countryCode}))
        }
      />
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
    marginBottom: Theme.spacing.xxl,
  },
  inputContainer: {marginBottom: Theme.spacing.xl},
});
