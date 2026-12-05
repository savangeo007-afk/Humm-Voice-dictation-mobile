import {androidBatch} from './androidBatch.ts';
import {BillingError, billingForStreamTicket, readDictationPlan, settlePrivateAndroidUsage} from './billing.ts';
import {routeTranscription, translateAndPolishText, TranslationFailedError} from './providers.ts';
import {
  createStreamTicket, digest, frozenSettingsHash, settingsHash, streamSettings,
  verifyPrivateSettlementReceipt, verifyStreamTicket,
} from './streamSession.ts';

Deno.test('dictation plan lookup reads only the authenticated account and preserves billing reasons', async () => {
  const env = {
    SUPABASE_URL: 'https://humm.test', SUPABASE_ANON_KEY: 'test-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test-admin', PAYPAL_MODE: 'sandbox',
  };
  const previous = Object.keys(env).map(name => [name, Deno.env.get(name)] as const);
  const originalFetch = globalThis.fetch;
  const userId = '6313fe3e-7d3d-426d-ae4b-87e5b498f076';
  let authStatus = 200;
  let state: unknown;
  let reads = 0;
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/auth/v1/user') {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer test-user-token') {
          throw new Error('Plan lookup did not verify the supplied session');
        }
        return authStatus === 200
          ? Response.json({id: userId})
          : Response.json({message: 'Invalid session'}, {status: authStatus});
      }
      if (url.pathname !== '/rest/v1/rpc/payg_plan_state') throw new Error(`Unexpected plan call to ${url.pathname}`);
      const body = JSON.parse(String(init?.body));
      if (body.p_user_id !== userId || body.p_mode !== 'sandbox') throw new Error('Incorrect account or billing mode');
      reads++;
      return Response.json(state);
    };
    const request = new Request('https://humm.test/functions/v1/dictation-plan?userId=another-user&mode=live', {
      headers: {Authorization: 'Bearer test-user-token'},
    });
    const cases = [
      ['plus_monthly', true, 'ok', null],
      ['plus_annual', true, 'ok', null],
      ['payg', true, 'ok', null],
      ['free', false, 'credit_required', 'upgrade_required'],
      ['payg', false, 'credit_required', 'credit_required'],
      ['free', false, 'adding_credit', 'adding_credit'],
      ['payg', false, 'subscription_payment_pending', 'subscription_payment_pending'],
    ] as const;
    for (const [plan, eligible, code, reason] of cases) {
      state = {plan, can_transcribe: eligible, code};
      const result = await readDictationPlan(request);
      if (result.plan !== plan || result.eligible !== eligible || result.reason !== reason) {
        throw new Error(`Unexpected status for ${plan}: ${code}`);
      }
    }
    state = {plan: 'free', can_transcribe: 'false', code: 'credit_required'};
    await assertPlanFailure(request, 503);
    authStatus = 401;
    await assertPlanFailure(request, 401);
    await assertPlanFailure(new Request(request.url), 401);
    if (reads !== cases.length + 1) throw new Error('The plan RPC ran for an unauthenticated request');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of previous) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});

async function assertPlanFailure(request: Request, status: number) {
  try {
    await readDictationPlan(request);
  } catch (error) {
    if (error instanceof BillingError && error.status === status) return;
    throw error;
  }
  throw new Error(`Expected plan lookup failure ${status}`);
}

Deno.test('Android tickets bind platform and settings across stream generations', async () => {
  const env = 'STREAM_TICKET_SECRET';
  const previous = Deno.env.get(env);
  Deno.env.set(env, 'local-dictation-protocol-test');
  try {
    const desktop = streamSettings({
      usageId: '1668583c-4636-4ddb-9ee2-43edaf709c78', generation: 1,
      action: 'translate', sampleRate: 16_000, targetLanguage: 'en',
    });
    const android = streamSettings({...desktop, platform: 'android'});
    const user = '6313fe3e-7d3d-426d-ae4b-87e5b498f076';
    const ticket = await verifyStreamTicket(await createStreamTicket(user, android));
    if (ticket?.platform !== 'android' || ticket?.usageId !== android.usageId) throw new Error('Wrong ticket platform');
    if (ticket.settingsHash !== await settingsHash(android)) throw new Error('Wrong ticket settings');
    if (ticket.settingsHash === await settingsHash(desktop)) throw new Error('Android settings matched desktop');
    if (await frozenSettingsHash(android) !== await frozenSettingsHash({...android, generation: 2})) {
      throw new Error('Batch takeover changed the frozen settings');
    }
    const legacy = await verifyStreamTicket(await createStreamTicket(user, desktop));
    if (!legacy || 'platform' in legacy) throw new Error('Legacy desktop ticket changed shape');
  } finally {
    if (previous === undefined) Deno.env.delete(env);
    else Deno.env.set(env, previous);
  }
});

