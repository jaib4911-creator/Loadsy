import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  PLANS_BY_ID,
  getAuthoritativePriceCad,
  type BillingCycle,
  type PlanId,
} from './src/lib/pricing.ts';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from './server/firebaseAuth.ts';
import {
  AirwallexApiError,
  createAirwallexPaymentLink,
  getAirwallexConfig,
  retrieveAirwallexPaymentLink,
  verifyAirwallexWebhookSignature,
} from './server/airwallex.ts';
import {
  cancelRecurringSubscription,
  checkAiExtractionAllowance,
  checkAndConsumeInvoiceQuota,
  confirmVerifiedPayment,
  getPendingCheckoutForUser,
  getUserBillingStatus,
  incrementAiExtractionUsage,
  reactivateRecurringSubscription,
  savePendingCheckout,
} from './server/billingStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

const aiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { code?: string }).code = 'AUTH_FAILURE';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

const EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    broker: {
      type: 'object',
      properties: {
        companyName: { type: 'string', description: 'Freight broker or customer/bill-to company issuing the rate confirmation. Empty string if missing.' },
        address: { type: 'string', description: 'Full mailing address of the broker. Empty string if missing.' },
        phone: { type: 'string', description: 'Broker phone number. Empty string if missing.' },
        email: { type: 'string', description: 'Broker billing or dispatch email. Empty string if missing.' },
      },
      required: ['companyName', 'address', 'phone', 'email'],
    },
    carrier: {
      type: 'object',
      properties: {
        companyName: { type: 'string', description: 'Trucking carrier company assigned to haul the load. Empty string if missing.' },
        address: { type: 'string', description: 'Carrier address if printed on the rate confirmation. Empty string if missing.' },
        contactDetails: { type: 'string', description: 'Carrier dispatcher/driver/phone/email contact line if printed. Empty string if missing.' },
      },
      required: ['companyName', 'address', 'contactDetails'],
    },
    load: {
      type: 'object',
      properties: {
        loadNumber: { type: 'string', description: 'Primary load / order / confirmation / trip number. Empty string if missing.' },
        referenceNumber: { type: 'string', description: 'PO, BOL, PRO, or secondary reference number. Empty string if missing.' },
        pickupLocation: { type: 'string', description: 'Pickup shipper facility name and full city/province/state address. Combine multi-stop pickups clearly separated by semicolons.' },
        deliveryLocation: { type: 'string', description: 'Delivery consignee facility name and full city/province/state address. Combine multi-stop deliveries clearly separated by semicolons.' },
        pickupDate: { type: 'string', description: 'Pickup date (and appointment time if stated). Empty string if missing.' },
        deliveryDate: { type: 'string', description: 'Delivery date (and appointment time if stated). Empty string if missing.' },
        commodity: { type: 'string', description: 'Freight commodity/cargo description. Empty string if missing.' },
        weight: { type: 'string', description: 'Cargo weight with units (e.g., 42,000 lbs or 19,050 kg). Empty string if missing.' },
        trailerType: { type: 'string', description: 'Equipment/trailer type (e.g., 53ft Dry Van, Reefer, Flatbed, Step Deck). Empty string if missing.' },
        dimensions: { type: 'string', description: 'Freight dimensions if stated (e.g., 113" x 76" x 48"). Empty string if missing.' },
        specialInstructions: { type: 'string', description: 'Temperature settings, tarps, detention rules, lumper rules, border/customs notes, or special delivery instructions. Empty string if missing.' },
      },
      required: [
        'loadNumber',
        'referenceNumber',
        'pickupLocation',
        'deliveryLocation',
        'pickupDate',
        'deliveryDate',
        'commodity',
        'weight',
        'trailerType',
        'specialInstructions',
      ],
    },
    financials: {
      type: 'object',
      properties: {
        linehaulRate: { type: 'number', description: 'Base linehaul / freight rate amount (positive number). Omit if not stated.' },
        fuelSurcharge: { type: 'number', description: 'Fuel surcharge (FSC) amount (positive number). Omit if not separately listed.' },
        additionalCharges: {
          type: 'array',
          description: 'Additional accessorial charges such as detention, layover, tarp, lumper, extra stop, border crossing, etc. Empty array if none.',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              amount: { type: 'number' },
            },
            required: ['description', 'amount'],
          },
        },
        deductions: {
          type: 'array',
          description: 'Deductions/advances/fees subtracted from payout (positive numbers representing amount deducted). Empty array if none.',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string' },
              amount: { type: 'number' },
            },
            required: ['description', 'amount'],
          },
        },
        totalAgreedAmount: { type: 'number', description: 'Total agreed all-in rate printed on the document. Omit if not stated.' },
        currency: { type: 'string', enum: ['CAD', 'USD', ''], description: 'Currency explicitly printed on the document: CAD, USD, or empty string if unstated.' },
        explicitTaxMentioned: { type: 'boolean', description: 'True ONLY if GST, HST, QST, or a sales tax amount/percentage is explicitly printed on the rate confirmation.' },
        explicitTaxLabel: { type: 'string', description: 'Exact tax label if explicitly printed (e.g., HST, GST, GST + QST), else empty string.' },
        explicitTaxRate: { type: 'number', description: 'Tax percentage explicitly printed (e.g., 13 or 5). Omit if not explicitly printed.' },
      },
      required: [
        'additionalCharges',
        'deductions',
        'currency',
        'explicitTaxMentioned',
        'explicitTaxLabel',
      ],
    },
    warnings: {
      type: 'array',
      description: 'Short factual notes if pages were blurry, partially legible, handwritten, or if totals do not reconcile.',
      items: { type: 'string' },
    },
  },
  required: ['broker', 'carrier', 'load', 'financials', 'warnings'],
};

