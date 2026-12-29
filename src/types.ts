export type CurrencyCode = 'CAD' | 'USD';

export type AccentTheme = 'burgundy' | 'navy' | 'forest' | 'slate';

export type InvoiceTemplate = 'classic' | 'modern' | 'ledger' | 'executive';

export type InvoiceStatus = 'ready' | 'draft';

export type AppSection = 'generate' | 'history' | 'merge' | 'company' | 'billing';

export interface LineItem {
  description: string;
  amount: number;
}

export interface BrokerInfo {
  companyName: string;
  address: string;
  phone: string;
  email: string;
}

export interface CarrierInfo {
  companyName: string;
  address: string;
  contactDetails: string;
}

export interface LoadInfo {
  loadNumber: string;
  referenceNumber: string;
  pickupLocation: string;
  deliveryLocation: string;
  pickupDate: string;
  deliveryDate: string;
  commodity: string;
  weight: string;
  trailerType: string;
  dimensions?: string;
  specialInstructions: string;
}

export interface CompanySnapshot {
  companyName: string;
  address: string;
  phone: string;
  email: string;
  gstHstNumber: string;
  businessRegNumber: string;
  mcNumber?: string;
  dotNumber?: string;
  nscNumber?: string;
  // Legacy optional fields retained for previously saved invoices
  bankName?: string;
  accountDetails?: string;
  paymentInstructions?: string;
}