Deno.test('Android async Soniox files and transcripts are removed before testing Deepgram fallback', async () => {
  const names = ['soniox_api', 'deepgram_api'];
  const previous = names.map(name => Deno.env.get(name));
  const originalFetch = globalThis.fetch;
  const removed: string[] = [];
  let deepgramOptOut: string | null = null;
  try {
    for (const name of names) Deno.env.set(name, 'local-provider-test');
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'DELETE') {
        removed.push(url.pathname);
        return new Response(null, {status: 204});
      }
      if (url.pathname === '/v1/files') return Response.json({id: 'file'});
      if (url.pathname === '/v1/transcriptions') return Response.json({id: 'job'});
      if (url.pathname === '/v1/transcriptions/job') return Response.json({status: 'completed'});
      if (url.pathname === '/v1/transcriptions/job/transcript') return Response.json({text: '', tokens: []});
      if (url.hostname === 'api.deepgram.com') {
        deepgramOptOut = url.searchParams.get('mip_opt_out');
        return Response.json({results: {channels: [{detected_language: 'en', alternatives: [{transcript: 'Hello.'}]}]}});
      }
      throw new Error('Unexpected provider request');
    };
    const result = await routeTranscription({platform: 'android', audioBase64: btoa('local test')});
    if (result.providerUsed !== 'deepgram' || result.text !== 'Hello.' || deepgramOptOut !== 'true') {
      throw new Error('Android Deepgram opt-out path was not used');
    }
    if (removed.join(',') !== '/v1/transcriptions/job,/v1/files/file') throw new Error('Soniox async data was not removed');
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((name, index) => previous[index] === undefined
      ? Deno.env.delete(name)
      : Deno.env.set(name, previous[index]!));
  }
});

Deno.test('Android translation prioritizes the target language and retries a repeated source', async () => {
  const env = 'google-editor-api-1';
  const previous = Deno.env.get(env);
  const originalFetch = globalThis.fetch;
  const original = 'The yellow umbrella is beside the window.';
  const translated = 'El paraguas amarillo está junto a la ventana.';
  const prompts: string[] = [];
  let repeatSource = false;
  try {
    Deno.env.set(env, 'local-translation-test');
    globalThis.fetch = async (_input, init) => {
      prompts.push(String(init?.body));
      const text = repeatSource || prompts.length === 1 ? original : translated;
      return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text}]}}]});
    };
    const input = {
      text: original, sourceLanguage: 'en', targetLanguage: 'es', platform: 'android' as const,
    };
    const output = await translateAndPolishText(input);
    if (output !== translated || prompts.length !== 2 ||
        !prompts[0].includes('Write the entire result in Spanish') ||
        !prompts[0].includes('Use natural wording in the target language') ||
        !prompts[1].includes('The previous attempt repeated the source')) {
      throw new Error('Android translation did not correct a repeated source');
    }
    repeatSource = true;
    try {
      await translateAndPolishText(input);
      throw new Error('Android translation accepted the unmodified source');
    } catch (error) {
      if (!(error instanceof TranslationFailedError)) throw error;
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) Deno.env.delete(env);
    else Deno.env.set(env, previous);
  }
});