const LineItemSchema = z.object({
  description: z.string().catch(''),
  amount: z.number().finite().min(0).catch(0),
});

const ExtractedSchema = z.object({
  broker: z.object({
    companyName: z.string().catch(''),
    address: z.string().catch(''),
    phone: z.string().catch(''),
    email: z.string().catch(''),
  }),
  carrier: z.object({
    companyName: z.string().catch(''),
    address: z.string().catch(''),
    contactDetails: z.string().catch(''),
  }),
  load: z.object({
    loadNumber: z.string().catch(''),
    referenceNumber: z.string().catch(''),
    pickupLocation: z.string().catch(''),
    deliveryLocation: z.string().catch(''),
    pickupDate: z.string().catch(''),
    deliveryDate: z.string().catch(''),
    commodity: z.string().catch(''),
    weight: z.string().catch(''),
    trailerType: z.string().catch(''),
    dimensions: z.string().optional().transform((v) => v ?? '').catch(''),
    specialInstructions: z.string().catch(''),
  }),
  financials: z.object({
    linehaulRate: z.number().finite().min(0).nullable().optional().transform((v) => v ?? null).catch(null),
    fuelSurcharge: z.number().finite().min(0).nullable().optional().transform((v) => v ?? null).catch(null),
    additionalCharges: z.array(LineItemSchema).catch([]),
    deductions: z.array(LineItemSchema).catch([]),
    totalAgreedAmount: z.number().finite().min(0).nullable().optional().transform((v) => v ?? null).catch(null),
    currency: z.enum(['CAD', 'USD', '']).catch(''),
    explicitTaxMentioned: z.boolean().catch(false),
    explicitTaxLabel: z.string().catch(''),
    explicitTaxRate: z.number().finite().min(0).max(25).nullable().optional().transform((v) => v ?? null).catch(null),
  }),
  warnings: z.array(z.string()).catch([]),
});

const BrokerContextHintSchema = z.object({
  companyName: z.string().max(160).catch(''),
  aliases: z.array(z.string().max(160)).max(6).catch([]),
  email: z.string().max(160).catch(''),
  preferredCurrency: z.enum(['CAD', 'USD']).optional().catch(undefined),
  extractionHints: z.array(z.string().max(200)).max(8).catch([]),
});

type BrokerContextHint = z.infer<typeof BrokerContextHintSchema>;

function parseBrokerContext(raw: unknown): BrokerContextHint[] {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];
  const parsed: BrokerContextHint[] = [];
  for (const item of candidate.slice(0, 20)) {
    const res = BrokerContextHintSchema.safeParse(item);
    if (res.success && res.data.companyName.trim()) {
      parsed.push(res.data);
    }
  }
  return parsed;
}

function formatBrokerContextPrompt(hints: BrokerContextHint[]): string {
  if (!hints.length) return '';
  const lines = hints.map((b) => {
    const parts: string[] = [`- ${b.companyName}`];
    if (b.aliases.length) parts.push(`aliases: ${b.aliases.join(', ')}`);
    if (b.email) parts.push(`verified billing email: ${b.email}`);
    if (b.preferredCurrency) parts.push(`typical currency: ${b.preferredCurrency}`);
    if (b.extractionHints.length) parts.push(`notes: ${b.extractionHints.slice(0, 5).join('; ')}`);
    return parts.join(' | ');
  });
  return `\n\nKnown brokers from this carrier's past saved invoices (use ONLY to recognize recurring brokers, normalize their canonical company name, and avoid repeating past extraction mistakes—NEVER copy load numbers, routes, dates, or dollar rates from memory):\n${lines.join('\n')}`;
}

const SYSTEM_INSTRUCTION = `You are a precision Canadian trucking document extraction engine.
Read every page of the uploaded Rate Confirmation (digital PDF, scanned PDF, multi-page PDF, or image) carefully.
Strict rules:
1. NEVER invent, guess, or fabricate missing values. If a field is not explicitly present on the document, return "" for strings and null for numbers.
2. Carefully separate the Broker (the party issuing the Rate Confirmation / paying the invoice / Bill To) from the Carrier (the trucking company assigned to haul the freight) and from Shipper/Consignee facilities.
3. For financial fields, extract exact dollar figures without currency symbols. If only a single "All-In Rate" or "Flat Rate" is stated without a separate linehaul vs fuel breakdown, place that amount in linehaulRate and also in totalAgreedAmount, and leave fuelSurcharge as null.
4. Capture accessorials (detention, layover, tarp, extra stop, border fee, lumper, waiting time) in additionalCharges, and advances/quickpay/broker fees in deductions as positive numbers.
5. Set explicitTaxMentioned to true ONLY if GST, HST, QST, or a sales tax percentage/line is actually printed on the Rate Confirmation. Do NOT assume or invent Canadian taxes.
6. Set currency to "CAD" or "USD" only if clearly stated (e.g., "CAD", "CDN", "C$", "USD", "US$"). If ambiguous or unstated (e.g., bare "$"), return "".
7. Note any blurry, cut-off, handwritten, or conflicting values in warnings.`;

