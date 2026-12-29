export type PlanId = 'free' | 'solo' | 'pro' | 'fleet' | 'infinite';

export type BillingCycle = 'monthly' | 'annual' | 'lifetime';

export type SubscriptionStatus = 'free' | 'active' | 'canceling' | 'expired';

export type UsageWarningLevel = 'ok' | 'warning' | 'reached';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  shortName: string;
  tagline: string;
  targetAudience: string;
  monthlyPriceCad: number;
  annualPriceCad: number | null;
  oneTimePriceCad: number | null;
  isPopular?: boolean;
  isLifetime?: boolean;
  /** null means unlimited invoice creation */
  monthlyInvoiceLimit: number | null;
  /** Monthly AI document extraction allowance (always bounded for fair-use sustainability) */
  monthlyAiExtractionLimit: number;
  aiFairUseNote?: string;
  lifetimeTermsNote?: string;
  supportTier: string;
  capabilities: {
    aiRateConReader: boolean;
    podAttachment: boolean;
    combinedPdfPackage: boolean;
    paymentTracking: boolean;
    customerManagement: boolean;
    advancedInvoiceManagement: boolean;
    multiTruck: boolean;
    multiUser: boolean;
    centralizedDocuments: boolean;
  };
  features: string[];
}

export const LOADSY_PLANS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free Plan',
    shortName: 'Free',
    tagline: 'Try AI freight invoicing with zero commitment.',
    targetAudience: 'New users trying Loadsy',
    monthlyPriceCad: 0,
    annualPriceCad: 0,
    oneTimePriceCad: null,
    monthlyInvoiceLimit: 5,
    monthlyAiExtractionLimit: 5,
    supportTier: 'Community / Self-serve',
    capabilities: {
      aiRateConReader: true,
      podAttachment: false,
      combinedPdfPackage: true,
      paymentTracking: false,
      customerManagement: false,
      advancedInvoiceManagement: false,
      multiTruck: false,
      multiUser: false,
      centralizedDocuments: false,
    },
    features: [
      '5 invoices per month',
      '5 AI document extractions per month',
      'AI Rate Confirmation reading',
      'Basic invoice generation',
      'PDF invoice downloads & Merge',
      'Basic invoice history',
    ],
  },
  {
    id: 'solo',
    name: 'Solo Plan',
    shortName: 'Solo',
    tagline: 'Built for independent Canadian owner-operators.',
    targetAudience: 'Independent owner-operators',
    monthlyPriceCad: 9.99,
    annualPriceCad: 99,
    oneTimePriceCad: null,
    monthlyInvoiceLimit: 30,
    monthlyAiExtractionLimit: 30,
    supportTier: 'Standard support',
    capabilities: {
      aiRateConReader: true,
      podAttachment: true,
      combinedPdfPackage: true,
      paymentTracking: false,
      customerManagement: true,
      advancedInvoiceManagement: false,
      multiTruck: false,
      multiUser: false,
      centralizedDocuments: false,
    },
    features: [
      '30 invoices per month',
      '30 AI document extractions per month',
      'AI Rate Confirmation reader',
      'POD attachment',
      'Professional invoice PDF generation',
      'Customer records',
      'Invoice history',
      'Standard support',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Plan',
    shortName: 'Pro',
    tagline: 'Complete load-to-payout billing for high-volume carriers.',
    targetAudience: 'Busy owner-operators & small trucking companies',
    monthlyPriceCad: 19.99,
    annualPriceCad: 199,
    oneTimePriceCad: null,
    isPopular: true,
    monthlyInvoiceLimit: 100,
    monthlyAiExtractionLimit: 100,
    supportTier: 'Priority support',
    capabilities: {
      aiRateConReader: true,
      podAttachment: true,
      combinedPdfPackage: true,
      paymentTracking: true,
      customerManagement: true,
      advancedInvoiceManagement: true,
      multiTruck: false,
      multiUser: false,
      centralizedDocuments: false,
    },
    features: [
      '100 invoices per month',
      '100 AI document extractions per month',
      'Everything in Solo',
      'Combined Invoice + Rate Confirmation + POD PDF',
      'Payment tracking',
      'Advanced invoice management',
      'Customer management',
      'Priority support',
    ],
  },
  {
    id: 'fleet',
    name: 'Fleet Plan',
    shortName: 'Fleet',
    tagline: 'Unlimited invoicing and high-capacity AI for dispatch teams.',
    targetAudience: 'Growing trucking companies',
    monthlyPriceCad: 39.99,
    annualPriceCad: 399,
    oneTimePriceCad: null,
    monthlyInvoiceLimit: null,
    monthlyAiExtractionLimit: 300,
    supportTier: 'Priority support',
    capabilities: {
      aiRateConReader: true,
      podAttachment: true,
      combinedPdfPackage: true,
      paymentTracking: true,
      customerManagement: true,
      advancedInvoiceManagement: true,
      multiTruck: true,
      multiUser: true,
      centralizedDocuments: true,
    },
    features: [
      'Unlimited invoice creation',
      '300 AI document extractions per month',
      'Everything in Pro',
      'Multiple trucks',
      'Multiple users',
      'Centralized document management',
      'Advanced invoice management',
      'Priority support',
    ],
  },
  {
    id: 'infinite',
    name: 'Loadsy Infinite – Lifetime',
    shortName: 'Infinite',
    tagline: 'Pay once. No monthly subscription for standard Loadsy invoicing.',
    targetAudience: 'Established trucking businesses preferring a one-time purchase',
    monthlyPriceCad: 0,
    annualPriceCad: null,
    oneTimePriceCad: 999,
    isLifetime: true,
    monthlyInvoiceLimit: null,
    monthlyAiExtractionLimit: 500,
    aiFairUseNote:
      'Includes a fair-use allowance of 500 AI document extractions per month (resets monthly) to keep underlying AI provider infrastructure sustainable.',
    lifetimeTermsNote:
      'Lifetime access means access to standard Loadsy features for as long as Loadsy operates, subject to service terms. Lifetime entitlement never resets on monthly usage cycles.',
    supportTier: 'Priority support',
    capabilities: {
      aiRateConReader: true,
      podAttachment: true,
      combinedPdfPackage: true,
      paymentTracking: true,
      customerManagement: true,
      advancedInvoiceManagement: true,
      multiTruck: true,
      multiUser: true,
      centralizedDocuments: true,
    },
    features: [
      'Unlimited invoice creation',
      'Unlimited load records',
      'Lifetime access to standard Loadsy features',
      'No monthly subscription',
      'Professional invoice generation',
      'Rate Confirmation management',
      'POD management',
      'Combined PDF packages',
      'Customer management',
      'Payment tracking',
      'Future standard product improvements',
      '500 AI document extractions / month (fair-use policy)',
    ],
  },
];

