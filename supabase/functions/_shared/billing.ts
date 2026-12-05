import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.101.1';
import {digest, verifyPrivateSettlementReceipt} from './streamSession.ts';
import {supabaseForRequest} from './supabase.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class BillingError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    /** Subscription plan at failure time ('free' | 'payg' | 'plus_monthly' | 'plus_annual'); null when unknown. */
    readonly plan: string | null = null,
    /** Wallet balance in minor units at failure time; null when unknown. */
    readonly remainingCents: number | null = null,
  ) {
    super(message);
  }
}

export function billingErrorBody(err: BillingError) {
  return {error: err.code, message: err.message, plan: err.plan, remainingCents: err.remainingCents};
}

function mode(): 'sandbox' | 'live' {
  const value = Deno.env.get('PAYPAL_MODE') ?? 'sandbox';
  if (value !== 'sandbox' && value !== 'live') throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  return value;
}

function admin() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  return createClient(url, key, {auth: {persistSession: false, autoRefreshToken: false}});
}

export async function authenticatedUsage(req: Request, usageId: unknown, platform: 'desktop' | 'android' = 'desktop') {
  if (typeof usageId !== 'string' || !UUID.test(usageId)) {
    throw new BillingError('usage_id_required', 'Update Humm before transcribing.', 400);
  }
  const auth = supabaseForRequest(req);
  const {data, error} = await auth.auth.getUser();
  if (error || !data.user) throw new BillingError('auth_required', 'Sign in again to continue.', 401);
  return billingForStreamTicket(data.user.id, usageId, platform);
}

export async function admitUsage(context: ReturnType<typeof billingForStreamTicket>) {
  const {service, userId, usageId} = context;
  const {data: state, error: stateError} = await service.rpc('admit_subscription_usage', {
    p_user_id: userId, p_usage_id: usageId, p_mode: context.mode, p_source: context.platform,
  });
  if (stateError || !state) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  await verifyAdmission(context, state);
  return context;
}

async function verifyAdmission(
  context: ReturnType<typeof billingForStreamTicket>,
  state: Record<string, unknown>,
) {
  if (state.subscription_payment_pending) {
    throw new BillingError('subscription_payment_pending', 'Your subscription payment is being confirmed. Try again shortly.', 409);
  }
  if (!state.can_transcribe) {
    if (state.auto_topup_processing) {
      throw new BillingError('adding_credit', 'Adding credit, try again shortly.', 409);
    }
    // The wallet ran out. Attach the plan so the CLIENT can decide which error
    // state to show: a free-plan user gets the upgrade prompt, everyone else the
    // top-up prompt. Backend reports facts; frontend assigns the pill error id.
    const {data: planState} = await context.service.rpc('payg_plan_state', {
      p_user_id: context.userId, p_mode: context.mode,
    });
    throw new BillingError(
      'credit_required',
      'Add wallet credit to continue.',
      402,
      planState?.plan ?? null,
      typeof planState?.balance_minor === 'number' ? planState.balance_minor : null,
    );
  }
}

export async function readDictationPlan(req: Request) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new BillingError('auth_required', 'Sign in again to continue.', 401);
  const {data: auth, error: authError} = await supabaseForRequest(req).auth.getUser(token);
  if (authError && (authError.status === 0 || (authError.status ?? 0) >= 500)) {
    throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  }
  if (authError || !auth.user) throw new BillingError('auth_required', 'Sign in again to continue.', 401);

  const {data, error} = await admin().rpc('payg_plan_state', {
    p_user_id: auth.user.id, p_mode: mode(),
  });
  if (!error && typeof data?.can_transcribe === 'boolean' &&
    ['free', 'payg', 'plus_monthly', 'plus_annual'].includes(data.plan)) {
    const {plan, can_transcribe: eligible, code} = data;
    if (eligible && code === 'ok' && plan !== 'free') return {plan, eligible, reason: null};
    if (!eligible) {
      switch (code) {
        case 'credit_required':
          return {plan, eligible, reason: plan === 'free' ? 'upgrade_required' : code};
        case 'adding_credit':
        case 'subscription_payment_pending':
        case 'subscription_not_active':
          return {plan, eligible, reason: code};
      }
    }
  }
  throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
}

export async function preflightUsage(req: Request, usageId: unknown) {
  return admitUsage(await authenticatedUsage(req, usageId));
}

