import React, {useCallback, useEffect, useState} from 'react';
import {useFocusEffect, useIsFocused} from '@react-navigation/native';
import {Check} from 'lucide-react-native';
import {
  BackHandler,
  Linking,
  Modal,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {Keyframe, ReduceMotion} from 'react-native-reanimated';
import Svg, {Circle, Path} from 'react-native-svg';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import MorphicBottomSheet from '../../components/MorphicBottomSheet';
import MorphicButton from '../../components/MorphicButton';
import MorphicCard from '../../components/MorphicCard';
import PayAsYouGoCoins from '../../components/settings/PayAsYouGoCoins';
import SettingsPage from '../../components/settings/SettingsPage';
import {useHaptics} from '../../hooks/useHaptics';
import type {SubscriptionScreenProps} from '../../navigation/types';
import {useBilling} from '../../services/billing/BillingProvider';
import {PAYPAL_MANAGEMENT_MESSAGE} from '../../services/billing/contract';
import type {CheckoutIntent, PlanPeriod} from '../../services/billing/contract';
import {
  billingCycleText,
  playManagementUrl,
  subscriptionAction,
} from '../../services/billing/presentation';
import {Theme} from '../../theme';
import {resetToHome} from '../../navigation/rootNavigation';

const periods = [
  {id: 'monthly', label: 'Monthly'},
  {id: 'annual', label: 'Annual'},
] as const;

const benefits = [
  'Unlimited words',
  'Advanced language switching',
  'Unlimited translation',
  'Context-aware dictation',
  'Custom dictionary',
];

const failureMotion = new Keyframe({
  0: {opacity: 0.5, transform: [{scale: 0.82}]},
  65: {opacity: 1, transform: [{scale: 1.08}]},
  100: {opacity: 1, transform: [{scale: 1}]},
})
  .duration(420)
  .reduceMotion(ReduceMotion.System);

export default function SubscriptionScreen({
  navigation,
  onOnboardingComplete,
  isParentScreenFocused,
}: SubscriptionScreenProps & {
  onOnboardingComplete?: () => void;
  isParentScreenFocused?: () => boolean;
}) {
  const {
    page,
    billingError,
    plans,
    loadingPlans,
    playError,
    purchaseMessage,
    purchaseRecovery,
    subscriptionSuccess,
    consumeSubscriptionSuccess,
    checkPayment,
    isPurchasing,
    hasUnverifiedPayment,
    reloadBilling,
    reloadPlay,
    buy,
  } = useBilling();
  const [period, setPeriod] = useState<PlanPeriod>('annual');
  const [confirmUpgrade, setConfirmUpgrade] = useState(false);
  const [manageError, setManageError] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [lastCheckout, setLastCheckout] = useState<{
    period: PlanPeriod;
    intent: CheckoutIntent;
  } | null>(null);
  const focused = useIsFocused();
  const [showSuccess, setShowSuccess] = useState(false);
  const finishOnboarding = useCallback(() => {
    if (onOnboardingComplete) {
      onOnboardingComplete();
    } else {
      resetToHome();
    }
  }, [onOnboardingComplete]);
  const swipeToContinue = useCallback(() => finishOnboarding(), [finishOnboarding]);
  const continueGesture = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-30, 30])
    .failOffsetY([-20, 20])
    .onEnd(event => {
      if (event.translationX < -90) {
        swipeToContinue();
      }
    });
  const haptic = useHaptics();
  const subscription = page?.subscription;
  const action = subscriptionAction(page, period, hasUnverifiedPayment);
  const plan = plans[period];
  const cycle = billingCycleText(plans, 'annual');
  const needsOffer = action.kind === 'buy' || action.kind === 'upgrade';
  const showPaypal =
    subscription &&
    subscription.provider !== 'google_play' &&
    (subscription.isActive || !subscription.canSubscribe);
  const loadingBilling = !page && !billingError;

  useFocusEffect(
    useCallback(() => {
      reloadBilling();
    }, [reloadBilling]),
  );

  useEffect(() => {
    if (!focused || !subscriptionSuccess) return;
    consumeSubscriptionSuccess();
    setShowSuccess(true);
    const timer = setTimeout(() => resetToHome(), 5000);
    return () => clearTimeout(timer);
  }, [focused, subscriptionSuccess, consumeSubscriptionSuccess]);

  function continueToHome() {
    setShowSuccess(false);
    finishOnboarding();
  }

  useEffect(() => {
    if (!confirmUpgrade) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused() || isParentScreenFocused?.() === false) return false;
      setConfirmUpgrade(false);
      return true;
    });
    return () => back.remove();
  }, [confirmUpgrade, isParentScreenFocused, navigation]);

  useEffect(() => {
    if (!onOnboardingComplete) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused() || isParentScreenFocused?.() === false) return false;
      if (confirmUpgrade) {
        setConfirmUpgrade(false);
      }
      return true;
    });
    return () => back.remove();
  }, [confirmUpgrade, isParentScreenFocused, navigation, onOnboardingComplete]);

  function selectPeriod(next: PlanPeriod) {
    if (period !== next) {
      haptic();
      setPeriod(next);
    }
  }

  const failure = manageError
    ? {kind: 'manage', message: 'Could not open Google Play.'}
    : purchaseMessage && purchaseRecovery
    ? {kind: purchaseRecovery, message: purchaseMessage}
    : billingError
    ? {kind: 'account', message: billingError}
    : !showPaypal && !loadingPlans && (playError || (needsOffer && !plan))
    ? {
        kind: 'store',
        message:
          playError ?? 'Google Play did not return a price for this plan.',
      }
    : null;
  const failureKey = failure ? `${failure.kind}:${failure.message}` : null;

  useEffect(() => {
    if (!failureKey) setDismissed(null);
  }, [failureKey]);

  function startCheckout(next: PlanPeriod, intent: CheckoutIntent) {
    setLastCheckout({period: next, intent});
    buy(next, intent);
  }

  async function openManagement() {
    setManageError(false);
    try {
      await Linking.openURL(playManagementUrl(subscription));
    } catch {
      setManageError(true);
    }
  }

  async function retryFailure() {
    if (!failure || retrying) return;
    setRetrying(true);
    setDismissed(failureKey);
    try {
      switch (failure.kind) {
        case 'manage':
          await openManagement();
          break;
        case 'billing':
          navigation.navigate('Billing');
          return;
        case 'checkout':
          if (lastCheckout) {
            await Promise.all([reloadBilling(), reloadPlay()]);
            await buy(lastCheckout.period, lastCheckout.intent);
          } else {
            await checkPayment();
          }
          break;
        case 'check':
          await checkPayment();
          break;
        case 'account':
          await reloadBilling();
          break;
        case 'store':
          await checkPayment();
          break;
      }
      setDismissed(null);
    } finally {
      setRetrying(false);
    }
  }

  function primaryAction() {
    if (failure && failure.kind !== 'close') {
      setDismissed(null);
      return;
    }
    if (action.kind === 'buy') {
      startCheckout(period, 'new');
    } else if (action.kind === 'upgrade') {
      setConfirmUpgrade(true);
    } else if (action.kind === 'manage') {
      openManagement();
    }
  }

  return (
    <GestureDetector gesture={continueGesture}>
    <View style={styles.screen} accessible accessibilityActions={onOnboardingComplete ? [{name: 'activate', label: 'Continue to Humm without subscribing'}] : undefined} onAccessibilityAction={event => {if (event.nativeEvent.actionName === 'activate') finishOnboarding();}}>
      <SettingsPage title="Subscription" onBack={navigation.goBack} showBack={!onOnboardingComplete}>
        <View style={styles.content}>
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={styles.introTitle}>
              Upgrade to Humm+
            </Text>
            <Text style={styles.secondary}>For everyday voice dictation</Text>
          </View>
          <MorphicCard style={styles.planCard}>
            <View style={styles.planTop}>
              <Text accessibilityRole="header" style={styles.planName}>
                Humm+
              </Text>
            </View>
            <View style={styles.priceOptions} accessibilityRole="radiogroup">
              {periods.map(item => (
                <Pressable
                  key={item.id}
                  accessibilityRole="radio"
                  accessibilityState={{
                    checked: item.id === period,
                    disabled: isPurchasing,
                  }}
                  disabled={isPurchasing}
                  onPress={() => selectPeriod(item.id)}
                  style={[
                    styles.priceOption,
                    item.id === period && styles.priceOptionSelected,
                  ]}>
                  <Text style={styles.optionLabel}>{item.label}</Text>
                  <Text style={styles.optionPrice}>
                    {plans[item.id]?.formattedPrice ?? '—'}
                  </Text>
                  <Text style={styles.optionDetail}>
                    {item.id === 'monthly'
                      ? 'Billed monthly'
                      : 'Billed annually'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.planHeader}>
              {plans.annual ? (
                <>
                  <Text style={styles.price}>
                    {plans.annual.formattedPrice}
                  </Text>
                  <Text style={styles.secondary}>{cycle}</Text>
                </>
              ) : (
                <Text style={styles.secondary}>
                  {loadingPlans
                    ? 'Loading Google Play prices…'
                    : 'Price unavailable for this plan.'}
                </Text>
              )}
            </View>
            <View style={styles.features}>
              {benefits.map(benefit => (
                <View key={benefit} style={styles.feature}>
                  <Check size={16} color={Theme.colors.orange} />
                  <Text style={styles.body}>{benefit}</Text>
                </View>
              ))}
            </View>
            <View style={styles.purchaseArea}>
              {showPaypal && (
                <Text style={styles.secondary}>
                  {PAYPAL_MANAGEMENT_MESSAGE}
                </Text>
              )}
              {!showPaypal && action.kind === 'buy' && plan && (
                <View style={styles.feature}>
                  <Check size={17} color={Theme.colors.green} />
                  <Text style={styles.secondary}>
                    No commitments, cancel anytime.
                  </Text>
                </View>
              )}
              <MorphicButton
                label={
                  isPurchasing
                    ? 'Opening Google Play…'
                    : loadingBilling
                    ? 'Loading subscription…'
                    : failure &&
                      ['account', 'store', 'manage'].includes(failure.kind)
                    ? 'View billing issue'
                    : action.label
                }
                disabled={
                  isPurchasing ||
                  loadingBilling ||
                  retrying ||
                  ((!failure || failure.kind === 'close') &&
                    (action.kind === 'none' || (needsOffer && !plan)))
                }
                onPress={primaryAction}
              />
            </View>
          </MorphicCard>

          <MorphicCard style={styles.paygCard}>
            <PayAsYouGoCoins />
            <View style={styles.paygCopy}>
              <Text accessibilityRole="header" style={styles.body}>
                Pay as you go
              </Text>
              <Text style={styles.secondary}>
                Pay only for the words you dictate, without a subscription.
              </Text>
              <Text style={styles.secondary}>
                Visit website to know about more details.
              </Text>
            </View>
          </MorphicCard>
        </View>
      </SettingsPage>
      <MorphicBottomSheet
        visible={confirmUpgrade}
        onClose={() => setConfirmUpgrade(false)}>
        <View style={styles.sheet}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            Upgrade to yearly
          </Text>
          <Text style={styles.body}>
            Google Play charges{' '}
            {plans.annual?.formattedPrice ?? 'the yearly price'} today. The
            remaining value of your monthly plan is applied as extra time on
            your yearly subscription.
          </Text>
          <MorphicButton
            label="Continue to Google Play"
            disabled={
              isPurchasing || action.kind !== 'upgrade' || !plans.annual
            }
            onPress={() => {
              setConfirmUpgrade(false);
              startCheckout('annual', 'upgrade');
            }}
          />
          <MorphicButton
            variant="ghost"
            label="Keep monthly"
            onPress={() => setConfirmUpgrade(false)}
          />
        </View>
      </MorphicBottomSheet>
      {focused && showSuccess && (
        <Modal transparent visible onRequestClose={continueToHome}>
          <View style={styles.successBackdrop}>
            <View
              style={styles.confettiLayer}
              accessible={false}
              importantForAccessibility="no-hide-descendants">
              {Array.from({length: 18}, (_, index) => (
                <Animated.View
                  key={index}
                  entering={new Keyframe({
                    0: {
                      opacity: 0,
                      transform: [{translateY: -18}, {rotate: '0deg'}],
                    },
                    70: {
                      opacity: 1,
                      transform: [{translateY: 10}, {rotate: '30deg'}],
                    },
                    100: {
                      opacity: 0.78,
                      transform: [{translateY: 32}, {rotate: '70deg'}],
                    },
                  })
                    .duration(1100)
                    .delay(index * 24)
                    .reduceMotion(ReduceMotion.System)}
                  style={[
                    styles.confettiPiece,
                    {
                      left: `${8 + ((index * 37) % 84)}%`,
                      top: `${12 + ((index * 29) % 34)}%`,
                      backgroundColor: [
                        Theme.colors.orange,
                        Theme.colors.green,
                        '#FFD166',
                        '#F4F1EA',
                      ][index % 4],
                    },
                  ]}
                />
              ))}
            </View>
            <MorphicCard style={styles.successCard}>
              <View
                style={styles.successMark}
                accessibilityLabel="Subscription confirmed">
                <Svg width={66} height={66} viewBox="0 0 66 66">
                  <Circle cx={33} cy={33} r={31} fill={Theme.colors.green} />
                  <Path
                    d="m18 34 10 10 21-23"
                    fill="none"
                    stroke={Theme.colors.background}
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </View>
              <Text accessibilityRole="header" style={styles.successTitle}>
                You’re subscribed
              </Text>
              <Text
                accessibilityLiveRegion="polite"
                style={styles.successStatus}>
                Setting up your subscription…
              </Text>
              <MorphicButton label="Continue" onPress={continueToHome} />
            </MorphicCard>
          </View>
        </Modal>
      )}
      {focused &&
        !showSuccess &&
        failure &&
        failureKey !== dismissed &&
        !retrying &&
        !confirmUpgrade && (
          <Modal
            transparent
            visible
            onRequestClose={() => setDismissed(failureKey)}>
            <View style={styles.modalBackdrop}>
              <ScrollView
                bounces={false}
                contentContainerStyle={styles.modalContainer}>
                <MorphicCard style={styles.modalCard}>
                  <Animated.View
                    entering={failureMotion}
                    accessible={false}
                    importantForAccessibility="no-hide-descendants">
                    <Svg width={76} height={76} viewBox="0 0 76 76">
                      <Circle
                        cx={38}
                        cy={38}
                        r={35}
                        fill={Theme.colors.surfaceSecondary}
                      />
                      <Circle
                        cx={38}
                        cy={38}
                        r={24}
                        fill="none"
                        stroke={Theme.colors.orange}
                        strokeWidth={2}
                      />
                      <Path
                        d={
                          failure.kind === 'check'
                            ? 'M38 26v12l8 5'
                            : 'M38 26v15m0 8v1'
                        }
                        stroke={Theme.colors.orange}
                        strokeWidth={3}
                        strokeLinecap="round"
                      />
                    </Svg>
                  </Animated.View>
                  <Text accessibilityRole="header" style={styles.sheetTitle}>
                    {failure.kind === 'check'
                      ? 'Checking your payment'
                      : failure.kind === 'close'
                      ? 'Google Play update'
                      : 'Billing needs attention'}
                  </Text>
                  <Text style={[styles.secondary, styles.modalMessage]}>
                    {failure.message}
                  </Text>
                  {failure.kind !== 'close' && (
                    <MorphicButton
                      label={
                        failure.kind === 'billing'
                          ? 'View Billing'
                          : failure.kind === 'check'
                          ? 'Check payment'
                          : 'Try again'
                      }
                      onPress={retryFailure}
                    />
                  )}
                  <MorphicButton
                    variant="ghost"
                    label="Close"
                    onPress={() => setDismissed(failureKey)}
                  />
                </MorphicCard>
              </ScrollView>
            </View>
          </Modal>
        )}
    </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {gap: 20},
  intro: {alignItems: 'center', gap: 6, paddingTop: 8, paddingBottom: 8},
  introTitle: {
    fontFamily: Theme.typography.anton,
    color: Theme.colors.white,
    fontSize: 32,
    textAlign: 'center',
  },
  planTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  purchaseArea: {gap: 10, marginTop: 4},
  modalBackdrop: {flex: 1, backgroundColor: Theme.colors.overlay},
  successBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: Theme.colors.overlay,
    overflow: 'hidden',
  },
  confettiLayer: StyleSheet.absoluteFill,
  confettiPiece: {position: 'absolute', width: 8, height: 13, borderRadius: 2},
  successCard: {
    zIndex: 1,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 18,
    paddingHorizontal: 24,
    paddingVertical: 30,
  },
  successMark: {marginBottom: 2},
  successTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 28,
    color: Theme.colors.white,
    textAlign: 'center',
  },
  successStatus: {
    fontFamily: Theme.typography.inter,
    fontSize: 14,
    color: '#B1B1B1',
    textAlign: 'center',
    marginBottom: 4,
  },
  modalContainer: {flexGrow: 1, justifyContent: 'center', padding: 24},
  modalCard: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 14,
    padding: 20,
  },
  modalMessage: {textAlign: 'center', marginBottom: 4},
  planCard: {
    gap: 22,
    paddingHorizontal: Theme.spacing.xl,
    paddingVertical: 30,
  },
  planHeader: {gap: Theme.spacing.xs},
  planName: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 17,
    color: Theme.colors.white,
  },
  price: {
    fontFamily: Theme.typography.anton,
    fontSize: 38,
    color: Theme.colors.white,
  },
  secondary: {
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    lineHeight: 19,
    color: '#B1B1B1',
  },
  body: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 14,
    lineHeight: 21,
    color: Theme.colors.white,
  },
  priceOptions: {flexDirection: 'row', gap: Theme.spacing.sm},
  priceOption: {
    flex: 1,
    minHeight: 152,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
    padding: Theme.spacing.md,
    justifyContent: 'center',
    gap: 5,
  },
  priceOptionSelected: {
    borderColor: Theme.colors.orange,
    backgroundColor: Theme.colors.surfaceSecondary,
  },
  optionLabel: {
    fontFamily: Theme.typography.interMedium,
    fontSize: 13,
    color: '#B1B1B1',
  },
  optionPrice: {
    fontFamily: Theme.typography.anton,
    fontSize: 23,
    color: Theme.colors.white,
  },
  optionDetail: {
    fontFamily: Theme.typography.inter,
    fontSize: 11,
    color: '#B1B1B1',
  },
  switchItem: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchText: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 11,
    color: '#B1B1B1',
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 6,
    overflow: 'hidden',
    textAlign: 'center',
    backgroundColor: Theme.colors.background,
  },
  switchTextSelected: {
    color: Theme.colors.white,
    backgroundColor: Theme.colors.surfaceSecondary,
  },
  features: {gap: Theme.spacing.sm},
  feature: {flexDirection: 'row', gap: Theme.spacing.sm, alignItems: 'center'},
  paygCard: {flexDirection: 'row', gap: Theme.spacing.md, alignItems: 'center'},
  paygCopy: {flex: 1, gap: 3},
  sheet: {gap: Theme.spacing.lg},
  sheetTitle: {
    fontFamily: Theme.typography.anton,
    fontSize: 25,
    color: Theme.colors.white,
  },
});
