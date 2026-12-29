import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PLANS_BY_ID,
  computeUsageWarningLevel,
  getCurrentPeriodKey,
  getNextMonthlyResetIso,
  type BillingCycle,
  type PlanId,
  type SubscriptionStatus,
} from '../src/lib/pricing.ts';
import type {
  BillingStatusSnapshot,
  PaymentHistoryEntry,
  PendingCheckoutSummary,
} from '../src/types.ts';
import { getAirwallexConfig } from './airwallex.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface StoredUserBillingRecord {
  userId: string;
  email: string;
  planId: PlanId;
  status: SubscriptionStatus;
  billingCycle: BillingCycle | null;
  isLifetime: boolean;
  cancelAtPeriodEnd: boolean;
  scheduledDowngradePlan: 'free' | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  usage: {
    periodKey: string;
    invoicesUsed: number;
    aiExtractionsUsed: number;
  };
  paymentHistory: PaymentHistoryEntry[];
  pendingCheckout: PendingCheckoutSummary | null;
  updatedAt: string;
}

interface BillingDatabaseFile {
  version: 1;
  users: Record<string, StoredUserBillingRecord>;
  processedPayments: Record<string, { userId: string; processedAt: string }>;
  processedWebhookEvents: Record<string, string>;
}

const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', 'data', 'billing-store.json');

function resolveStorePath(): string {
  const configured = (process.env.BILLING_DATA_PATH || '').trim();
  if (!configured) return DEFAULT_STORE_PATH;
  return path.resolve(configured);
}

let dbCache: BillingDatabaseFile | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function createEmptyDb(): BillingDatabaseFile {
  return {
    version: 1,
    users: {},
    processedPayments: {},
    processedWebhookEvents: {},
  };
}

function loadDb(): BillingDatabaseFile {
  if (dbCache) return dbCache;
  const storePath = resolveStorePath();
  try {
    if (fs.existsSync(storePath)) {
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<BillingDatabaseFile>;
      dbCache = {
        version: 1,
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        processedPayments:
          parsed.processedPayments && typeof parsed.processedPayments === 'object'
            ? parsed.processedPayments
            : {},
        processedWebhookEvents:
          parsed.processedWebhookEvents && typeof parsed.processedWebhookEvents === 'object'
            ? parsed.processedWebhookEvents
            : {},
      };
      return dbCache;
    }
  } catch (err) {
    console.error('Could not load billing store; starting fresh:', err instanceof Error ? err.message : err);
  }
  dbCache = createEmptyDb();
  return dbCache;
}

function persistDb(db: BillingDatabaseFile): Promise<void> {
  const storePath = resolveStorePath();
  const dir = path.dirname(storePath);
  const serialized = JSON.stringify(db, null, 2);

  writeQueue = writeQueue
    .then(async () => {
      await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
      const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, storePath);
    })
    .catch((err) => {
      console.error('Failed to persist billing store:', err instanceof Error ? err.message : err);
    });

  return writeQueue;
}

function createDefaultUserRecord(userId: string, email: string): StoredUserBillingRecord {
  const now = new Date();
  return {
    userId,
    email,
    planId: 'free',
    status: 'free',
    billingCycle: null,
    isLifetime: false,
    cancelAtPeriodEnd: false,
    scheduledDowngradePlan: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    usage: {
      periodKey: getCurrentPeriodKey(now),
      invoicesUsed: 0,
      aiExtractionsUsed: 0,
    },
    paymentHistory: [],
    pendingCheckout: null,
    updatedAt: now.toISOString(),
  };
}

/**
 * Reconciles monthly usage rollover and recurring subscription period expiration.
 * INVARIANT: Never resets lifetime entitlements (isLifetime / planId === 'infinite').
 */