function detectRealFileType(buffer: Buffer, declaredMime: string, originalName: string): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buffer.length < 12) return null;

  // PDF magic header (%PDF-)
  const pdfHeader = buffer.subarray(0, 1024).toString('latin1');
  if (pdfHeader.includes('%PDF-')) {
    return 'application/pdf';
  }

  // JPEG magic bytes (FF D8 FF)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG magic bytes (89 50 4E 47 0D 0A 1A 0A)
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP magic bytes (RIFF....WEBP)
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  const ext = path.extname(originalName).toLowerCase();
  if (declaredMime === 'application/pdf' || ext === '.pdf') {
    // Declared PDF but missing %PDF- header -> invalid PDF
    return null;
  }

  return null;
}

function isSparselyExtracted(data: z.infer<typeof ExtractedSchema>): boolean {
  const filled = [
    data.broker.companyName,
    data.load.loadNumber,
    data.load.pickupLocation,
    data.load.deliveryLocation,
    data.financials.linehaulRate !== null ? String(data.financials.linehaulRate) : '',
    data.financials.totalAgreedAmount !== null ? String(data.financials.totalAgreedAmount) : '',
  ].filter((v) => v.trim().length > 0).length;
  return filled < 2;
}

function computeMissingFields(data: z.infer<typeof ExtractedSchema>): string[] {
  const missing: string[] = [];
  if (!data.broker.companyName.trim()) missing.push('Broker company name');
  if (!data.load.loadNumber.trim()) missing.push('Load number');
  if (!data.load.pickupLocation.trim()) missing.push('Pickup location');
  if (!data.load.deliveryLocation.trim()) missing.push('Delivery location');
  if (data.financials.linehaulRate === null && data.financials.totalAgreedAmount === null) {
    missing.push('Linehaul / total rate');
  }
  if (!data.financials.currency) missing.push('Currency (CAD / USD)');
  return missing;
}

function parseJsonResponse(rawText: string | undefined): unknown {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned) {
    throw new Error('EMPTY_MODEL_RESPONSE');
  }
  return JSON.parse(cleaned);
}

