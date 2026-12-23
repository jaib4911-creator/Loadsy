import type {
  BrokerContextHint,
  BrokerInfo,
  BrokerMemory,
  ExtractedRateCon,
  InvoiceRecord,
} from '../types';

const LEGAL_SUFFIX_RE =
  /\b(inc\.?|incorporated|ltd\.?|limited|llc\.?|llp\.?|corp\.?|corporation|co\.?|ulc\.?|lp\.?)\b/gi;

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.ca',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'shaw.ca',
  'telus.net',
  'rogers.com',
  'bell.net',
]);

export function normalizeBrokerName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(LEGAL_SUFFIX_RE, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function extractCorporateEmailDomain(email: string): string {
  const trimmed = (email || '').trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx < 1 || atIdx >= trimmed.length - 3) return '';
  const domain = trimmed.slice(atIdx + 1).trim();
  if (!domain || GENERIC_EMAIL_DOMAINS.has(domain)) return '';
  return domain;
}

export function toBrokerDocId(companyName: string): string {
  const norm = normalizeBrokerName(companyName);
  const slug = norm.replace(/\s+/g, '_').replace(/[^a-z0-9_-]/g, '').slice(0, 64);
  if (slug.length >= 2) {
    return `brk_${slug}`;
  }
  const fallback = (companyName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `brk_${fallback || 'broker'}`;
}

export interface BrokerMatchResult {
  memory: BrokerMemory;
  fromHistoryBootstrap: boolean;
}

function buildFallbackMemoryFromInvoices(
  broker: BrokerInfo,
  existingInvoices: InvoiceRecord[]
): BrokerMemory | null {
  const targetNorm = normalizeBrokerName(broker.companyName);
  const targetDomain = extractCorporateEmailDomain(broker.email);
  if (!targetNorm && !targetDomain) return null;

  const matching = existingInvoices.filter((inv) => {
    const invNorm = normalizeBrokerName(inv.broker?.companyName || '');
    if (targetNorm && invNorm && invNorm === targetNorm) return true;
    const invDomain = extractCorporateEmailDomain(inv.broker?.email || '');
    if (targetDomain && invDomain && invDomain === targetDomain) return true;
    return false;
  });

  if (matching.length === 0) return null;
  const latest = matching[0];
  return {
    id: toBrokerDocId(latest.broker.companyName || broker.companyName),
    ownerId: latest.ownerId,
    normalizedName: normalizeBrokerName(latest.broker.companyName || broker.companyName),
    companyName: latest.broker.companyName || broker.companyName,
    aliases: [],
    address: latest.broker.address || '',
    phone: latest.broker.phone || '',
    email: latest.broker.email || '',
    preferredCurrency: latest.currency,
    preferredPaymentTerms: latest.paymentTerms || 'Net 30 Days',
    preferredTaxEnabled: Boolean(latest.taxEnabled),
    preferredTaxLabel: latest.taxLabel || 'GST',
    preferredTaxRate: Number(latest.taxRate) || 0,
    extractionHints: [],
    invoiceCount: matching.length,
  };
}

export function findMatchingBrokerMemory(
  extractedBroker: BrokerInfo,
  memories: BrokerMemory[],
  existingInvoices: InvoiceRecord[] = []
): BrokerMatchResult | null {
  const targetNorm = normalizeBrokerName(extractedBroker.companyName);
  const targetEmail = (extractedBroker.email || '').trim().toLowerCase();
  const targetDomain = extractCorporateEmailDomain(targetEmail);

  if (memories.length > 0 && (targetNorm || targetEmail || targetDomain)) {
    // 1. Exact normalized canonical name match
    if (targetNorm) {
      const exact = memories.find((m) => m.normalizedName === targetNorm);
      if (exact) return { memory: exact, fromHistoryBootstrap: false };
    }

    // 2. Learned alias match
    if (targetNorm) {
      const aliasMatch = memories.find((m) =>
        (m.aliases || []).some((a) => normalizeBrokerName(a) === targetNorm)
      );
      if (aliasMatch) return { memory: aliasMatch, fromHistoryBootstrap: false };
    }

    // 3. Exact email or corporate domain match
    if (targetEmail || targetDomain) {
      const emailMatch = memories.find((m) => {
        const memEmail = (m.email || '').trim().toLowerCase();
        if (targetEmail && memEmail && memEmail === targetEmail) return true;
        const memDomain = extractCorporateEmailDomain(memEmail);
        return Boolean(targetDomain && memDomain && memDomain === targetDomain);
      });
      if (emailMatch) return { memory: emailMatch, fromHistoryBootstrap: false };
    }

    // 4. Clean substring containment for longer broker names (e.g. "Triumphant Logistics" vs "Triumphant Logistics Canada")
    if (targetNorm.length >= 6) {
      const partial = memories.find(
        (m) =>
          m.normalizedName.length >= 6 &&
          (m.normalizedName.includes(targetNorm) || targetNorm.includes(m.normalizedName))
      );
      if (partial) return { memory: partial, fromHistoryBootstrap: false };
    }
  }

  // Fallback: synthesize memory from previously saved invoices if not yet in /brokers
  const bootstrapped = buildFallbackMemoryFromInvoices(extractedBroker, existingInvoices);
  if (bootstrapped) {
    return { memory: bootstrapped, fromHistoryBootstrap: true };
  }

  return null;
}

export function deriveLearnedHints(
  existingHints: string[],
  rawExtraction: ExtractedRateCon | null,
  savedInvoice: InvoiceRecord
): string[] {
  const hints = new Map<string, string>();
  const addHint = (key: string, text: string) => {
    const clean = text.trim().slice(0, 190);
    if (clean) hints.set(key, clean);
  };

  for (const h of existingHints || []) {
    const clean = (h || '').trim();
    if (!clean) continue;
    const prefix = clean.split(':')[0]?.toLowerCase() || clean.toLowerCase();
    hints.set(prefix, clean);
  }

  const savedBroker = savedInvoice.broker;
  const rawBroker = rawExtraction?.broker;

  if (savedBroker.companyName.trim()) {
    if (
      rawBroker &&
      rawBroker.companyName.trim() &&
      normalizeBrokerName(rawBroker.companyName) !== normalizeBrokerName(savedBroker.companyName)
    ) {
      addHint(
        'canonical name',
        `Canonical name: normalize "${rawBroker.companyName.trim()}" to "${savedBroker.companyName.trim()}"`
      );
    }
  }

  if (savedBroker.email.trim()) {
    const rawEmail = (rawBroker?.email || '').trim().toLowerCase();
    if (!rawEmail || rawEmail !== savedBroker.email.trim().toLowerCase()) {
      addHint('billing email', `Billing email: ${savedBroker.email.trim()}`);
    }
  }

  if (savedBroker.phone.trim()) {
    const rawPhone = (rawBroker?.phone || '').trim();
    if (!rawPhone || rawPhone !== savedBroker.phone.trim()) {
      addHint('broker phone', `Broker phone: ${savedBroker.phone.trim()}`);
    }
  }

  if (savedBroker.address.trim()) {
    const rawAddr = (rawBroker?.address || '').trim();
    if (!rawAddr || rawAddr !== savedBroker.address.trim()) {
      addHint('broker address', `Broker address: ${savedBroker.address.trim().slice(0, 140)}`);
    }
  }

  if (savedInvoice.currency) {
    const rawCurr = rawExtraction?.financials?.currency || '';
    if (!rawCurr || rawCurr !== savedInvoice.currency) {
      addHint('currency', `Currency: usually billed in ${savedInvoice.currency}`);
    }
  }

  if (savedInvoice.paymentTerms.trim()) {
    addHint('payment terms', `Payment terms: ${savedInvoice.paymentTerms.trim()}`);
  }

  if (savedInvoice.taxEnabled && savedInvoice.taxRate > 0) {
    addHint(
      'tax',
      `Tax: ${savedInvoice.taxLabel || 'GST/HST'} (${savedInvoice.taxRate}%)`
    );
  }

  return Array.from(hints.values()).slice(-12);
}

export function buildBrokerContextForAI(
  memories: BrokerMemory[],
  existingInvoices: InvoiceRecord[] = []
): BrokerContextHint[] {
  const byNorm = new Map<string, BrokerContextHint>();

  // Prioritize explicit BrokerMemory documents (sorted by invoiceCount desc)
  const sorted = [...memories].sort((a, b) => (b.invoiceCount || 0) - (a.invoiceCount || 0));
  for (const m of sorted) {
    if (!m.companyName.trim()) continue;
    byNorm.set(m.normalizedName || normalizeBrokerName(m.companyName), {
      companyName: m.companyName.trim().slice(0, 140),
      aliases: (m.aliases || []).slice(0, 6),
      email: (m.email || '').trim().slice(0, 140),
      preferredCurrency: m.preferredCurrency,
      extractionHints: (m.extractionHints || []).slice(0, 8),
    });
    if (byNorm.size >= 20) break;
  }

  // Fill remaining slots from existing saved invoices if user has < 20 learned broker docs
  if (byNorm.size < 20) {
    for (const inv of existingInvoices) {
      const name = (inv.broker?.companyName || '').trim();
      const norm = normalizeBrokerName(name);
      if (!norm || byNorm.has(norm)) continue;
      byNorm.set(norm, {
        companyName: name.slice(0, 140),
        aliases: [],
        email: (inv.broker?.email || '').trim().slice(0, 140),
        preferredCurrency: inv.currency,
        extractionHints: inv.paymentTerms ? [`Payment terms: ${inv.paymentTerms}`] : [],
      });
      if (byNorm.size >= 20) break;
    }
  }

  return Array.from(byNorm.values());
}
