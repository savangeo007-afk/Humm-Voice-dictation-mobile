export const PLAY_PRODUCT_ID = 'humm_plus';
export const PLAY_PACKAGE_NAME = 'com.hum.voice';
export const PLAY_MANAGE_URL = `https://play.google.com/store/account/subscriptions?sku=${PLAY_PRODUCT_ID}&package=${PLAY_PACKAGE_NAME}`;

export const PAYPAL_MANAGEMENT_MESSAGE =
  "You can't manage billing from here, since you subscribed on the Humm website. While your subscription is active, your Pay as you go balance usage is paused.";

export type PlanPeriod = 'monthly' | 'annual';
export type CheckoutIntent = 'new' | 'upgrade';

export type BillingSubscription = {
  id: string;
  period: PlanPeriod;
  status: string;
  isActive: boolean;
  pending: boolean;
  paidThroughAt: string | null;
  nextBillingAt: string | null;
  canSubscribe: boolean;
  provider?: 'paypal' | 'google_play';
  source?: string;
  manageIn?: 'google_play' | 'paypal_web';
  canUpgradeInApp?: boolean;
  playManageUrl?: string | null;
};

export type BillingTransaction = {
  id: string;
  title: string;
  occurredAt: string;
  amountMinor: number | null;
  currency: string;
  chargedAmountMinor?: number | null;
  chargedCurrency?: string | null;
  state: 'pending' | 'successful' | 'failed';
  statusLabel: string;
};

export type BillingPage = {
  subscription: BillingSubscription | null;
  transactions: BillingTransaction[];
  nextCursor: string | null;
  googlePlaySubscriptionsEnabled?: boolean;
  googlePlayPaymentPending?: boolean;
};

export type Checkout = {
  agreementId: string;
  productId: string;
  basePlanId: string;
  obfuscatedAccountId: string;
  obfuscatedProfileId: string;
  oldPurchaseToken?: string;
};

export type VerifiedBilling = BillingPage & {
  testPurchase?: boolean;
  purchaseStatus?: string;
};

export type PaygRate = {amountPer1000Words: number; currency: string};

export type PlayPlan = {
  period: PlanPeriod;
  offerToken: string;
  formattedPrice: string;
  priceMicros: number;
  currency: string;
};

export type PlayPlans = Partial<Record<PlanPeriod, PlayPlan>>;

export function formatBillingMoney(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {style: 'currency', currency}).format(
    amount,
  );
}

export function formatMinorAmount(amount: number, currency: string) {
  const formatter = new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
  });
  const digits = formatter.resolvedOptions().maximumFractionDigits;
  return formatter.format(amount / 10 ** (digits ?? 2));
}