/** The signed stream ticket was issued only after preflightUsage succeeded. */
export function billingForStreamTicket(userId: string, usageId: string, platform: 'desktop' | 'android' = 'desktop') {
  return {userId, usageId, platform, mode: mode(), service: admin()};
}

export async function claimAndroidUsage(
  context: ReturnType<typeof billingForStreamTicket>,
  generation: number,
  frozenHash: string,
  transport: 'stream' | 'batch',
) {
  const {data, error} = await context.service.rpc('claim_android_dictation', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation,
    p_settings_hash: frozenHash, p_transport: transport, p_mode: context.mode,
  });
  if (error || !data) throw new BillingError('session_unavailable', 'Dictation is unavailable.', 503);
  if (data.cancelled) throw new BillingError('cancelled', 'This recording was cancelled.', 410);
  if (data.pending) throw new BillingError('batch_pending', 'The recording is still processing.', 409);
  if (data.admission) await verifyAdmission(context, data.admission);
  if (data.result) {
    if (data.result.privateReceiptHash) {
      throw new BillingError('private_result_settled', 'This recording is already settled on the device.', 409);
    }
    return {generation, result: await recoveredStreamResult(context, data.result)};
  }
  if (!data.claimed) throw new BillingError('generation_conflict', 'This recording is already active.', 409);
  return {generation: Number(data.generation), result: null};
}

export async function cancelAndroidUsage(context: ReturnType<typeof billingForStreamTicket>) {
  const {data, error} = await context.service.rpc('cancel_android_dictation', {
    p_user_id: context.userId, p_usage_id: context.usageId,
  });
  if (error) throw new BillingError('cancel_unavailable', 'Could not confirm cancellation.', 503);
  if (data === 'already_completed') throw new BillingError(data, 'This recording has already finished.', 409);
  if (data !== 'cancelled') throw new BillingError('session_conflict', 'This recording cannot be cancelled.', 409);
}

export async function releaseAndroidBatch(context: ReturnType<typeof billingForStreamTicket>, generation: number) {
  const {error} = await context.service.rpc('release_android_dictation_batch', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation,
  });
  if (error) console.warn('[dictation] batch lease will expire automatically');
}

export async function activateStreamConnection(context: ReturnType<typeof billingForStreamTicket>, generation: number) {
  const {data, error} = await context.service.rpc('activate_stream_connection', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation,
  });
  if (error) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  if (data !== true) throw new BillingError('session_already_active', 'This recording already has an active connection.', 409);
}

export async function readSonioxState(context: ReturnType<typeof billingForStreamTicket>, generation: number) {
  const {data, error} = await context.service.rpc('read_soniox_state', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation,
  });
  if (error) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  return data as Record<string, unknown> | null;
}

export async function saveSonioxState(
  context: ReturnType<typeof billingForStreamTicket>, generation: number, state: Record<string, unknown> | null,
) {
  const {data, error} = await context.service.rpc('save_soniox_state', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation, p_state: state,
  });
  if (error) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  if (data !== true) throw new BillingError('stale_generation', 'This recording was resumed elsewhere.', 409);
}

export async function checkpointStreamUsage(context: ReturnType<typeof billingForStreamTicket>, generation: number, nextSample: number) {
  const {data, error} = await context.service.rpc('checkpoint_stream_session', {
    p_user_id: context.userId, p_usage_id: context.usageId,
    p_generation: generation, p_next_sample: nextSample,
  });
  if (error) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  if (data !== true) throw new BillingError('stale_generation', 'This recording was resumed elsewhere.', 409);
}

export async function settleStreamUsage(
  context: ReturnType<typeof billingForStreamTicket>, generation: number,
  deliveredWords: number, result: Record<string, unknown>,
) {
  const {data, error} = await context.service.rpc('settle_stream_result', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: generation,
    p_mode: context.mode, p_source: context.platform, p_delivered_words: deliveredWords, p_result: result,
  });
  if (error) throw streamSettlementError(error.message, context.platform);
  if (data?.cancelled) throw new BillingError('cancelled', 'This recording was cancelled.', 410);
  if (context.platform === 'android' && !data?.claimed && data?.result) {
    if (data.result.privateReceiptHash) {
      throw new BillingError('private_result_settled', 'This recording is already settled on the device.', 409);
    }
    const recovered = await recoveredStreamResult(context, data.result);
    return {result: recovered, billing: recovered.billing};
  }
  if (!data?.claimed) throw new BillingError('stale_generation', 'This recording was resumed elsewhere.', 409);
  const billing = await billingState(context, data.billing);
  return {result: data.result ?? result, billing};
}

