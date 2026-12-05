import type {
  ProductOrSubscription,
  Purchase,
  PurchaseAndroid,
  RequestPurchaseProps,
} from 'react-native-iap';
import {PLAY_PACKAGE_NAME, PLAY_PRODUCT_ID} from './contract';
import type {Checkout, CheckoutIntent, PlayPlan, PlayPlans} from './contract';

export function playPlans(products: ProductOrSubscription[] | null): PlayPlans {
  const product = products?.find(
    item =>
      item.type === 'subs' &&
      item.platform === 'android' &&
      item.id === PLAY_PRODUCT_ID,
  );
  if (product?.type !== 'subs' || product.platform !== 'android') {
    return {};
  }
  const plans: PlayPlans = {};
  for (const period of ['monthly', 'annual'] as const) {
    const offer = product.subscriptionOfferDetailsAndroid?.find(
      item =>
        item.basePlanId === period &&
        !item.offerId &&
        !item.installmentPlanDetails,
    );
    const phases = offer?.pricingPhases.pricingPhaseList;
    const phase = phases?.[0];
    const priceMicros = Number(phase?.priceAmountMicros);
    if (
      offer?.offerToken &&
      phases?.length === 1 &&
      phase?.formattedPrice &&
      phase.recurrenceMode === 1 &&
      phase.billingPeriod === (period === 'monthly' ? 'P1M' : 'P1Y') &&
      /^[A-Z]{3}$/.test(phase.priceCurrencyCode) &&
      Number.isSafeInteger(priceMicros) &&
      priceMicros > 0
    ) {
      plans[period] = {
        period,
        offerToken: offer.offerToken,
        formattedPrice: phase.formattedPrice,
        priceMicros,
        currency: phase.priceCurrencyCode,
      };
    }
  }
  return plans;
}

export function purchaseRequest(
  checkout: Checkout,
  plan: PlayPlan,
  intent: CheckoutIntent,
  userId: string,
): RequestPurchaseProps {
  if (
    !checkout.agreementId ||
    checkout.productId !== PLAY_PRODUCT_ID ||
    checkout.basePlanId !== plan.period ||
    checkout.obfuscatedAccountId !== userId ||
    checkout.obfuscatedProfileId !== checkout.agreementId ||
    (intent === 'upgrade' && !checkout.oldPurchaseToken)
  ) {
    throw new Error(
      'Google Play checkout changed. Refresh your subscription and try again.',
    );
  }
  return {
    type: 'subs',
    request: {
      google: {
        skus: [PLAY_PRODUCT_ID],
        obfuscatedAccountId: checkout.obfuscatedAccountId,
        obfuscatedProfileId: checkout.obfuscatedProfileId,
        subscriptionOffers: [
          {sku: PLAY_PRODUCT_ID, offerToken: plan.offerToken},
        ],
        ...(intent === 'upgrade'
          ? {
              purchaseToken: checkout.oldPurchaseToken,
              subscriptionProductReplacementParams: {
                oldProductId: PLAY_PRODUCT_ID,
                replacementMode: 'charge-full-price',
              },
            }
          : {}),
      },
    },
  };
}

export function ownedPlayPurchase(
  purchase: Purchase,
  userId: string,
): purchase is PurchaseAndroid {
  if (purchase.store !== 'google' || purchase.productId !== PLAY_PRODUCT_ID) {
    return false;
  }
  const playPurchase = purchase as PurchaseAndroid;
  return (
    (!playPurchase.packageNameAndroid ||
      playPurchase.packageNameAndroid === PLAY_PACKAGE_NAME) &&
    (!playPurchase.obfuscatedAccountIdAndroid ||
      playPurchase.obfuscatedAccountIdAndroid === userId)
  );
}

export function purchaseErrorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error
    ? error.code
    : undefined;
}
