import {
  BLUEPRINT_LIMITS,
  INVOICE_PREFIX_PATTERN,
  type CompanyProfile,
  type InvoiceRecord,
} from '../types';

export interface ParsedInvoiceNumber {
  prefix: string;
  num: number;
  minDigits: number;
}

/**
 * Splits an invoice number like "INV-1001", "INV-0042", "2026-001", "2026/015", or "5001"
 * into its prefix, trailing numeric sequence, and zero-padding width (when zero-padded).
 */
export function parseInvoiceNumberParts(raw: string): ParsedInvoiceNumber | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(.*?)(\d{1,7})$/);
  if (!match) return null;
  const prefix = match[1] || '';
  const digits = match[2];
  const num = parseInt(digits, 10);
  if (!Number.isFinite(num) || num < 0) return null;
  const minDigits = digits.length > 1 && digits.startsWith('0') ? digits.length : 0;
  return { prefix, num, minDigits };
}

export function formatInvoiceNumber(prefix: string, seq: number, minDigits = 0): string {
  const clamped = Math.max(1, Math.min(9999999, Math.floor(seq)));
  const numStr = minDigits > 0 ? String(clamped).padStart(minDigits, '0') : String(clamped);
  return `${prefix}${numStr}`;
}

export function isValidStoredPrefix(prefix: string): boolean {
  return prefix.length <= BLUEPRINT_LIMITS.invoicePrefix && INVOICE_PREFIX_PATTERN.test(prefix);
}

/**
 * Computes the next company invoicePrefix + nextInvoiceSequence to persist after saving an invoice.
 * Respects custom numbers, jumps of any size, lower custom starting sequences, and custom prefixes.
 */
export function computeNextSequenceAfterSave(params: {
  savedInvoiceNumber: string;
  companyPrefix: string;
  existingSeq: number;
}): { nextPrefix: string; nextSequence: number } {
  const safeCompanyPrefix = isValidStoredPrefix(params.companyPrefix.trim())
    ? params.companyPrefix.trim()
    : 'INV-';
  const safeExistingSeq = Math.max(1, Math.min(9999999, Math.floor(Number(params.existingSeq) || 1001)));

  const parsed = parseInvoiceNumberParts(params.savedInvoiceNumber);
  if (!parsed) {
    return {
      nextPrefix: safeCompanyPrefix,
      nextSequence: Math.min(9999999, safeExistingSeq + 1),
    };
  }

  const nextNum = Math.max(1, Math.min(9999999, parsed.num + 1));

  // Same prefix (case-insensitive) -> advance directly from the saved invoice number
  if (parsed.prefix.toLowerCase() === safeCompanyPrefix.toLowerCase()) {
    return {
      nextPrefix: parsed.prefix || safeCompanyPrefix,
      nextSequence: nextNum,
    };
  }

  // User typed a new valid prefix (including empty prefix like "5001") -> adopt it so the next invoice continues seamlessly
  if (isValidStoredPrefix(parsed.prefix)) {
    return {
      nextPrefix: parsed.prefix,
      nextSequence: nextNum,
    };
  }

  // Prefix contains characters not allowed in company.invoicePrefix (e.g. "2026/001"):
  // keep stored prefix valid and advance sequence; buildDefaultInvoiceNumber will also continue from latest invoice.
  return {
    nextPrefix: safeCompanyPrefix,
    nextSequence: Math.min(9999999, safeExistingSeq + 1),
  };
}

/**
 * Generates the next unused default invoice number for a new draft.
 * Guaranteed never to repeat any existing invoice number and preserves zero-padding & custom formats.
 */
export function buildDefaultInvoiceNumber(
  company: CompanyProfile,
  existingInvoices: InvoiceRecord[]
): string {
  const configuredPrefix = (company.invoicePrefix ?? 'INV-').trim();
  let prefix = configuredPrefix;
  let seq = Math.max(1, Math.min(9999999, Math.floor(Number(company.nextInvoiceSequence) || 1001)));
  let minDigits = 0;

  const usedNumbers = new Set<string>();
  for (const inv of existingInvoices) {
    const raw = (inv.invoiceNumber || '').trim();
    if (raw) usedNumbers.add(raw.toLowerCase());
  }

  // Inspect the most recently saved invoice (list is newest-first) for zero-padding or slash prefixes
  const latestInv = existingInvoices[0];
  if (latestInv?.invoiceNumber) {
    const latestParsed = parseInvoiceNumberParts(latestInv.invoiceNumber);
    if (latestParsed) {
      if (latestParsed.prefix.toLowerCase() === configuredPrefix.toLowerCase()) {
        if (latestParsed.minDigits > 0) {
          minDigits = latestParsed.minDigits;
        }
        // If stored sequence ever lagged behind the latest saved invoice with the same prefix, catch up
        if (latestParsed.num >= seq && !usedNumbers.has(formatInvoiceNumber(prefix, latestParsed.num + 1, minDigits).toLowerCase())) {
          if (usedNumbers.has(formatInvoiceNumber(prefix, seq, minDigits).toLowerCase())) {
            seq = latestParsed.num + 1;
          }
        }
      } else if (!isValidStoredPrefix(latestParsed.prefix)) {
        // Latest invoice used a slash prefix like "2026/001" that couldn't be stored in company.invoicePrefix
        prefix = latestParsed.prefix;
        seq = Math.max(1, Math.min(9999999, latestParsed.num + 1));
        minDigits = latestParsed.minDigits;
      }
    }
  }

  // Ensure the generated number never collides with any existing saved invoice
  while (
    usedNumbers.has(formatInvoiceNumber(prefix, seq, minDigits).toLowerCase()) &&
    seq < 9999999
  ) {
    seq += 1;
  }

  return formatInvoiceNumber(prefix, seq, minDigits);
}