const FREE_EXTRACTION_MODELS: Array<{
  model: string;
  thinkingLevel: 'minimal' | 'low';
}> = [
  { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
  { model: 'gemini-helium', thinkingLevel: 'minimal' },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
];

const modelCooldownUntil = new Map<string, number>();

interface CachedExtraction {
  extracted: z.infer<typeof ExtractedSchema>;
  extractionMethod: 'gemini-multimodal' | 'gemini-ocr-fallback';
}

const extractionCache = new Map<string, CachedExtraction>();
const MAX_EXTRACTION_CACHE = 40;

function parseRetryCooldownMs(message: string): number {
  const match = message.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (match && (match[1] || match[2] || match[3])) {
    const hours = Number(match[1] || 0);
    const mins = Number(match[2] || 0);
    const secs = Number(match[3] || 0);
    const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (totalMs > 0) {
      return Math.min(totalMs, 12 * 60 * 60 * 1000);
    }
  }
  return 10 * 60 * 1000;
}

function isQuotaError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const statusHint = (error as { status?: number })?.status;
  const lower = raw.toLowerCase();
  return (
    statusHint === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function isModelUnavailableError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const statusHint = (error as { status?: number })?.status;
  const lower = raw.toLowerCase();
  return statusHint === 404 || lower.includes('not_found') || lower.includes('not found');
}

async function runGeminiExtraction(params: {
  base64: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  ocrFallback: boolean;
  brokerContext: BrokerContextHint[];
}) {
  const ai = aiClient();
  const basePrompt = params.ocrFallback
    ? 'Perform careful character-by-character OCR across every page, rotated table, stamp, and scanned header of this Canadian trucking Rate Confirmation. Extract broker information, carrier information, load details, pickup/delivery addresses and dates, commodity, weight, trailer type, special instructions, and every rate/charge/deduction/total/currency/tax value. Never invent missing values.'
    : 'Extract all broker information, carrier information, load information, and financial details from this Canadian trucking Rate Confirmation document into the structured JSON schema. Never invent missing values.';
  const promptText = `${basePrompt}${formatBrokerContextPrompt(params.brokerContext)}`;

  const contentBlock =
    params.mimeType === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: params.mimeType,
          data: params.base64,
        }
      : {
          type: 'image' as const,
          mime_type: params.mimeType,
          data: params.base64,
        };

  const now = Date.now();
  const available = FREE_EXTRACTION_MODELS.filter(
    (entry) => (modelCooldownUntil.get(entry.model) ?? 0) <= now
  );
  // If all models are on cooldown, still try the one closest to reset in case API key/tier changed
  const candidates =
    available.length > 0
      ? available
      : [...FREE_EXTRACTION_MODELS].sort(
          (a, b) => (modelCooldownUntil.get(a.model) ?? 0) - (modelCooldownUntil.get(b.model) ?? 0)
        );

  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model: candidate.model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          contentBlock,
          { type: 'text', text: promptText },
        ],
        generation_config: {
          thinking_level: candidate.thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EXTRACTION_JSON_SCHEMA,
        },
        store: false,
      });

      const parsed = parseJsonResponse(interaction.output_text);
      return ExtractedSchema.parse(parsed);
    } catch (err) {
      lastError = err;
      if (isQuotaError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        const cooldownMs = parseRetryCooldownMs(msg);
        modelCooldownUntil.set(candidate.model, Date.now() + cooldownMs);
        console.warn(
          `Model ${candidate.model} hit rate limit; trying next available model.`
        );
        continue;
      }
      if (isModelUnavailableError(err)) {
        modelCooldownUntil.set(candidate.model, Date.now() + 60 * 60 * 1000);
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error('RESOURCE_EXHAUSTED: All extraction models are temporarily rate limited.');
}

function classifyError(error: unknown): {
  status: number;
  code: string;
  message: string;
  detail: string;
  retryable: boolean;
} {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const statusHint = (error as { status?: number; code?: string | number })?.status;
  const codeHint = (error as { code?: string | number })?.code;
  const lower = rawMessage.toLowerCase();

  if (codeHint === 'AUTH_FAILURE' || statusHint === 401 || statusHint === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('api key')) {
    return {
      status: 401,
      code: 'AUTH_FAILURE',
      message: 'Document AI authentication failed.',
      detail: 'Please verify your GEMINI_API_KEY configuration in Settings > Secrets and try again.',
      retryable: false,
    };
  }

  if (statusHint === 429 || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'Daily free AI extraction quota reached.',
      detail: 'All free-tier Gemini models have reached their daily request limit on the current API key. You can enter invoice details manually right now, wait for quota reset, or attach a billing-enabled Gemini API key in Settings > Secrets.',
      retryable: true,
    };
  }

  if (lower.includes('invalid') && lower.includes('pdf') || lower.includes('encrypted') || lower.includes('corrupt')) {
    return {
      status: 400,
      code: 'INVALID_PDF',
      message: 'This PDF could not be read.',
      detail: 'The PDF appears corrupted, password-protected, or unreadable. Re-export it or upload clear page images (JPG/PNG/WEBP).',
      retryable: false,
    };
  }

  if (lower.includes('fetch') || lower.includes('network') || lower.includes('timeout') || lower.includes('econnreset') || lower.includes('enotfound')) {
    return {
      status: 503,
      code: 'NETWORK_ERROR',
      message: 'Network connection error while contacting document extraction service.',
      detail: 'Check your connection and retry the upload.',
      retryable: true,
    };
  }

  if (lower.includes('empty_model_response') || error instanceof SyntaxError) {
    return {
      status: 422,
      code: 'OCR_FAILURE',
      message: 'Could not extract structured data from this document.',
      detail: 'The document text may be too blurry, skewed, or handwritten. Try uploading a sharper scan or a digital PDF.',
      retryable: true,
    };
  }

  return {
    status: 500,
    code: 'OCR_FAILURE',
    message: 'Document extraction failed.',
    detail: 'Unable to parse the uploaded document right now. Please try again or upload a clearer copy.',
    retryable: true,
  };
}

function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  return new Promise((resolve, reject) => {
    const attempt = (n: number) => {
      fn()
        .then(resolve)
        .catch((err) => {
          const classified = classifyError(err);
          if (!classified.retryable || n >= maxRetries || classified.code === 'QUOTA_EXCEEDED') {
            reject(err);
            return;
          }
          const delay = 700 * Math.pow(2, n);
          setTimeout(() => attempt(n + 1), delay);
        });
    };
    attempt(0);
  });
}

interface RawBodyRequest extends express.Request {
  rawBody?: string;
}

const CheckoutRequestSchema = z.object({
  planId: z.enum(['solo', 'pro', 'fleet', 'infinite']),
  billingCycle: z.enum(['monthly', 'annual', 'lifetime']),
});

const VerifyCheckoutSchema = z.object({
  paymentLinkId: z.string().regex(/^[a-zA-Z0-9_-]{4,120}$/).optional(),
});

