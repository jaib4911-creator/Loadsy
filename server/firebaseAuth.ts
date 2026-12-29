import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

let cachedProjectId: string | null = null;
let cachedCerts: Record<string, string> | null = null;
let certsExpireAt = 0;

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const envId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (envId) {
    cachedProjectId = envId;
    return cachedProjectId;
  }
  const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId || typeof parsed.projectId !== 'string') {
    throw new Error('Firebase projectId is missing in firebase-applet-config.json.');
  }
  cachedProjectId = parsed.projectId.trim();
  return cachedProjectId;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < certsExpireAt) {
    return cachedCerts;
  }
  const response = await fetch(FIREBASE_CERTS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (HTTP ${response.status}).`);
  }
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await response.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpireAt = now + maxAgeSec * 1000;
  return certs;
}

/**
 * Cryptographically verifies a Firebase Auth ID token using Google's RS256 X.509 certificates.
 * Requires zero IAM roles and works identically across Starter Tier preview and production hosts.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase authentication token.');
  }
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase authentication token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    throw new Error('Invalid Firebase token encoding.');
  }

  if (header.alg !== 'RS256' || !header.kid || typeof header.kid !== 'string') {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }

  let certs = await getGooglePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getGooglePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(
    signatureB64.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  );
  const validSignature = verifier.verify(cert, signatureBuf);
  if (!validSignature) {
    throw new Error('Invalid Firebase token signature.');
  }

  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;

  if (payload.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || !UID_PATTERN.test(payload.sub)) {
    throw new Error('Invalid Firebase user identifier.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Firebase session expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + clockSkewSec) {
    throw new Error('Firebase token issued-at timestamp is invalid.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + clockSkewSec) {
    throw new Error('Firebase token auth_time is invalid.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Verified email address is required.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: true,
  };
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9._\-]+)$/i);
  return match ? match[1] : null;
}
