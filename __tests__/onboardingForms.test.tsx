import React from 'react';
import {Pressable, TextInput} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import LanguageChip from '../src/components/onboarding/LanguageChip';
import AboutYouScreen from '../src/screens/onboarding/AboutYouScreen';
import LanguageHubScreen from '../src/screens/onboarding/LanguageHubScreen';
import ReferralScreen from '../src/screens/onboarding/ReferralScreen';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Check: () => null,
  CheckCircle: () => null,
  ChevronDown: () => null,
  Circle: () => null,
  X: () => null,
}));

describe('onboarding forms', () => {
  let screen: ReactTestRenderer;

  function render(element: React.ReactElement) {
    act(() => {
      screen = create(element);
    });
  }

  function input(label: string) {
    return screen.root
      .findAllByType(TextInput)
      .find(node => node.props.accessibilityLabel === label)!;
  }

  function button() {
    return screen.root
      .findAllByType(Pressable)
      .find(node => node.props.accessibilityLabel === 'Continue')!;
  }

  afterEach(() => {
    act(() => screen.unmount());
  });

  it('prefills About You and requires all five fields before saving', () => {
    const onContinue = jest.fn();
    const initialValues = {
      name: 'Amina',
      age: '32',
      jobTitle: '',
      company: '',
      country: 'India',
    };
    render(
      <AboutYouScreen
        step={1}
        totalSteps={5}
        initialValues={initialValues}
        onContinue={onContinue}
      />,
    );

    expect(input('Your Name').props.value).toBe('Amina');
    expect(input('Your Age').props.value).toBe('32');
    expect(button().props.disabled).toBe(true);

    act(() => input('Job Title').props.onChangeText(' Not applicable '));
    expect(button().props.disabled).toBe(true);
    act(() => input('Company').props.onChangeText('Not applicable'));
    expect(button().props.disabled).toBe(true);
    act(() => input('Job Title').props.onChangeText(' Designer '));
    expect(button().props.disabled).toBe(true);
    act(() => input('Company').props.onChangeText(' n/a '));
    expect(button().props.disabled).toBe(true);
    act(() => input('Company').props.onChangeText(' Humm '));
    expect(button().props.disabled).toBe(false);
    act(() => button().props.onPress());

    expect(onContinue).toHaveBeenCalledWith({
      ...initialValues,
      jobTitle: 'Designer',
      company: 'Humm',
      country: 'IN',
    });
  });

  it('keeps Auto-Detect available during search and preserves both selections', () => {
    const onContinue = jest.fn();
    render(
      <LanguageHubScreen
        step={1}
        totalSteps={4}
        initialValues={['Hindi']}
        onContinue={onContinue}
      />,
    );

    act(() => input('Search languages').props.onChangeText('Hindi'));
    const chips = screen.root.findAllByType(LanguageChip);
    expect(chips.map(chip => chip.props.language)).toEqual([
      'Auto-Detect',
      'Hindi',
    ]);
    expect(chips[1].props.selected).toBe(true);

    act(() => chips[0].props.onPress());
    act(() => button().props.onPress());
    expect(onContinue).toHaveBeenCalledWith(['Hindi', 'Auto-Detect']);
  });

  it('requires a referral and caps Other at 20 words', () => {
    const onContinue = jest.fn();
    render(<ReferralScreen step={1} totalSteps={3} onContinue={onContinue} />);

    expect(button().props.disabled).toBe(true);
    const other = screen.root
      .findAllByType(Pressable)
      .filter(node => node.props.accessibilityRole === 'radio')[5];
    act(() => other.props.onPress());
    expect(button().props.disabled).toBe(true);

    const words = Array.from({length: 21}, (_, i) => `word${i + 1}`);
    act(() =>
      input('How did you hear about us?').props.onChangeText(words.join('\n')),
    );
    const expected = words.slice(0, 20).join(' ');
    expect(input('How did you hear about us?').props.value).toBe(expected);
    expect(button().props.disabled).toBe(false);
    act(() => button().props.onPress());
    expect(onContinue).toHaveBeenCalledWith('other', expected);
  });
});
