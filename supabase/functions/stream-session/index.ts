import {
  admitUsage, authenticatedUsage, billingErrorBody, BillingError, cancelAndroidUsage, claimAndroidUsage,
  readStreamResult, recoveredStreamResult, settlePrivateAndroidUsage,
} from '../_shared/billing.ts';
import {json, options, readJson} from '../_shared/http.ts';
import {createStreamTicket, frozenSettingsHash, streamSettings} from '../_shared/streamSession.ts';

Deno.serve(async req => {
  const preflight = options(req);
  if (preflight) return preflight;
  if (req.method === 'GET') {
    try {
      const params = new URL(req.url).searchParams;
      const usageId = params.get('usageId');
      const platform = params.get('platform') ?? 'desktop';
      if (platform !== 'desktop' && platform !== 'android') {
        return json({error: 'invalid_settings'}, {status: 400});
      }
      const result = await readStreamResult(await authenticatedUsage(req, usageId, platform));
      return result
        ? json({usageId, result}, {headers: {'Cache-Control': 'no-store'}})
        : json({error: 'result_not_found'}, {status: 404, headers: {'Cache-Control': 'no-store'}});
    } catch (err) {
      if (err instanceof BillingError) return json({error: err.code, message: err.message}, {status: err.status});
      return json({error: 'result_unavailable'}, {status: 503});
    }
  }
  if (req.method === 'DELETE') {
    try {
      const billing = await authenticatedUsage(req, new URL(req.url).searchParams.get('usageId'), 'android');
      await cancelAndroidUsage(billing);
      return json({usageId: billing.usageId, cancelled: true});
    } catch (err) {
      if (err instanceof BillingError) return json(billingErrorBody(err), {status: err.status});
      return json({error: 'cancel_unavailable'}, {status: 503});
    }
  }
  if (req.method === 'PATCH') {
    try {
      const body = await readJson<{usageId?: unknown; receipt?: unknown} | null>(req);
      const context = await authenticatedUsage(req, body?.usageId, 'android');
      const billing = await settlePrivateAndroidUsage(context, body?.receipt);
      return json({billing}, {headers: {'Cache-Control': 'no-store'}});
    } catch (err) {
      if (err instanceof BillingError) return json(billingErrorBody(err), {status: err.status});
      if (err instanceof Error && err.message === 'INVALID_JSON') {
        return json({error: 'invalid_json'}, {status: 400});
      }
      return json({error: 'settlement_unavailable'}, {status: 503});
    }
  }
  if (req.method !== 'POST') return json({error: 'method_not_allowed'}, {status: 405});
  try {
    const settings = streamSettings(await readJson<unknown>(req));
    if (settings.privacyMode) {
      return json({error: 'invalid_settings', message: 'Privacy Mode uses batch recording.'}, {status: 400});
    }
    const billing = await authenticatedUsage(req, settings.usageId, settings.platform);
    const frozenHash = await frozenSettingsHash(settings);
    if (settings.platform === 'android') {
      const claim = await claimAndroidUsage(billing, settings.generation, frozenHash, 'stream');
      if (claim.result) return json({usageId: settings.usageId, generation: settings.generation, result: claim.result});
    } else {
      try {
        await admitUsage(billing);
      } catch (err) {
        const existing = await readStreamResult(billing);
        if (existing) return json({usageId: settings.usageId, generation: settings.generation, result: existing});
        throw err;
      }
      const {data: claim, error: claimError} = await billing.service.rpc('claim_stream_session', {
        p_user_id: billing.userId, p_usage_id: settings.usageId, p_generation: settings.generation,
        p_settings_hash: frozenHash,
      });
      if (claimError) throw claimError;
      if (!claim?.claimed) {
        if (claim?.result) return json({usageId: settings.usageId, generation: settings.generation,
          result: await recoveredStreamResult(billing, claim.result)});
        return json({error: 'generation_conflict', message: 'This recording is already active.'}, {status: 409});
      }
    }
    const ticket = await createStreamTicket(billing.userId, settings);
    const url = Deno.env.get('SUPABASE_URL');
    if (!url) throw new Error('supabase_url_missing');
    const wsUrl = `${url.replace(/^http/, 'ws')}/functions/v1/stream-transcribe?ticket=${encodeURIComponent(ticket)}`;
    return json({ticket, wsUrl, usageId: settings.usageId, generation: settings.generation, expiresInSeconds: 60});
  } catch (err) {
    if (err instanceof BillingError) return json(billingErrorBody(err), {status: err.status});
    if (/invalid_settings|target_language_required|INVALID_JSON/.test(String(err))) {
      return json({error: 'invalid_settings', message: 'Invalid stream settings.'}, {status: 400});
    }
    console.error(`[stream-session] ${err}`);
    return json({error: 'session_unavailable', message: 'Streaming is unavailable.'}, {status: 503});
  }
});