Deno.test('private Android batch returns a receipt and settles only through the account-bound receipt', async () => {
  const env = {
    SUPABASE_URL: 'https://humm.test', SUPABASE_ANON_KEY: 'test-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test-admin', STREAM_TICKET_SECRET: 'test-signing-key',
    PAYPAL_MODE: 'sandbox', soniox_api: 'test-soniox', 'google-editor-api-1': 'test-gemini',
  };
  const previous = Object.keys(env).map(name => [name, Deno.env.get(name)] as const);
  const originalFetch = globalThis.fetch;
  const userId = '6313fe3e-7d3d-426d-ae4b-87e5b498f076';
  const usageId = '1668583c-4636-4ddb-9ee2-43edaf709c78';
  const calls: Array<{method: string; body: Record<string, unknown>}> = [];
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/auth/v1/user') return Response.json({id: userId});
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        const method = url.pathname.split('/').at(-1)!;
        calls.push({method, body: JSON.parse(String(init?.body ?? '{}'))});
        if (method === 'claim_android_dictation') return Response.json({claimed: true, generation: 4});
        if (method === 'settle_private_android_dictation') {
          return Response.json({claimed: true, billing: {charged_minor: 1}});
        }
        if (method === 'payg_plan_state') return Response.json({balance_minor: 9, plan: 'payg'});
      }
      if (url.pathname === '/rest/v1/payg_notifications') return Response.json([]);
      if (init?.method === 'DELETE') return new Response(null, {status: 204});
      if (url.pathname === '/v1/files') return Response.json({id: 'file'});
      if (url.pathname === '/v1/transcriptions') return Response.json({id: 'job'});
      if (url.pathname === '/v1/transcriptions/job') return Response.json({status: 'completed'});
      if (url.pathname === '/v1/transcriptions/job/transcript') {
        return Response.json({text: 'sample speech', tokens: [{text: 'sample speech', language: 'en'}]});
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: 'Sample speech.'}]}}]});
      }
      throw new Error(`Unexpected mock request to ${url.pathname}`);
    };
    const recording = new Uint8Array(46);
    const header = new DataView(recording.buffer);
    recording.set(new TextEncoder().encode('RIFF'), 0);
    recording.set(new TextEncoder().encode('WAVEfmt '), 8);
    recording.set(new TextEncoder().encode('data'), 36);
    header.setUint32(4, 38, true);
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, 16_000, true);
    header.setUint16(34, 16, true);
    header.setUint32(40, 2, true);
    const input = {
      platform: 'android', privacyMode: true, usageId, generation: 3,
      action: 'transcribe', sampleRate: 16_000, mimeType: 'audio/wav',
      audioBase64: btoa(String.fromCharCode(...recording)),
    };
    const request = new Request('https://humm.test/functions/v1/transcribe', {
      headers: {Authorization: 'Bearer test-user-token'},
    });
    const response = await androidBatch(request, 'transcribe', input);
    const result = await response.json();
    if (!response.ok || response.headers.get('Cache-Control') !== 'no-store' ||
        result.finalText !== 'Sample speech.' || 'billing' in result || typeof result.settlementReceipt !== 'string') {
      throw new Error(`Unexpected private batch result (${response.status})`);
    }
    if (calls.map(call => call.method).join(',') !== 'claim_android_dictation') {
      throw new Error('Private batch settled before delivery of the receipt');
    }
    const {settlementReceipt: receipt, ...finalResult} = result;
    const expected = {userId, usageId, mode: 'sandbox' as const};
    const valid = await verifyPrivateSettlementReceipt(receipt, expected);
    if (valid?.generation !== 4 || valid.wordCount !== 2 ||
        valid.resultDigest !== await digest(JSON.stringify(finalResult))) {
      throw new Error('Receipt did not bind the active generation, digest and server word count');
    }
    if (await frozenSettingsHash(streamSettings(input)) === await frozenSettingsHash(streamSettings({...input, privacyMode: false})) ||
        await verifyPrivateSettlementReceipt(receipt, {...expected, userId: usageId}) ||
        await verifyPrivateSettlementReceipt(receipt, {...expected, usageId: userId}) ||
        await verifyPrivateSettlementReceipt(receipt, {...expected, mode: 'live'}) ||
        await verifyStreamTicket(receipt)) {
      throw new Error('Receipt was not isolated to its private Android use');
    }
    const context = billingForStreamTicket(userId, usageId, 'android');
    for (let retry = 0; retry < 2; retry++) {
      const result = await settlePrivateAndroidUsage(context, receipt);
      if (result.chargedCents !== 1 || result.remainingCents !== 9) throw new Error('Missing billing response');
    }
    const settles = calls.filter(call => call.method === 'settle_private_android_dictation');
    if (settles.length !== 2 || JSON.stringify(settles[0].body) !== JSON.stringify(settles[1].body) ||
        settles[0].body.p_word_count !== 2 || settles[0].body.p_receipt_hash !== await digest(receipt) ||
        JSON.stringify(settles[0].body).includes('Sample speech')) {
      throw new Error('Private replay used different metadata or leaked the final text');
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of previous) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