export const PLANS_BY_ID: Record<PlanId, PlanDefinition> = {
  free: LOADSY_PLANS[0],
  solo: LOADSY_PLANS[1],
  pro: LOADSY_PLANS[2],
  fleet: LOADSY_PLANS[3],
  infinite: LOADSY_PLANS[4],
};

export const RECURRING_PLANS: PlanDefinition[] = LOADSY_PLANS.filter((p) => !p.isLifetime);
export const INFINITE_PLAN: PlanDefinition = PLANS_BY_ID.infinite;

export const PLAN_RANK: Record<PlanId, number> = {
  free: 0,
  solo: 1,
  pro: 2,
  fleet: 3,
  infinite: 4,
};

export const CANADIAN_TAX_DISCLOSURE =
  'All prices are listed in Canadian Dollars (CAD). Applicable Canadian GST/HST/QST taxes may apply based on your province or territory and are disclosed prior to payment confirmation.';

export interface ComparisonRow {
  label: string;
  category: 'Usage & Pricing' | 'Core Invoicing & AI' | 'Fleet & Support';
  values: Record<PlanId, string>;
}

export const PRICING_COMPARISON_ROWS: ComparisonRow[] = [
  {
    label: 'Monthly billing (CAD)',
    category: 'Usage & Pricing',
    values: {
      free: 'CA$0/mo',
      solo: 'CA$9.99/mo',
      pro: 'CA$19.99/mo',
      fleet: 'CA$39.99/mo',
      infinite: 'CA$999 one-time',
    },
  },
  {
    label: 'Annual billing (CAD)',
    category: 'Usage & Pricing',
    values: {
      free: 'CA$0/yr',
      solo: 'CA$99/yr (CA$8.25/mo)',
      pro: 'CA$199/yr (CA$16.58/mo)',
      fleet: 'CA$399/yr (CA$33.25/mo)',
      infinite: 'No recurring fee',
    },
  },
  {
    label: 'Monthly invoice limit',
    category: 'Usage & Pricing',
    values: {
      free: '5 / month',
      solo: '30 / month',
      pro: '100 / month',
      fleet: 'Unlimited',
      infinite: 'Unlimited',
    },
  },
  {
    label: 'AI document extractions',
    category: 'Usage & Pricing',
    values: {
      free: '5 / month',
      solo: '30 / month',
      pro: '100 / month',
      fleet: '300 / month',
      infinite: '500 / mo (fair-use)',
    },
  },
  {
    label: 'AI Rate Confirmation reader',
    category: 'Core Invoicing & AI',
    values: {
      free: 'Included',
      solo: 'Included',
      pro: 'Included',
      fleet: 'Included',
      infinite: 'Included',
    },
  },
  {
    label: 'PDF invoice generation',
    category: 'Core Invoicing & AI',
    values: {
      free: 'Basic PDF',
      solo: 'Professional PDFs',
      pro: 'Professional PDFs',
      fleet: 'Professional PDFs',
      infinite: 'Professional PDFs',
    },
  },
  {
    label: 'POD attachment & management',
    category: 'Core Invoicing & AI',
    values: {
      free: '—',
      solo: 'Included',
      pro: 'Included',
      fleet: 'Included',
      infinite: 'Included',
    },
  },
  {
    label: 'Combined Invoice + Rate Con + POD PDF',
    category: 'Core Invoicing & AI',
    values: {
      free: 'Included',
      solo: 'Included',
      pro: 'Included',
      fleet: 'Included',
      infinite: 'Included',
    },
  },
  {
    label: 'Customer / broker records',
    category: 'Core Invoicing & AI',
    values: {
      free: '—',
      solo: 'Customer records',
      pro: 'Full management',
      fleet: 'Full management',
      infinite: 'Full management',
    },
  },
  {
    label: 'Payment tracking & advanced history',
    category: 'Core Invoicing & AI',
    values: {
      free: 'Basic history',
      solo: 'Invoice history',
      pro: 'Full tracking',
      fleet: 'Full tracking',
      infinite: 'Full tracking',
    },
  },
  {
    label: 'Multiple trucks & multiple users',
    category: 'Fleet & Support',
    values: {
      free: 'Single user',
      solo: 'Single user',
      pro: 'Single workspace',
      fleet: 'Multi-truck & users',
      infinite: 'Multi-truck & users',
    },
  },
  {
    label: 'Centralized document management',
    category: 'Fleet & Support',
    values: {
      free: '—',
      solo: '—',
      pro: '—',
      fleet: 'Included',
      infinite: 'Included',
    },
  },
  {
    label: 'Support level',
    category: 'Fleet & Support',
    values: {
      free: 'Self-serve',
      solo: 'Standard',
      pro: 'Priority',
      fleet: 'Priority',
      infinite: 'Priority',
    },
  },
];

