import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  BLUEPRINT_LIMITS,
  INVOICE_NUMBER_PATTERN,
  INVOICE_PREFIX_PATTERN,
  LOGO_URL_PATTERN,
  createEmptyCompanyProfile,
  type AccentTheme,
  type BrokerMemory,
  type CompanyProfile,
  type CurrencyCode,
  type ExtractedRateCon,
  type InvoiceRecord,
  type InvoiceStatus,
  type InvoiceTemplate,
  type LineItem,
} from '../types';
import {
  deriveLearnedHints,
  normalizeBrokerName,
  toBrokerDocId,
} from './brokerMemory';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signUpWithEmail(name: string, email: string, password: string) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name.trim()) {
    await updateProfile(cred.user, { displayName: name.trim() });
  }
  await sendEmailVerification(cred.user).catch(() => {});
  return cred;
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) throw new Error('No signed-in user.');
  await sendEmailVerification(auth.currentUser);
}

export async function sendResetPasswordEmail(email: string) {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function refreshCurrentUser() {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

function clampStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampNum(value: unknown, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round((n + Number.EPSILON) * 100) / 100));
}

function sanitizeLineItems(items: LineItem[] | undefined): LineItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      description: clampStr(item?.description, BLUEPRINT_LIMITS.lineItemDesc),
      amount: clampNum(item?.amount, 0, 10000000),
    }))
    .filter((item) => item.description.length > 0 || item.amount > 0)
    .slice(0, BLUEPRINT_LIMITS.maxLineItems);
}

function sanitizeCurrency(val: unknown): CurrencyCode {
  return val === 'USD' ? 'USD' : 'CAD';
}

function sanitizeAccent(val: unknown): AccentTheme {
  if (val === 'navy' || val === 'forest' || val === 'slate' || val === 'burgundy') {
    return val;
  }
  return 'burgundy';
}

function sanitizeTemplate(val: unknown): InvoiceTemplate {
  if (val === 'modern' || val === 'ledger' || val === 'executive' || val === 'classic') {
    return val;
  }
  return 'classic';
}

function sanitizeStatus(val: unknown): InvoiceStatus {
  return val === 'draft' ? 'draft' : 'ready';
}

function sanitizeLogo(val: unknown): string {
  if (typeof val !== 'string' || val.trim() === '') return '';
  const trimmed = val.trim();
  if (trimmed.length > BLUEPRINT_LIMITS.logoDataUrl) return '';
  if (!LOGO_URL_PATTERN.test(trimmed)) return '';
  return trimmed;
}

function sanitizeCompanyPayload(profile: CompanyProfile, userId: string, includeCount?: number) {
  const rawPrefix = clampStr(profile.invoicePrefix, BLUEPRINT_LIMITS.invoicePrefix);
  const safePrefix = INVOICE_PREFIX_PATTERN.test(rawPrefix) ? rawPrefix : 'INV-';
  const countVal =
    includeCount !== undefined
      ? Math.max(0, Math.min(1000000, Math.floor(includeCount)))
      : Math.max(0, Math.min(1000000, Math.floor(Number(profile.invoicesCreatedCount) || 0)));

  return {
    ownerId: userId,
    companyName: clampStr(profile.companyName, BLUEPRINT_LIMITS.companyName),
    logoDataUrl: sanitizeLogo(profile.logoDataUrl),
    address: clampStr(profile.address, BLUEPRINT_LIMITS.address),
    phone: clampStr(profile.phone, BLUEPRINT_LIMITS.phone),
    email: clampStr(profile.email, BLUEPRINT_LIMITS.email),
    gstHstNumber: clampStr(profile.gstHstNumber, BLUEPRINT_LIMITS.gstHstNumber),
    businessRegNumber: clampStr(profile.businessRegNumber, BLUEPRINT_LIMITS.businessRegNumber),
    mcNumber: clampStr(profile.mcNumber, BLUEPRINT_LIMITS.authorityNumber),
    dotNumber: clampStr(profile.dotNumber, BLUEPRINT_LIMITS.authorityNumber),
    nscNumber: clampStr(profile.nscNumber, BLUEPRINT_LIMITS.authorityNumber),
    defaultTemplate: sanitizeTemplate(profile.defaultTemplate),
    defaultPaymentTerms: clampStr(
      profile.defaultPaymentTerms || 'Net 30 Days',
      BLUEPRINT_LIMITS.defaultPaymentTerms
    ),
    defaultCurrency: sanitizeCurrency(profile.defaultCurrency),
    defaultTaxEnabled: Boolean(profile.defaultTaxEnabled),
    defaultTaxLabel: clampStr(profile.defaultTaxLabel || 'GST', BLUEPRINT_LIMITS.taxLabel),
    defaultTaxRate: clampNum(profile.defaultTaxRate, 0, 25),
    invoicePrefix: safePrefix,
    nextInvoiceSequence: Math.max(
      1,
      Math.min(9999999, Math.floor(Number(profile.nextInvoiceSequence) || 1001))
    ),
    invoicesCreatedCount: countVal,
    accentTheme: sanitizeAccent(profile.accentTheme),
  };
}