async function authenticateRequest(
  req: express.Request,
  res: express.Response
): Promise<VerifiedFirebaseUser | null> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      code: 'AUTH_FAILURE',
      message: 'Authentication required.',
      detail: 'Please sign in with your verified Loadsy account to continue.',
      retryable: false,
    });
    return null;
  }
  try {
    return await verifyFirebaseIdToken(token);
  } catch (err) {
    res.status(401).json({
      code: 'AUTH_FAILURE',
      message: 'Your session could not be verified.',
      detail: err instanceof Error ? err.message : 'Please refresh and sign in again.',
      retryable: false,
    });
    return null;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    express.json({
      limit: '28mb',
      verify: (req, _res, buf) => {
        if (buf && buf.length > 0) {
          (req as RawBodyRequest).rawBody = buf.toString('utf8');
        }
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ ok: true });
  });

  // ---- Billing, Subscription & Usage Management Routes ----

  app.get('/api/billing/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;
    try {
      const snapshot = await getUserBillingStatus(authUser.uid, authUser.email);
      res.json(snapshot);
    } catch (err) {
      console.error('Billing status error:', err instanceof Error ? err.message : err);
      res.status(500).json({ message: 'Unable to load subscription status.' });
    }
  });

  app.post('/api/billing/create-checkout', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const parsed = CheckoutRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_PLAN',
        message: 'Invalid plan or billing cycle selected.',
      });
      return;
    }

    const { planId, billingCycle } = parsed.data;
    const expectedPriceCad = getAuthoritativePriceCad(planId, billingCycle);
    if (expectedPriceCad === null) {
      res.status(400).json({
        code: 'INVALID_PLAN',
        message: 'Selected plan and billing cycle combination is not available.',
      });
      return;
    }

    const current = await getUserBillingStatus(authUser.uid, authUser.email);
    if (current.isLifetime) {
      res.status(409).json({
        code: 'ALREADY_LIFETIME',
        message: 'Your account already has Loadsy Infinite Lifetime access.',
      });
      return;
    }

    if (
      current.planId === planId &&
      current.billingCycle === billingCycle &&
      current.status === 'active'
    ) {
      res.status(409).json({
        code: 'ALREADY_ON_PLAN',
        message: `You are already subscribed to ${PLANS_BY_ID[planId].name} (${billingCycle}).`,
      });
      return;
    }

    const awxConfig = getAirwallexConfig();
    if (!awxConfig.configured) {
      res.status(503).json({
        code: 'PROCESSOR_NOT_CONFIGURED',
        message: 'Airwallex checkout is not connected on this server yet.',
        detail:
          'Add AIRWALLEX_CLIENT_ID, AIRWALLEX_API_KEY, and AIRWALLEX_WEBHOOK_SECRET in your server environment variables to activate live CAD payments.',
      });
      return;
    }

    const plan = PLANS_BY_ID[planId];
    const checkoutId = `chk_${crypto.randomBytes(10).toString('hex')}`;
    const cycleLabel =
      billingCycle === 'lifetime'
        ? 'One-Time Lifetime Access'
        : billingCycle === 'annual'
          ? 'Annual Subscription'
          : 'Monthly Subscription';

    try {
      const link = await createAirwallexPaymentLink({
        checkoutId,
        userId: authUser.uid,
        userEmail: authUser.email,
        planId,
        billingCycle,
        title: `Loadsy ${plan.name} (${cycleLabel})`,
        description: `${plan.tagline} Billed in Canadian Dollars (CAD). Applicable taxes may apply.`,
        amountCad: expectedPriceCad,
      });

      const snapshot = await savePendingCheckout(authUser.uid, authUser.email, {
        checkoutId,
        paymentLinkId: link.id,
        planId,
        billingCycle,
        amountCad: expectedPriceCad,
        createdAt: new Date().toISOString(),
        checkoutUrl: link.url,
      });

      res.json({
        checkoutId,
        paymentLinkId: link.id,
        checkoutUrl: link.url,
        amountCad: expectedPriceCad,
        currency: 'CAD',
        billing: snapshot,
      });
    } catch (err) {
      console.error('Airwallex create-checkout error:', err instanceof Error ? err.message : err);
      let detail = 'Please verify your Airwallex API credentials or try again in a moment.';
      if (err instanceof AirwallexApiError) {
        if (err.httpStatus === 401) {
          detail = `Airwallex rejected your credentials in "${err.environment}" (${err.airwallexCode || '401'}: ${err.message}). Check AIRWALLEX_ENV, AIRWALLEX_CLIENT_ID, AIRWALLEX_API_KEY, and set AIRWALLEX_ACCOUNT_ID if using an org-scoped key.`;
        } else if (err.httpStatus === 403) {
          detail = `Airwallex denied access (403) in "${err.environment}": ${err.message}. Ensure your Scoped API Key has Payments → Payment Acceptance Write and Payment Links Write permissions.`;
        } else {
          detail = `Airwallex error (${err.httpStatus}${err.airwallexCode ? ` / ${err.airwallexCode}` : ''}) in "${err.environment}": ${err.message}`;
        }
      }
      res.status(502).json({
        code: 'CHECKOUT_ERROR',
        message: 'Could not start Airwallex checkout right now.',
        detail,
      });
    }
  });

  app.post('/api/billing/verify-checkout', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const parsed = VerifyCheckoutSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ message: 'Invalid payment reference.' });
      return;
    }

    const pending = getPendingCheckoutForUser(authUser.uid);
    const targetLinkId = parsed.data.paymentLinkId || pending?.paymentLinkId;

    if (!targetLinkId) {
      res.status(404).json({
        code: 'NO_PENDING_CHECKOUT',
        message: 'No pending Airwallex payment found to verify.',
      });
      return;
    }

    if (!getAirwallexConfig().configured) {
      res.status(503).json({
        code: 'PROCESSOR_NOT_CONFIGURED',
        message: 'Airwallex is not configured on this server.',
      });
      return;
    }

    try {
      const link = await retrieveAirwallexPaymentLink(targetLinkId);
      const meta = link.metadata || {};

      // Enforce strict ownership match (prevent IDOR across user accounts)
      const metaUserId = (meta.user_id || '').trim();
      const ownsPending = pending && pending.paymentLinkId === link.id;
      if (metaUserId !== authUser.uid && !ownsPending) {
        res.status(403).json({
          code: 'FORBIDDEN',
          message: 'This payment reference does not belong to your account.',
        });
        return;
      }

      const normalizedStatus = String(link.status || '').toUpperCase();
      if (normalizedStatus !== 'PAID' && normalizedStatus !== 'SUCCEEDED') {
        const snapshot = await getUserBillingStatus(authUser.uid, authUser.email);
        res.json({
          confirmed: false,
          paymentStatus: normalizedStatus || 'UNPAID',
          message:
            'Payment has not been confirmed by Airwallex yet. Complete checkout first, then click Verify payment again.',
          billing: snapshot,
        });
        return;
      }

      const planId = (meta.plan_id || pending?.planId) as Exclude<PlanId, 'free'> | undefined;
      const billingCycle = (meta.billing_cycle || pending?.billingCycle) as BillingCycle | undefined;
      if (!planId || !billingCycle) {
        res.status(422).json({ message: 'Payment metadata is incomplete.' });
        return;
      }

      const expectedPriceCad = getAuthoritativePriceCad(planId, billingCycle);
      if (
        expectedPriceCad === null ||
        String(link.currency || '').toUpperCase() !== 'CAD' ||
        Number(link.amount) + 0.005 < expectedPriceCad
      ) {
        res.status(422).json({
          code: 'AMOUNT_MISMATCH',
          message: 'Confirmed payment amount or currency does not match the selected CAD plan.',
        });
        return;
      }

      const { alreadyProcessed, snapshot } = await confirmVerifiedPayment({
        userId: authUser.uid,
        email: authUser.email,
        planId,
        billingCycle,
        amountCad: Number(link.amount),
        providerReference: link.id,
      });

      res.json({
        confirmed: true,
        alreadyProcessed,
        message: alreadyProcessed
          ? 'Payment was already confirmed and your plan is active.'
          : `${PLANS_BY_ID[planId].name} is now active on your account.`,
        billing: snapshot,
      });
    } catch (err) {
      console.error('Airwallex verify-checkout error:', err instanceof Error ? err.message : err);
      res.status(502).json({
        code: 'VERIFY_ERROR',
        message: 'Could not verify payment with Airwallex right now. Please try again shortly.',
      });
    }
  });

  app.post('/api/billing/cancel', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const result = await cancelRecurringSubscription(authUser.uid, authUser.email);
    if (!result.ok) {
      res.status(400).json({ message: result.error, billing: result.snapshot });
      return;
    }
    res.json({
      message:
        'Subscription scheduled to cancel at the end of your current billing period. Your saved invoices remain intact.',
      billing: result.snapshot,
    });
  });

  app.post('/api/billing/reactivate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const result = await reactivateRecurringSubscription(authUser.uid, authUser.email);
    if (!result.ok) {
      res.status(400).json({ message: result.error, billing: result.snapshot });
      return;
    }
    res.json({
      message: 'Your subscription has been reactivated.',
      billing: result.snapshot,
    });
  });

  app.post('/api/billing/consume-invoice', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const { allowed, snapshot } = await checkAndConsumeInvoiceQuota(authUser.uid, authUser.email);
    if (!allowed) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        message: `You have reached your ${snapshot.planName} monthly limit of ${snapshot.usage.invoicesLimit} invoices.`,
        detail:
          'Upgrade your plan to continue creating invoices this month, or wait for your automatic monthly reset.',
        billing: snapshot,
      });
      return;
    }
    res.json({ allowed: true, billing: snapshot });
  });

  // Airwallex Server-to-Server Webhook (HMAC-SHA256 verified, replay-protected, idempotent)
  app.post('/api/airwallex/webhook', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawBody = (req as RawBodyRequest).rawBody;
    const verification = verifyAirwallexWebhookSignature({
      signatureHeader: req.headers['x-signature'] as string | undefined,
      timestampHeader: req.headers['x-timestamp'] as string | undefined,
      rawBody,
    });

    if (!verification.ok) {
      console.warn('Rejected Airwallex webhook:', verification.reason);
      res.status(401).json({ received: false, error: 'Invalid webhook signature.' });
      return;
    }

    const event = (req.body || {}) as {
      id?: string;
      name?: string;
      data?: {
        object?: {
          id?: string;
          status?: string;
          amount?: number;
          currency?: string;
          payment_link_id?: string;
          metadata?: Record<string, string>;
        };
      };
    };

    const eventId = typeof event.id === 'string' ? event.id.trim() : '';
    const eventName = typeof event.name === 'string' ? event.name.trim().toLowerCase() : '';
    const obj = event.data?.object;

    if (
      (eventName === 'payment_link.paid' || eventName === 'payment_intent.succeeded') &&
      obj &&
      typeof obj === 'object'
    ) {
      const meta = obj.metadata || {};
      const userId = typeof meta.user_id === 'string' ? meta.user_id.trim() : '';
      const planId = meta.plan_id as Exclude<PlanId, 'free'> | undefined;
      const billingCycle = meta.billing_cycle as BillingCycle | undefined;
      const currency = String(obj.currency || '').toUpperCase();
      const amount = Number(obj.amount);
      const providerRef = String(obj.payment_link_id || obj.id || eventId).trim();

      if (userId && planId && billingCycle && providerRef) {
        const expectedPriceCad = getAuthoritativePriceCad(planId, billingCycle);
        if (
          expectedPriceCad !== null &&
          currency === 'CAD' &&
          Number.isFinite(amount) &&
          amount + 0.005 >= expectedPriceCad
        ) {
          try {
            await confirmVerifiedPayment({
              userId,
              email: typeof meta.user_email === 'string' ? meta.user_email : '',
              planId,
              billingCycle,
              amountCad: amount,
              providerReference: providerRef,
              webhookEventId: eventId || undefined,
            });
          } catch (err) {
            console.error('Webhook fulfillment error:', err instanceof Error ? err.message : err);
            res.status(500).json({ received: false });
            return;
          }
        } else {
          console.warn('Ignored Airwallex webhook with mismatched CAD amount/currency.', {
            eventId,
            planId,
            billingCycle,
            currency,
            amount,
          });
        }
      }
    }

    res.json({ received: true });
  });

  app.post('/api/extract-rate-confirmation', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const authUser = await authenticateRequest(req, res);
    if (!authUser) return;

    const allowance = await checkAiExtractionAllowance(authUser.uid, authUser.email);
    if (!allowance.allowed) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        message: `Monthly AI extraction limit reached (${allowance.snapshot.usage.aiExtractionsUsed}/${allowance.snapshot.usage.aiExtractionsLimit}).`,
        detail:
          'Upgrade your Loadsy plan for a higher monthly AI document extraction allowance, or enter invoice details manually if you have invoice quota remaining.',
        retryable: false,
        billing: allowance.snapshot,
      });
      return;
    }

    const isJsonBody = req.is('application/json');
    const handleBuffer = async (
      fileBuffer: Buffer,
      fileMime: string,
      fileName: string,
      brokerContext: BrokerContextHint[]
    ) => {
      if (!fileBuffer || fileBuffer.length === 0) {
        res.status(400).json({
          code: 'EMPTY_FILE',
          message: 'No readable file was received.',
          detail: 'Select a non-empty PDF, JPG, JPEG, PNG, or WEBP Rate Confirmation document.',
          retryable: false,
        });
        return;
      }

      if (fileBuffer.length > MAX_FILE_SIZE_BYTES) {
        res.status(413).json({
          code: 'FILE_TOO_LARGE',
          message: 'File exceeds the 20 MB limit.',
          detail: 'Compress the PDF or upload individual pages under 20 MB.',
          retryable: false,
        });
        return;
      }

      const ext = path.extname(fileName || '').toLowerCase();
      const allowedExts = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
      if (!ALLOWED_MIME_TYPES.has(fileMime) && !allowedExts.has(ext)) {
        res.status(400).json({
          code: 'UNSUPPORTED_FORMAT',
          message: 'Unsupported file format.',
          detail: 'Supported formats are PDF, JPG, JPEG, PNG, and WEBP.',
          retryable: false,
        });
        return;
      }

      const verifiedMime = detectRealFileType(fileBuffer, fileMime, fileName || '');
      if (!verifiedMime) {
        const isPdfAttempt = fileMime === 'application/pdf' || ext === '.pdf';
        res.status(400).json({
          code: isPdfAttempt ? 'INVALID_PDF' : 'UNSUPPORTED_FORMAT',
          message: isPdfAttempt
            ? 'Invalid or corrupted PDF file.'
            : 'File content does not match a supported format.',
          detail: isPdfAttempt
            ? 'The uploaded file does not contain a valid PDF header. Please verify the file opens properly and try again.'
            : 'Upload a genuine PDF, JPG, JPEG, PNG, or WEBP document.',
          retryable: false,
        });
        return;
      }

      const base64 = fileBuffer.toString('base64');
      const cacheKey = crypto
        .createHash('sha256')
        .update(fileBuffer)
        .update(JSON.stringify(brokerContext))
        .digest('hex');

      try {
        let extracted: z.infer<typeof ExtractedSchema>;
        let extractionMethod: 'gemini-multimodal' | 'gemini-ocr-fallback' = 'gemini-multimodal';

        const cached = extractionCache.get(cacheKey);
        if (cached) {
          extracted = cached.extracted;
          extractionMethod = cached.extractionMethod;
        } else {
          extracted = await withRetry(
            () => runGeminiExtraction({ base64, mimeType: verifiedMime, ocrFallback: false, brokerContext }),
            1
          );

          // OCR-focused fallback pass if initial extraction returned very sparse data
          if (isSparselyExtracted(extracted)) {
            try {
              const fallbackResult = await runGeminiExtraction({
                base64,
                mimeType: verifiedMime,
                ocrFallback: true,
                brokerContext,
              });
              if (!isSparselyExtracted(fallbackResult)) {
                extracted = fallbackResult;
                extractionMethod = 'gemini-ocr-fallback';
              } else {
                extractionMethod = 'gemini-ocr-fallback';
              }
            } catch {
              // Keep first extraction result if fallback pass errors transiently
            }
          }

          if (!isSparselyExtracted(extracted)) {
            if (extractionCache.size >= MAX_EXTRACTION_CACHE) {
              const oldestKey = extractionCache.keys().next().value;
              if (oldestKey) extractionCache.delete(oldestKey);
            }
            extractionCache.set(cacheKey, { extracted, extractionMethod });
          }
        }

        const missingFields = computeMissingFields(extracted);
        if (isSparselyExtracted(extracted)) {
          res.status(422).json({
            code: 'MISSING_INFO',
            message: 'Very little freight billing data could be found in this document.',
            detail: 'Make sure the file is a legible Rate Confirmation showing broker details, load number, pickup/delivery locations, and agreed rate.',
            retryable: true,
          });
          return;
        }

        const updatedBilling = await incrementAiExtractionUsage(authUser.uid, authUser.email);

        res.json({
          broker: extracted.broker,
          carrier: extracted.carrier,
          load: extracted.load,
          financials: {
            ...extracted.financials,
            additionalCharges: extracted.financials.additionalCharges.slice(0, 25),
            deductions: extracted.financials.deductions.slice(0, 25),
          },
          extractionMethod,
          missingFields,
          warnings: extracted.warnings,
          billing: updatedBilling,
        });
      } catch (err) {
        const classified = classifyError(err);
        console.error('Rate confirmation extraction error:', classified.code, err instanceof Error ? err.message : err);
        res.status(classified.status).json({
          code: classified.code,
          message: classified.message,
          detail: classified.detail,
          retryable: classified.retryable,
        });
      }
    };

    if (isJsonBody) {
      const body = (req.body || {}) as {
        dataBase64?: unknown;
        mimeType?: unknown;
        fileName?: unknown;
        brokerContext?: unknown;
      };
      if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim()) {
        res.status(400).json({
          code: 'EMPTY_FILE',
          message: 'No readable file was received.',
          detail: 'Select a non-empty PDF, JPG, JPEG, PNG, or WEBP Rate Confirmation document.',
          retryable: false,
        });
        return;
      }
      const buf = Buffer.from(body.dataBase64, 'base64');
      const brokerContext = parseBrokerContext(body.brokerContext);
      void handleBuffer(
        buf,
        typeof body.mimeType === 'string' ? body.mimeType : '',
        typeof body.fileName === 'string' ? body.fileName : 'rate-confirmation.pdf',
        brokerContext
      );
      return;
    }

    upload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            code: 'FILE_TOO_LARGE',
            message: 'File exceeds the 20 MB limit.',
            detail: 'Compress the PDF or upload individual pages under 20 MB.',
            retryable: false,
          });
          return;
        }
        res.status(400).json({
          code: 'UNSUPPORTED_FORMAT',
          message: 'Upload could not be processed.',
          detail: uploadErr instanceof Error ? uploadErr.message : 'Please select a valid PDF, JPG, JPEG, PNG, or WEBP file.',
          retryable: false,
        });
        return;
      }
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({
          code: 'EMPTY_FILE',
          message: 'No readable file was received.',
          detail: 'Select a non-empty PDF, JPG, JPEG, PNG, or WEBP Rate Confirmation document.',
          retryable: false,
        });
        return;
      }
      const brokerContext = parseBrokerContext((req.body as { brokerContext?: unknown } | undefined)?.brokerContext);
      void handleBuffer(file.buffer, file.mimetype, file.originalname || '', brokerContext);
    });
  });

  // Always return JSON for unknown /api/* routes or Express errors on /api/*
  app.use('/api', (_req, res) => {
    res.status(404).json({
      code: 'NETWORK_ERROR',
      message: 'API route not found.',
      retryable: false,
    });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status = (err as { status?: number })?.status || 500;
      res.status(status).json({
        code: status === 413 ? 'FILE_TOO_LARGE' : 'OCR_FAILURE',
        message: status === 413 ? 'File exceeds the 20 MB limit.' : 'Upload could not be processed.',
        detail: err instanceof Error ? err.message : 'Please retry the upload.',
        retryable: status >= 500,
      });
      return;
    }
    next(err);
  });

  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const publicPath = path.resolve(__dirname, 'public');
    if (fs.existsSync(publicPath)) {
      app.use(express.static(publicPath));
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Loadsy server running on port ${port}`);
  });
  // Prevent proxy/load-balancer ECONNRESET on idle keep-alive sockets
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 120000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
