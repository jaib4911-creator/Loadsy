import React from 'react';
import {
  FileUp,
  Loader2,
  AlertCircle,
  RotateCcw,
  Plus,
  Trash2,
  Eye,
  Download,
  CheckCircle2,
  ArrowLeft,
  AlertTriangle,
  Building2,
  ExternalLink,
  Camera,
  Share2,
} from 'lucide-react';
import {
  CANADIAN_TAX_PRESETS,
  INVOICE_TEMPLATES,
  PAYMENT_TERMS_OPTIONS,
  calculateInvoiceTotals,
  computeDueDate,
  formatMoney,
  type AccentTheme,
  type BillingStatusSnapshot,
  type BrokerMemory,
  type CompanyProfile,
  type CurrencyCode,
  type ExtractedRateCon,
  type ExtractionApiError,
  type InvoiceRecord,
  type InvoiceStatus,
  type InvoiceTemplate,
  type LineItem,
} from '../types';
import {
  canSharePdfFiles,
  computeFileSha256,
  downloadPdfBytes,
  fileToBase64,
  formatFileSize,
  sanitizeFilename,
  sharePdfBytes,
} from '../lib/fileUtils';
import {
  buildBrokerContextForAI,
  findMatchingBrokerMemory,
  normalizeBrokerName,
} from '../lib/brokerMemory';
import { buildDefaultInvoiceNumber } from '../lib/invoiceNumbering';
import { getAuthHeaders, type BillingApiError } from '../lib/billing';
import { generateInvoicePdfBytes } from '../lib/pdf';
import { InvoicePreviewModal } from './InvoicePreviewModal';
import { ExtractionScanner } from './ExtractionScanner';
import { UsageLimitBanner, UpgradePromptModal } from './UsageLimitBanner';

const MAX_SIZE_BYTES = 20 * 1024 * 1024;
const ACCEPTED_EXTS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
const ACCEPTED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

interface GenerateInvoiceViewProps {
  company: CompanyProfile;
  userId: string;
  existingInvoices: InvoiceRecord[];
  brokerMemories: BrokerMemory[];
  accentTheme: AccentTheme;
  billing: BillingStatusSnapshot | null;
  onBillingUpdated: (next: BillingStatusSnapshot) => void;
  onSaveInvoice: (
    invoice: InvoiceRecord,
    shouldIncrementSequence: boolean,
    rawExtraction?: ExtractedRateCon | null
  ) => Promise<InvoiceRecord>;
  onGoToCompany: () => void;
  onGoToHistory: () => void;
  onGoToMerge: () => void;
  onGoToBilling: () => void;
}

type Stage = 'upload' | 'extracting' | 'review' | 'saved';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type ApiHealthState = 'ok' | 'session_redirect' | 'unreachable';

async function checkApiHealth(): Promise<ApiHealthState> {
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'include',
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    if (res.ok && ct.includes('application/json')) {
      try {
        const data = JSON.parse(text) as { ok?: boolean };
        if (data?.ok) return 'ok';
      } catch {
        // fall through
      }
    }
    if (
      res.redirected ||
      res.url.includes('__cookie_check') ||
      /cookie check|accounts\.google|interstitial/i.test(text)
    ) {
      return 'session_redirect';
    }
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
}

let activeSilentRefresh: Promise<boolean> | null = null;

function refreshPreviewSessionSilently(): Promise<boolean> {
  if (activeSilentRefresh) return activeSilentRefresh;

  activeSilentRefresh = new Promise<boolean>((resolve) => {
    if (typeof document === 'undefined' || !document.body) {
      resolve(false);
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.className = 'sr-only';
    iframe.src = `/api/health?session_refresh=${Date.now()}`;

    let settled = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
      iframe.remove();
      activeSilentRefresh = null;
      resolve(ok);
    };

    const verify = async () => {
      const state = await checkApiHealth();
      if (state === 'ok') {
        finish(true);
      }
    };

    iframe.addEventListener('load', () => {
      void verify();
    });
    iframe.addEventListener('error', () => {
      void verify();
    });

    document.body.appendChild(iframe);
    pollTimer = window.setInterval(() => {
      void verify();
    }, 1000);
    timeoutTimer = window.setTimeout(() => {
      finish(false);
    }, 4500);
  });

  return activeSilentRefresh;
}

function isEmbeddedInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function GenerateInvoiceView({
  company,
  userId,
  existingInvoices,
  brokerMemories,
  accentTheme,
  billing,
  onBillingUpdated,
  onSaveInvoice,
  onGoToCompany,
  onGoToHistory,
  onGoToMerge,
  onGoToBilling,
}: GenerateInvoiceViewProps) {
  const [stage, setStage] = React.useState<Stage>('upload');
  const [dragActive, setDragActive] = React.useState(false);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [fileSha256, setFileSha256] = React.useState('');
  const [uploadError, setUploadError] = React.useState<ExtractionApiError | null>(null);
  const [upgradePrompt, setUpgradePrompt] = React.useState<{
    title: string;
    description: string;
    recommendedPlan?: string;
  } | null>(null);
  const [extractionMeta, setExtractionMeta] = React.useState<{
    method: string;
    missingFields: string[];
    warnings: string[];
    explicitTaxMentioned: boolean;
    totalAgreedAmount: number | null;
  } | null>(null);
  const [learnedMatchInfo, setLearnedMatchInfo] = React.useState<{
    companyName: string;
    invoiceCount: number;
    appliedFields: string[];
  } | null>(null);

  const [draft, setDraft] = React.useState<InvoiceRecord | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [savedInvoice, setSavedInvoice] = React.useState<InvoiceRecord | null>(null);
  const [savedPdfBytes, setSavedPdfBytes] = React.useState<Uint8Array | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [usingCustomNum, setUsingCustomNum] = React.useState(false);
  const [sessionNeedsCookieFlow, setSessionNeedsCookieFlow] = React.useState(false);
  const [reconnectingSession, setReconnectingSession] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);
  const nativeShareAvailable = React.useMemo(() => canSharePdfFiles(), []);
  const companyRef = React.useRef(company);
  companyRef.current = company;
  const existingInvoicesRef = React.useRef(existingInvoices);
  existingInvoicesRef.current = existingInvoices;
  const brokerMemoriesRef = React.useRef(brokerMemories);
  brokerMemoriesRef.current = brokerMemories;
  const rawExtractionRef = React.useRef<ExtractedRateCon | null>(null);

  // Keep draft invoice number synchronized when workspace company profile or invoice history loads/updates
  // (unless the user manually edited the invoice number on this draft)
  React.useEffect(() => {
    if (stage !== 'review' || usingCustomNum) return;
    const expected = buildDefaultInvoiceNumber(company, existingInvoices);
    setDraft((prev) => {
      if (!prev || prev.invoiceNumber === expected) return prev;
      return { ...prev, invoiceNumber: expected };
    });
  }, [stage, usingCustomNum, company, existingInvoices]);

  React.useEffect(() => {
    const keepSessionWarm = async () => {
      const health = await checkApiHealth();
      if (health === 'session_redirect') {
        await refreshPreviewSessionSilently();
      }
    };
    void keepSessionWarm();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void keepSessionWarm();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const duplicateMatches = React.useMemo(() => {
    if (!draft) return [];
    const loadNumNorm = draft.load.loadNumber.trim().toLowerCase();
    return existingInvoices.filter((inv) => {
      const hashMatch = fileSha256 && inv.sourceSha256 && inv.sourceSha256 === fileSha256;
      const loadMatch =
        loadNumNorm.length >= 2 &&
        inv.load.loadNumber.trim().toLowerCase() === loadNumNorm;
      return hashMatch || loadMatch;
    });
  }, [draft, existingInvoices, fileSha256]);

  const validateClientFile = (file: File): ExtractionApiError | null => {
    if (file.size === 0) {
      return {
        code: 'EMPTY_FILE',
        message: 'The selected file is empty.',
        detail: 'Please select a valid Rate Confirmation PDF or image file.',
        retryable: false,
      };
    }
    if (file.size > MAX_SIZE_BYTES) {
      return {
        code: 'FILE_TOO_LARGE',
        message: `File is ${formatFileSize(file.size)}, which exceeds the 20 MB limit.`,
        detail: 'Compress the PDF or upload individual pages under 20 MB.',
        retryable: false,
      };
    }
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ACCEPTED_EXTS.some((ext) => lowerName.endsWith(ext));
    if (!ACCEPTED_MIMES.has(file.type) && !hasValidExt) {
      return {
        code: 'UNSUPPORTED_FORMAT',
        message: 'Unsupported file format.',
        detail: 'Supported formats are PDF, JPG, JPEG, PNG, and WEBP.',
        retryable: false,
      };
    }
    return null;
  };

  const buildDraftFromExtraction = (
    data: ExtractedRateCon,
    fileName: string,
    sha256: string
  ): InvoiceRecord => {
    const latestCompany = companyRef.current;
    const invDate = todayIso();
    const paymentTerms = latestCompany.defaultPaymentTerms || 'Net 30 Days';
    const dueDate = computeDueDate(invDate, paymentTerms);
    const currency: CurrencyCode =
      data.financials.currency === 'USD' || data.financials.currency === 'CAD'
        ? data.financials.currency
        : latestCompany.defaultCurrency || 'CAD';

    const linehaul = data.financials.linehaulRate ?? data.financials.totalAgreedAmount ?? 0;
    const fuel = data.financials.fuelSurcharge ?? 0;
    const additionalCharges: LineItem[] = (data.financials.additionalCharges || []).map((c) => ({
      description: c.description || '',
      amount: Number(c.amount) || 0,
    }));
    const deductions: LineItem[] = (data.financials.deductions || []).map((d) => ({
      description: d.description || '',
      amount: Number(d.amount) || 0,
    }));

    const explicitTax =
      data.financials.explicitTaxMentioned &&
      data.financials.explicitTaxRate !== null &&
      data.financials.explicitTaxRate > 0;
    const companyHasTaxReady = Boolean(
      latestCompany.defaultTaxEnabled &&
        latestCompany.gstHstNumber.trim() &&
        latestCompany.defaultTaxRate > 0
    );
    const taxEnabled = explicitTax || companyHasTaxReady;
    const taxLabel = explicitTax
      ? data.financials.explicitTaxLabel || 'GST/HST'
      : latestCompany.defaultTaxLabel || 'GST';
    const taxRate = explicitTax
      ? Number(data.financials.explicitTaxRate)
      : companyHasTaxReady
        ? Number(latestCompany.defaultTaxRate)
        : 0;

    const totals = calculateInvoiceTotals({
      linehaulRate: linehaul,
      fuelSurcharge: fuel,
      additionalCharges,
      deductions,
      taxEnabled,
      taxRate,
    });

    return {
      ownerId: userId,
      invoiceNumber: buildDefaultInvoiceNumber(latestCompany, existingInvoicesRef.current),
      invoiceDate: invDate,
      dueDate,
      paymentTerms,
      currency,
      status: 'ready',
      template: latestCompany.defaultTemplate || 'classic',
      broker: {
        companyName: data.broker.companyName || '',
        address: data.broker.address || '',
        phone: data.broker.phone || '',
        email: data.broker.email || '',
      },
      carrier: {
        companyName: data.carrier.companyName || latestCompany.companyName || '',
        address: data.carrier.address || latestCompany.address || '',
        contactDetails:
          data.carrier.contactDetails ||
          [latestCompany.phone, latestCompany.email].filter(Boolean).join(' · '),
      },
      load: {
        loadNumber: data.load.loadNumber || '',
        referenceNumber: data.load.referenceNumber || '',
        pickupLocation: data.load.pickupLocation || '',
        deliveryLocation: data.load.deliveryLocation || '',
        pickupDate: data.load.pickupDate || '',
        deliveryDate: data.load.deliveryDate || '',
        commodity: data.load.commodity || '',
        weight: data.load.weight || '',
        trailerType: data.load.trailerType || '',
        dimensions: data.load.dimensions || '',
        specialInstructions: '',
      },
      linehaulRate: linehaul,
      fuelSurcharge: fuel,
      additionalCharges,
      deductions,
      subtotal: totals.subtotal,
      taxEnabled,
      taxLabel,
      taxRate,
      taxAmount: totals.taxAmount,
      totalPayable: totals.totalPayable,
      notes: '',
      companySnapshot: {
        companyName: latestCompany.companyName || '',
        address: latestCompany.address || '',
        phone: latestCompany.phone || '',
        email: latestCompany.email || '',
        gstHstNumber: latestCompany.gstHstNumber || '',
        businessRegNumber: latestCompany.businessRegNumber || '',
        mcNumber: latestCompany.mcNumber || '',
        dotNumber: latestCompany.dotNumber || '',
        nscNumber: latestCompany.nscNumber || '',
      },
      sourceFileName: fileName,
      sourceSha256: sha256,
    };
  };

  const handleReconnectSession = async () => {
    setReconnectingSession(true);
    try {
      if (typeof document.requestStorageAccess === 'function') {
        await document.requestStorageAccess();
      }
    } catch {
      // Storage Access may be unsupported or require the official cookie-check page
    }

    // Check if granting storage access immediately unlocked the API
    const postGrantHealth = await checkApiHealth();
    if (postGrantHealth === 'ok') {
      setReconnectingSession(false);
      setSessionNeedsCookieFlow(false);
      setUploadError(null);
      if (selectedFile) {
        void processFile(selectedFile);
      }
      return;
    }

    if (sessionNeedsCookieFlow) {
      const returnUrl = encodeURIComponent(window.location.href);
      window.location.assign(`/__cookie_check.html?return_url=${returnUrl}`);
      return;
    }

    window.location.reload();
  };

  const processFile = async (file: File) => {
    setSelectedFile(file);
    setUploadError(null);
    setFormError(null);
    setSessionNeedsCookieFlow(false);

    const clientErr = validateClientFile(file);
    if (clientErr) {
      setUploadError(clientErr);
      setStage('upload');
      return;
    }

    if (billing && billing.usage.aiExtractionsUsed >= billing.usage.aiExtractionsLimit) {
      setUpgradePrompt({
        title: `Monthly AI extraction limit reached (${billing.usage.aiExtractionsUsed}/${billing.usage.aiExtractionsLimit})`,
        description: `You have used all ${billing.usage.aiExtractionsLimit} AI document extractions included in your ${billing.planName} this month. Upgrade for more monthly AI scans, or click Enter manually if you still have invoice allowance left.`,
        recommendedPlan:
          billing.planId === 'free'
            ? 'Solo Plan (CA$9.99/mo) or Pro Plan (CA$19.99/mo)'
            : 'Pro Plan (100 scans/mo) or Fleet Plan (300 scans/mo)',
      });
      setStage('upload');
      return;
    }

    setStage('extracting');

    const sha256 = await computeFileSha256(file);
    setFileSha256(sha256);

    const brokerContext = buildBrokerContextForAI(
      brokerMemoriesRef.current,
      existingInvoicesRef.current
    );

    const uploadMultipart = async (): Promise<Response> => {
      const formData = new FormData();
      formData.append('file', file);
      if (brokerContext.length > 0) {
        formData.append('brokerContext', JSON.stringify(brokerContext));
      }
      const authHeaders = await getAuthHeaders();
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 90000);
      try {
        return await fetch('/api/extract-rate-confirmation', {
          method: 'POST',
          headers: authHeaders,
          body: formData,
          signal: controller.signal,
          credentials: 'include',
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    const uploadJsonFallback = async (): Promise<Response> => {
      const dataBase64 = await fileToBase64(file);
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 90000);
      try {
        return await fetch('/api/extract-rate-confirmation', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            dataBase64,
            mimeType: file.type,
            fileName: file.name,
            brokerContext,
          }),
          signal: controller.signal,
          credentials: 'include',
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    const readResponsePayload = async (res: Response) => {
      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      let payload: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object') {
          payload = parsed as Record<string, unknown>;
        }
      } catch {
        payload = null;
      }
      return { res, contentType, rawText, payload };
    };

    const isValidExtractionPayload = (payload: Record<string, unknown> | null) =>
      Boolean(payload && 'broker' in payload && 'load' in payload && 'financials' in payload);

    try {
      // Pre-flight check: silently heal an expired preview cookie before uploading
      const preHealth = await checkApiHealth();
      if (preHealth === 'session_redirect') {
        await refreshPreviewSessionSilently();
      }

      let response: Response;
      try {
        response = await uploadMultipart();
        if (response.status === 502 || response.status === 503 || response.status === 504) {
          await checkApiHealth();
          await new Promise((r) => window.setTimeout(r, 900));
          response = await uploadMultipart();
        }
      } catch (firstErr) {
        await checkApiHealth();
        await new Promise((r) => window.setTimeout(r, 900));
        try {
          response = await uploadMultipart();
        } catch {
          throw firstErr;
        }
      }

      let result = await readResponsePayload(response);

      // If we got an HTML/redirect response instead of JSON, attempt automatic recovery:
      // 1) If /api/health is healthy, retry once using JSON base64 instead of multipart.
      // 2) If /api/health hit a session redirect, refresh the preview session silently and retry.
      if (result.res.ok && !isValidExtractionPayload(result.payload)) {
        const health = await checkApiHealth();
        if (health === 'ok') {
          const jsonRes = await uploadJsonFallback();
          result = await readResponsePayload(jsonRes);
        } else if (health === 'session_redirect') {
          const refreshed = await refreshPreviewSessionSilently();
          if (refreshed) {
            const retriedRes = await uploadMultipart();
            result = await readResponsePayload(retriedRes);
          }
        }
      }

      const { res: finalRes, contentType, rawText, payload } = result;

      if (!finalRes.ok) {
        if (payload?.billing && typeof payload.billing === 'object') {
          onBillingUpdated(payload.billing as BillingStatusSnapshot);
        }
        const errCode = (typeof payload?.code === 'string' ? payload.code : null) as
          | ExtractionApiError['code']
          | null;

        if (finalRes.status === 402 || errCode === 'PLAN_LIMIT_REACHED') {
          setUpgradePrompt({
            title:
              (typeof payload?.message === 'string' && payload.message) ||
              'Monthly AI extraction limit reached',
            description:
              (typeof payload?.detail === 'string' && payload.detail) ||
              'Upgrade your Loadsy plan for additional monthly AI document extractions.',
            recommendedPlan: 'Pro Plan — 100 invoices & 100 AI extractions/month (CA$19.99/mo)',
          });
          setStage('upload');
          return;
        }

        const apiErr: ExtractionApiError = {
          code: errCode || (finalRes.status >= 500 ? 'NETWORK_ERROR' : 'OCR_FAILURE'),
          message:
            (typeof payload?.message === 'string' && payload.message) ||
            (finalRes.status === 413
              ? 'File is too large for the upload server.'
              : finalRes.status >= 500
                ? 'The document extraction service was temporarily unavailable.'
                : 'Unable to process this document.'),
          detail:
            (typeof payload?.detail === 'string' && payload.detail) ||
            (finalRes.status === 413
              ? 'Try compressing the PDF or uploading a smaller file.'
              : `Server returned HTTP ${finalRes.status}. Please wait a moment and click Retry upload.`),
          retryable: typeof payload?.retryable === 'boolean' ? payload.retryable : true,
        };
        setUploadError(apiErr);
        setStage('upload');
        return;
      }

      if (!isValidExtractionPayload(payload)) {
        const looksHtml = /<!doctype html|<html[\s>]/i.test(rawText);
        const titleMatch = rawText.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
        const pageTitle = titleMatch ? titleMatch[1].trim() : '';
        const diag = [
          `HTTP ${finalRes.status}`,
          contentType.split(';')[0].trim() || 'no content-type',
          finalRes.redirected ? 'redirected' : '',
          pageTitle ? `"${pageTitle}"` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        const isCookieCheck =
          finalRes.url.includes('__cookie_check') ||
          /cookie check/i.test(pageTitle) ||
          /__SECURE-aistudio_auth_flow_may_set_cookies/i.test(rawText);
        const isSessionRedirect =
          finalRes.redirected ||
          isCookieCheck ||
          /accounts\.google|sign in|interstitial/i.test(rawText);

        setSessionNeedsCookieFlow(isCookieCheck);
        const inIframe = isEmbeddedInIframe();

        setUploadError({
          code: isSessionRedirect ? 'AUTH_FAILURE' : 'OCR_FAILURE',
          message: isCookieCheck
            ? inIframe
              ? 'Preview session needs to reconnect before uploading.'
              : 'Your preview session expired.'
            : isSessionRedirect
              ? 'Preview session needs a refresh before uploading.'
              : looksHtml
                ? 'The upload request reached a web page instead of the extraction API.'
                : 'Received an unexpected response from the extraction service.',
          detail: isCookieCheck
            ? inIframe
              ? 'Click "Reconnect session" to refresh cookie access, or click "Open in new tab" to upload directly without embedded preview restrictions.'
              : 'Click "Reconnect session" to refresh your session and retry the upload.'
            : isSessionRedirect
              ? `Your browser session was redirected (${diag}). Click "Reconnect session" and try again.`
              : `Please refresh the page and retry your upload (${diag}).`,
          retryable: true,
        });
        setStage('upload');
        return;
      }

      if (payload?.billing && typeof payload.billing === 'object') {
        onBillingUpdated(payload.billing as BillingStatusSnapshot);
      }
      const extracted = payload as unknown as ExtractedRateCon;
      rawExtractionRef.current = extracted;
      let newDraft = buildDraftFromExtraction(extracted, file.name, sha256);

      // Self-learning layer: match recognized broker and auto-apply learned billing defaults
      const matched = findMatchingBrokerMemory(
        extracted.broker,
        brokerMemoriesRef.current,
        existingInvoicesRef.current
      );

      if (matched) {
        const mem = matched.memory;
        const appliedFields: string[] = [];
        const nextBroker = { ...newDraft.broker };

        if (
          mem.companyName.trim() &&
          normalizeBrokerName(nextBroker.companyName) !== normalizeBrokerName(mem.companyName)
        ) {
          nextBroker.companyName = mem.companyName;
          appliedFields.push('broker name');
        }
        if (mem.email.trim() && nextBroker.email.trim().toLowerCase() !== mem.email.trim().toLowerCase()) {
          nextBroker.email = mem.email;
          appliedFields.push('billing email');
        }
        if (mem.address.trim() && !nextBroker.address.trim()) {
          nextBroker.address = mem.address;
          appliedFields.push('address');
        }
        if (mem.phone.trim() && !nextBroker.phone.trim()) {
          nextBroker.phone = mem.phone;
          appliedFields.push('phone');
        }

        let nextTerms = newDraft.paymentTerms;
        if (mem.preferredPaymentTerms.trim() && mem.preferredPaymentTerms !== newDraft.paymentTerms) {
          nextTerms = mem.preferredPaymentTerms;
          appliedFields.push('payment terms');
        }

        let nextCurrency = newDraft.currency;
        if (!extracted.financials.currency && mem.preferredCurrency !== newDraft.currency) {
          nextCurrency = mem.preferredCurrency;
          appliedFields.push(`currency (${mem.preferredCurrency})`);
        }

        let nextTaxEnabled = newDraft.taxEnabled;
        let nextTaxLabel = newDraft.taxLabel;
        let nextTaxRate = newDraft.taxRate;
        if (!extracted.financials.explicitTaxMentioned) {
          if (
            mem.preferredTaxEnabled !== newDraft.taxEnabled ||
            (mem.preferredTaxEnabled && mem.preferredTaxRate !== newDraft.taxRate)
          ) {
            nextTaxEnabled = mem.preferredTaxEnabled;
            nextTaxLabel = mem.preferredTaxLabel || newDraft.taxLabel;
            nextTaxRate = mem.preferredTaxRate;
            appliedFields.push('tax setting');
          }
        }

        const recalculated = calculateInvoiceTotals({
          linehaulRate: newDraft.linehaulRate,
          fuelSurcharge: newDraft.fuelSurcharge,
          additionalCharges: newDraft.additionalCharges,
          deductions: newDraft.deductions,
          taxEnabled: nextTaxEnabled,
          taxRate: nextTaxRate,
        });

        newDraft = {
          ...newDraft,
          broker: nextBroker,
          paymentTerms: nextTerms,
          dueDate: computeDueDate(newDraft.invoiceDate, nextTerms),
          currency: nextCurrency,
          taxEnabled: nextTaxEnabled,
          taxLabel: nextTaxLabel,
          taxRate: nextTaxRate,
          subtotal: recalculated.subtotal,
          taxAmount: recalculated.taxAmount,
          totalPayable: recalculated.totalPayable,
        };

        setLearnedMatchInfo({
          companyName: mem.companyName,
          invoiceCount: mem.invoiceCount,
          appliedFields,
        });
      } else {
        setLearnedMatchInfo(null);
      }

      setDraft(newDraft);
      setUsingCustomNum(false);
      setExtractionMeta({
        method: extracted.extractionMethod,
        missingFields: extracted.missingFields || [],
        warnings: extracted.warnings || [],
        explicitTaxMentioned: extracted.financials.explicitTaxMentioned,
        totalAgreedAmount: extracted.financials.totalAgreedAmount,
      });
      setStage('review');
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      setUploadError({
        code: 'NETWORK_ERROR',
        message: isTimeout
          ? 'Document extraction timed out.'
          : 'Could not reach the document extraction service.',
        detail: isTimeout
          ? 'This document took too long to process. Try a smaller or clearer PDF/image and retry.'
          : 'The server connection was interrupted. Wait a moment and click Retry upload, or refresh the page.',
        retryable: true,
      });
      setStage('upload');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const updateDraft = (updater: (prev: InvoiceRecord) => InvoiceRecord) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      const totals = calculateInvoiceTotals({
        linehaulRate: next.linehaulRate,
        fuelSurcharge: next.fuelSurcharge,
        additionalCharges: next.additionalCharges,
        deductions: next.deductions,
        taxEnabled: next.taxEnabled,
        taxRate: next.taxRate,
      });
      return {
        ...next,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalPayable: totals.totalPayable,
      };
    });
  };

  const handleSave = async (
    status: InvoiceStatus,
    downloadNow: boolean,
    templateOverride?: InvoiceTemplate
  ) => {
    if (!draft) return;
    setFormError(null);

    if (!draft.invoiceNumber.trim()) {
      setFormError('Invoice number is required.');
      return;
    }
    if (!/^[A-Za-z0-9\-_/]+$/.test(draft.invoiceNumber.trim())) {
      setFormError('Invoice number may only contain letters, numbers, hyphens, underscores, or slashes.');
      return;
    }
    if (!draft.invoiceDate.trim()) {
      setFormError('Invoice date is required.');
      return;
    }

    if (
      billing &&
      billing.usage.invoicesLimit !== null &&
      billing.usage.invoicesUsed >= billing.usage.invoicesLimit
    ) {
      setUpgradePrompt({
        title: `Monthly invoice limit reached (${billing.usage.invoicesUsed}/${billing.usage.invoicesLimit})`,
        description: `Your ${billing.planName} includes ${billing.usage.invoicesLimit} invoices per month. Upgrade now to save this invoice without losing your work.`,
        recommendedPlan:
          billing.planId === 'free'
            ? 'Solo Plan (30 invoices/mo · CA$9.99/mo) or Pro Plan (100/mo · CA$19.99/mo)'
            : 'Pro Plan (100/mo) or Fleet Plan (Unlimited invoices)',
      });
      return;
    }

    setSaving(true);
    try {
      const withLatestCompany: InvoiceRecord = {
        ...draft,
        status,
        template: templateOverride || draft.template,
        companySnapshot: {
          companyName: company.companyName || draft.companySnapshot.companyName,
          address: company.address || draft.companySnapshot.address,
          phone: company.phone || draft.companySnapshot.phone,
          email: company.email || draft.companySnapshot.email,
          gstHstNumber: company.gstHstNumber || draft.companySnapshot.gstHstNumber,
          businessRegNumber: company.businessRegNumber || draft.companySnapshot.businessRegNumber,
          mcNumber: company.mcNumber || draft.companySnapshot.mcNumber || '',
          dotNumber: company.dotNumber || draft.companySnapshot.dotNumber || '',
          nscNumber: company.nscNumber || draft.companySnapshot.nscNumber || '',
        },
      };

      const saved = await onSaveInvoice(withLatestCompany, true, rawExtractionRef.current);
      const pdfBytes = await generateInvoicePdfBytes(
        saved,
        company.logoDataUrl,
        accentTheme,
        saved.template
      );
      setSavedInvoice(saved);
      setSavedPdfBytes(pdfBytes);
      if (downloadNow) {
        downloadPdfBytes(pdfBytes, `Invoice_${sanitizeFilename(saved.invoiceNumber)}.pdf`);
      }
      setStage('saved');
    } catch (err) {
      const apiErr = err as BillingApiError;
      if (apiErr.code === 'PLAN_LIMIT_REACHED' || apiErr.status === 402) {
        if (apiErr.billing) onBillingUpdated(apiErr.billing);
        setUpgradePrompt({
          title: apiErr.message || 'Monthly invoice limit reached',
          description:
            apiErr.detail ||
            'Upgrade your Loadsy plan to continue creating invoices this month.',
          recommendedPlan: 'Pro Plan — 100 invoices/month (CA$19.99/mo)',
        });
        return;
      }

      let readable = err instanceof Error ? err.message : 'Could not save invoice. Please try again.';
      try {
        const parsed = JSON.parse(readable) as { error?: string; operationType?: string; path?: string };
        if (parsed && typeof parsed.error === 'string') {
          if (parsed.error.includes('Missing or insufficient permissions')) {
            const target = parsed.path?.includes('/profile/company')
              ? 'company profile'
              : parsed.path?.includes('/invoices/')
                ? 'invoice record'
                : 'database record';
            readable = `Could not save invoice due to a permission check (${parsed.operationType || 'write'} ${target}). Please refresh and try again.`;
          } else {
            readable = parsed.error;
          }
        }
      } catch {
        // Not JSON; keep plain message
      }
      setFormError(readable);
    } finally {
      setSaving(false);
    }
  };

  const resetToUpload = () => {
    setStage('upload');
    setSelectedFile(null);
    setFileSha256('');
    setUploadError(null);
    setFormError(null);
    setDraft(null);
    setSavedInvoice(null);
    setSavedPdfBytes(null);
    setExtractionMeta(null);
    setLearnedMatchInfo(null);
    setUsingCustomNum(false);
    rawExtractionRef.current = null;
  };

  const companyIncomplete = !company.companyName.trim();

  // ---- STAGE 1: UPLOAD ----
  if (stage === 'upload' || stage === 'extracting') {
    return (
      <div className="max-w-[900px] mx-auto px-4 sm:px-10 py-6 sm:py-14">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-[24px] sm:text-[34px] font-semibold text-neutral-900 tracking-tight leading-tight mb-2">
            Upload Rate Confirmation
          </h1>
          <p className="text-[14px] sm:text-[15px] text-neutral-600 leading-relaxed max-w-xl">
            Drop your Rate Con PDF or scan below. Broker, carrier, load, and rate details are extracted, checked for duplicates, and prepared for review before downloading your PDF invoice.
          </p>
        </div>

        <UsageLimitBanner billing={billing} onOpenBilling={onGoToBilling} />

        <UpgradePromptModal
          open={Boolean(upgradePrompt)}
          title={upgradePrompt?.title || 'Upgrade your plan'}
          description={upgradePrompt?.description || ''}
          recommendedPlan={upgradePrompt?.recommendedPlan}
          onClose={() => setUpgradePrompt(null)}
          onOpenPricing={onGoToBilling}
        />

        {companyIncomplete && (
          <div className="mb-5 sm:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm">
            <div className="flex items-start sm:items-center gap-2.5 text-neutral-700 min-w-0">
              <Building2 className="w-4 h-4 accent-text shrink-0 mt-0.5 sm:mt-0" />
              <span className="sm:truncate">
                Add your company logo, address, MC/DOT/NSC, and GST/HST number so every invoice populates automatically.
              </span>
            </div>
            <button
              type="button"
              onClick={onGoToCompany}
              className="text-xs font-semibold accent-text hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto py-1 sm:py-0"
            >
              Set up company info
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />

        {stage === 'extracting' ? (
          <ExtractionScanner fileName={selectedFile?.name} fileSize={selectedFile?.size} />
        ) : (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragActive(false);
            }}
            onDrop={handleDrop}
            className={`bg-white rounded-2xl border-2 border-dashed px-4 py-10 sm:px-6 sm:py-20 text-center transition-colors ${
              dragActive
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                : 'border-neutral-200 hover:border-neutral-300'
            }`}
          >
            <div className="flex flex-col items-center">
              <div className="w-12 h-12 rounded-xl accent-soft-surface border flex items-center justify-center mb-4 sm:mb-5">
                <FileUp className="w-5 h-5" />
              </div>
              <h2 className="text-[16px] sm:text-[17px] font-semibold text-neutral-900 mb-1.5">
                <span className="hidden sm:inline">Drag and drop your Rate Con here</span>
                <span className="sm:hidden">Upload or scan your Rate Con</span>
              </h2>
              <p className="text-xs sm:text-sm text-neutral-500 mb-6 max-w-md">
                Supports multi-page PDFs, scanned PDFs, JPG, PNG, and WEBP · Up to 20 MB
              </p>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3 w-full sm:w-auto max-w-xs sm:max-w-none">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="accent-btn min-h-[44px] sm:min-h-0 px-5 py-2.5 rounded-lg text-sm font-medium cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-2"
                >
                  <FileUp className="w-4 h-4 sm:hidden" />
                  Browse files
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="sm:hidden min-h-[44px] px-5 py-2.5 rounded-lg border border-neutral-200 bg-white active:bg-neutral-50 text-sm font-medium text-neutral-800 cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4 accent-text" />
                  Take photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const latestCompany = companyRef.current;
                    const invoiceDate = todayIso();
                    const paymentTerms = latestCompany.defaultPaymentTerms || 'Net 30 Days';
                    const defaultTaxEnabled = Boolean(latestCompany.defaultTaxEnabled);
                    const defaultTaxRate = defaultTaxEnabled ? Number(latestCompany.defaultTaxRate) || 0 : 0;
                    const totals = calculateInvoiceTotals({
                      linehaulRate: 0,
                      fuelSurcharge: 0,
                      additionalCharges: [],
                      deductions: [],
                      taxEnabled: defaultTaxEnabled,
                      taxRate: defaultTaxRate,
                    });
                    rawExtractionRef.current = null;
                    setLearnedMatchInfo(null);
                    setExtractionMeta(null);
                    setUploadError(null);
                    setFormError(null);
                    setUsingCustomNum(false);
                    setDraft({
                      ownerId: userId,
                      invoiceNumber: buildDefaultInvoiceNumber(latestCompany, existingInvoicesRef.current),
                      invoiceDate,
                      dueDate: computeDueDate(invoiceDate, paymentTerms),
                      paymentTerms,
                      currency: latestCompany.defaultCurrency || 'CAD',
                      status: 'ready',
                      template: latestCompany.defaultTemplate || 'classic',
                      broker: { companyName: '', address: '', phone: '', email: '' },
                      carrier: {
                        companyName: latestCompany.companyName || '',
                        address: latestCompany.address || '',
                        contactDetails: [latestCompany.phone, latestCompany.email].filter(Boolean).join(' · '),
                      },
                      load: {
                        loadNumber: '',
                        referenceNumber: '',
                        pickupLocation: '',
                        deliveryLocation: '',
                        pickupDate: '',
                        deliveryDate: '',
                        commodity: '',
                        weight: '',
                        trailerType: '',
                        dimensions: '',
                        specialInstructions: '',
                      },
                      linehaulRate: 0,
                      fuelSurcharge: 0,
                      additionalCharges: [],
                      deductions: [],
                      subtotal: totals.subtotal,
                      taxEnabled: defaultTaxEnabled,
                      taxLabel: latestCompany.defaultTaxLabel || 'GST',
                      taxRate: defaultTaxRate,
                      taxAmount: totals.taxAmount,
                      totalPayable: totals.totalPayable,
                      notes: '',
                      companySnapshot: {
                        companyName: latestCompany.companyName || '',
                        address: latestCompany.address || '',
                        phone: latestCompany.phone || '',
                        email: latestCompany.email || '',
                        gstHstNumber: latestCompany.gstHstNumber || '',
                        businessRegNumber: latestCompany.businessRegNumber || '',
                        mcNumber: latestCompany.mcNumber || '',
                        dotNumber: latestCompany.dotNumber || '',
                        nscNumber: latestCompany.nscNumber || '',
                      },
                      sourceFileName: selectedFile?.name || 'Manual Entry',
                      sourceSha256: fileSha256 || '',
                    });
                    setStage('review');
                  }}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
                >
                  Enter manually
                </button>
              </div>
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <AlertCircle className="w-4.5 h-4.5 text-red-700 mt-0.5 shrink-0" />
              <div className="text-sm min-w-0">
                <p className="font-semibold text-red-900">{uploadError.message}</p>
                {uploadError.detail && (
                  <p className="text-red-800/90 mt-0.5 leading-relaxed">{uploadError.detail}</p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {uploadError.code === 'AUTH_FAILURE' && (
                <>
                  <button
                    type="button"
                    disabled={reconnectingSession}
                    onClick={() => void handleReconnectSession()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${reconnectingSession ? 'animate-spin' : ''}`} />
                    {reconnectingSession ? 'Reconnecting...' : 'Reconnect session'}
                  </button>
                  {isEmbeddedInIframe() && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white text-xs font-semibold text-red-800 hover:bg-red-100/60 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open in new tab
                    </a>
                  )}
                </>
              )}
              {selectedFile && uploadError.retryable && uploadError.code !== 'AUTH_FAILURE' && (
                <button
                  type="button"
                  onClick={() => void processFile(selectedFile)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white text-xs font-semibold text-red-800 hover:bg-red-100/60 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry upload
                </button>
              )}
              {uploadError.code === 'QUOTA_EXCEEDED' && (
                <button
                  type="button"
                  onClick={() => {
                    const latestCompany = companyRef.current;
                    const invoiceDate = todayIso();
                    const paymentTerms = latestCompany.defaultPaymentTerms || 'Net 30 Days';
                    const defaultTaxEnabled = Boolean(latestCompany.defaultTaxEnabled);
                    const defaultTaxRate = defaultTaxEnabled ? Number(latestCompany.defaultTaxRate) || 0 : 0;
                    const totals = calculateInvoiceTotals({
                      linehaulRate: 0,
                      fuelSurcharge: 0,
                      additionalCharges: [],
                      deductions: [],
                      taxEnabled: defaultTaxEnabled,
                      taxRate: defaultTaxRate,
                    });
                    rawExtractionRef.current = null;
                    setLearnedMatchInfo(null);
                    setExtractionMeta(null);
                    setUploadError(null);
                    setFormError(null);
                    setUsingCustomNum(false);
                    setDraft({
                      ownerId: userId,
                      invoiceNumber: buildDefaultInvoiceNumber(latestCompany, existingInvoicesRef.current),
                      invoiceDate,
                      dueDate: computeDueDate(invoiceDate, paymentTerms),
                      paymentTerms,
                      currency: latestCompany.defaultCurrency || 'CAD',
                      status: 'ready',
                      template: latestCompany.defaultTemplate || 'classic',
                      broker: { companyName: '', address: '', phone: '', email: '' },
                      carrier: {
                        companyName: latestCompany.companyName || '',
                        address: latestCompany.address || '',
                        contactDetails: [latestCompany.phone, latestCompany.email].filter(Boolean).join(' · '),
                      },
                      load: {
                        loadNumber: '',
                        referenceNumber: '',
                        pickupLocation: '',
                        deliveryLocation: '',
                        pickupDate: '',
                        deliveryDate: '',
                        commodity: '',
                        weight: '',
                        trailerType: '',
                        dimensions: '',
                        specialInstructions: '',
                      },
                      linehaulRate: 0,
                      fuelSurcharge: 0,
                      additionalCharges: [],
                      deductions: [],
                      subtotal: totals.subtotal,
                      taxEnabled: defaultTaxEnabled,
                      taxLabel: latestCompany.defaultTaxLabel || 'GST',
                      taxRate: defaultTaxRate,
                      taxAmount: totals.taxAmount,
                      totalPayable: totals.totalPayable,
                      notes: '',
                      companySnapshot: {
                        companyName: latestCompany.companyName || '',
                        address: latestCompany.address || '',
                        phone: latestCompany.phone || '',
                        email: latestCompany.email || '',
                        gstHstNumber: latestCompany.gstHstNumber || '',
                        businessRegNumber: latestCompany.businessRegNumber || '',
                        mcNumber: latestCompany.mcNumber || '',
                        dotNumber: latestCompany.dotNumber || '',
                        nscNumber: latestCompany.nscNumber || '',
                      },
                      sourceFileName: selectedFile?.name || 'Manual Entry',
                      sourceSha256: fileSha256 || '',
                    });
                    setStage('review');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-red-300 bg-white text-xs font-semibold text-red-800 hover:bg-red-100/60 cursor-pointer whitespace-nowrap"
                >
                  Enter details manually
                </button>
              )}
              {uploadError.code !== 'AUTH_FAILURE' && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  Choose another file
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-10 pt-8 border-t border-neutral-200 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <h3 className="text-[13.5px] font-semibold text-neutral-900 mb-1.5">
              Party & rate separation
            </h3>
            <p className="text-[13px] text-neutral-500 leading-relaxed">
              Distinguishes shipper, broker (Bill To), and carrier details so every charge and deduction lands accurately.
            </p>
          </div>
          <div>
            <h3 className="text-[13.5px] font-semibold text-neutral-900 mb-1.5">
              Canadian tax discipline
            </h3>
            <p className="text-[13px] text-neutral-500 leading-relaxed">
              Supports CAD and USD billing with configurable GST/HST rates, applied only when explicitly present or configured.
            </p>
          </div>
          <div>
            <h3 className="text-[13.5px] font-semibold text-neutral-900 mb-1.5">
              Duplicate protection
            </h3>
            <p className="text-[13px] text-neutral-500 leading-relaxed">
              Checks document checksum and load number against your saved invoice history before issuing a new invoice number.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ---- STAGE 3: SAVED SUCCESS ----
  if (stage === 'saved' && savedInvoice) {
    return (
      <div className="max-w-[760px] mx-auto px-4 sm:px-10 py-6 sm:py-14">
        <div className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-10">
          <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 mb-4 sm:mb-5">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-neutral-900 tracking-tight mb-1.5">
            Invoice {savedInvoice.invoiceNumber}{' '}
            {savedInvoice.status === 'draft' ? 'saved as draft' : 'generated'}
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed mb-6">
            Your invoice has been saved to Invoice History using the{' '}
            <span className="font-medium text-neutral-800">
              {INVOICE_TEMPLATES.find((t) => t.id === savedInvoice.template)?.name || 'Classic Freight'}
            </span>{' '}
            format.
          </p>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-5 py-5 border-y border-neutral-200 text-sm mb-6 sm:mb-7">
            <div>
              <dt className="text-xs text-neutral-500 mb-0.5">Bill To</dt>
              <dd className="font-medium text-neutral-900 truncate">
                {savedInvoice.broker.companyName || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500 mb-0.5">Load #</dt>
              <dd className="font-mono text-[13px] font-medium text-neutral-900 tabular-nums truncate">
                {savedInvoice.load.loadNumber || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500 mb-0.5">Invoice Date</dt>
              <dd className="font-mono text-[13px] font-medium text-neutral-900 tabular-nums">
                {savedInvoice.invoiceDate}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500 mb-0.5">Total Payable</dt>
              <dd className="font-mono text-[13px] font-semibold accent-text tabular-nums">
                {formatMoney(savedInvoice.totalPayable, savedInvoice.currency)} {savedInvoice.currency}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                if (savedPdfBytes) {
                  downloadPdfBytes(savedPdfBytes, `Invoice_${sanitizeFilename(savedInvoice.invoiceNumber)}.pdf`);
                }
              }}
              className="accent-btn min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
            {nativeShareAvailable && savedPdfBytes && (
              <button
                type="button"
                onClick={() => {
                  void sharePdfBytes(
                    savedPdfBytes,
                    `Invoice_${sanitizeFilename(savedInvoice.invoiceNumber)}.pdf`,
                    `Invoice ${savedInvoice.invoiceNumber}`
                  );
                }}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" />
                Share / Save to Files
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4" />
              View / Switch format
            </button>
            <button
              type="button"
              onClick={resetToUpload}
              className="min-h-[44px] sm:min-h-0 px-4 py-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
            >
              Upload another Rate Con
            </button>
            <button
              type="button"
              onClick={onGoToHistory}
              className="min-h-[40px] sm:min-h-0 text-sm font-medium accent-text hover:underline sm:ml-auto cursor-pointer whitespace-nowrap text-center"
            >
              Open Invoice History
            </button>
          </div>
        </div>

        {previewOpen && (
          <InvoicePreviewModal
            invoice={savedInvoice}
            logoDataUrl={company.logoDataUrl}
            accentTheme={accentTheme}
            onClose={() => setPreviewOpen(false)}
          />
        )}
      </div>
    );
  }

  // ---- STAGE 2: REVIEW & EDIT ----
  if (!draft) return null;

  const rateMismatch =
    extractionMeta?.totalAgreedAmount !== null &&
    extractionMeta?.totalAgreedAmount !== undefined &&
    Math.abs(draft.subtotal - extractionMeta.totalAgreedAmount) > 0.05;

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-8 py-5 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <button
            type="button"
            onClick={resetToUpload}
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium text-neutral-500 hover:text-neutral-900 mb-1.5 sm:mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Upload different document
          </button>
          <h1 className="text-xl sm:text-2xl font-semibold text-neutral-900 tracking-tight">
            Review extracted invoice
          </h1>
          <p className="text-xs text-neutral-500 mt-1 break-all sm:break-normal">
            Source: {draft.sourceFileName}
            {extractionMeta?.method === 'gemini-ocr-fallback'
              ? ' · Processed with high-accuracy OCR pass'
              : ''}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 shrink-0 sm:flex-wrap">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-4 h-4" />
            Preview PDF
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave('draft', false)}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Save draft
          </button>
          <button
            type="button"
            onClick={() => void handleSave('ready', true)}
            disabled={saving}
            className="col-span-2 sm:col-span-1 accent-btn min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {saving ? 'Generating...' : 'Save & Download PDF'}
          </button>
        </div>
      </div>

      {/* Usage & Upgrade Prompts */}
      <UsageLimitBanner billing={billing} onOpenBilling={onGoToBilling} />
      <UpgradePromptModal
        open={Boolean(upgradePrompt)}
        title={upgradePrompt?.title || 'Upgrade your plan'}
        description={upgradePrompt?.description || ''}
        recommendedPlan={upgradePrompt?.recommendedPlan}
        onClose={() => setUpgradePrompt(null)}
        onOpenPricing={onGoToBilling}
      />

      {/* Notices */}
      <div className="space-y-3 mb-6">
        {learnedMatchInfo && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-emerald-950">
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
              <div className="min-w-0">
                <p className="font-medium">
                  Recognized <span className="font-semibold">{learnedMatchInfo.companyName}</span> from{' '}
                  {learnedMatchInfo.invoiceCount}{' '}
                  {learnedMatchInfo.invoiceCount === 1 ? 'past invoice' : 'past invoices'}
                </p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  {learnedMatchInfo.appliedFields.length > 0
                    ? `Auto-applied learned ${learnedMatchInfo.appliedFields.join(', ')}. Any edits you make before saving will update this broker's memory.`
                    : 'Used your saved broker context during AI extraction. Any edits you make before saving will be remembered automatically.'}
                </p>
              </div>
            </div>
            {learnedMatchInfo.appliedFields.length > 0 && rawExtractionRef.current && selectedFile && (
              <button
                type="button"
                onClick={() => {
                  if (!rawExtractionRef.current || !selectedFile) return;
                  const rawDraft = buildDraftFromExtraction(
                    rawExtractionRef.current,
                    selectedFile.name,
                    fileSha256
                  );
                  setDraft((prev) =>
                    prev ? { ...rawDraft, invoiceNumber: prev.invoiceNumber } : rawDraft
                  );
                  setLearnedMatchInfo(null);
                }}
                className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
              >
                Use raw scan
              </button>
            )}
          </div>
        )}

        {duplicateMatches.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Possible duplicate detected</p>
              <p className="text-amber-800 mt-0.5">
                Matches existing invoice{' '}
                <span className="font-mono font-medium">
                  {duplicateMatches.map((m) => m.invoiceNumber).join(', ')}
                </span>{' '}
                in your history. Review before issuing a new invoice.
              </p>
            </div>
          </div>
        )}

        {extractionMeta && extractionMeta.missingFields.length > 0 && (
          <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 flex items-start gap-2.5 text-sm text-neutral-700">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 accent-text" />
            <div>
              <p className="font-medium text-neutral-900">Some fields were not found on the document</p>
              <p className="text-neutral-500 mt-0.5">
                Left blank instead of guessing: {extractionMeta.missingFields.join(', ')}.
              </p>
            </div>
          </div>
        )}

        {extractionMeta && extractionMeta.warnings.length > 0 && (
          <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-600">
            <p className="font-medium text-neutral-900 mb-0.5">Extraction notes</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {extractionMeta.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {rateMismatch && extractionMeta?.totalAgreedAmount !== null && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Document printed total agreed amount{' '}
            <span className="font-mono font-semibold tabular-nums">
              {formatMoney(extractionMeta!.totalAgreedAmount!, draft.currency)}
            </span>
            , while current line items subtotal to{' '}
            <span className="font-mono font-semibold tabular-nums">
              {formatMoney(draft.subtotal, draft.currency)}
            </span>
            . Double-check accessorials or fuel surcharge below.
          </div>
        )}

        {formError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{formError}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 sm:gap-6 items-start">
        {/* Left: Editable Form */}
        <div className="space-y-5 sm:space-y-6">
          <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6">
            <h2 className="text-[15px] font-semibold text-neutral-900 mb-4">Invoice details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Field label="Invoice number">
                <input
                  type="text"
                  value={draft.invoiceNumber}
                  onChange={(e) => {
                    setUsingCustomNum(true);
                    updateDraft((p) => ({ ...p, invoiceNumber: e.target.value }));
                  }}
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
              <Field label="Invoice date">
                <input
                  type="date"
                  value={draft.invoiceDate}
                  onChange={(e) => {
                    const newDate = e.target.value;
                    updateDraft((p) => ({
                      ...p,
                      invoiceDate: newDate,
                      dueDate: computeDueDate(newDate, p.paymentTerms),
                    }));
                  }}
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
              <Field label="Payment terms">
                <select
                  value={draft.paymentTerms}
                  onChange={(e) => {
                    const terms = e.target.value;
                    updateDraft((p) => ({
                      ...p,
                      paymentTerms: terms,
                      dueDate: computeDueDate(p.invoiceDate, terms),
                    }));
                  }}
                  className={inputCls}
                >
                  {PAYMENT_TERMS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {!PAYMENT_TERMS_OPTIONS.includes(draft.paymentTerms) && (
                    <option value={draft.paymentTerms}>{draft.paymentTerms}</option>
                  )}
                </select>
              </Field>
              <Field label="Currency">
                <select
                  value={draft.currency}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, currency: e.target.value as CurrencyCode }))
                  }
                  className={inputCls}
                >
                  <option value="CAD">CAD ($)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </Field>
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6">
            <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6">
              <h2 className="text-[15px] font-semibold text-neutral-900 mb-4">
                Broker information (Bill To)
              </h2>
              <div className="space-y-3.5">
                <Field label="Company name">
                  <input
                    type="text"
                    value={draft.broker.companyName}
                    placeholder="Not found on document"
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        broker: { ...p.broker, companyName: e.target.value },
                      }))
                    }
                    className={inputCls}
                  />
                </Field>
                <Field label="Address">
                  <textarea
                    rows={2}
                    value={draft.broker.address}
                    placeholder="Street, city, province/state, postal code"
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        broker: { ...p.broker, address: e.target.value },
                      }))
                    }
                    className={inputCls}
                  />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Field label="Phone">
                    <input
                      type="text"
                      value={draft.broker.phone}
                      placeholder="Not provided"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          broker: { ...p.broker, phone: e.target.value },
                        }))
                      }
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Email">
                    <input
                      type="email"
                      value={draft.broker.email}
                      placeholder="ap@broker.ca"
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          broker: { ...p.broker, email: e.target.value },
                        }))
                      }
                      className={inputCls}
                    />
                  </Field>
                </div>
              </div>
            </section>

            <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6">
              <h2 className="text-[15px] font-semibold text-neutral-900 mb-4">
                Carrier information
              </h2>
              <div className="space-y-3.5">
                <Field label="Company name">
                  <input
                    type="text"
                    value={draft.carrier.companyName}
                    placeholder="Not found on document"
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        carrier: { ...p.carrier, companyName: e.target.value },
                      }))
                    }
                    className={inputCls}
                  />
                </Field>
                <Field label="Address">
                  <textarea
                    rows={2}
                    value={draft.carrier.address}
                    placeholder="Carrier address"
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        carrier: { ...p.carrier, address: e.target.value },
                      }))
                    }
                    className={inputCls}
                  />
                </Field>
                <Field label="Contact details">
                  <input
                    type="text"
                    value={draft.carrier.contactDetails}
                    placeholder="Dispatcher, phone, or email"
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        carrier: { ...p.carrier, contactDetails: e.target.value },
                      }))
                    }
                    className={inputCls}
                  />
                </Field>
              </div>
            </section>
          </div>

          <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6">
            <h2 className="text-[15px] font-semibold text-neutral-900 mb-4">Load information</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
              <Field label="Load number">
                <input
                  type="text"
                  value={draft.load.loadNumber}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, loadNumber: e.target.value } }))
                  }
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
              <Field label="Reference / PO number">
                <input
                  type="text"
                  value={draft.load.referenceNumber}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      load: { ...p.load, referenceNumber: e.target.value },
                    }))
                  }
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
              <Field label="Trailer type">
                <input
                  type="text"
                  value={draft.load.trailerType}
                  placeholder="e.g. 53ft Dry Van"
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, trailerType: e.target.value } }))
                  }
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <Field label="Pickup location">
                <input
                  type="text"
                  value={draft.load.pickupLocation}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      load: { ...p.load, pickupLocation: e.target.value },
                    }))
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Pickup date / appointment">
                <input
                  type="text"
                  value={draft.load.pickupDate}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, pickupDate: e.target.value } }))
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Delivery location">
                <input
                  type="text"
                  value={draft.load.deliveryLocation}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      load: { ...p.load, deliveryLocation: e.target.value },
                    }))
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Delivery date / appointment">
                <input
                  type="text"
                  value={draft.load.deliveryDate}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      load: { ...p.load, deliveryDate: e.target.value },
                    }))
                  }
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
              <Field label="Commodity">
                <input
                  type="text"
                  value={draft.load.commodity}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, commodity: e.target.value } }))
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Weight">
                <input
                  type="text"
                  value={draft.load.weight}
                  placeholder="e.g. 42,000 lbs"
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, weight: e.target.value } }))
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="Dimensions">
                <input
                  type="text"
                  value={draft.load.dimensions || ''}
                  placeholder='e.g. 113" x 76" x 48"'
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, load: { ...p.load, dimensions: e.target.value } }))
                  }
                  className={inputCls}
                />
              </Field>
            </div>
          </section>

          <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-5">
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Financial breakdown ({draft.currency})
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Linehaul rate">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={draft.linehaulRate}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      linehaulRate: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
              <Field label="Fuel surcharge (FSC)">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={draft.fuelSurcharge}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      fuelSurcharge: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className={inputCls + ' font-mono tabular-nums'}
                />
              </Field>
            </div>

            <LineItemEditor
              title="Additional charges"
              items={draft.additionalCharges}
              addLabel="Add charge"
              placeholder="e.g. Detention, Layover, Extra Stop, Tarp"
              onChange={(items) => updateDraft((p) => ({ ...p, additionalCharges: items }))}
            />

            <LineItemEditor
              title="Deductions"
              items={draft.deductions}
              addLabel="Add deduction"
              placeholder="e.g. QuickPay Fee, Advance, Lumper Deduction"
              onChange={(items) => updateDraft((p) => ({ ...p, deductions: items }))}
            />
          </section>
        </div>

        {/* Right: Sticky Summary, Template Switcher & Taxes */}
        <aside className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 lg:sticky lg:top-8 space-y-5">
          <div>
            <h2 className="text-[15px] font-semibold text-neutral-900">Invoice summary</h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              {company.companyName || 'Company name not set'}
              {company.mcNumber ? ` · MC ${company.mcNumber}` : ''}
            </p>
          </div>

          <div className="pt-4 border-t border-neutral-200">
            <Field label="Invoice PDF format">
              <select
                value={draft.template || 'classic'}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, template: e.target.value as InvoiceTemplate }))
                }
                className={inputCls}
              >
                {INVOICE_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="pt-4 border-t border-neutral-200 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.taxEnabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  updateDraft((p) => ({
                    ...p,
                    taxEnabled: enabled,
                    taxRate: enabled && p.taxRate === 0 ? 5 : p.taxRate,
                    taxLabel: enabled && !p.taxLabel ? 'GST' : p.taxLabel,
                  }));
                }}
                className="mt-0.5 accent-[var(--accent-primary)] w-4 h-4 rounded"
              />
              <span className="text-sm text-neutral-800">
                Apply Canadian GST / HST
                <span className="block text-xs text-neutral-500 mt-0.5">
                  {extractionMeta?.explicitTaxMentioned
                    ? 'Explicitly mentioned on this Rate Con.'
                    : 'Only enable when tax applies and GST/HST # is valid.'}
                </span>
              </span>
            </label>

            {draft.taxEnabled && (
              <div className="space-y-3 pt-1">
                <Field label="Tax preset">
                  <select
                    value={
                      CANADIAN_TAX_PRESETS.find(
                        (pr) => pr.label === draft.taxLabel && pr.rate === draft.taxRate
                      )?.label || 'custom'
                    }
                    onChange={(e) => {
                      const preset = CANADIAN_TAX_PRESETS.find((pr) => pr.label === e.target.value);
                      if (preset) {
                        updateDraft((p) => ({
                          ...p,
                          taxEnabled: preset.rate > 0,
                          taxLabel: preset.rate > 0 ? preset.label : '',
                          taxRate: preset.rate,
                        }));
                      }
                    }}
                    className={inputCls}
                  >
                    {CANADIAN_TAX_PRESETS.filter((pr) => pr.rate > 0).map((pr) => (
                      <option key={pr.label} value={pr.label}>
                        {pr.label} — {pr.rate}% ({pr.region})
                      </option>
                    ))}
                    <option value="custom">Custom label / rate</option>
                  </select>
                </Field>

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Label">
                    <input
                      type="text"
                      value={draft.taxLabel}
                      onChange={(e) =>
                        updateDraft((p) => ({ ...p, taxLabel: e.target.value }))
                      }
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Rate (%)">
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      max="25"
                      value={draft.taxRate}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          taxRate: Math.min(25, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                      className={inputCls + ' font-mono tabular-nums'}
                    />
                  </Field>
                </div>

                {!company.gstHstNumber.trim() && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    Add your GST/HST registration number in Company Information before billing tax.
                  </p>
                )}
              </div>
            )}
          </div>

          <dl className="pt-4 border-t border-neutral-200 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-neutral-600">Subtotal</dt>
              <dd className="font-mono tabular-nums text-neutral-900">
                {formatMoney(draft.subtotal, draft.currency)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-neutral-600">
                {draft.taxEnabled && draft.taxRate > 0
                  ? `${draft.taxLabel || 'GST/HST'} (${draft.taxRate}%)`
                  : 'GST/HST'}
              </dt>
              <dd className="font-mono tabular-nums text-neutral-900">
                {draft.taxEnabled && draft.taxRate > 0
                  ? formatMoney(draft.taxAmount, draft.currency)
                  : '$0.00'}
              </dd>
            </div>
            <div className="pt-3 border-t border-neutral-200 flex justify-between items-baseline">
              <dt className="font-semibold text-neutral-900">Total payable</dt>
              <dd className="font-mono text-lg font-semibold accent-text tabular-nums">
                {formatMoney(draft.totalPayable, draft.currency)}{' '}
                <span className="text-xs font-medium text-neutral-500">{draft.currency}</span>
              </dd>
            </div>
          </dl>

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleSave('ready', true)}
              disabled={saving}
              className="w-full min-h-[44px] sm:min-h-0 accent-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {saving ? 'Generating PDF...' : 'Save & Download PDF'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('draft', false)}
              className="w-full min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer disabled:opacity-50"
            >
              Save as draft
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              Preview PDF
            </button>
          </div>
        </aside>
      </div>

      {previewOpen && (
        <InvoicePreviewModal
          invoice={{
            ...draft,
            companySnapshot: {
              companyName: company.companyName || draft.companySnapshot.companyName,
              address: company.address || draft.companySnapshot.address,
              phone: company.phone || draft.companySnapshot.phone,
              email: company.email || draft.companySnapshot.email,
              gstHstNumber: company.gstHstNumber || draft.companySnapshot.gstHstNumber,
              businessRegNumber: company.businessRegNumber || draft.companySnapshot.businessRegNumber,
              mcNumber: company.mcNumber || draft.companySnapshot.mcNumber || '',
              dotNumber: company.dotNumber || draft.companySnapshot.dotNumber || '',
              nscNumber: company.nscNumber || draft.companySnapshot.nscNumber || '',
            },
          }}
          logoDataUrl={company.logoDataUrl}
          accentTheme={accentTheme}
          onClose={() => setPreviewOpen(false)}
          onSaveAndDownload={(tpl) => handleSave('ready', true, tpl)}
          saving={saving}
        />
      )}
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 accent-border-focus';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {children}
    </label>
  );
}

