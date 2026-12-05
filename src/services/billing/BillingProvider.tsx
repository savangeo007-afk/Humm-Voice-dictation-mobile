import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {AppState, NativeModules} from 'react-native';
import type {Purchase, PurchaseError} from 'react-native-iap';
import {newAccountId} from '../database';
import {
  BillingRequestError,
  loadBilling,
  reserveCheckout,
  verifyPurchase,
} from './api';
import {PLAY_PRODUCT_ID} from './contract';
import {subscriptionAction} from './presentation';
import type {
  BillingPage,
  Checkout,
  CheckoutIntent,
  PlanPeriod,
  PlayPlans,
} from './contract';
import {
  ownedPlayPurchase,
  playPlans,
  purchaseErrorCode,
  purchaseRequest,
} from './play';

type PlayClient = typeof import('react-native-iap');
type Attempt = {
  idempotencyKey: string;
  startedAt: number;
  period: PlanPeriod;
  intent: CheckoutIntent;
};

type PurchaseRecovery = 'checkout' | 'check' | 'store' | 'billing' | 'close';

let connecting: Promise<PlayClient> | undefined;

function connectPlay(): Promise<PlayClient> {
  if (!connecting) {
    connecting = Promise.resolve()
      .then(async () => {
        const play = require('react-native-iap') as PlayClient;
        if (!(await play.initConnection())) {
          throw new Error('Google Play Billing is unavailable on this device.');
        }
        return play;
      })
      .finally(() => {
        connecting = undefined;
      });
  }
  return connecting;
}

const unavailable =
  'Google Play plans are unavailable. Check that you installed Humm from Google Play and try again.';
const confirmationError =
  'We could not confirm your purchase yet. We will check it again automatically.';
const REQUEST_EXPIRY = 30 * 60 * 1000;

function verificationMessage(status?: string, testPurchase?: boolean) {
  switch (status) {
    case 'failed':
      return 'Google Play could not complete the payment.';
    case 'review_required':
      return 'Google Play is reviewing this purchase. Check Billing for updates.';
    case 'refunded':
      return 'Google Play refunded this payment.';
    case 'active':
    case 'cancelled':
      return testPurchase ? 'Google Play test purchase confirmed.' : null;
    default:
      return null;
  }
}

type BillingController = ReturnType<typeof createBillingController>;

