import React from 'react';
import {AppState} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import * as iap from 'react-native-iap';
import type {
  ProductSubscriptionAndroid,
  PurchaseAndroid,
} from 'react-native-iap';
import {
  BillingProvider,
  useBilling,
} from '../src/services/billing/BillingProvider';
import {
  BillingRequestError,
  loadBilling,
  reserveCheckout,
  verifyPurchase,
} from '../src/services/billing/api';
import type {
  BillingPage,
  BillingSubscription,
  VerifiedBilling,
} from '../src/services/billing/contract';
import {
  PLAY_PACKAGE_NAME,
  PLAY_PRODUCT_ID,
} from '../src/services/billing/contract';
import {newAccountId} from '../src/services/database';
import {playPlans, purchaseRequest} from '../src/services/billing/play';
import {
  billingCycleText,
  subscriptionAction,
} from '../src/services/billing/presentation';

jest.mock('react-native-iap', () => ({
  initConnection: jest.fn(),
  fetchProducts: jest.fn(),
  getAvailablePurchases: jest.fn(),
  purchaseUpdatedListener: jest.fn(),
  purchaseErrorListener: jest.fn(),
  requestPurchase: jest.fn(),
  finishTransaction: jest.fn(),
}));

jest.mock('../src/services/auth', () => ({getSession: jest.fn()}));
jest.mock('../src/services/database', () => ({
  newAccountId: jest.fn(),
}));
jest.mock('../src/services/billing/api', () => ({
  ...jest.requireActual('../src/services/billing/api'),
  loadBilling: jest.fn(),
  reserveCheckout: jest.fn(),
  verifyPurchase: jest.fn(),
}));

const user = 'user-a';
const product: ProductSubscriptionAndroid = {
  id: PLAY_PRODUCT_ID,
  type: 'subs',
  platform: 'android',
  title: 'Humm+',
  nameAndroid: 'Humm+',
  displayPrice: '$15.00',
  currency: 'USD',
  description: '',
  subscriptionOffers: [],
  subscriptionOfferDetailsAndroid: [
    {
      basePlanId: 'monthly',
      offerId: 'discount',
      offerToken: 'discount-token',
      offerTags: [],
      pricingPhases: {
        pricingPhaseList: [
          {
            billingPeriod: 'P1M',
            billingCycleCount: 1,
            recurrenceMode: 2,
            formattedPrice: '$3.00',
            priceAmountMicros: '3000000',
            priceCurrencyCode: 'USD',
          },
        ],
      },
    },
    {
      basePlanId: 'monthly',
      offerToken: 'monthly-token',
      offerTags: [],
      pricingPhases: {
        pricingPhaseList: [
          {
            billingPeriod: 'P1M',
            billingCycleCount: 0,
            recurrenceMode: 1,
            formattedPrice: '$15.00',
            priceAmountMicros: '15000000',
            priceCurrencyCode: 'USD',
          },
        ],
      },
    },
    {
      basePlanId: 'annual',
      offerToken: 'annual-token',
      offerTags: [],
      pricingPhases: {
        pricingPhaseList: [
          {
            billingPeriod: 'P1Y',
            billingCycleCount: 0,
            recurrenceMode: 1,
            formattedPrice: '$144.00',
            priceAmountMicros: '144000000',
            priceCurrencyCode: 'USD',
          },
        ],
      },
    },
  ],
};
const monthly: BillingSubscription = {
  id: 'agreement',
  period: 'monthly',
  status: 'active',
  isActive: true,
  pending: false,
  paidThroughAt: '2027-01-01T00:00:00Z',
  nextBillingAt: '2027-01-01T00:00:00Z',
  canSubscribe: false,
  provider: 'google_play',
  canUpgradeInApp: true,
};
const billing: BillingPage = {
  subscription: null,
  transactions: [],
  nextCursor: null,
  googlePlaySubscriptionsEnabled: true,
};
const checkout = {
  agreementId: 'agreement',
  productId: PLAY_PRODUCT_ID,
  basePlanId: 'monthly',
  obfuscatedAccountId: user,
  obfuscatedProfileId: 'agreement',
};
const purchase: PurchaseAndroid = {
  id: 'order',
  productId: PLAY_PRODUCT_ID,
  purchaseToken: 'purchase-token',
  store: 'google',
  platform: 'android',
  packageNameAndroid: PLAY_PACKAGE_NAME,
  purchaseState: 'purchased',
  isAutoRenewing: true,
  transactionDate: 1,
  quantity: 1,
  obfuscatedAccountIdAndroid: user,
  obfuscatedProfileIdAndroid: 'agreement',
};

