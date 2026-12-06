import {getSession} from '../auth';
import {HUMM_WEBSITE, websiteRequestHeaders} from '../website';
import type {
  BillingPage,
  Checkout,
  CheckoutIntent,
  PaygRate,
  PlanPeriod,
  VerifiedBilling,
} from './contract';

const BILLING_ERRORS: Record<string, string> = {
  UNAUTHENTICATED: 'Sign in again to access billing.',
  GOOGLE_PLAY_UNAVAILABLE: 'Google Play checkout is currently unavailable.',
  SUBSCRIPTION_CONFLICT:
    'Check your current subscription before trying another payment.',
  PLAY_PURCHASE_NOT_FOUND:
    'This Google Play purchase could not be matched to your Humm account.',
  PLAY_PRODUCT_MISMATCH: 'This purchase is for a different Google Play plan.',
  PLAY_PAYMENT_PENDING: 'Google Play is still confirming your payment.',
  PLAY_REFUND_PENDING: 'Google Play is still confirming the refund.',
  PLAY_MODE_MISMATCH:
    'Use a Google Play license tester account to make this purchase.',
  CHECKOUT_EXPIRED: 'This checkout expired. Start again from Subscription.',
  RATE_LIMITED: 'Please wait before trying billing again.',
};

export class BillingRequestError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(
      (code && BILLING_ERRORS[code]) ||
        (status === 401
          ? BILLING_ERRORS.UNAUTHENTICATED
          : status === 404
          ? 'The billing service is not available yet. Please try again later.'
          : status === 409
          ? 'There is already a subscription or payment in progress. Check your billing status.'
          : status === 0 || status >= 500
          ? 'Billing could not be reached. Check your connection and try again.'
          : 'Billing could not complete this request. Try again.'),
    );
  }

  get retryable() {
    return (
      this.code !== 'GOOGLE_PLAY_UNAVAILABLE' &&
      (this.status === 0 ||
        this.status === 408 ||
        this.status === 425 ||
        this.status === 429 ||
        this.status >= 500)
    );
  }
}

type Post = {body: object; idempotencyKey?: string};

async function billingRequest<T>(
  path: string,
  userId?: string,
  post?: Post,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...websiteRequestHeaders,
    };
    if (userId) {
      const session = await getSession().catch(() => null);
      if (!session?.access_token || session.user.id !== userId) {
        throw new BillingRequestError(401);
      }
      headers.Authorization = `Bearer ${session.access_token}`;
    }
    if (post) {
      headers['Content-Type'] = 'application/json';
      if (post.idempotencyKey) {
        headers['Idempotency-Key'] = post.idempotencyKey;
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    let failure: BillingRequestError;
    try {
      const response = await fetch(`${HUMM_WEBSITE}${path}`, {
        method: post ? 'POST' : 'GET',
        headers,
        body: post ? JSON.stringify(post.body) : undefined,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data && typeof data === 'object') {
        return data as T;
      }
      failure = new BillingRequestError(
        response.ok ? 500 : response.status,
        typeof data?.code === 'string' ? data.code : undefined,
      );
    } catch {
      failure = new BillingRequestError(0);
    } finally {
      clearTimeout(timeout);
    }
    if (!failure.retryable || attempt >= 2) {
      throw failure;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 350 * 2 ** attempt));
  }
}

function requireBillingPage<T extends BillingPage>(page: T): T {
  if (
    !('subscription' in page) ||
    !Array.isArray(page.transactions) ||
    (page.nextCursor !== null && typeof page.nextCursor !== 'string')
  ) {
    throw new BillingRequestError(500);
  }
  return page;
}

export async function loadBilling(userId: string, cursor?: string) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return requireBillingPage(
    await billingRequest<BillingPage>(`/api/billing${query}`, userId),
  );
}

export function reserveCheckout(
  userId: string,
  period: PlanPeriod,
  intent: CheckoutIntent,
  idempotencyKey: string,
) {
  return billingRequest<Checkout>('/api/google-play/checkout-intent', userId, {
    body: {period, intent},
    idempotencyKey,
  });
}

export async function verifyPurchase(
  userId: string,
  purchaseToken: string,
  agreementId?: string,
) {
  const page = await billingRequest<VerifiedBilling>(
    '/api/google-play/verify',
    userId,
    {
      body: {purchaseToken, agreementId},
    },
  );
  return requireBillingPage(page);
}

export async function loadPaygRate(): Promise<PaygRate> {
  const {payg} = await billingRequest<{payg?: PaygRate}>('/api/pricing');
  if (
    !payg ||
    !Number.isSafeInteger(payg.amountPer1000Words) ||
    payg.amountPer1000Words <= 0 ||
    !/^[A-Z]{3}$/.test(payg.currency)
  ) {
    throw new BillingRequestError(500);
  }
  return payg;
}
