import {json, options, readJson} from '../_shared/http.ts';
import {androidBatch} from '../_shared/androidBatch.ts';
import {billingErrorBody, BillingError, preflightUsage, recordUsage} from '../_shared/billing.ts';
import {isIndicLanguage, normalizeLanguage} from '../_shared/languages.ts';
import {applyDictionaryAndContexts, countWords, keytermsFrom} from '../_shared/personalization.ts';
import {
  AllProvidersFailedError,
  type AudioPayload,
  polishText,
  PolishFailedError,
  routeTranscription,
  transcribeSonioxToEnglish,
  TranslationFailedError,
  translateAndPolishText,
} from '../_shared/providers.ts';

type Payload = AudioPayload & {
  usageId: string;
  targetLanguage: string;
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
  if (body?.platform === 'android') return androidBatch(req, 'translate', body);
  if (!body.audioBase64) {
    return json({error: 'audio_required', message: 'No audio received. Check your microphone.'}, {status: 400});
  }
  if (!body.targetLanguage) {
    return json({error: 'target_language_required', message: 'Pick a translation language first.'}, {status: 400});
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
    const keyterms = keytermsFrom(body.dictionary, body.contexts, screenText);
    const startedAt = performance.now();
    // The user-set "from" language wins when provided; detection covers 'auto'.
    const hinted = normalizeLanguage(body.languageHint);
    const targetLanguage = normalizeLanguage(body.targetLanguage);

    // Soniox's one-way speech-to-text translation goes straight from spoken audio
    // to English text in one upstream call, instead of transcribing to the source
    // language and translating that text afterward — one fewer hop for errors to
    // compound across. Only applies when the source is a known Indic language and
    // the target is English; any failure or empty result falls through to the
    // standard pipeline below.
    if (hinted !== 'auto' && isIndicLanguage(hinted) && targetLanguage === 'en') {
      try {
        const oneHop = await transcribeSonioxToEnglish({...body, keyterms});
        const sttMs = performance.now() - startedAt;
        if (oneHop.text.trim()) {
          const corrected = applyDictionaryAndContexts(oneHop.text, body.dictionary, body.contexts);
          const polishStart = performance.now();
          const finalText = await polishText({
            text: corrected,
            language: targetLanguage,
            tone: body.tone,
            toneInstruction: body.toneInstruction,
            appName: body.appName,
            windowTitle: body.windowTitle,
            fieldText: body.fieldText,
            dictionary: body.dictionary,
            contexts: body.contexts,
          });
          const polishMs = performance.now() - polishStart;
          console.log(
            `[translate] provider=soniox-speech-translate stt=${Math.round(sttMs)}ms ` +
              `polish=${Math.round(polishMs)}ms ` +
              `total=${Math.round(performance.now() - startedAt)}ms`,
          );
          const billingState = await recordUsage(billing, countWords(finalText));
          return json({
            rawText: oneHop.text,
            finalText,
            text: finalText,
            translatedText: corrected,
            sourceLanguage: hinted,
            targetLanguage,
            providerUsed: 'soniox',
            attempts: [],
            billing: billingState,
          });
        }
      } catch (err) {
        if (err instanceof PolishFailedError) throw err;
        // Fall through to the standard pipeline — but never silently. This was a
        // bare `catch {}`, so a failing one-hop looked identical to one that was
        // never attempted, and the two-hop path it silently demoted to was where
        // the gibberish came from. Logging it is the only way to tell them apart.
        console.error(`[translate] soniox speech-translate failed, falling back to two-hop: ${err}`);
      }
    }

    const firstPass = await routeTranscription({...body, keyterms});
    const sttMs = performance.now() - startedAt;
    if (firstPass.attempts.length) {
      console.warn(`[translate] provider attempts: ${firstPass.attempts.map(a => `${a.provider}=${a.error}`).join(' | ')}`);
    }
    const sourceLanguage = hinted !== 'auto' ? hinted : normalizeLanguage(firstPass.language);
    const preprocessed = applyDictionaryAndContexts(firstPass.text, body.dictionary, body.contexts);
    const finalizationStart = performance.now();
    const finalText = await translateAndPolishText({
      ...body, text: preprocessed, sourceLanguage, targetLanguage,
    });
    const finalizationMs = performance.now() - finalizationStart;
    console.log(
      `[translate] provider=${firstPass.providerUsed} stt=${Math.round(sttMs)}ms ` +
        `finalization=${Math.round(finalizationMs)}ms ` +
        `total=${Math.round(performance.now() - startedAt)}ms`,
    );

    const billingState = await recordUsage(billing, countWords(finalText));
    return json({
      rawText: firstPass.text,
      finalText,
      text: finalText,
      translatedText: finalText,
      sourceLanguage,
      targetLanguage,
      providerUsed: firstPass.providerUsed,
      attempts: firstPass.attempts,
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
    if (err instanceof TranslationFailedError) {
      console.error(`[translate] every translator failed: ${err.failures.join(' | ')}`);
      return json(
        {error: 'translation_failed', message: "Couldn't translate that. Please try again.", failures: err.failures},
        {status: 502},
      );
    }
    if (err instanceof PolishFailedError) {
      return json({error: 'polish_failed', message: 'Final cleanup failed. Please try again.'}, {status: 502});
    }
    return json(
      {error: 'translate_failed', message: 'Something went wrong. Please try again.', details: String(err)},
      {status: 500},
    );
  }
});