describe('Android subscription choices', () => {
  it('uses the recurring base plans and calculates annual savings from Play prices', () => {
    const plans = playPlans([product]);
    expect(plans.monthly?.offerToken).toBe('monthly-token');
    expect(billingCycleText(plans, 'monthly')).toBe(
      'Billed monthly · Auto-renews in Google Play',
    );
    expect(billingCycleText(plans, 'annual')).toContain('Save 20%');
    expect(
      billingCycleText(
        {...plans, monthly: {...plans.monthly!, currency: 'INR'}},
        'annual',
      ),
    ).not.toContain('Save');
  });

  it('explains when the billing service endpoint is unavailable', () => {
    expect(new BillingRequestError(404).message).toBe(
      'The billing service is not available yet. Please try again later.',
    );
  });

  it('sends the old token and Play product replacement mode for an upgrade', () => {
    const annual = playPlans([product]).annual!;
    const request = purchaseRequest(
      {...checkout, basePlanId: 'annual', oldPurchaseToken: 'old-token'},
      annual,
      'upgrade',
      user,
    );
    expect(request).toMatchObject({
      type: 'subs',
      request: {
        google: {
          purchaseToken: 'old-token',
          obfuscatedProfileId: 'agreement',
          subscriptionOffers: [
            {sku: PLAY_PRODUCT_ID, offerToken: 'annual-token'},
          ],
          subscriptionProductReplacementParams: {
            oldProductId: PLAY_PRODUCT_ID,
            replacementMode: 'charge-full-price',
          },
        },
      },
    });
    expect(() =>
      purchaseRequest(
        {...checkout, basePlanId: 'annual'},
        annual,
        'upgrade',
        user,
      ),
    ).toThrow('checkout changed');
  });

  it('uses the provider, pending state and selected period to choose the action', () => {
    expect(subscriptionAction(billing, 'monthly', false).kind).toBe('buy');
    expect(
      subscriptionAction({...billing, subscription: monthly}, 'monthly', false)
        .label,
    ).toBe('Your current plan');
    expect(
      subscriptionAction({...billing, subscription: monthly}, 'annual', false)
        .kind,
    ).toBe('upgrade');
    expect(
      subscriptionAction(
        {...billing, subscription: {...monthly, period: 'annual'}},
        'monthly',
        false,
      ).kind,
    ).toBe('manage');
    expect(
      subscriptionAction(
        {...billing, subscription: {...monthly, status: 'cancelled'}},
        'monthly',
        false,
      ).label,
    ).toBe('Resubscribe in Google Play');
    expect(
      subscriptionAction(
        {...billing, subscription: {...monthly, provider: 'paypal'}},
        'annual',
        false,
      ).kind,
    ).toBe('none');
    expect(
      subscriptionAction(
        {...billing, subscription: monthly, googlePlayPaymentPending: true},
        'annual',
        false,
      ).label,
    ).toBe('Confirming payment');
  });
});

