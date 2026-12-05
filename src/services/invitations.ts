import {getSession} from './auth';
import {newAccountId} from './database';
import {HUMM_WEBSITE, websiteRequestHeaders} from './website';

export const INVITE_SHARE_URL = `${HUMM_WEBSITE}/invite`;

export type Invitation = {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'converted' | 'expired' | 'cancelled';
};

export type InviteOffer = {
  id: string;
  kind: 'invitee' | 'inviter';
  status: 'available' | 'reserved' | 'queued';
  createdAt: string;
  baseRateMinor: number;
  offerRateMinor: number;
};

type OffersResponse = {
  enabled: boolean;
  offers: InviteOffer[];
};

const errorMessages: Record<string, string> = {
  UNAUTHENTICATED: 'Sign in with a confirmed email to use invitations.',
  INVALID_EMAIL: 'Enter a valid email address.',
  ACKNOWLEDGEMENT_REQUIRED: 'Confirm that your friend wants this invitation.',
  SELF_INVITE: 'Enter a friend’s email address.',
  DUPLICATE_PENDING: 'You already have a pending invitation for this email.',
  CAP_REACHED: 'You have reached the limit for pending invitations.',
  RATE_LIMITED: 'Too many attempts. Wait a moment and try again.',
  IDEMPOTENCY_CONFLICT:
    'This invitation changed. Close the form and try again.',
  INVITES_DISABLED: 'Invitations are currently unavailable.',
};

function inviteError(code: unknown): Error {
  const message =
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(errorMessages, code)
      ? errorMessages[code]
      : 'Could not access invitations. Try again.';
  return new Error(message);
}

async function inviteRequest<T>(
  path: '/api/invitations' | '/api/offers' | '/api/offers?availability=1',
  options?: {idempotencyKey: string; email: string},
): Promise<T> {
  const session = await getSession().catch(() => null);
  if (!session?.access_token || !session.user.email_confirmed_at) {
    throw inviteError('UNAUTHENTICATED');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${session.access_token}`,
    ...websiteRequestHeaders,
  };
  if (options) {
    headers['Content-Type'] = 'application/json';
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const response = await fetch(`${HUMM_WEBSITE}${path}`, {
    method: options ? 'POST' : 'GET',
    headers,
    body: options
      ? JSON.stringify({email: options.email, acknowledged: true})
      : undefined,
  }).catch(() => {
    throw new Error('Check your connection and try again.');
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw inviteError(response.status === 401 ? 'UNAUTHENTICATED' : data?.code);
  }
  return data as T;
}

export async function isInvitesEnabled(): Promise<boolean> {
  const data = await inviteRequest<OffersResponse>(
    '/api/offers?availability=1',
  );
  return data.enabled === true;
}

export function getInviteOffers(): Promise<OffersResponse> {
  return inviteRequest<OffersResponse>('/api/offers');
}

export async function listInvitations(): Promise<Invitation[]> {
  const {invitations} = await inviteRequest<{invitations: Invitation[]}>(
    '/api/invitations',
  );
  return invitations;
}

export function newInvitationAttempt(email: string) {
  return {email, idempotencyKey: newAccountId()};
}

export async function createInvitation(
  attempt: ReturnType<typeof newInvitationAttempt>,
): Promise<Invitation> {
  const {invitation} = await inviteRequest<{invitation: Invitation}>(
    '/api/invitations',
    attempt,
  );
  return invitation;
}