export async function readStreamResult(context: ReturnType<typeof billingForStreamTicket>) {
  const {data, error} = await context.service.from('stream_sessions').select('result_json,cancelled_at')
    .eq('usage_id', context.usageId).eq('user_id', context.userId).eq('platform', context.platform).maybeSingle();
  if (error) throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  if (data?.cancelled_at) throw new BillingError('cancelled', 'This recording was cancelled.', 410);
  if (!data?.result_json || data.result_json.privateReceiptHash) return null;
  return recoveredStreamResult(context, data.result_json);
}

export async function settlePrivateAndroidUsage(
  context: ReturnType<typeof billingForStreamTicket>, receipt: unknown,
) {
  const body = typeof receipt === 'string' && context.platform === 'android'
    ? await verifyPrivateSettlementReceipt(receipt, context) : null;
  if (!body || typeof receipt !== 'string') {
    throw new BillingError('invalid_settlement_receipt', 'This recording receipt is invalid or has expired.', 400);
  }
  const {data, error} = await context.service.rpc('settle_private_android_dictation', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_generation: body.generation,
    p_mode: context.mode, p_settings_hash: body.frozenHash, p_receipt_hash: await digest(receipt),
    p_word_count: body.wordCount,
  });
  if (error) throw streamSettlementError(error.message, context.platform);
  if (data?.cancelled) throw new BillingError('cancelled', 'This recording was cancelled.', 410);
  if (!data?.claimed) {
    throw new BillingError('stale_settlement_receipt', 'This recording receipt no longer matches the active attempt.', 409);
  }
  return billingState(context, data.billing);
}

function streamSettlementError(message: string, platform: 'desktop' | 'android') {
  if (platform === 'android' && message.includes('SUBSCRIPTION_PAYMENT_PENDING')) {
    return new BillingError('subscription_payment_pending', 'Your subscription payment is being confirmed. Try again shortly.', 409);
  }
  if (/CREDIT_REQUIRED|INSUFFICIENT_CREDIT/.test(message)) {
    return new BillingError('credit_required', 'Add wallet credit to continue.', 402);
  }
  if (/USAGE_ID_CONFLICT/.test(message)) {
    return new BillingError('usage_conflict', 'This retry does not match the original transcription.', 409);
  }
  return new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
}

export async function recoveredStreamResult(context: ReturnType<typeof billingForStreamTicket>, result: Record<string, unknown>) {
  const rawBilling = result.billing as Record<string, unknown> | null;
  return {...result, billing: await billingState(context, rawBilling)};
}

export async function recordUsage(context: Awaited<ReturnType<typeof preflightUsage>>, deliveredWords: number) {
  const {data, error} = await context.service.rpc('record_payg_usage', {
    p_user_id: context.userId, p_usage_id: context.usageId, p_mode: context.mode,
    p_source: context.platform, p_delivered_words: deliveredWords,
  });
  if (error) {
    if (/CREDIT_REQUIRED|INSUFFICIENT_CREDIT/.test(error.message)) {
      throw new BillingError('credit_required', 'Add wallet credit to continue.', 402);
    }
    if (/USAGE_ID_CONFLICT/.test(error.message)) {
      throw new BillingError('usage_conflict', 'This retry does not match the original transcription.', 409);
    }
    throw new BillingError('billing_unavailable', 'Billing is unavailable.', 503);
  }
  return await billingState(context, data);
}

async function billingState(context: ReturnType<typeof billingForStreamTicket>, data: Record<string, unknown> | null) {
  const [{data: state}, {data: notices}] = await Promise.all([
    context.service.rpc('payg_plan_state', {p_user_id: context.userId, p_mode: context.mode}),
    context.service.from('payg_notifications').select('code').eq('user_id', context.userId)
      .eq('mode', context.mode).is('acknowledged_at', null).order('created_at', {ascending: false}).limit(1),
  ]);
  return {
    remainingCents: typeof data?.balance_minor === 'number' ? data.balance_minor : state?.balance_minor ?? null,
    plan: data?.plan ?? state?.plan ?? 'free',
    autoTopupProcessing: Boolean(state?.auto_topup_processing),
    noticeCode: notices?.[0]?.code ?? null,
    chargedCents: data?.charged_minor ?? 0,
  };
}