function reconcileUserRecord(record: StoredUserBillingRecord, now = new Date()): boolean {
  let dirty = false;
  const currentPeriodKey = getCurrentPeriodKey(now);

  // 1. Automatic monthly allowance reset (NEVER touches lifetime entitlement!)
  if (!record.usage || record.usage.periodKey !== currentPeriodKey) {
    record.usage = {
      periodKey: currentPeriodKey,
      invoicesUsed: 0,
      aiExtractionsUsed: 0,
    };
    dirty = true;
  }

  // 2. Lifetime guarantee: enforce invariant so Infinite never expires or resets
  if (record.isLifetime || record.planId === 'infinite') {
    if (!record.isLifetime || record.planId !== 'infinite' || record.status !== 'active') {
      record.isLifetime = true;
      record.planId = 'infinite';
      record.billingCycle = 'lifetime';
      record.status = 'active';
      record.cancelAtPeriodEnd = false;
      record.scheduledDowngradePlan = null;
      record.currentPeriodEnd = null;
      dirty = true;
    }
    return dirty;
  }

  // 3. Expire recurring subscriptions whose paid period has ended
  if (
    record.planId !== 'free' &&
    record.currentPeriodEnd &&
    Date.parse(record.currentPeriodEnd) <= now.getTime()
  ) {
    record.planId = 'free';
    record.status = record.cancelAtPeriodEnd || record.scheduledDowngradePlan === 'free' ? 'free' : 'expired';
    record.billingCycle = null;
    record.cancelAtPeriodEnd = false;
    record.scheduledDowngradePlan = null;
    dirty = true;
  }

  // 4. Prune stale pending checkouts older than 4 hours
  if (record.pendingCheckout) {
    const createdMs = Date.parse(record.pendingCheckout.createdAt);
    if (!Number.isFinite(createdMs) || now.getTime() - createdMs > 4 * 60 * 60 * 1000) {
      record.pendingCheckout = null;
      dirty = true;
    }
  }

  return dirty;
}

function getOrCreateUserRecord(userId: string, email = ''): {
  db: BillingDatabaseFile;
  record: StoredUserBillingRecord;
  dirty: boolean;
} {
  const db = loadDb();
  let dirty = false;
  let record = db.users[userId];
  if (!record) {
    record = createDefaultUserRecord(userId, email);
    db.users[userId] = record;
    dirty = true;
  } else if (email && record.email !== email) {
    record.email = email;
    dirty = true;
  }
  if (reconcileUserRecord(record)) {
    dirty = true;
  }
  return { db, record, dirty };
}

export function buildBillingSnapshot(record: StoredUserBillingRecord): BillingStatusSnapshot {
  const effectivePlanId: PlanId = record.isLifetime
    ? 'infinite'
    : record.status === 'active' || record.status === 'canceling'
      ? record.planId
      : 'free';

  const plan = PLANS_BY_ID[effectivePlanId] || PLANS_BY_ID.free;
  const invoicesUsed = Math.max(0, Math.floor(record.usage?.invoicesUsed || 0));
  const aiExtractionsUsed = Math.max(0, Math.floor(record.usage?.aiExtractionsUsed || 0));
  const awx = getAirwallexConfig();

  return {
    planId: plan.id,
    planName: plan.name,
    status: record.isLifetime ? 'active' : record.status,
    billingCycle: record.isLifetime ? 'lifetime' : record.billingCycle,
    isLifetime: record.isLifetime,
    cancelAtPeriodEnd: record.isLifetime ? false : Boolean(record.cancelAtPeriodEnd),
    scheduledDowngradePlan: record.isLifetime ? null : record.scheduledDowngradePlan,
    currentPeriodStart: record.currentPeriodStart,
    currentPeriodEnd: record.isLifetime ? null : record.currentPeriodEnd,
    usage: {
      periodKey: record.usage.periodKey,
      resetsAt: getNextMonthlyResetIso(),
      invoicesUsed,
      invoicesLimit: plan.monthlyInvoiceLimit,
      invoicesWarningLevel: computeUsageWarningLevel(invoicesUsed, plan.monthlyInvoiceLimit),
      aiExtractionsUsed,
      aiExtractionsLimit: plan.monthlyAiExtractionLimit,
      aiWarningLevel: computeUsageWarningLevel(aiExtractionsUsed, plan.monthlyAiExtractionLimit),
    },
    paymentHistory: [...(record.paymentHistory || [])].slice(0, 50),
    pendingCheckout: record.pendingCheckout || null,
    processor: {
      provider: 'airwallex',
      configured: awx.configured,
      environment: awx.environment,
      currency: 'CAD',
    },
  };
}

