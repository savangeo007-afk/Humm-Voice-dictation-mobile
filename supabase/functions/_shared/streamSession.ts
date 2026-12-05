import {type DictionaryEntry, type PersonalContext} from './personalization.ts';

export type StreamSettings = {
  platform?: 'android';
  privacyMode?: true;
  usageId: string;
  generation: number;
  action: 'transcribe' | 'translate';
  sampleRate: 16000;
  languageHint: string;
  targetLanguage: string;
  dictionary: DictionaryEntry[];
  contexts: PersonalContext[];
  tone: string;
  toneInstruction: string;
  appName: string;
  windowTitle: string;
  fieldText: string;
};

type TicketBody = {userId: string; usageId: string; generation: number; settingsHash: string; expiresAt: number; platform?: 'android'};

type PrivateSettlement = {
  kind: 'android-private-settlement';
  userId: string;
  usageId: string;
  generation: number;
  mode: 'sandbox' | 'live';
  frozenHash: string;
  resultDigest: string;
  wordCount: number;
  expiresAt: number;
};

function limited(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

export function streamSettings(value: unknown): StreamSettings {
  if (!value || typeof value !== 'object') throw new Error('invalid_settings');
  const input = value as Record<string, unknown>;
  if (input.platform !== undefined && input.platform !== 'android') throw new Error('invalid_settings');
  if (input.platform === 'android' && input.privacyMode !== undefined && typeof input.privacyMode !== 'boolean') {
    throw new Error('invalid_settings');
  }
  const action = input.action === 'translate' ? 'translate' : input.action === 'transcribe' ? 'transcribe' : null;
  if (!action || input.sampleRate !== 16000 || !Number.isSafeInteger(input.generation) ||
      Number(input.generation) < 1 || Number(input.generation) > 1000 ||
      typeof input.usageId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.usageId)) {
    throw new Error('invalid_settings');
  }
  const targetLanguage = limited(input.targetLanguage, 16);
  if (action === 'translate' && !targetLanguage) throw new Error('target_language_required');
  const dictionary = Array.isArray(input.dictionary) ? input.dictionary.slice(0, 200).map(item => ({
    wrong: limited(item?.wrong, 200), correct: limited(item?.correct, 500),
  })) : [];
  const contexts = Array.isArray(input.contexts) ? input.contexts.slice(0, 100).map(item => ({
    trigger: limited(item?.trigger, 200), snippet: limited(item?.snippet, 1000),
  })) : [];
  return {
    ...(input.platform === 'android' ? {platform: 'android' as const} : {}),
    ...(input.platform === 'android' && input.privacyMode === true ? {privacyMode: true as const} : {}),
    usageId: input.usageId,
    generation: Number(input.generation),
    action,
    sampleRate: 16000,
    languageHint: limited(input.languageHint, 16) || 'auto',
    targetLanguage,
    dictionary,
    contexts,
    tone: limited(input.tone, 32),
    toneInstruction: limited(input.toneInstruction, 400),
    appName: limited(input.appName, 200),
    windowTitle: limited(input.windowTitle, 300),
    fieldText: limited(input.fieldText, 6000),
  };
}

function encode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decode(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function signingSecret(): string {
  const value = Deno.env.get('STREAM_TICKET_SECRET') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!value) throw new Error('ticket_secret_missing');
  return value;
}

async function signingKey(): Promise<CryptoKey> {
  return await crypto.subtle.importKey('raw', new TextEncoder().encode(signingSecret()),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
}

export async function digest(value: string): Promise<string> {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

export function settingsHash(settings: StreamSettings): Promise<string> {
  return digest(JSON.stringify(settings));
}

/** Generation changes during replay; the user's frozen choices must not. */
export function frozenSettingsHash(settings: StreamSettings): Promise<string> {
  return settingsHash({...settings, generation: 1});
}

export async function createStreamTicket(userId: string, settings: StreamSettings): Promise<string> {
  const body: TicketBody = {
    userId, usageId: settings.usageId, generation: settings.generation,
    settingsHash: await settingsHash(settings), expiresAt: Date.now() + 60_000,
    ...(settings.platform === 'android' ? {platform: settings.platform} : {}),
  };
  return sign(body);
}

async function sign(body: TicketBody | PrivateSettlement): Promise<string> {
  const content = encode(new TextEncoder().encode(JSON.stringify(body)));
  const signature = encode(new Uint8Array(await crypto.subtle.sign('HMAC', await signingKey(), new TextEncoder().encode(content))));
  return `${content}.${signature}`;
}

async function verifiedBody(token: string): Promise<Record<string, unknown> | null> {
  const parts = token.split('.');
  if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  try {
    const valid = await crypto.subtle.verify('HMAC', await signingKey(), Uint8Array.from(decode(parts[1])), new TextEncoder().encode(parts[0]));
    if (!valid) return null;
    const body = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export async function verifyStreamTicket(ticket: string): Promise<TicketBody | null> {
  const body = await verifiedBody(ticket);
  if (!body || body.kind !== undefined || !body.userId || !body.usageId || !Number.isSafeInteger(body.generation) ||
      !body.settingsHash || typeof body.expiresAt !== 'number' || !Number.isFinite(body.expiresAt) ||
      body.expiresAt < Date.now()) return null;
  return body as TicketBody;
}

export function createPrivateSettlementReceipt(
  fields: Omit<PrivateSettlement, 'kind' | 'expiresAt'>,
): Promise<string> {
  return sign({...fields, kind: 'android-private-settlement', expiresAt: Date.now() + 24 * 60 * 60 * 1000});
}

export async function verifyPrivateSettlementReceipt(
  receipt: string,
  expected: Pick<PrivateSettlement, 'userId' | 'usageId' | 'mode'>,
): Promise<PrivateSettlement | null> {
  if (receipt.length > 2048) return null;
  const body = await verifiedBody(receipt);
  if (!body || body.kind !== 'android-private-settlement' || body.userId !== expected.userId ||
      body.usageId !== expected.usageId || body.mode !== expected.mode ||
      !Number.isSafeInteger(body.generation) || Number(body.generation) < 1 ||
      !Number.isSafeInteger(body.wordCount) || Number(body.wordCount) < 0 || Number(body.wordCount) > 1_000_000 ||
      typeof body.frozenHash !== 'string' || typeof body.resultDigest !== 'string' ||
      typeof body.expiresAt !== 'number' || !Number.isFinite(body.expiresAt) || body.expiresAt < Date.now()) return null;
  return body as PrivateSettlement;
}
