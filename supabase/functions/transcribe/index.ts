import {json, options, readJson} from '../_shared/http.ts';
import {androidBatch} from '../_shared/androidBatch.ts';
import {billingErrorBody, BillingError, preflightUsage, recordUsage} from '../_shared/billing.ts';
import {normalizeLanguage} from '../_shared/languages.ts';
import {applyDictionaryAndContexts, countWords, keytermsFrom} from '../_shared/personalization.ts';
import {AllProvidersFailedError, type AudioPayload, polishText, PolishFailedError, routeTranscription} from '../_shared/providers.ts';

type Payload = AudioPayload & {
  usageId: string;
  tone?: string;
  toneInstruction?: string;
};

Deno.serve(async req => {
  const preflight = options(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return json({error: 'method_not_allowed', message: 'Method not allowed'}, {status: 405});

  let body: Payload;
  try {
    body = await readJson<Payload>(req);
  } catch {
    return json({error: 'invalid_json', message: 'Request body must be JSON'}, {status: 400});
  }
  if (body?.platform === 'android') return androidBatch(req, 'transcribe', body);
  if (!body.audioBase64) {
    return json({error: 'audio_required', message: 'No audio received. Check your microphone.'}, {status: 400});
  }

  let billing;
  try {
    billing = await preflightUsage(req, body.usageId);
  } catch (err) {
    if (err instanceof BillingError) return json(billingErrorBody(err), {status: err.status});
    return json({error: 'billing_unavailable', message: 'Billing is unavailable.'}, {status: 503});
  }

  try {
    const screenText = [body.windowTitle, body.fieldText].filter(Boolean).join(' ');
    const startedAt = performance.now();
    const result = await routeTranscription({...body, keyterms: keytermsFrom(body.dictionary, body.contexts, screenText)});
    const sttMs = performance.now() - startedAt;
    // A provider that was skipped for a language mismatch or an empty transcript
    // is invisible in the happy-path log line, and it is exactly what you need to
    // see when the pasted text reads wrong.
    if (result.attempts.length) {
      console.warn(`[transcribe] provider attempts: ${result.attempts.map(a => `${a.provider}=${a.error}`).join(' | ')}`);
    }
    const corrected = applyDictionaryAndContexts(result.text, body.dictionary, body.contexts);
    const polishStart = performance.now();
    const finalText = await polishText({
      text: corrected,
      language: normalizeLanguage(result.language),
      tone: body.tone,
      toneInstruction: body.toneInstruction,
      appName: body.appName,
      windowTitle: body.windowTitle,
      fieldText: body.fieldText,
      dictionary: body.dictionary,
      contexts: body.contexts,
    });
    const polishMs = performance.now() - polishStart;
    // Latency breakdown (visible in `supabase functions logs transcribe`): STT
    // round-trip vs LLM polish vs total, to see where the <2s budget is spent.
    console.log(
      `[transcribe] provider=${result.providerUsed} stt=${Math.round(sttMs)}ms ` +
        `polish=${Math.round(polishMs)}ms total=${Math.round(performance.now() - startedAt)}ms`,
    );
    const billingState = await recordUsage(billing, countWords(finalText));
    return json({
      rawText: result.text,
      finalText,
      text: finalText,
      sourceLanguage: normalizeLanguage(result.language),
      providerUsed: result.providerUsed,
      attempts: result.attempts,
      billing: billingState,
    });
  } catch (err) {
    if (err instanceof BillingError) {
      return json(billingErrorBody(err), {status: err.status});
    }
    if (err instanceof AllProvidersFailedError) {
      return json(
        {error: 'all_providers_failed', message: 'Something went wrong. Please try again.', attempts: err.attempts},
        {status: 502},
      );
    }
    if (err instanceof PolishFailedError) {
      return json({error: 'polish_failed', message: 'Final cleanup failed. Please try again.'}, {status: 502});
    }
    return json(
      {error: 'transcribe_failed', message: 'Something went wrong. Please try again.', details: String(err)},
      {status: 500},
    );
  }
});
