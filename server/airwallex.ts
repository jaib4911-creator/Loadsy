import crypto from 'crypto';
import type { BillingCycle, PlanId } from '../src/lib/pricing.ts';

export type AirwallexEnvironment = 'sandbox' | 'production';

export interface AirwallexConfig {
  configured: boolean;
  webhookConfigured: boolean;
  environment: AirwallexEnvironment;
  baseUrl: string;
  clientId: string;
  apiKey: string;
  accountId: string;
  webhookSecret: string;
}

export interface AirwallexPaymentLinkResponse {
  id: string;
  url: string;
  status: string;
  amount: number;
  currency: string;
  active?: boolean;
  reusable?: boolean;
  metadata?: Record<string, string>;
  created_at?: string;
  updated_at?: string;
}

export class AirwallexApiError extends Error {
  readonly httpStatus: number;
  readonly airwallexCode?: string;
  readonly environment: AirwallexEnvironment;

  constructor(
    message: string,
    opts: { httpStatus: number; airwallexCode?: string; environment: AirwallexEnvironment }
  ) {
    super(message);
    this.name = 'AirwallexApiError';
    this.httpStatus = opts.httpStatus;
    this.airwallexCode = opts.airwallexCode;
    this.environment = opts.environment;
  }
}

function parseAirwallexErrorText(rawText: string): { code?: string; message?: string } {
  try {
    const parsed = JSON.parse(rawText) as { code?: unknown; message?: unknown; error?: unknown };
    return {
      code: typeof parsed.code === 'string' ? parsed.code.slice(0, 80) : undefined,
      message:
        typeof parsed.message === 'string'
          ? parsed.message.slice(0, 200)
          : typeof parsed.error === 'string'
            ? parsed.error.slice(0, 200)
            : undefined,
    };
  } catch {
    return {};
  }
}

let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiryMs = 0;
let cachedTokenKey = '';

export function getAirwallexConfig(): AirwallexConfig {
  const clientId = (process.env.AIRWALLEX_CLIENT_ID || '').trim();
  const apiKey = (process.env.AIRWALLEX_API_KEY || '').trim();
  const accountId = (process.env.AIRWALLEX_ACCOUNT_ID || '').trim();
  const webhookSecret = (process.env.AIRWALLEX_WEBHOOK_SECRET || '').trim();
  const rawEnv = (process.env.AIRWALLEX_ENV || 'sandbox').trim().toLowerCase();
  const environment: AirwallexEnvironment = rawEnv === 'production' || rawEnv === 'prod' ? 'production' : 'sandbox';
  const baseUrl =
    environment === 'production'
      ? 'https://api.airwallex.com'
      : 'https://api.sandbox.airwallex.com';

  return {
    configured: Boolean(clientId && apiKey),
    webhookConfigured: Boolean(webhookSecret),
    environment,
    baseUrl,
    clientId,
    apiKey,
    accountId,
    webhookSecret,
  };
}

export function isTrustedAirwallexCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'airwallex.com' || host.endsWith('.airwallex.com');
  } catch {
    return false;
  }
}

async function getAccessToken(): Promise<{ token: string; config: AirwallexConfig }> {
  const config = getAirwallexConfig();
  if (!config.configured) {
    throw new Error('AIRWALLEX_NOT_CONFIGURED');
  }

  const now = Date.now();
  const tokenKey = `${config.environment}:${config.clientId}:${config.accountId}`;
  if (cachedAccessToken && cachedTokenKey === tokenKey && now < cachedAccessTokenExpiryMs - 120_000) {
    return { token: cachedAccessToken, config };
  }

  const loginHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-client-id': config.clientId,
    'x-api-key': config.apiKey,
  };
  if (config.accountId) {
    loginHeaders['x-login-as'] = config.accountId;
  }

  const response = await fetch(`${config.baseUrl}/api/v1/authentication/login`, {
    method: 'POST',
    headers: loginHeaders,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const parsedErr = parseAirwallexErrorText(errText);
    throw new AirwallexApiError(
      parsedErr.message || `Airwallex authentication failed (HTTP ${response.status}).`,
      {
        httpStatus: response.status,
        airwallexCode: parsedErr.code,
        environment: config.environment,
      }
    );
  }

  const payload = (await response.json()) as { token?: string; expires_at?: string };
  if (!payload.token) {
    throw new AirwallexApiError('Airwallex authentication did not return a bearer token.', {
      httpStatus: 502,
      environment: config.environment,
    });
  }

  cachedAccessToken = payload.token;
  cachedTokenKey = tokenKey;
  const parsedExpiry = payload.expires_at ? Date.parse(payload.expires_at) : NaN;
  cachedAccessTokenExpiryMs = Number.isFinite(parsedExpiry) ? parsedExpiry : now + 25 * 60 * 1000;

  return { token: payload.token, config };
}