function createBillingController(
  userId: string,
  publish: (state: BillingState) => void,
) {
  let state: BillingState = {
    page: null,
    billingError: null,
    plans: {},
    loadingPlans: true,
    playError: null,
    purchaseMessage: null,
    purchaseRecovery: null,
    subscriptionSuccess: false,
    isPurchasing: false,
    hasUnverifiedPayment: false,
  };
  let mounted = false;
  let play: PlayClient | undefined;
  let listeners: Array<{remove: () => void}> = [];
  let billingRequest: Promise<void> | undefined;
  let playRequest: Promise<boolean> | undefined;
  let billingRevision = 0;
  let refreshAfterVerification = false;
  let attempt: Attempt | undefined;
  let checkout: Checkout | undefined;
  let purchaseTimer: ReturnType<typeof setTimeout> | undefined;
  const verified = new Set<string>();
  const unverified = new Map<string, string | undefined>();
  const verifying = new Map<string, Promise<void>>();

  function update(patch: Partial<BillingState>) {
    state = {...state, ...patch};
    if (mounted) {
      publish(state);
    }
  }

  function finishPurchaseRequest() {
    clearTimeout(purchaseTimer);
    purchaseTimer = undefined;
    checkout = undefined;
    update({isPurchasing: false});
  }

  function applyPage(page: BillingPage) {
    billingRevision += 1;
    update({page, billingError: null});
  }

  function reloadBilling() {
    if (!billingRequest) {
      const revision = billingRevision;
      billingRequest = loadBilling(userId)
        .then(page => {
          if (mounted && revision === billingRevision) {
            applyPage(page);
          }
        })
        .catch((error: Error) => {
          if (mounted && revision === billingRevision) {
            update({billingError: error.message});
          }
        })
        .finally(() => {
          billingRequest = undefined;
        });
    }
    return billingRequest;
  }

  function verifyToken(
    token: string,
    agreementId: string | undefined,
    report: boolean,
  ): Promise<void> {
    if (!mounted || verified.has(token)) {
      return Promise.resolve();
    }
    const existing = verifying.get(token);
    if (existing) {
      return existing;
    }
    if (report) {
      unverified.set(token, agreementId);
      update({hasUnverifiedPayment: true});
    }
    const request = verifyPurchase(userId, token, agreementId)
      .then(page => {
        if (!mounted) {
          return;
        }
        const paymentPending = page.purchaseStatus
          ? page.purchaseStatus === 'payment_pending'
          : page.googlePlayPaymentPending ||
            page.subscription?.status === 'payment_pending';
        if (paymentPending && report) {
          unverified.set(token, agreementId);
        } else {
          unverified.delete(token);
        }
        if (!paymentPending) {
          verified.add(token);
        }
        if (!page.testPurchase) {
          refreshAfterVerification = true;
        }
        if (page.purchaseStatus === 'failed') {
          attempt = undefined;
        }
        applyPage(page);
        if (page.purchaseStatus === 'active') {
          NativeModules.HummBridge?.refreshDictationPlan?.(userId);
        }
        const subscriptionSuccess =
          report &&
          page.purchaseStatus === 'active' &&
          page.subscription?.provider === 'google_play' &&
          page.subscription.isActive;
        update({
          ...(subscriptionSuccess ? {subscriptionSuccess: true} : {}),
          hasUnverifiedPayment: unverified.size > 0,
          ...(report || state.purchaseMessage === confirmationError
            ? {
                purchaseRecovery:
                  page.purchaseStatus === 'failed'
                    ? 'checkout'
                    : page.purchaseStatus === 'review_required' ||
                      page.purchaseStatus === 'refunded'
                    ? 'billing'
                    : 'close',
                purchaseMessage: verificationMessage(
                  page.purchaseStatus,
                  page.testPurchase,
                ),
              }
            : {}),
        });
      })
      .catch((error: unknown) => {
        if (!mounted) {
          return;
        }
        const failure = error instanceof BillingRequestError ? error : null;
        const retryable = failure?.retryable ?? true;
        if (!retryable) {
          unverified.delete(token);
        }
        if (report) {
          update({
            hasUnverifiedPayment: unverified.size > 0,
            purchaseRecovery: retryable ? 'check' : 'billing',
            purchaseMessage:
              failure?.code === 'PLAY_PAYMENT_PENDING' ||
              failure?.code === 'PLAY_REFUND_PENDING'
                ? failure.message
                : retryable
                ? confirmationError
                : failure?.message ?? confirmationError,
          });
        }
      })
      .finally(() => {
        verifying.delete(token);
        if (refreshAfterVerification && verifying.size === 0) {
          refreshAfterVerification = false;
          const afterCurrent = billingRequest ?? Promise.resolve();
          afterCurrent.then(() => {
            if (mounted) reloadBilling();
          });
        }
      });
    verifying.set(token, request);
    return request;
  }

  async function handlePurchase(purchase: Purchase, receivedUpdate: boolean) {
    if (!mounted || !ownedPlayPurchase(purchase, userId)) {
      return;
    }
    const token = purchase.purchaseToken;
    const pendingReplacement = purchase.pendingPurchaseUpdateAndroid;
    const pendingToken = pendingReplacement?.products.includes(PLAY_PRODUCT_ID)
      ? pendingReplacement.purchaseToken
      : undefined;
    const ownsPurchase = purchase.obfuscatedAccountIdAndroid === userId;
    const agreementId =
      purchase.obfuscatedProfileIdAndroid === checkout?.agreementId
        ? checkout?.agreementId
        : undefined;
    const report = Boolean(
      agreementId ||
        (ownsPurchase &&
          (receivedUpdate || purchase.isAcknowledgedAndroid !== true)),
    );
    if (agreementId || (checkout && pendingToken && ownsPurchase)) {
      finishPurchaseRequest();
    }
    const tasks = [];
    if (token) {
      tasks.push(
        verifyToken(
          token,
          agreementId,
          report || (ownsPurchase && purchase.purchaseState === 'pending'),
        ),
      );
    }
    if (pendingToken) {
      tasks.push(verifyToken(pendingToken, undefined, ownsPurchase));
    }
    await Promise.all(tasks);
  }

  function handlePlayError(error: PurchaseError | unknown) {
    if (!mounted || !state.isPurchasing) {
      return;
    }
    const code = purchaseErrorCode(error);
    const openedPlay = !!checkout;
    finishPurchaseRequest();
    switch (code) {
      case 'user-cancelled':
        update({purchaseMessage: null, purchaseRecovery: null});
        break;
      case 'already-owned':
        update({
          purchaseRecovery: 'billing',
          purchaseMessage:
            'This Google Play account already owns Humm+. Check Billing for the current subscription.',
        });
        reloadPlay();
        reloadBilling();
        break;
      case 'pending':
      case 'deferred-payment':
        update({
          purchaseRecovery: 'check',
          purchaseMessage: 'Google Play is confirming your payment.',
        });
        reloadPlay();
        break;
      case 'network-error':
      case 'service-disconnected':
        update({
          purchaseRecovery: openedPlay ? 'check' : 'checkout',
          purchaseMessage:
            'Google Play lost its connection. Check your internet connection and try again.',
        });
        reloadPlay();
        break;
      case 'item-unavailable':
      case 'billing-unavailable':
      case 'iap-not-available':
        update({purchaseMessage: unavailable, purchaseRecovery: 'store'});
        break;
      default: {
        const requestError =
          error instanceof BillingRequestError ? error : null;
        const blocked =
          requestError?.status === 409 &&
          requestError.code !== 'CHECKOUT_EXPIRED';
        const uncertain = openedPlay && (!code || code === 'unknown');
        if (!requestError && !uncertain) {
          attempt = undefined;
        }
        update({
          purchaseRecovery: blocked
            ? 'billing'
            : uncertain
            ? 'check'
            : 'checkout',
          purchaseMessage:
            error instanceof BillingRequestError
              ? error.message
              : 'Google Play could not complete the purchase.',
        });
      }
    }
  }

  function reloadPlay() {
    if (!playRequest) {
      playRequest = (async () => {
        try {
          const connected = await connectPlay();
          if (!mounted) {
            return false;
          }
          play = connected;
          if (!listeners.length) {
            const updated = connected.purchaseUpdatedListener(purchase => {
              handlePurchase(purchase, true);
            });
            const failed = connected.purchaseErrorListener(error => {
              if (!error.productId || error.productId === PLAY_PRODUCT_ID) {
                handlePlayError(error);
              }
            });
            listeners = [updated, failed];
          }
          const [products, purchases] = await Promise.allSettled([
            connected.fetchProducts({skus: [PLAY_PRODUCT_ID], type: 'subs'}),
            connected.getAvailablePurchases({includeSuspendedAndroid: true}),
          ]);
          if (!mounted) {
            return false;
          }
          const plans =
            products.status === 'fulfilled' ? playPlans(products.value) : {};
          update({
            plans,
            playError: Object.keys(plans).length ? null : unavailable,
          });
          if (purchases.status === 'fulfilled') {
            await Promise.all(
              purchases.value.map(purchase => handlePurchase(purchase, false)),
            );
          }
          return purchases.status === 'fulfilled';
        } catch {
          update({plans: {}, playError: unavailable});
          return false;
        } finally {
          update({loadingPlans: false});
        }
      })().finally(() => {
        playRequest = undefined;
      });
    }
    return playRequest;
  }

  async function buy(period: PlanPeriod, intent: CheckoutIntent) {
    const plan = state.plans[period];
    const client = play;
    const action = subscriptionAction(
      state.page,
      period,
      state.hasUnverifiedPayment,
    );
    if (
      !mounted ||
      state.isPurchasing ||
      state.purchaseRecovery === 'check' ||
      action.kind !== (intent === 'new' ? 'buy' : 'upgrade') ||
      !plan ||
      !client ||
      !state.page?.googlePlaySubscriptionsEnabled ||
      state.billingError
    ) {
      return;
    }
    update({
      isPurchasing: true,
      purchaseMessage: null,
      purchaseRecovery: null,
      subscriptionSuccess: false,
    });
    if (
      !attempt ||
      attempt.period !== period ||
      attempt.intent !== intent ||
      Date.now() - attempt.startedAt >= REQUEST_EXPIRY
    ) {
      attempt = {
        idempotencyKey: newAccountId(),
        startedAt: Date.now(),
        period,
        intent,
      };
    }
    try {
      const reservation = await reserveCheckout(
        userId,
        period,
        intent,
        attempt.idempotencyKey,
      );
      if (!mounted) {
        return;
      }
      checkout = reservation;
      purchaseTimer = setTimeout(() => {
        finishPurchaseRequest();
        update({
          purchaseRecovery: 'check',
          purchaseMessage:
            'Google Play did not report a payment result. Check the payment before trying again.',
        });
        reloadPlay();
      }, 120_000);
      const result = await client.requestPurchase(
        purchaseRequest(reservation, plan, intent, userId),
      );
      if (result) {
        const purchases = Array.isArray(result) ? result : [result];
        await Promise.all(
          purchases.map(purchase => handlePurchase(purchase, true)),
        );
      }
    } catch (error) {
      if (
        error instanceof BillingRequestError &&
        error.code === 'CHECKOUT_EXPIRED'
      ) {
        attempt = undefined;
      }
      handlePlayError(error);
      reloadBilling();
    }
  }

  async function checkPayment() {
    const previous = state.purchaseMessage;
    const wasChecking = state.purchaseRecovery === 'check';
    update({purchaseMessage: null, purchaseRecovery: null});
    const [, checkedPlay] = await Promise.all([
      reloadBilling(),
      reloadPlay(),
      ...Array.from(unverified, ([token, id]) => verifyToken(token, id, true)),
    ]);
    if (
      wasChecking &&
      !state.purchaseMessage &&
      (!checkedPlay || state.billingError)
    ) {
      update({purchaseMessage: previous, purchaseRecovery: 'check'});
    }
  }

  function start() {
    mounted = true;
    reloadBilling();
    reloadPlay();
    const appState = AppState.addEventListener('change', next => {
      if (next === 'active') {
        reloadBilling();
        reloadPlay();
      }
    });
    const pendingCheck = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        (state.hasUnverifiedPayment ||
          state.page?.googlePlayPaymentPending ||
          state.page?.subscription?.status === 'payment_pending')
      ) {
        reloadBilling();
        reloadPlay();
        for (const [token, id] of unverified) {
          verifyToken(token, id, true);
        }
      }
    }, 15_000);
    return () => {
      mounted = false;
      clearTimeout(purchaseTimer);
      clearInterval(pendingCheck);
      appState.remove();
      listeners.forEach(listener => listener.remove());
      listeners = [];
    };
  }

  return {
    start,
    getState: () => state,
    reloadBilling,
    reloadPlay,
    checkPayment,
    consumeSubscriptionSuccess: () => update({subscriptionSuccess: false}),
    buy,
    loadMore: (cursor: string) => loadBilling(userId, cursor),
  };
}