function sanitizeInvoicePayload(invoice: InvoiceRecord, userId: string) {
  const rawInvNum = clampStr(invoice.invoiceNumber, BLUEPRINT_LIMITS.invoiceNumber);
  if (!rawInvNum || !INVOICE_NUMBER_PATTERN.test(rawInvNum)) {
    throw new Error('Invoice number must use letters, numbers, hyphens, underscores, or slashes.');
  }

  const rawInvDate = clampStr(invoice.invoiceDate, BLUEPRINT_LIMITS.date) || new Date().toISOString().slice(0, 10);

  return {
    ownerId: userId,
    invoiceNumber: rawInvNum,
    invoiceDate: rawInvDate,
    dueDate: clampStr(invoice.dueDate, BLUEPRINT_LIMITS.date),
    paymentTerms: clampStr(invoice.paymentTerms, BLUEPRINT_LIMITS.defaultPaymentTerms),
    currency: sanitizeCurrency(invoice.currency),
    status: sanitizeStatus(invoice.status),
    template: sanitizeTemplate(invoice.template),
    broker: {
      companyName: clampStr(invoice.broker?.companyName, BLUEPRINT_LIMITS.brokerName),
      address: clampStr(invoice.broker?.address, BLUEPRINT_LIMITS.address),
      phone: clampStr(invoice.broker?.phone, BLUEPRINT_LIMITS.brokerPhone),
      email: clampStr(invoice.broker?.email, BLUEPRINT_LIMITS.email),
    },
    carrier: {
      companyName: clampStr(invoice.carrier?.companyName, BLUEPRINT_LIMITS.carrierName),
      address: clampStr(invoice.carrier?.address, BLUEPRINT_LIMITS.address),
      contactDetails: clampStr(invoice.carrier?.contactDetails, BLUEPRINT_LIMITS.carrierContact),
    },
    load: {
      loadNumber: clampStr(invoice.load?.loadNumber, BLUEPRINT_LIMITS.loadNumber),
      referenceNumber: clampStr(invoice.load?.referenceNumber, BLUEPRINT_LIMITS.referenceNumber),
      pickupLocation: clampStr(invoice.load?.pickupLocation, BLUEPRINT_LIMITS.location),
      deliveryLocation: clampStr(invoice.load?.deliveryLocation, BLUEPRINT_LIMITS.location),
      pickupDate: clampStr(invoice.load?.pickupDate, BLUEPRINT_LIMITS.loadDate),
      deliveryDate: clampStr(invoice.load?.deliveryDate, BLUEPRINT_LIMITS.loadDate),
      commodity: clampStr(invoice.load?.commodity, BLUEPRINT_LIMITS.commodity),
      weight: clampStr(invoice.load?.weight, BLUEPRINT_LIMITS.weight),
      trailerType: clampStr(invoice.load?.trailerType, BLUEPRINT_LIMITS.trailerType),
      dimensions: clampStr(invoice.load?.dimensions, BLUEPRINT_LIMITS.dimensions),
      specialInstructions: clampStr(invoice.load?.specialInstructions, BLUEPRINT_LIMITS.specialInstructions),
    },
    linehaulRate: clampNum(invoice.linehaulRate, 0, 10000000),
    fuelSurcharge: clampNum(invoice.fuelSurcharge, 0, 10000000),
    additionalCharges: sanitizeLineItems(invoice.additionalCharges),
    deductions: sanitizeLineItems(invoice.deductions),
    subtotal: clampNum(invoice.subtotal, 0, 50000000),
    taxEnabled: Boolean(invoice.taxEnabled),
    taxLabel: clampStr(invoice.taxLabel, BLUEPRINT_LIMITS.taxLabel),
    taxRate: clampNum(invoice.taxRate, 0, 25),
    taxAmount: clampNum(invoice.taxAmount, 0, 20000000),
    totalPayable: clampNum(invoice.totalPayable, 0, 70000000),
    notes: clampStr(invoice.notes, BLUEPRINT_LIMITS.notes),
    companySnapshot: {
      companyName: clampStr(invoice.companySnapshot?.companyName, BLUEPRINT_LIMITS.companyName),
      address: clampStr(invoice.companySnapshot?.address, BLUEPRINT_LIMITS.address),
      phone: clampStr(invoice.companySnapshot?.phone, BLUEPRINT_LIMITS.phone),
      email: clampStr(invoice.companySnapshot?.email, BLUEPRINT_LIMITS.email),
      gstHstNumber: clampStr(invoice.companySnapshot?.gstHstNumber, BLUEPRINT_LIMITS.gstHstNumber),
      businessRegNumber: clampStr(invoice.companySnapshot?.businessRegNumber, BLUEPRINT_LIMITS.businessRegNumber),
      mcNumber: clampStr(invoice.companySnapshot?.mcNumber, BLUEPRINT_LIMITS.authorityNumber),
      dotNumber: clampStr(invoice.companySnapshot?.dotNumber, BLUEPRINT_LIMITS.authorityNumber),
      nscNumber: clampStr(invoice.companySnapshot?.nscNumber, BLUEPRINT_LIMITS.authorityNumber),
    },
    sourceFileName: clampStr(invoice.sourceFileName, BLUEPRINT_LIMITS.sourceFileName),
    sourceSha256: clampStr(invoice.sourceSha256, BLUEPRINT_LIMITS.sourceSha256),
  };
}

