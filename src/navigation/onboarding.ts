import type {UserProfile} from '../types';

export type OnboardingStep =
  | 'aboutYou'
  | 'languages'
  | 'floatingPill'
  | 'keyboard'
  | 'calculateValue'
  | 'referral'
  | 'whatsNew'
  | 'allSet';

export function getOnboardingSteps({
  profile,
  needsPillSetup,
  needsKeyboardPreview,
  includeValueCalculator = false,
  hasAnnouncement,
}: {
  profile: UserProfile | null;
  needsPillSetup: boolean;
  needsKeyboardPreview: boolean;
  includeValueCalculator?: boolean;
  hasAnnouncement: boolean;
}): OnboardingStep[] {
  const steps: OnboardingStep[] = [];
  const details = [
    profile?.name,
    profile?.age,
    profile?.jobTitle,
    profile?.company,
    profile?.country,
  ];
  if (details.some(value => !value?.trim())) {
    steps.push('aboutYou');
  }
  if (!profile?.languages.length) {
    steps.push('languages');
  }
  if (needsPillSetup) {
    steps.push('floatingPill');
  }
  if (needsKeyboardPreview) {
    steps.push('keyboard');
  }
  if (includeValueCalculator && !profile?.onboardingCompletedAt) {
    steps.push('calculateValue');
  }
  if (!profile?.referralSource) {
    steps.push('referral');
  }
  if (hasAnnouncement) {
    steps.push('whatsNew');
  }
  if (!profile?.onboardingCompletedAt) {
    steps.push('allSet');
  }
  return steps;
}