type BillingState = {
  page: BillingPage | null;
  billingError: string | null;
  plans: PlayPlans;
  loadingPlans: boolean;
  playError: string | null;
  purchaseMessage: string | null;
  purchaseRecovery: PurchaseRecovery | null;
  subscriptionSuccess: boolean;
  isPurchasing: boolean;
  hasUnverifiedPayment: boolean;
};

const BillingContext = createContext<
  | (BillingState & {
      reloadBilling: BillingController['reloadBilling'];
      reloadPlay: BillingController['reloadPlay'];
      buy: BillingController['buy'];
      checkPayment: BillingController['checkPayment'];
      consumeSubscriptionSuccess: () => void;
      loadMore: BillingController['loadMore'];
    })
  | null
>(null);

export function BillingProvider({
  userId,
  children,
}: React.PropsWithChildren<{userId: string}>) {
  const publish = useRef<(state: BillingState) => void>(() => {});
  const [controller] = useState(() =>
    createBillingController(userId, next => publish.current(next)),
  );
  const [state, setState] = useState(controller.getState);
  useEffect(() => {
    publish.current = setState;
    return controller.start();
  }, [controller]);
  return (
    <BillingContext.Provider
      value={{
        ...state,
        reloadBilling: controller.reloadBilling,
        reloadPlay: controller.reloadPlay,
        buy: controller.buy,
        checkPayment: controller.checkPayment,
        consumeSubscriptionSuccess: controller.consumeSubscriptionSuccess,
        loadMore: controller.loadMore,
      }}>
      {children}
    </BillingContext.Provider>
  );
}

export function useBilling() {
  const context = useContext(BillingContext);
  if (!context) {
    throw new Error('BillingProvider is required for Android billing.');
  }
  return context;
}