function LineItemEditor({
  title,
  items,
  addLabel,
  placeholder,
  onChange,
}: {
  title: string;
  items: LineItem[];
  addLabel: string;
  placeholder: string;
  onChange: (items: LineItem[]) => void;
}) {
  const addItem = () => {
    if (items.length >= 25) return;
    onChange([...items, { description: '', amount: 0 }]);
  };

  const updateItem = (idx: number, patch: Partial<LineItem>) => {
    onChange(items.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const removeItem = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="pt-3 border-t border-neutral-100">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-xs font-semibold text-neutral-700">{title}</span>
        <button
          type="button"
          onClick={addItem}
          disabled={items.length >= 25}
          className="inline-flex items-center gap-1 text-xs font-medium accent-text hover:underline cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
          {addLabel}
        </button>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-neutral-400">None added</p>
      ) : (
        <div className="space-y-3 sm:space-y-2">
          {items.map((item, idx) => (
            <div key={idx} className="flex flex-col sm:grid sm:grid-cols-[minmax(0,1fr)_120px_36px] gap-2 sm:items-center">
              <input
                type="text"
                value={item.description}
                placeholder={placeholder}
                onChange={(e) => updateItem(idx, { description: e.target.value })}
                className={inputCls}
              />
              <div className="flex items-center gap-2 sm:contents">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={item.amount}
                  onChange={(e) =>
                    updateItem(idx, { amount: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className={inputCls + ' font-mono tabular-nums text-right'}
                />
                <button
                  type="button"
                  aria-label="Remove line item"
                  onClick={() => removeItem(idx)}
                  className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
