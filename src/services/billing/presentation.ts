import {formatBillingMoney, PLAY_MANAGE_URL} from './contract';
import type {
  BillingPage,
  BillingSubscription,
  PlanPeriod,
  PlayPlans,
} from './contract';

type Action = {
  label: string;
  kind: 'none' | 'buy' | 'upgrade' | 'manage';
};

export function subscriptionAction(
  page: BillingPage | null,
  period: PlanPeriod,
  pending: boolean,
): Action {
  const plan = page?.subscription;
  if (
    pending ||
    page?.googlePlayPaymentPending ||
    plan?.status === 'payment_pending'
  ) {
    return {label: 'Confirming payment', kind: 'none'};
  }
  if (
    plan?.provider !== 'google_play' &&
    plan &&
    (plan.isActive || !plan.canSubscribe)
  ) {
    return {
      label: plan.isActive ? 'Subscription active' : 'Subscription unavailable',
      kind: 'none',
    };
  }
  if (plan?.provider === 'google_play' && plan.isActive) {
    if (plan.status === 'cancelled') {
      return {
        label:
          plan.period === period
            ? 'Resubscribe in Google Play'
            : 'Change in Google Play',
        kind: 'manage',
      };
    }
    if (plan.period === period) {
      return {label: 'Your current plan', kind: 'none'};
    }
    if (
      plan.period === 'monthly' &&
      period === 'annual' &&
      plan.canUpgradeInApp &&
      page?.googlePlaySubscriptionsEnabled
    ) {
      return {label: 'Upgrade to yearly', kind: 'upgrade'};
    }
    return {label: 'Change in Google Play', kind: 'manage'};
  }
  if (plan?.provider === 'google_play' && !plan.canSubscribe) {
    return {label: 'Manage in Google Play', kind: 'manage'};
  }
  return page?.googlePlaySubscriptionsEnabled
    ? {label: 'Subscribe', kind: 'buy'}
    : {label: 'Subscription unavailable', kind: 'none'};
}

export function billingCycleText(plans: PlayPlans, period: PlanPeriod) {
  const plan = plans[period];
  if (!plan) {
    return undefined;
  }
  if (period === 'monthly') {
    return 'Billed monthly · Auto-renews in Google Play';
  }
  const monthly = plans.monthly;
  if (!monthly || monthly.currency !== plan.currency) {
    return 'Billed annually · Auto-renews in Google Play';
  }
  const monthlyEquivalent = formatBillingMoney(
    plan.priceMicros / 12_000_000,
    plan.currency,
  );
  const savings = Math.floor(
    (1 - plan.priceMicros / (monthly.priceMicros * 12)) * 100 + 0.000001,
  );
  return `Billed annually · Auto-renews in Google Play
${monthlyEquivalent}/month equivalent${
    savings > 0 ? ` · Save ${savings}%` : ''
  }`;
}

export function playManagementUrl(subscription?: BillingSubscription | null) {
  const link = subscription?.playManageUrl;
  return link === PLAY_MANAGE_URL ? link : PLAY_MANAGE_URL;
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  cancelled: 'Renewal cancelled',
  payment_pending: 'Confirming payment',
  suspended: 'Suspended',
  refunded: 'Refunded',
  revoked: 'Revoked',
  reversed: 'Reversed',
  expired: 'Expired',
  failed: 'Payment failed',
  ended: 'Ended',
  replaced: 'Plan changed',
};

export function subscriptionStatus(subscription: BillingSubscription) {
  return (
    STATUS_LABELS[subscription.status] ??
    (subscription.pending ? 'Awaiting confirmation' : 'Inactive')
  );
}

export function billingDate(value: string | null) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'}).format(date)
    : null;
}