describe('Android billing recovery', () => {
  let renderer: ReactTestRenderer | undefined;
  let current: ReturnType<typeof useBilling>;
  let sendPurchase: Parameters<typeof iap.purchaseUpdatedListener>[0];
  let resume: () => void;
  const stopPurchase = jest.fn();

  function Probe() {
    current = useBilling();
    return null;
  }

  beforeEach(() => {
    jest.resetAllMocks();
    jest
      .mocked(newAccountId)
      .mockReturnValue('aa4508ff-e947-4dc1-a11e-eb1bf800c166');
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        resume = () => handler('active');
        return {remove: jest.fn()};
      });
    jest.mocked(iap.initConnection).mockResolvedValue(true);
    jest.mocked(iap.fetchProducts).mockResolvedValue([product]);
    jest.mocked(iap.getAvailablePurchases).mockResolvedValue([]);
    jest.mocked(iap.requestPurchase).mockResolvedValue([]);
    jest.mocked(iap.purchaseUpdatedListener).mockImplementation(listener => {
      sendPurchase = listener;
      return {remove: stopPurchase};
    });
    jest.mocked(iap.purchaseErrorListener).mockReturnValue({remove: jest.fn()});
    jest.mocked(loadBilling).mockResolvedValue(billing);
    jest.mocked(reserveCheckout).mockResolvedValue(checkout);
    jest.mocked(verifyPurchase).mockResolvedValue({
      ...billing,
      subscription: monthly,
      purchaseStatus: 'active',
    });
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer?.unmount());
      renderer = undefined;
    }
    jest.restoreAllMocks();
  });

  async function mount(userId = user) {
    await act(async () => {
      renderer = create(
        <BillingProvider userId={userId}>
          <Probe />
        </BillingProvider>,
      );
    });
  }

  it('keeps access on the server, verifies duplicate events once, and never acknowledges locally', async () => {
    let resolveVerify!: (page: VerifiedBilling) => void;
    jest.mocked(verifyPurchase).mockReturnValueOnce(
      new Promise(resolve => {
        resolveVerify = resolve;
      }),
    );
    await mount();
    await act(async () => {
      await current.buy('monthly', 'new');
    });
    expect(iap.requestPurchase).toHaveBeenCalledWith(
      expect.objectContaining({type: 'subs'}),
    );

    await act(async () => {
      sendPurchase(purchase);
      sendPurchase(purchase);
    });
    expect(verifyPurchase).toHaveBeenCalledTimes(1);
    expect(verifyPurchase).toHaveBeenCalledWith(
      user,
      'purchase-token',
      'agreement',
    );
    expect(current.page?.subscription).toBeNull();
    expect(current.hasUnverifiedPayment).toBe(true);
    expect(iap.finishTransaction).not.toHaveBeenCalled();

    jest
      .mocked(loadBilling)
      .mockResolvedValue({...billing, subscription: monthly});
    await act(async () =>
      resolveVerify({
        ...billing,
        subscription: monthly,
        purchaseStatus: 'active',
      }),
    );
    expect(current.page?.subscription?.isActive).toBe(true);
    expect(current.hasUnverifiedPayment).toBe(false);
    expect(iap.finishTransaction).not.toHaveBeenCalled();
  });

  it('uses a fresh reservation after Google Play confirms a failed payment', async () => {
    jest
      .mocked(newAccountId)
      .mockReturnValueOnce('first-attempt')
      .mockReturnValueOnce('fresh-attempt');
    jest
      .mocked(verifyPurchase)
      .mockResolvedValueOnce({...billing, purchaseStatus: 'failed'});
    await mount();

    await act(async () => current.buy('monthly', 'new'));
    await act(async () => sendPurchase(purchase));
    expect(current.purchaseRecovery).toBe('checkout');

    await act(async () => current.buy('monthly', 'new'));
    expect(reserveCheckout).toHaveBeenNthCalledWith(
      1,
      user,
      'monthly',
      'new',
      'first-attempt',
    );
    expect(reserveCheckout).toHaveBeenNthCalledWith(
      2,
      user,
      'monthly',
      'new',
      'fresh-attempt',
    );
  });

  it('checks a lost Play connection before allowing another checkout', async () => {
    jest
      .mocked(iap.requestPurchase)
      .mockRejectedValueOnce({code: 'network-error'});
    await mount();

    await act(async () => current.buy('monthly', 'new'));
    expect(current.purchaseRecovery).toBe('check');
    await act(async () => current.buy('annual', 'new'));
    expect(reserveCheckout).toHaveBeenCalledTimes(1);

    jest
      .mocked(iap.getAvailablePurchases)
      .mockRejectedValueOnce(new Error('Offline'));
    await act(async () => current.checkPayment());
    expect(current.purchaseRecovery).toBe('check');
    expect(reserveCheckout).toHaveBeenCalledTimes(1);
  });

  it('restores after launch and retries verification when the app resumes', async () => {
    jest.mocked(iap.getAvailablePurchases).mockResolvedValue([purchase]);
    jest
      .mocked(verifyPurchase)
      .mockRejectedValueOnce(new BillingRequestError(0));
    await mount();
    expect(verifyPurchase).toHaveBeenCalledWith(
      user,
      'purchase-token',
      undefined,
    );
    expect(current.hasUnverifiedPayment).toBe(true);
    expect(current.page?.subscription).toBeNull();

    jest
      .mocked(loadBilling)
      .mockResolvedValue({...billing, subscription: monthly});
    await act(async () => resume());
    expect(verifyPurchase).toHaveBeenCalledTimes(2);
    expect(current.hasUnverifiedPayment).toBe(false);
    expect(current.page?.subscription?.isActive).toBe(true);
  });

  it('sends the pending replacement token while keeping the old server entitlement', async () => {
    jest.mocked(loadBilling).mockResolvedValue({
      ...billing,
      subscription: monthly,
      googlePlayPaymentPending: true,
    });
    jest.mocked(iap.getAvailablePurchases).mockResolvedValue([
      {
        ...purchase,
        isAcknowledgedAndroid: true,
        pendingPurchaseUpdateAndroid: {
          products: [PLAY_PRODUCT_ID],
          purchaseToken: 'pending-upgrade',
        },
      },
    ]);
    jest.mocked(verifyPurchase).mockImplementation(async (_user, token) => ({
      ...billing,
      subscription: monthly,
      googlePlayPaymentPending: true,
      purchaseStatus:
        token === 'pending-upgrade' ? 'payment_pending' : 'active',
    }));
    await mount();
    expect(verifyPurchase).toHaveBeenCalledWith(
      user,
      'pending-upgrade',
      undefined,
    );
    expect(current.page?.subscription?.period).toBe('monthly');
    expect(
      subscriptionAction(current.page, 'annual', current.hasUnverifiedPayment)
        .label,
    ).toBe('Confirming payment');
    expect(iap.finishTransaction).not.toHaveBeenCalled();
  });

  it('skips a restored purchase tied to a different Humm account', async () => {
    jest.mocked(iap.getAvailablePurchases).mockResolvedValue([purchase]);
    await mount('other-user');
    expect(verifyPurchase).not.toHaveBeenCalled();
    expect(current.page?.subscription).toBeNull();
  });
});