export interface CompanyProfile extends CompanySnapshot {
  ownerId: string;
  logoDataUrl: string;
  defaultTemplate?: InvoiceTemplate;
  defaultPaymentTerms: string;
  defaultCurrency: CurrencyCode;
  defaultTaxEnabled: boolean;
  defaultTaxLabel: string;
  defaultTaxRate: number;
  invoicePrefix: string;
  nextInvoiceSequence: number;
  invoicesCreatedCount?: number;
  accentTheme?: AccentTheme;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InvoiceRecord {
  id?: string;
  ownerId: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  paymentTerms: string;
  currency: CurrencyCode;
  status?: InvoiceStatus;
  template?: InvoiceTemplate;
  broker: BrokerInfo;
  carrier: CarrierInfo;
  load: LoadInfo;
  linehaulRate: number;
  fuelSurcharge: number;
  additionalCharges: LineItem[];
  deductions: LineItem[];
  subtotal: number;
  taxEnabled: boolean;
  taxLabel: string;
  taxRate: number;
  taxAmount: number;
  totalPayable: number;
  notes: string;
  companySnapshot: CompanySnapshot;
  sourceFileName: string;
  sourceSha256: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExtractedRateCon {
  broker: BrokerInfo;
  carrier: CarrierInfo;
  load: LoadInfo;
  financials: {
    linehaulRate: number | null;
    fuelSurcharge: number | null;
    additionalCharges: LineItem[];
    deductions: LineItem[];
    totalAgreedAmount: number | null;
    currency: '' | CurrencyCode;
    explicitTaxLabel: string;
    explicitTaxRate: number | null;
    explicitTaxMentioned: boolean;
  };
  extractionMethod: 'gemini-multimodal' | 'gemini-ocr-fallback';
  missingFields: string[];
  warnings: string[];
}

export interface ExtractionApiError {
  code:
    | 'INVALID_PDF'
    | 'UNSUPPORTED_FORMAT'
    | 'FILE_TOO_LARGE'
    | 'QUOTA_EXCEEDED'
    | 'PLAN_LIMIT_REACHED'
    | 'AUTH_FAILURE'
    | 'OCR_FAILURE'
    | 'MISSING_INFO'
    | 'NETWORK_ERROR'
    | 'EMPTY_FILE';
  message: string;
  detail?: string;
  retryable: boolean;
}

export interface BillingUsageSnapshot {
  periodKey: string;
  resetsAt: string;
  invoicesUsed: number;
  invoicesLimit: number | null;
  invoicesWarningLevel: 'ok' | 'warning' | 'reached';
  aiExtractionsUsed: number;
  aiExtractionsLimit: number;
  aiWarningLevel: 'ok' | 'warning' | 'reached';
}

export interface PaymentHistoryEntry {
  id: string;
  provider: 'airwallex';
  providerReference: string;
  planId: 'solo' | 'pro' | 'fleet' | 'infinite';
  planName: string;
  billingCycle: 'monthly' | 'annual' | 'lifetime';
  amountCad: number;
  currency: 'CAD';
  status: 'paid' | 'refunded';
  paidAt: string;
}

export interface PendingCheckoutSummary {
  checkoutId: string;
  paymentLinkId: string;
  planId: 'solo' | 'pro' | 'fleet' | 'infinite';
  billingCycle: 'monthly' | 'annual' | 'lifetime';
  amountCad: number;
  createdAt: string;
  checkoutUrl: string;
}

export interface BillingStatusSnapshot {
  planId: 'free' | 'solo' | 'pro' | 'fleet' | 'infinite';
  planName: string;
  status: 'free' | 'active' | 'canceling' | 'expired';
  billingCycle: 'monthly' | 'annual' | 'lifetime' | null;
  isLifetime: boolean;
  cancelAtPeriodEnd: boolean;
  scheduledDowngradePlan: 'free' | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  usage: BillingUsageSnapshot;
  paymentHistory: PaymentHistoryEntry[];
  pendingCheckout: PendingCheckoutSummary | null;
  processor: {
    provider: 'airwallex';
    configured: boolean;
    environment: 'sandbox' | 'production';
    currency: 'CAD';
  };
}

export interface BrokerMemory {
  id: string;
  ownerId: string;
  normalizedName: string;
  companyName: string;
  aliases: string[];
  address: string;
  phone: string;
  email: string;
  preferredCurrency: CurrencyCode;
  preferredPaymentTerms: string;
  preferredTaxEnabled: boolean;
  preferredTaxLabel: string;
  preferredTaxRate: number;
  extractionHints: string[];
  invoiceCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BrokerContextHint {
  companyName: string;
  aliases: string[];
  email: string;
  preferredCurrency: CurrencyCode;
  extractionHints: string[];
}

export const INVOICE_TEMPLATES: Array<{
  id: InvoiceTemplate;
  name: string;
  description: string;
}> = [
  {
    id: 'classic',
    name: 'Classic Freight',
    description: 'Traditional serif layout with bordered Bill To, route, and rate tables.',
  },
  {
    id: 'modern',
    name: 'Modern Minimal',
    description: 'Clean sans-serif invoice with top accent bar and shaded route strip.',
  },
  {
    id: 'ledger',
    name: 'Dispatch Ledger',
    description: 'Bold full-width accent header banner with structured dispatch grid.',
  },
  {
    id: 'executive',
    name: 'Executive Split',
    description: 'Vertical left-rail metadata sidebar paired with a crisp rate sheet.',
  },
];

export const CANADIAN_TAX_PRESETS: Array<{ label: string; rate: number; region: string }> = [
  { label: 'No Tax (Zero-Rated / Exempt)', rate: 0, region: 'Interline / US-bound' },
  { label: 'GST', rate: 5, region: 'AB, BC, MB, SK, QC, Territories' },
  { label: 'HST (ON)', rate: 13, region: 'Ontario' },
  { label: 'HST (NB/NL/PE)', rate: 15, region: 'Atlantic' },
  { label: 'HST (NS)', rate: 14, region: 'Nova Scotia' },
  { label: 'GST + QST', rate: 14.975, region: 'Quebec (5% + 9.975%)' },
];

export const PAYMENT_TERMS_OPTIONS = [
  'Due on Receipt',
  'Net 15 Days',
  'Net 30 Days',
  'Net 45 Days',
  'Net 60 Days',
  'QuickPay (2% fee)',
];

export const ACCENT_THEMES: Record<
  AccentTheme,
  { label: string; primary: string; hover: string; soft: string; border: string; ring: string; pdfRgb: [number, number, number] }
> = {
  burgundy: {
    label: 'Burgundy',
    primary: '#7C1D2E',
    hover: '#631524',
    soft: '#FBF3F5',
    border: '#E9CED4',
    ring: '#7C1D2E',
    pdfRgb: [0.486, 0.114, 0.18],
  },
  navy: {
    label: 'Navy',
    primary: '#163A59',
    hover: '#102B43',
    soft: '#F2F6FA',
    border: '#CBD8E6',
    ring: '#163A59',
    pdfRgb: [0.086, 0.227, 0.349],
  },
  forest: {
    label: 'Canadian Pine',
    primary: '#0F5C48',
    hover: '#0B4637',
    soft: '#EFF8F5',
    border: '#BFE3D7',
    ring: '#0F5C48',
    pdfRgb: [0.059, 0.361, 0.282],
  },
  slate: {
    label: 'Slate',
    primary: '#334155',
    hover: '#1E293B',
    soft: '#F4F6F8',
    border: '#CBD5E1',
    ring: '#334155',
    pdfRgb: [0.2, 0.255, 0.333],
  },
};

export const BLUEPRINT_LIMITS = {
  companyName: 150,
  logoDataUrl: 200000,
  address: 400,
  phone: 50,
  email: 160,
  gstHstNumber: 60,
  businessRegNumber: 60,
  authorityNumber: 40,
  defaultPaymentTerms: 120,
  taxLabel: 40,
  invoicePrefix: 20,
  invoiceNumber: 60,
  date: 20,
  brokerName: 200,
  brokerPhone: 60,
  carrierName: 200,
  carrierContact: 240,
  loadNumber: 100,
  referenceNumber: 100,
  location: 300,
  loadDate: 60,
  commodity: 240,
  weight: 80,
  trailerType: 100,
  dimensions: 120,
  specialInstructions: 1500,
  notes: 2000,
  lineItemDesc: 200,
  maxLineItems: 25,
  sourceFileName: 260,
  sourceSha256: 64,
} as const;

export const INVOICE_NUMBER_PATTERN = /^[A-Za-z0-9\-_/]+$/;
export const INVOICE_PREFIX_PATTERN = /^[A-Za-z0-9\-_]*$/;
export const LOGO_URL_PATTERN = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

export function createEmptyCompanyProfile(ownerId: string, email = ''): CompanyProfile {
  return {
    ownerId,
    companyName: '',
    logoDataUrl: '',
    address: '',
    phone: '',
    email,
    gstHstNumber: '',
    businessRegNumber: '',
    mcNumber: '',
    dotNumber: '',
    nscNumber: '',
    defaultTemplate: 'classic',
    defaultPaymentTerms: 'Net 30 Days',
    defaultCurrency: 'CAD',
    defaultTaxEnabled: false,
    defaultTaxLabel: 'GST',
    defaultTaxRate: 5,
    invoicePrefix: 'INV-',
    nextInvoiceSequence: 1001,
    invoicesCreatedCount: 0,
    accentTheme: 'forest',
  };
}

export function formatMoney(amount: number, currency: CurrencyCode = 'CAD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatReadableDate(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatLaneShort(pickup: string, delivery: string): string {
  const extractCityProv = (addr: string): string => {
    if (!addr) return '';
    // Try matching "City, PR" or "City PR"
    const match = addr.match(/([A-Za-z.\s]+),?\s+(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT|AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/i);
    if (match) {
      return `${match[1].trim().split(/\s+/).slice(-2).join(' ')}, ${match[2].toUpperCase()}`;
    }
    const parts = addr.split(',').map((p) => p.trim()).filter(Boolean);
    return parts.slice(-2).join(', ') || addr.slice(0, 18);
  };
  const from = extractCityProv(pickup);
  const to = extractCityProv(delivery);
  if (!from && !to) return '—';
  if (from && !to) return from;
  if (!from && to) return to;
  return `${from} → ${to}`;
}

export function calculateInvoiceTotals(params: {
  linehaulRate: number;
  fuelSurcharge: number;
  additionalCharges: LineItem[];
  deductions: LineItem[];
  taxEnabled: boolean;
  taxRate: number;
}) {
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const linehaul = Math.max(0, Number(params.linehaulRate) || 0);
  const fuel = Math.max(0, Number(params.fuelSurcharge) || 0);
  const extras = (params.additionalCharges || []).reduce(
    (sum, item) => sum + Math.max(0, Number(item.amount) || 0),
    0
  );
  const deds = (params.deductions || []).reduce(
    (sum, item) => sum + Math.max(0, Number(item.amount) || 0),
    0
  );
  const subtotal = round2(Math.max(0, linehaul + fuel + extras - deds));
  const clampedTaxRate = Math.min(25, Math.max(0, Number(params.taxRate) || 0));
  const taxAmount = params.taxEnabled && clampedTaxRate > 0 ? round2((subtotal * clampedTaxRate) / 100) : 0;
  const totalPayable = round2(subtotal + taxAmount);

  return { subtotal, taxAmount, totalPayable };
}

export function computeDueDate(invoiceDate: string, paymentTerms: string): string {
  if (!invoiceDate) return '';
  const parsed = new Date(`${invoiceDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  const match = paymentTerms.match(/(\d+)/);
  let days = 0;
  if (paymentTerms.toLowerCase().includes('receipt')) {
    days = 0;
  } else if (paymentTerms.toLowerCase().includes('quickpay')) {
    days = 2;
  } else if (match) {
    days = parseInt(match[1], 10);
  } else {
    return '';
  }
  parsed.setDate(parsed.getDate() + days);
  return parsed.toISOString().slice(0, 10);
}