export async function getUserBillingStatus(
  userId: string,
  email = ''
): Promise<BillingStatusSnapshot> {
  const { db, record, dirty } = getOrCreateUserRecord(userId, email);
  if (dirty) {
    record.updatedAt = new Date().toISOString();
    await persistDb(db);
  }
  return buildBillingSnapshot(record);
}

export async function savePendingCheckout(
  userId: string,
  email: string,
  pending: PendingCheckoutSummary
): Promise<BillingStatusSnapshot> {
  const { db, record } = getOrCreateUserRecord(userId, email);
  record.pendingCheckout = pending;
  record.updatedAt = new Date().toISOString();
  await persistDb(db);
  return buildBillingSnapshot(record);
}

export function getPendingCheckoutForUser(userId: string): PendingCheckoutSummary | null {
  const { record } = getOrCreateUserRecord(userId);
  return record.pendingCheckout;
}

/**
 * Idempotently records a confirmed Airwallex payment and activates the purchased plan.
 * Prevents duplicate webhook / verify-checkout processing using both paymentReference and eventId.
 */
export async function confirmVerifiedPayment(params: {
  userId: string;
  email?: string;
  planId: Exclude<PlanId, 'free'>;
  billingCycle: BillingCycle;
  amountCad: number;
  providerReference: string;
  webhookEventId?: string;
}): Promise<{ alreadyProcessed: boolean; snapshot: BillingStatusSnapshot }> {
  const { db, record } = getOrCreateUserRecord(params.userId, params.email || '');
  const refKey = params.providerReference.trim();

  if (params.webhookEventId && db.processedWebhookEvents[params.webhookEventId]) {
    return { alreadyProcessed: true, snapshot: buildBillingSnapshot(record) };
  }
  if (db.processedPayments[refKey]) {
    if (params.webhookEventId) {
      db.processedWebhookEvents[params.webhookEventId] = new Date().toISOString();
      await persistDb(db);
    }
    return { alreadyProcessed: true, snapshot: buildBillingSnapshot(record) };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const plan = PLANS_BY_ID[params.planId];

  if (params.planId === 'infinite' || params.billingCycle === 'lifetime') {
    record.planId = 'infinite';
    record.status = 'active';
    record.billingCycle = 'lifetime';
    record.isLifetime = true;
    record.cancelAtPeriodEnd = false;
    record.scheduledDowngradePlan = null;
    record.currentPeriodStart = nowIso;
    record.currentPeriodEnd = null;
  } else if (!record.isLifetime) {
    // Only update recurring plan if user does not already hold Lifetime
    const durationDays = params.billingCycle === 'annual' ? 365 : 30;
    const baseTime =
      record.planId === params.planId &&
      record.currentPeriodEnd &&
      Date.parse(record.currentPeriodEnd) > now.getTime()
        ? Date.parse(record.currentPeriodEnd)
        : now.getTime();
    const nextEnd = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString();

    record.planId = params.planId;
    record.status = 'active';
    record.billingCycle = params.billingCycle;
    record.cancelAtPeriodEnd = false;
    record.scheduledDowngradePlan = null;
    record.currentPeriodStart = nowIso;
    record.currentPeriodEnd = nextEnd;
  }

  // Clear pending checkout if it matches this payment
  if (
    record.pendingCheckout &&
    (record.pendingCheckout.paymentLinkId === refKey ||
      record.pendingCheckout.checkoutId === refKey)
  ) {
    record.pendingCheckout = null;
  }

  const paymentEntry: PaymentHistoryEntry = {
    id: `pay_${crypto.randomBytes(6).toString('hex')}`,
    provider: 'airwallex',
    providerReference: refKey,
    planId: params.planId,
    planName: plan.name,
    billingCycle: params.billingCycle,
    amountCad: Number(params.amountCad.toFixed(2)),
    currency: 'CAD',
    status: 'paid',
    paidAt: nowIso,
  };

  record.paymentHistory = [paymentEntry, ...(record.paymentHistory || [])].slice(0, 50);
  record.updatedAt = nowIso;

  db.processedPayments[refKey] = { userId: params.userId, processedAt: nowIso };
  if (params.webhookEventId) {
    db.processedWebhookEvents[params.webhookEventId] = nowIso;
  }

  await persistDb(db);
  return { alreadyProcessed: false, snapshot: buildBillingSnapshot(record) };
}

export async function cancelRecurringSubscription(
  userId: string,
  email = ''
): Promise<{ ok: boolean; error?: string; snapshot: BillingStatusSnapshot }> {
  const { db, record } = getOrCreateUserRecord(userId, email);
  if (record.isLifetime) {
    return {
      ok: false,
      error: 'Loadsy Infinite is a one-time lifetime purchase with no recurring billing to cancel.',
      snapshot: buildBillingSnapshot(record),
    };
  }
  if (record.planId === 'free' || record.status === 'free' || record.status === 'expired') {
    return {
      ok: false,
      error: 'Your account is already on the Free Plan.',
      snapshot: buildBillingSnapshot(record),
    };
  }

  record.cancelAtPeriodEnd = true;
  record.scheduledDowngradePlan = 'free';
  record.status = 'canceling';
  record.updatedAt = new Date().toISOString();
  await persistDb(db);
  return { ok: true, snapshot: buildBillingSnapshot(record) };
}

export async function reactivateRecurringSubscription(
  userId: string,
  email = ''
): Promise<{ ok: boolean; error?: string; snapshot: BillingStatusSnapshot }> {
  const { db, record } = getOrCreateUserRecord(userId, email);
  if (record.isLifetime) {
    return { ok: true, snapshot: buildBillingSnapshot(record) };
  }
  if (record.status !== 'canceling' || !record.cancelAtPeriodEnd) {
    return {
      ok: false,
      error: 'There is no pending cancellation to undo.',
      snapshot: buildBillingSnapshot(record),
    };
  }

  record.cancelAtPeriodEnd = false;
  record.scheduledDowngradePlan = null;
  record.status = 'active';
  record.updatedAt = new Date().toISOString();
  await persistDb(db);
  return { ok: true, snapshot: buildBillingSnapshot(record) };
}

export async function checkAiExtractionAllowance(
  userId: string,
  email = ''
): Promise<{ allowed: boolean; snapshot: BillingStatusSnapshot }> {
  const { db, record, dirty } = getOrCreateUserRecord(userId, email);
  if (dirty) {
    record.updatedAt = new Date().toISOString();
    await persistDb(db);
  }
  const snapshot = buildBillingSnapshot(record);
  const allowed = snapshot.usage.aiExtractionsUsed < snapshot.usage.aiExtractionsLimit;
  return { allowed, snapshot };
}

export async function incrementAiExtractionUsage(
  userId: string,
  email = ''
): Promise<BillingStatusSnapshot> {
  const { db, record } = getOrCreateUserRecord(userId, email);
  record.usage.aiExtractionsUsed = Math.min(1_000_000, (record.usage.aiExtractionsUsed || 0) + 1);
  record.updatedAt = new Date().toISOString();
  await persistDb(db);
  return buildBillingSnapshot(record);
}

export async function checkAndConsumeInvoiceQuota(
  userId: string,
  email = ''
): Promise<{ allowed: boolean; snapshot: BillingStatusSnapshot }> {
  const { db, record } = getOrCreateUserRecord(userId, email);
  const preSnapshot = buildBillingSnapshot(record);
  const limit = preSnapshot.usage.invoicesLimit;

  if (limit !== null && preSnapshot.usage.invoicesUsed >= limit) {
    return { allowed: false, snapshot: preSnapshot };
  }

  record.usage.invoicesUsed = Math.min(1_000_000, (record.usage.invoicesUsed || 0) + 1);
  record.updatedAt = new Date().toISOString();
  await persistDb(db);
  return { allowed: true, snapshot: buildBillingSnapshot(record) };
}
