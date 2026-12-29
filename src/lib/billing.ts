import { auth } from './firebase';
import type { BillingCycle, PlanId } from './pricing';
import type { BillingStatusSnapshot } from '../types';

export interface BillingApiError extends Error {
  code?: string;
  detail?: string;
  status?: number;
  billing?: BillingStatusSnapshot;
}

export async function getFirebaseBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  return user.getIdToken();
}

export async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getFirebaseBearerToken();
  return {
    Authorization: `Bearer ${token}`,
    ...(extra || {}),
  };
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const err = new Error(
      (typeof parsed.message === 'string' && parsed.message) ||
        `Request failed (HTTP ${res.status}).`
    ) as BillingApiError;
    err.status = res.status;
    if (typeof parsed.code === 'string') err.code = parsed.code;
    if (typeof parsed.detail === 'string') err.detail = parsed.detail;
    if (parsed.billing && typeof parsed.billing === 'object') {
      err.billing = parsed.billing as BillingStatusSnapshot;
    }
    throw err;
  }

  return parsed as T;
}

export function isTrustedAirwallexUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'airwallex.com' || host.endsWith('.airwallex.com');
  } catch {
    return false;
  }
}

export async function fetchBillingStatus(): Promise<BillingStatusSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/billing/status', {
    method: 'GET',
    headers,
    cache: 'no-store',
    credentials: 'include',
  });
  return parseJsonResponse<BillingStatusSnapshot>(res);
}

export interface CreateCheckoutResponse {
  checkoutId: string;
  paymentLinkId: string;
  checkoutUrl: string;
  amountCad: number;
  currency: 'CAD';
  billing: BillingStatusSnapshot;
}

export async function createAirwallexCheckout(
  planId: Exclude<PlanId, 'free'>,
  billingCycle: BillingCycle
): Promise<CreateCheckoutResponse> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/billing/create-checkout', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId, billingCycle }),
    credentials: 'include',
  });
  const data = await parseJsonResponse<CreateCheckoutResponse>(res);
  if (!isTrustedAirwallexUrl(data.checkoutUrl)) {
    throw new Error('Checkout link could not be verified as a trusted Airwallex URL.');
  }
  return data;
}

export interface VerifyCheckoutResponse {
  confirmed: boolean;
  alreadyProcessed?: boolean;
  paymentStatus?: string;
  message: string;
  billing: BillingStatusSnapshot;
}

export async function verifyAirwallexCheckout(
  paymentLinkId?: string
): Promise<VerifyCheckoutResponse> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/billing/verify-checkout', {
    method: 'POST',
    headers,
    body: JSON.stringify(paymentLinkId ? { paymentLinkId } : {}),
    credentials: 'include',
  });
  return parseJsonResponse<VerifyCheckoutResponse>(res);
}

export async function cancelBillingSubscription(): Promise<{
  message: string;
  billing: BillingStatusSnapshot;
}> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/billing/cancel', {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  return parseJsonResponse(res);
}

export async function reactivateBillingSubscription(): Promise<{
  message: string;
  billing: BillingStatusSnapshot;
}> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/billing/reactivate', {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  return parseJsonResponse(res);
}

export async function consumeInvoiceQuota(): Promise<{
  allowed: boolean;
  billing: BillingStatusSnapshot;
}> {
  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/billing/consume-invoice', {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  return parseJsonResponse(res);
}