export async function loadCompanyProfile(userId: string, fallbackEmail = ''): Promise<CompanyProfile> {
  const path = `users/${userId}/profile/company`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) {
      return createEmptyCompanyProfile(userId, fallbackEmail);
    }
    const data = snap.data() as CompanyProfile;
    return {
      ...createEmptyCompanyProfile(userId, fallbackEmail),
      ...data,
      ownerId: userId,
      defaultTemplate: sanitizeTemplate(data.defaultTemplate),
      invoicesCreatedCount: Number(data.invoicesCreatedCount) || 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function isFirestoreTimestamp(val: unknown): boolean {
  return (
    typeof val === 'object' &&
    val !== null &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number' &&
    'toDate' in val &&
    typeof (val as { toDate: unknown }).toDate === 'function'
  );
}

export async function saveCompanyProfile(userId: string, profile: CompanyProfile): Promise<CompanyProfile> {
  const path = `users/${userId}/profile/company`;
  const docRef = doc(db, path);

  try {
    const snap = await getDoc(docRef);
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const serverCount = existingData ? Number(existingData.invoicesCreatedCount) || 0 : 0;
    const payload = sanitizeCompanyPayload(profile, userId, serverCount);
    const createdAtVal =
      existingData && isFirestoreTimestamp(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();

    await setDoc(docRef, {
      ...payload,
      createdAt: createdAtVal,
      updatedAt: serverTimestamp(),
    });
    return { ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAccentTheme(userId: string, theme: AccentTheme, current: CompanyProfile): Promise<void> {
  const path = `users/${userId}/profile/company`;
  const docRef = doc(db, path);
  try {
    const snap = await getDoc(docRef);
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const serverCount = existingData ? Number(existingData.invoicesCreatedCount) || 0 : 0;
    const merged: CompanyProfile = {
      ...createEmptyCompanyProfile(userId, current.email || ''),
      ...(existingData as Partial<CompanyProfile> | null),
      ...current,
      accentTheme: sanitizeAccent(theme),
    };
    const payload = sanitizeCompanyPayload(merged, userId, serverCount);
    const createdAtVal =
      existingData && isFirestoreTimestamp(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();

    await setDoc(docRef, {
      ...payload,
      createdAt: createdAtVal,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadInvoices(userId: string): Promise<InvoiceRecord[]> {
  const path = `users/${userId}/invoices`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', userId),
      limit(200)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const raw = d.data() as InvoiceRecord;
      return {
        ...raw,
        id: d.id,
        status: sanitizeStatus(raw.status),
        template: sanitizeTemplate(raw.template),
      };
    });
    const toMillis = (val: unknown): number => {
      if (!val) return 0;
      if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
        return (val as { toMillis: () => number }).toMillis();
      }
      if (typeof val === 'object' && val !== null && 'seconds' in val) {
        return Number((val as { seconds: number }).seconds) * 1000;
      }
      return 0;
    };
    return items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createInvoiceAndBumpSequence(
  userId: string,
  invoice: InvoiceRecord,
  currentCompany: CompanyProfile,
  shouldIncrementSequence: boolean
): Promise<{ saved: InvoiceRecord; nextSequence: number; invoicesCreatedCount: number }> {
  const invoiceId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const invoicePath = `users/${userId}/invoices/${invoiceId}`;
  const companyPath = `users/${userId}/profile/company`;
  const companyRef = doc(db, companyPath);
  const sanitized = sanitizeInvoicePayload(invoice, userId);

  // 1. Read existing company profile to verify the free-tier counter
  let companySnap;
  try {
    companySnap = await getDoc(companyRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, companyPath);
  }

  const existingData = companySnap.exists()
    ? (companySnap.data() as Record<string, unknown>)
    : null;
  const existingCount = existingData ? Number(existingData.invoicesCreatedCount) || 0 : 0;
  const updatedCreatedCount = Math.min(1000000, existingCount + 1);
  const existingSeq = existingData
    ? Math.max(1, Math.floor(Number(existingData.nextInvoiceSequence) || 1001))
    : Math.max(1, Math.floor(Number(currentCompany.nextInvoiceSequence) || 1001));

  // Parse numeric suffix from the saved invoice number if it matches the company prefix or is purely numeric
  const prefix = (
    (existingData && typeof existingData.invoicePrefix === 'string'
      ? existingData.invoicePrefix
      : currentCompany.invoicePrefix) ?? 'INV-'
  ).trim();
  const savedNumRaw = sanitized.invoiceNumber.trim();
  let parsedUsedSeq: number | null = null;
  if (prefix && savedNumRaw.toLowerCase().startsWith(prefix.toLowerCase())) {
    const rest = savedNumRaw.slice(prefix.length).trim();
    if (/^\d{1,7}$/.test(rest)) {
      parsedUsedSeq = parseInt(rest, 10);
    }
  } else if (/^\d{1,7}$/.test(savedNumRaw)) {
    parsedUsedSeq = parseInt(savedNumRaw, 10);
  }

  // Always advance the sequence on each saved invoice; if the saved invoice used a sequence >= existingSeq
  // (within a reasonable window), jump directly to parsedUsedSeq + 1 so duplicates never repeat.
  let candidateNextSeq = existingSeq + 1;
  if (
    parsedUsedSeq !== null &&
    parsedUsedSeq >= existingSeq &&
    parsedUsedSeq <= existingSeq + 500
  ) {
    candidateNextSeq = parsedUsedSeq + 1;
  } else if (!shouldIncrementSequence && parsedUsedSeq !== null && parsedUsedSeq < existingSeq) {
    // Only keep existingSeq unchanged if the user explicitly back-dated to an older sequence number
    candidateNextSeq = existingSeq;
  }

  const nextSeq = Math.max(1, Math.min(9999999, candidateNextSeq));

  // 2. Create the invoice document first so a failed write never consumes a free-tier slot
  try {
    await setDoc(doc(db, invoicePath), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, invoicePath);
  }

  // 3. Increment invoice counter and sequence on the user's company profile
  try {
    const mergedCompany: CompanyProfile = {
      ...createEmptyCompanyProfile(userId, currentCompany.email || ''),
      ...(existingData as Partial<CompanyProfile> | null),
      ...currentCompany,
      nextInvoiceSequence: nextSeq,
    };
    const basePayload = sanitizeCompanyPayload(mergedCompany, userId, updatedCreatedCount);
    const createdAtVal =
      existingData && isFirestoreTimestamp(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();

    await setDoc(companyRef, {
      ...basePayload,
      createdAt: createdAtVal,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      companySnap.exists() ? OperationType.UPDATE : OperationType.CREATE,
      companyPath
    );
  }

  return {
    saved: {
      ...sanitized,
      id: invoiceId,
    },
    nextSequence: nextSeq,
    invoicesCreatedCount: updatedCreatedCount,
  };
}

export async function updateInvoiceStatus(
  userId: string,
  invoiceId: string,
  status: InvoiceStatus
): Promise<void> {
  const path = `users/${userId}/invoices/${invoiceId}`;
  try {
    await updateDoc(doc(db, path), {
      status: sanitizeStatus(status),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInvoiceRecord(userId: string, invoiceId: string): Promise<void> {
  const path = `users/${userId}/invoices/${invoiceId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadBrokerMemories(userId: string): Promise<BrokerMemory[]> {
  const path = `users/${userId}/brokers`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => {
      const raw = d.data() as BrokerMemory;
      return {
        ...raw,
        id: d.id,
        ownerId: userId,
        aliases: Array.isArray(raw.aliases) ? raw.aliases.filter((a) => typeof a === 'string') : [],
        extractionHints: Array.isArray(raw.extractionHints)
          ? raw.extractionHints.filter((h) => typeof h === 'string')
          : [],
        preferredCurrency: sanitizeCurrency(raw.preferredCurrency),
        invoiceCount: Math.max(1, Math.floor(Number(raw.invoiceCount) || 1)),
      };
    });
    return list.sort((a, b) => (b.invoiceCount || 0) - (a.invoiceCount || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertBrokerMemory(
  userId: string,
  savedInvoice: InvoiceRecord,
  rawExtraction: ExtractedRateCon | null,
  existingMemories: BrokerMemory[]
): Promise<BrokerMemory | null> {
  const canonicalName = clampStr(savedInvoice.broker?.companyName, 160);
  const normalized = normalizeBrokerName(canonicalName);
  if (!canonicalName || !normalized) return null;

  // Reuse existing broker doc ID if matched by normalized name or alias
  const rawName = clampStr(rawExtraction?.broker?.companyName, 160);
  const rawNorm = normalizeBrokerName(rawName);
  const existingLocal = existingMemories.find(
    (m) =>
      m.normalizedName === normalized ||
      (rawNorm && (m.normalizedName === rawNorm || m.aliases.some((a) => normalizeBrokerName(a) === rawNorm)))
  );

  const brokerId = existingLocal?.id || toBrokerDocId(canonicalName);
  const path = `users/${userId}/brokers/${brokerId}`;
  const docRef = doc(db, path);

  try {
    const snap = await getDoc(docRef);
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;

    const prevAliases = Array.isArray(existingData?.aliases)
      ? (existingData.aliases as unknown[]).filter((a): a is string => typeof a === 'string')
      : existingLocal?.aliases || [];
    const aliasSet = new Map<string, string>();
    for (const a of prevAliases) {
      const clean = clampStr(a, 160);
      const n = normalizeBrokerName(clean);
      if (clean && n && n !== normalized) aliasSet.set(n, clean);
    }
    if (rawName && rawNorm && rawNorm !== normalized) {
      aliasSet.set(rawNorm, rawName);
    }

    const prevHints = Array.isArray(existingData?.extractionHints)
      ? (existingData.extractionHints as unknown[]).filter((h): h is string => typeof h === 'string')
      : existingLocal?.extractionHints || [];
    const nextHints = deriveLearnedHints(prevHints, rawExtraction, savedInvoice)
      .map((h) => clampStr(h, 200))
      .filter(Boolean)
      .slice(0, 12);

    const prevCount = existingData ? Math.floor(Number(existingData.invoiceCount) || 0) : 0;
    const nextCount = Math.max(1, Math.min(100000, prevCount + 1));

    const payload = {
      ownerId: userId,
      normalizedName: clampStr(normalized, 150),
      companyName: canonicalName,
      aliases: Array.from(aliasSet.values()).slice(0, 10),
      address: clampStr(savedInvoice.broker?.address || (existingData?.address as string) || '', 400),
      phone: clampStr(savedInvoice.broker?.phone || (existingData?.phone as string) || '', 60),
      email: clampStr(savedInvoice.broker?.email || (existingData?.email as string) || '', 160),
      preferredCurrency: sanitizeCurrency(savedInvoice.currency),
      preferredPaymentTerms: clampStr(
        savedInvoice.paymentTerms || (existingData?.preferredPaymentTerms as string) || 'Net 30 Days',
        120
      ),
      preferredTaxEnabled: Boolean(savedInvoice.taxEnabled),
      preferredTaxLabel: clampStr(savedInvoice.taxLabel || 'GST', 40),
      preferredTaxRate: clampNum(savedInvoice.taxRate, 0, 25),
      extractionHints: nextHints,
      invoiceCount: nextCount,
    };

    const createdAtVal =
      existingData && isFirestoreTimestamp(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();

    await setDoc(docRef, {
      ...payload,
      createdAt: createdAtVal,
      updatedAt: serverTimestamp(),
    });

    return {
      ...payload,
      id: brokerId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBrokerMemory(userId: string, brokerId: string): Promise<void> {
  const path = `users/${userId}/brokers/${brokerId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
