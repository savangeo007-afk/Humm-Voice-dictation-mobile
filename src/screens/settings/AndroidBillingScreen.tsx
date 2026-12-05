import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {Linking, StyleSheet, Text, View} from 'react-native';
import MorphicButton from '../../components/MorphicButton';
import MorphicCard from '../../components/MorphicCard';
import SettingsPage from '../../components/settings/SettingsPage';
import type {BillingScreenProps} from '../../navigation/types';
import {useBilling} from '../../services/billing/BillingProvider';
import {
  formatMinorAmount,
  PAYPAL_MANAGEMENT_MESSAGE,
} from '../../services/billing/contract';
import type {BillingTransaction} from '../../services/billing/contract';
import {
  billingDate,
  playManagementUrl,
  subscriptionStatus,
} from '../../services/billing/presentation';
import {Theme} from '../../theme';

export default function AndroidBillingScreen({navigation}: BillingScreenProps) {
  const {page, billingError, reloadBilling, loadMore} = useBilling();
  const [more, setMore] = useState<{
    rows: BillingTransaction[];
    cursor: string | null;
  }>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [manageError, setManageError] = useState(false);
  const historyRequest = useRef(0);
  const subscription = page?.subscription;
  const latestTransaction = page?.transactions[0]?.id;
  const cursor = more ? more.cursor : page?.nextCursor;

  useFocusEffect(
    useCallback(() => {
      reloadBilling();
    }, [reloadBilling]),
  );

  useEffect(() => {
    historyRequest.current += 1;
    setMore(undefined);
    setLoadingMore(false);
    setHistoryError(null);
    return () => {
      historyRequest.current += 1;
    };
  }, [latestTransaction]);

  async function loadNextPage() {
    if (!cursor || loadingMore) {
      return;
    }
    const request = ++historyRequest.current;
    setLoadingMore(true);
    setHistoryError(null);
    try {
      const next = await loadMore(cursor);
      if (request === historyRequest.current) {
        setMore(previous => ({
          rows: [...(previous?.rows ?? []), ...next.transactions],
          cursor: next.nextCursor,
        }));
      }
    } catch {
      if (request === historyRequest.current) {
        setHistoryError('Could not load more transactions. Try again.');
      }
    } finally {
      if (request === historyRequest.current) {
        setLoadingMore(false);
      }
    }
  }

  const transactions = [...(page?.transactions ?? [])];
  const shown = new Set(transactions.map(row => row.id));
  for (const row of more?.rows ?? []) {
    if (!shown.has(row.id)) {
      shown.add(row.id);
      transactions.push(row);
    }
  }
  const google = subscription?.provider === 'google_play';
  const renews =
    subscription?.isActive && subscription.status === 'active'
      ? billingDate(subscription.nextBillingAt)
      : null;
  const paidThrough = subscription?.isActive
    ? billingDate(subscription.paidThroughAt)
    : null;
  const unavailable = !page && billingError;

  return (
    <SettingsPage title="Billing" onBack={navigation.goBack}>
      <View style={styles.content}>
        {billingError && (
          <MorphicCard style={styles.card}>
            <Text accessibilityLiveRegion="polite" style={styles.secondary}>
              {billingError}
            </Text>
            <MorphicButton
              variant="ghost"
              label="Refresh billing"
              onPress={() => {
                reloadBilling();
              }}
            />
          </MorphicCard>
        )}
        {!page && !billingError && (
          <Text accessibilityLiveRegion="polite" style={styles.secondary}>
            Loading billing…
          </Text>
        )}

        {page && (
          <MorphicCard style={styles.card}>
            <Text accessibilityRole="header" style={styles.heading}>
              {subscription
                ? `Humm+ ${
                    subscription.period === 'annual' ? 'Yearly' : 'Monthly'
                  }`
                : 'No subscription'}
            </Text>
            {subscription ? (
              <>
                <View style={styles.details}>
                  <Detail
                    label="Status"
                    value={subscriptionStatus(subscription)}
                  />
                  <Detail
                    label="Billed by"
                    value={google ? 'Google Play' : 'PayPal'}
                  />
                  {renews ? (
                    <Detail label="Renews" value={renews} />
                  ) : paidThrough ? (
                    <Detail label="Paid through" value={paidThrough} />
                  ) : null}
                </View>
                {page.googlePlayPaymentPending &&
                  subscription.status !== 'payment_pending' && (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={styles.secondary}>
                      Google Play is confirming a payment.
                    </Text>
                  )}
                {google ? (
                  <MorphicButton
                    variant="outline"
                    label="Manage in Google Play"
                    onPress={() => {
                      setManageError(false);
                      Linking.openURL(playManagementUrl(subscription)).catch(
                        () => setManageError(true),
                      );
                    }}
                  />
                ) : subscription.isActive || !subscription.canSubscribe ? (
                  <Text style={styles.secondary}>
                    {PAYPAL_MANAGEMENT_MESSAGE}
                  </Text>
                ) : (
                  <MorphicButton
                    variant="outline"
                    label="View subscription plans"
                    onPress={() => navigation.navigate('Subscription')}
                  />
                )}
                {manageError && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={styles.secondary}>
                    Could not open Google Play. Try again.
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text style={styles.secondary}>
                  Explore Humm+ plans and pricing.
                </Text>
                <MorphicButton
                  variant="outline"
                  label="View subscription plans"
                  onPress={() => navigation.navigate('Subscription')}
                />
              </>
            )}
          </MorphicCard>
        )}

        {(page || unavailable) && (
          <View style={styles.history}>
            <Text accessibilityRole="header" style={styles.heading}>
              Billing history
            </Text>
            {unavailable ? (
              <Text style={styles.secondary}>
                Billing history is unavailable.
              </Text>
            ) : transactions.length ? (
              <MorphicCard style={styles.transactions}>
                {transactions.map((row, index) => (
                  <Transaction key={row.id} row={row} first={index === 0} />
                ))}
              </MorphicCard>
            ) : (
              <Text style={styles.secondary}>
                You have no billing transactions yet.
              </Text>
            )}
            {historyError && (
              <Text accessibilityLiveRegion="polite" style={styles.secondary}>
                {historyError}
              </Text>
            )}
            {cursor && (
              <MorphicButton
                variant="ghost"
                label={loadingMore ? 'Loading more…' : 'Load more'}
                disabled={loadingMore}
                onPress={() => {
                  loadNextPage();
                }}
              />
            )}
          </View>
        )}
      </View>
    </SettingsPage>
  );
}

function Detail({label, value}: {label: string; value: string}) {
  return (
    <View style={styles.detail}>
      <Text style={styles.secondary}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function Transaction({row, first}: {row: BillingTransaction; first: boolean}) {
  const amountMinor =
    row.chargedAmountMinor != null && row.chargedCurrency
      ? row.chargedAmountMinor
      : row.amountMinor;
  const currency =
    row.chargedAmountMinor != null && row.chargedCurrency
      ? row.chargedCurrency
      : row.currency;
  return (
    <View style={[styles.transaction, !first && styles.transactionBorder]}>
      <View style={styles.transactionCopy}>
        <Text style={styles.body}>{row.title}</Text>
        <Text style={styles.secondary}>{billingDate(row.occurredAt)}</Text>
      </View>
      <View style={styles.transactionValue}>
        {amountMinor !== null && (
          <Text style={styles.value}>
            {formatMinorAmount(amountMinor, currency)}
          </Text>
        )}
        <Text style={styles.secondary}>{row.statusLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {gap: Theme.spacing.xl},
  card: {gap: Theme.spacing.lg},
  heading: {
    fontFamily: Theme.typography.anton,
    fontSize: 23,
    color: Theme.colors.white,
  },
  details: {gap: Theme.spacing.sm},
  detail: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Theme.spacing.lg,
  },
  value: {
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 14,
    color: Theme.colors.white,
    flexShrink: 1,
    textAlign: 'right',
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
    lineHeight: 20,
    color: Theme.colors.white,
  },
  history: {gap: Theme.spacing.md},
  transactions: {paddingVertical: 0},
  transaction: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Theme.spacing.md,
    paddingVertical: Theme.spacing.md,
  },
  transactionBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Theme.colors.border,
  },
  transactionCopy: {flex: 1, gap: Theme.spacing.xs},
  transactionValue: {
    alignItems: 'flex-end',
    flexShrink: 1,
    maxWidth: '45%',
    gap: Theme.spacing.xs,
  },
});