export function formatCad(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-CA', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
  return `CA$${formatted}`;
}

export function formatPlanPriceCad(amount: number): string {
  const isWhole = Math.abs(amount - Math.round(amount)) < 0.001;
  return formatCad(amount, !isWhole);
}

/**
 * Authoritative CAD amount lookup used by both server checkout creation and UI previews.
 * Returns null if the plan/cycle combination is invalid or non-payable (e.g., Free).
 */
export function getAuthoritativePriceCad(planId: PlanId, cycle: BillingCycle): number | null {
  const plan = PLANS_BY_ID[planId];
  if (!plan || planId === 'free') return null;
  if (planId === 'infinite') {
    return cycle === 'lifetime' ? plan.oneTimePriceCad : null;
  }
  if (cycle === 'monthly') return plan.monthlyPriceCad;
  if (cycle === 'annual') return plan.annualPriceCad;
  return null;
}

export function getAnnualMonthlyEquivalent(plan: PlanDefinition): number | null {
  if (!plan.annualPriceCad || plan.annualPriceCad <= 0) return null;
  return Math.round((plan.annualPriceCad / 12 + Number.EPSILON) * 100) / 100;
}

export function getAnnualSavingsCad(plan: PlanDefinition): number {
  if (!plan.annualPriceCad || plan.monthlyPriceCad <= 0) return 0;
  const twelveMonths = plan.monthlyPriceCad * 12;
  return Math.max(0, Math.round((twelveMonths - plan.annualPriceCad + Number.EPSILON) * 100) / 100);
}

export function getAnnualSavingsPercent(plan: PlanDefinition): number {
  if (!plan.annualPriceCad || plan.monthlyPriceCad <= 0) return 0;
  const twelveMonths = plan.monthlyPriceCad * 12;
  return Math.round(((twelveMonths - plan.annualPriceCad) / twelveMonths) * 100);
}

export function getCurrentPeriodKey(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getNextMonthlyResetIso(date = new Date()): string {
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0));
  return next.toISOString();
}

export function computeUsageWarningLevel(used: number, limit: number | null): UsageWarningLevel {
  if (limit === null || limit <= 0) return 'ok';
  if (used >= limit) return 'reached';
  if (used / limit >= 0.8) return 'warning';
  return 'ok';
}

export function computeUsagePercent(used: number, limit: number | null): number {
  if (limit === null || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export function formatPeriodResetDate(iso: string | null | undefined): string {
  if (!iso) return '1st of next month';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '1st of next month';
  return parsed.toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
