import {billingErrorBody, BillingError, readDictationPlan} from '../_shared/billing.ts';
import {json, options} from '../_shared/http.ts';

const headers = {'Cache-Control': 'no-store'};

Deno.serve(async req => {
  const preflight = options(req);
  if (preflight) return preflight;
  if (req.method !== 'GET') {
    return json({error: 'method_not_allowed'}, {status: 405, headers: {...headers, Allow: 'GET, OPTIONS'}});
  }
  try {
    return json(await readDictationPlan(req), {headers});
  } catch (error) {
    if (error instanceof BillingError) return json(billingErrorBody(error), {status: error.status, headers});
    return json({error: 'billing_unavailable', message: 'Billing is unavailable.'}, {status: 503, headers});
  }
});