export async function createAirwallexPaymentLink(params: {
  checkoutId: string;
  userId: string;
  userEmail: string;
  planId: Exclude<PlanId, 'free'>;
  billingCycle: BillingCycle;
  title: string;
  description: string;
  amountCad: number;
}): Promise<AirwallexPaymentLinkResponse> {
  const { token, config } = await getAccessToken();

  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  const body = {
    amount: Number(params.amountCad.toFixed(2)),
    currency: 'CAD',
    title: params.title.slice(0, 120),
    description: params.description.slice(0, 240),
    reusable: false,
    expires_at: expiresAt,
    metadata: {
      checkout_id: params.checkoutId,
      user_id: params.userId,
      user_email: params.userEmail.slice(0, 120),
      plan_id: params.planId,
      billing_cycle: params.billingCycle,
      amount_cad: params.amountCad.toFixed(2),
      app: 'loadsy',
    },
  };

  const response = await fetch(`${config.baseUrl}/api/v1/pa/payment_links/create`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  if (!response.ok) {
    const parsedErr = parseAirwallexErrorText(text);
    throw new AirwallexApiError(
      parsedErr.message || `Airwallex checkout creation failed (HTTP ${response.status}).`,
      {
        httpStatus: response.status,
        airwallexCode: parsedErr.code,
        environment: config.environment,
      }
    );
  }

  const parsed = JSON.parse(text) as AirwallexPaymentLinkResponse;
  if (!parsed.id || !parsed.url || !isTrustedAirwallexCheckoutUrl(parsed.url)) {
    throw new AirwallexApiError('Airwallex returned an invalid or untrusted checkout URL.', {
      httpStatus: 502,
      environment: config.environment,
    });
  }
  return parsed;
}

export async function retrieveAirwallexPaymentLink(
  paymentLinkId: string
): Promise<AirwallexPaymentLinkResponse> {
  const cleanId = paymentLinkId.trim();
  if (!/^[a-zA-Z0-9_-]{4,120}$/.test(cleanId)) {
    throw new Error('Invalid Airwallex payment link identifier.');
  }
  const { token, config } = await getAccessToken();

  const response = await fetch(
    `${config.baseUrl}/api/v1/pa/payment_links/${encodeURIComponent(cleanId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    }
  );

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Airwallex payment link lookup failed (HTTP ${response.status}): ${text.slice(0, 240)}`);
  }
  return JSON.parse(text) as AirwallexPaymentLinkResponse;
}

/**
 * Verifies an Airwallex webhook HMAC-SHA256 signature using constant-time comparison
 * and replay window validation (x-timestamp is Unix milliseconds).
 *
 * Official Airwallex digest string: value_to_digest = x-timestamp + rawBody (no separator).
 */
export function verifyAirwallexWebhookSignature(params: {
  signatureHeader: string | undefined;
  timestampHeader: string | undefined;
  rawBody: string | undefined;
  maxAgeMs?: number;
}): { ok: boolean; reason?: string } {
  const config = getAirwallexConfig();
  if (!config.webhookConfigured) {
    return { ok: false, reason: 'Webhook secret is not configured.' };
  }

  const signature = (params.signatureHeader || '').trim();
  const timestamp = (params.timestampHeader || '').trim();
  const rawBody = params.rawBody;

  if (!signature || !timestamp || typeof rawBody !== 'string' || rawBody.length === 0) {
    return { ok: false, reason: 'Missing required signature, timestamp, or raw payload.' };
  }

  if (!/^\d{10,16}$/.test(timestamp)) {
    return { ok: false, reason: 'Malformed x-timestamp header.' };
  }

  // Airwallex sends Unix timestamps in milliseconds (13 digits); support 10-digit seconds defensively.
  const rawNum = Number(timestamp);
  const timestampMs = timestamp.length <= 10 ? rawNum * 1000 : rawNum;
  const maxAgeMs = params.maxAgeMs ?? 5 * 60 * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > maxAgeMs) {
    return { ok: false, reason: 'Webhook timestamp outside allowed replay window.' };
  }

  const valueToDigest = `${timestamp}${rawBody}`;
  const computedHex = crypto
    .createHmac('sha256', config.webhookSecret)
    .update(valueToDigest, 'utf8')
    .digest('hex');

  const sigBuf = Buffer.from(signature.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(computedHex.toLowerCase(), 'utf8');
  if (sigBuf.length !== expectedBuf.length) {
    return { ok: false, reason: 'Signature mismatch.' };
  }

  const match = crypto.timingSafeEqual(sigBuf, expectedBuf);
  return match ? { ok: true } : { ok: false, reason: 'Signature mismatch.' };
}
