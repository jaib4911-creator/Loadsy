import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import {
  ACCENT_THEMES,
  formatMoney,
  formatReadableDate,
  type AccentTheme,
  type InvoiceRecord,
  type InvoiceTemplate,
} from '../types';

const PAGE_W = 612; // 8.5 in US Letter
const PAGE_H = 792; // 11 in US Letter
const MARGIN_X = 44;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_Y = 34;

const INK = rgb(0.08, 0.09, 0.11);
const BLACK = rgb(0, 0, 0);
const MUTED = rgb(0.36, 0.4, 0.45);
const LIGHT_MUTED = rgb(0.52, 0.56, 0.62);
const LINE = rgb(0.86, 0.88, 0.9);
const SURFACE = rgb(0.968, 0.972, 0.978);

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (!text) return [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function safePdfText(value: string): string {
  return (value || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, '·')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function formatPlainAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-CA', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function buildAuthorityLine(inv: InvoiceRecord): string {
  const parts: string[] = [];
  if (inv.companySnapshot.mcNumber) parts.push(`MC #: ${safePdfText(inv.companySnapshot.mcNumber)}`);
  if (inv.companySnapshot.dotNumber) parts.push(`DOT #: ${safePdfText(inv.companySnapshot.dotNumber)}`);
  if (inv.companySnapshot.nscNumber) parts.push(`NSC #: ${safePdfText(inv.companySnapshot.nscNumber)}`);
  return parts.join('  |  ');
}

function buildDescriptionLines(inv: InvoiceRecord): { primary: string; secondary: string } {
  const primary = safePdfText(inv.load.commodity || inv.load.trailerType || 'Freight Transportation');
  const bits: string[] = [];
  if (inv.load.weight) bits.push(safePdfText(inv.load.weight));
  if (inv.load.dimensions) bits.push(safePdfText(inv.load.dimensions));
  if (inv.load.commodity && inv.load.trailerType) bits.push(safePdfText(inv.load.trailerType));
  return { primary, secondary: bits.join(' · ') };
}

function buildLineItems(inv: InvoiceRecord): Array<{ description: string; qty: string; rate: string; amount: string; isDeduction?: boolean }> {
  const items: Array<{ description: string; qty: string; rate: string; amount: string; isDeduction?: boolean }> = [];
  const baseLabel =
    inv.fuelSurcharge === 0 &&
    inv.additionalCharges.length === 0 &&
    inv.deductions.length === 0
      ? 'Amount'
      : 'Linehaul Freight Rate';
  items.push({
    description: baseLabel,
    qty: '1',
    rate: formatPlainAmount(inv.linehaulRate),
    amount: formatPlainAmount(inv.linehaulRate),
  });
  if (inv.fuelSurcharge > 0) {
    items.push({
      description: 'Fuel Surcharge (FSC)',
      qty: '1',
      rate: formatPlainAmount(inv.fuelSurcharge),
      amount: formatPlainAmount(inv.fuelSurcharge),
    });
  }
  for (const ch of inv.additionalCharges || []) {
    if (!ch.description && !ch.amount) continue;
    items.push({
      description: safePdfText(ch.description || 'Additional Charge'),
      qty: '1',
      rate: formatPlainAmount(ch.amount),
      amount: formatPlainAmount(ch.amount),
    });
  }
  for (const d of inv.deductions || []) {
    if (!d.description && !d.amount) continue;
    items.push({
      description: safePdfText(d.description || 'Deduction'),
      qty: '1',
      rate: `-${formatPlainAmount(d.amount)}`,
      amount: `-${formatPlainAmount(d.amount)}`,
      isDeduction: true,
    });
  }
  return items;
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const mime = header.split(';')[0] || 'image/png';
  const base64 = dataUrl.slice(commaIdx + 1);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, mime };
  } catch {
    return null;
  }
}

async function convertWebpToPngBytes(dataUrl: string): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const pngUrl = canvas.toDataURL('image/png');
      const converted = dataUrlToBytes(pngUrl);
      resolve(converted ? converted.bytes : null);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function embedLogo(doc: PDFDocument, logoDataUrl: string): Promise<PDFImage | null> {
  const parsed = dataUrlToBytes(logoDataUrl);
  if (!parsed) return null;
  try {
    if (parsed.mime === 'image/png') return await doc.embedPng(parsed.bytes);
    if (parsed.mime === 'image/jpeg' || parsed.mime === 'image/jpg') return await doc.embedJpg(parsed.bytes);
    if (parsed.mime === 'image/webp') {
      const pngBytes = await convertWebpToPngBytes(logoDataUrl);
      if (pngBytes) return await doc.embedPng(pngBytes);
    }
    return null;
  } catch {
    return null;
  }
}

function drawThankYouFooter(
  pdfDoc: PDFDocument,
  companyName: string,
  font: PDFFont,
  centered = false
) {
  const pages = pdfDoc.getPages();
  const safeName = safePdfText(companyName || 'our company');
  pages.forEach((p, idx) => {
    if (centered) {
      const txt = `Thank you for your business with ${safeName}.`;
      const w = font.widthOfTextAtSize(txt, 9.5);
      p.drawText(txt, { x: (PAGE_W - w) / 2, y: 44, size: 9.5, font, color: BLACK });
      if (pages.length > 1) {
        const pgTxt = `Page ${idx + 1} of ${pages.length}`;
        const pw = font.widthOfTextAtSize(pgTxt, 7.5);
        p.drawText(pgTxt, { x: PAGE_W - MARGIN_X - pw, y: 24, size: 7.5, font, color: MUTED });
      }
    } else {
      p.drawLine({
        start: { x: MARGIN_X, y: FOOTER_Y + 12 },
        end: { x: PAGE_W - MARGIN_X, y: FOOTER_Y + 12 },
        thickness: 0.5,
        color: LINE,
      });
      p.drawText(`Thank you for your business with ${safeName}.`, {
        x: MARGIN_X,
        y: FOOTER_Y,
        size: 7.5,
        font,
        color: LIGHT_MUTED,
      });
      const pgLabel = `Page ${idx + 1} of ${pages.length}`;
      const pgW = font.widthOfTextAtSize(pgLabel, 7.5);
      p.drawText(pgLabel, {
        x: PAGE_W - MARGIN_X - pgW,
        y: FOOTER_Y,
        size: 7.5,
        font,
        color: LIGHT_MUTED,
      });
    }
  });
}

// ============================================================================
// TEMPLATE 1: CLASSIC FREIGHT (Matches user's reference PDF faithfully)
// ============================================================================
async function renderClassicFreight(
  pdfDoc: PDFDocument,
  inv: InvoiceRecord,
  logoImage: PDFImage | null
) {
  const font = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 50;

  // Top Left: Inline logo + Company Name
  let nameX = MARGIN_X;
  if (logoImage) {
    const scale = Math.min(24 / logoImage.height, 44 / logoImage.width, 1);
    const dw = logoImage.width * scale;
    const dh = logoImage.height * scale;
    page.drawImage(logoImage, { x: MARGIN_X, y: y - dh + 4, width: dw, height: dh });
    nameX = MARGIN_X + dw + 8;
  }

  const companyName = safePdfText(inv.companySnapshot.companyName || 'Carrier Name');
  page.drawText(companyName, { x: nameX, y: y - 14, size: 15.5, font: fontBold, color: BLACK });

  let leftY = y - 31;
  const addressLines = wrapText(safePdfText(inv.companySnapshot.address), font, 10, 260);
  for (const line of addressLines) {
    page.drawText(line, { x: MARGIN_X, y: leftY, size: 10, font, color: BLACK });
    leftY -= 13;
  }
  if (inv.companySnapshot.email) {
    page.drawText(`E-mail ${safePdfText(inv.companySnapshot.email)}`, {
      x: MARGIN_X,
      y: leftY,
      size: 10,
      font,
      color: BLACK,
    });
    leftY -= 13;
  }
  if (inv.companySnapshot.phone) {
    page.drawText(`Phone: ${safePdfText(inv.companySnapshot.phone)}`, {
      x: MARGIN_X,
      y: leftY,
      size: 9.5,
      font,
      color: BLACK,
    });
    leftY -= 12.5;
  }
  const authLine = buildAuthorityLine(inv);
  if (authLine) {
    page.drawText(authLine, { x: MARGIN_X, y: leftY, size: 9, font, color: BLACK });
    leftY -= 12;
  }
  if (inv.companySnapshot.gstHstNumber) {
    page.drawText(`GST/HST #: ${safePdfText(inv.companySnapshot.gstHstNumber)}`, {
      x: MARGIN_X,
      y: leftY,
      size: 9,
      font,
      color: BLACK,
    });
    leftY -= 12;
  }

  // Top Right: Large serif INVOICE + compact metadata stack
  const rightColX = 320;
  page.drawText('INVOICE', { x: rightColX, y: y - 12, size: 25, font: fontBold, color: BLACK });
  let rightY = y - 31;
  page.drawText(`Invoice #: ${safePdfText(inv.invoiceNumber)}`, {
    x: rightColX,
    y: rightY,
    size: 10.5,
    font,
    color: BLACK,
  });
  rightY -= 14.5;
  page.drawText(`Date: ${safePdfText(formatReadableDate(inv.invoiceDate))}`, {
    x: rightColX,
    y: rightY,
    size: 10.5,
    font,
    color: BLACK,
  });
  rightY -= 14.5;
  if (inv.load.loadNumber) {
    page.drawText(`Load Number-${safePdfText(inv.load.loadNumber)}`, {
      x: rightColX,
      y: rightY,
      size: 10.5,
      font,
      color: BLACK,
    });
    rightY -= 14.5;
  }
  if (inv.load.referenceNumber) {
    page.drawText(`Ref / PO #: ${safePdfText(inv.load.referenceNumber)}`, {
      x: rightColX,
      y: rightY,
      size: 9.5,
      font,
      color: BLACK,
    });
    rightY -= 13;
  }

  y = Math.min(leftY, rightY) - 22;

  // Boxed 2-column Table 1: BILL TO | DESCRIPTION
  const midX = MARGIN_X + CONTENT_W / 2;
  const descInfo = buildDescriptionLines(inv);
  const brokerAddrLines = wrapText(safePdfText(inv.broker.address), font, 9.5, CONTENT_W / 2 - 16);
  const brokerContact = [inv.broker.email, inv.broker.phone].filter(Boolean).map(safePdfText).join(' | ');
  const brokerContactLines = wrapText(brokerContact, font, 9, CONTENT_W / 2 - 16);
  const descPrimaryLines = wrapText(descInfo.primary, fontBold, 10, CONTENT_W / 2 - 16);
  const descSecLines = wrapText(descInfo.secondary, font, 9.5, CONTENT_W / 2 - 16);

  const leftBoxContentH = 18 + brokerAddrLines.length * 12 + brokerContactLines.length * 11.5 + 14;
  const rightBoxContentH = descPrimaryLines.length * 13 + descSecLines.length * 12 + 14;
  const hdrH = 22;
  const bodyH = Math.max(76, leftBoxContentH, rightBoxContentH);

  // Outer rect & internal borders
  page.drawRectangle({ x: MARGIN_X, y: y - hdrH - bodyH, width: CONTENT_W, height: hdrH + bodyH, borderColor: BLACK, borderWidth: 0.75 });
  page.drawLine({ start: { x: MARGIN_X, y: y - hdrH }, end: { x: PAGE_W - MARGIN_X, y: y - hdrH }, thickness: 0.75, color: BLACK });
  page.drawLine({ start: { x: midX, y }, end: { x: midX, y: y - hdrH - bodyH }, thickness: 0.75, color: BLACK });

  page.drawText('BILL TO:', { x: MARGIN_X + 7, y: y - 15, size: 9, font, color: BLACK });
  page.drawText('DESCRIPTION:', { x: midX + 7, y: y - 15, size: 9, font, color: BLACK });

  let by = y - hdrH - 15;
  for (const line of wrapText(safePdfText(inv.broker.companyName || 'Not specified'), fontBold, 10, CONTENT_W / 2 - 16)) {
    page.drawText(line, { x: MARGIN_X + 7, y: by, size: 10, font: fontBold, color: BLACK });
    by -= 12.5;
  }
  for (const line of brokerAddrLines) {
    page.drawText(line, { x: MARGIN_X + 7, y: by, size: 9.5, font, color: BLACK });
    by -= 12;
  }
  for (const line of brokerContactLines) {
    page.drawText(line, { x: MARGIN_X + 7, y: by, size: 9, font, color: BLACK });
    by -= 11.5;
  }

  let dy = y - hdrH - 15;
  for (const line of descPrimaryLines) {
    page.drawText(line, { x: midX + 7, y: dy, size: 10, font: fontBold, color: BLACK });
    dy -= 13;
  }
  for (const line of descSecLines) {
    page.drawText(line, { x: midX + 7, y: dy, size: 9.5, font, color: BLACK });
    dy -= 12;
  }

  y = y - hdrH - bodyH - 26;

  // Section header: TRANSPORTATION ROUTE
  page.drawText('TRANSPORTATION ROUTE', { x: MARGIN_X, y, size: 10, font: fontBold, color: BLACK });
  y -= 9;

  const puLines = wrapText(safePdfText(inv.load.pickupLocation || 'Not specified'), font, 9.5, CONTENT_W / 2 - 16);
  const doLines = wrapText(safePdfText(inv.load.deliveryLocation || 'Not specified'), font, 9.5, CONTENT_W / 2 - 16);
  const routeBodyH = Math.max(62, Math.max(puLines.length, doLines.length) * 12.5 + 34);

  page.drawRectangle({ x: MARGIN_X, y: y - hdrH - routeBodyH, width: CONTENT_W, height: hdrH + routeBodyH, borderColor: BLACK, borderWidth: 0.75 });
  page.drawLine({ start: { x: MARGIN_X, y: y - hdrH }, end: { x: PAGE_W - MARGIN_X, y: y - hdrH }, thickness: 0.75, color: BLACK });
  page.drawLine({ start: { x: midX, y }, end: { x: midX, y: y - hdrH - routeBodyH }, thickness: 0.75, color: BLACK });

  page.drawText('PICK-UP LOCATION', { x: MARGIN_X + 7, y: y - 15, size: 9, font: fontBold, color: BLACK });
  page.drawText('DROP-OFF LOCATION', { x: midX + 7, y: y - 15, size: 9, font: fontBold, color: BLACK });

  let puy = y - hdrH - 16;
  puLines.forEach((line, idx) => {
    page.drawText(line, { x: MARGIN_X + 7, y: puy, size: 9.5, font: idx === 0 ? fontBold : font, color: BLACK });
    puy -= 12.5;
  });
  if (inv.load.pickupDate) {
    page.drawText(`Date: ${safePdfText(inv.load.pickupDate)}`, {
      x: MARGIN_X + 7,
      y: puy - 6,
      size: 9,
      font,
      color: BLACK,
    });
  }

  let doy = y - hdrH - 16;
  doLines.forEach((line, idx) => {
    page.drawText(line, { x: midX + 7, y: doy, size: 9.5, font: idx === 0 ? fontBold : font, color: BLACK });
    doy -= 12.5;
  });
  if (inv.load.deliveryDate) {
    page.drawText(`Date: ${safePdfText(inv.load.deliveryDate)}`, {
      x: midX + 7,
      y: doy - 6,
      size: 9,
      font,
      color: BLACK,
    });
  }

  y = y - hdrH - routeBodyH - 30;

  // Boxed 4-column Table: Description | Qty | Rate | Amount
  const cols = [MARGIN_X, MARGIN_X + 185, MARGIN_X + 305, MARGIN_X + 415, PAGE_W - MARGIN_X];
  const rowH = 22;
  const lineItems = buildLineItems(inv);
  const tableH = rowH * (1 + lineItems.length);

  page.drawRectangle({ x: MARGIN_X, y: y - tableH, width: CONTENT_W, height: tableH, borderColor: BLACK, borderWidth: 0.75 });
  for (let i = 1; i < cols.length - 1; i++) {
    page.drawLine({ start: { x: cols[i], y }, end: { x: cols[i], y: y - tableH }, thickness: 0.75, color: BLACK });
  }
  page.drawLine({ start: { x: MARGIN_X, y: y - rowH }, end: { x: PAGE_W - MARGIN_X, y: y - rowH }, thickness: 0.75, color: BLACK });

  const headers = ['Description', 'Qty', 'Rate', 'Amount'];
  headers.forEach((h, i) => {
    page.drawText(h, { x: cols[i] + 7, y: y - 15, size: 10, font, color: BLACK });
  });

  let ty = y - rowH;
  lineItems.forEach((item, idx) => {
    if (idx > 0) {
      page.drawLine({ start: { x: MARGIN_X, y: ty }, end: { x: PAGE_W - MARGIN_X, y: ty }, thickness: 0.5, color: BLACK });
    }
    page.drawText(item.description.slice(0, 34), { x: cols[0] + 7, y: ty - 15, size: 10, font, color: BLACK });
    page.drawText(item.qty, { x: cols[1] + 7, y: ty - 15, size: 10, font, color: BLACK });
    page.drawText(item.rate, { x: cols[2] + 7, y: ty - 15, size: 10, font, color: BLACK });
    page.drawText(item.amount, { x: cols[3] + 7, y: ty - 15, size: 10, font, color: BLACK });
    ty -= rowH;
  });

  y = ty - 22;

  // Totals (right aligned)
  const labelX = cols[2] - 8;
  const valRightX = cols[4] - 6;

  if (inv.taxEnabled && inv.taxRate > 0) {
    page.drawText('Subtotal:', { x: labelX, y, size: 9.5, font, color: BLACK });
    const subTxt = `${formatMoney(inv.subtotal, inv.currency)} ${inv.currency}`;
    page.drawText(subTxt, { x: valRightX - font.widthOfTextAtSize(subTxt, 9.5), y, size: 9.5, font, color: BLACK });
    y -= 15;

    const taxLbl = `${safePdfText(inv.taxLabel || 'GST/HST')} (${inv.taxRate}%):`;
    page.drawText(taxLbl, { x: labelX, y, size: 9.5, font, color: BLACK });
    const taxTxt = `${formatMoney(inv.taxAmount, inv.currency)} ${inv.currency}`;
    page.drawText(taxTxt, { x: valRightX - font.widthOfTextAtSize(taxTxt, 9.5), y, size: 9.5, font, color: BLACK });
    y -= 19;
  }

  page.drawText('TOTAL DUE:', { x: labelX, y, size: 10, font, color: BLACK });
  const totalTxt = `${formatMoney(inv.totalPayable, inv.currency)} ${inv.currency}`;
  page.drawText(totalTxt, {
    x: valRightX - fontBold.widthOfTextAtSize(totalTxt, 12.5),
    y,
    size: 12.5,
    font: fontBold,
    color: BLACK,
  });

  drawThankYouFooter(pdfDoc, inv.companySnapshot.companyName, font, true);
}

// ============================================================================
// TEMPLATE 2: MODERN MINIMAL (Sans-serif + Top Accent Bar)
// ============================================================================
async function renderModernMinimal(
  pdfDoc: PDFDocument,
  inv: InvoiceRecord,
  logoImage: PDFImage | null,
  accentRgb: [number, number, number]
) {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(accentRgb[0], accentRgb[1], accentRgb[2]);

  const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  page.drawRectangle({ x: 0, y: PAGE_H - 6, width: PAGE_W, height: 6, color: accent });

  let y = PAGE_H - 44;
  let leftY = y;
  if (logoImage) {
    const scale = Math.min(140 / logoImage.width, 38 / logoImage.height, 1);
    const dw = logoImage.width * scale;
    const dh = logoImage.height * scale;
    page.drawImage(logoImage, { x: MARGIN_X, y: leftY - dh, width: dw, height: dh });
    leftY -= dh + 10;
  }
  page.drawText(safePdfText(inv.companySnapshot.companyName || 'Company Name'), {
    x: MARGIN_X,
    y: leftY - 12,
    size: 14,
    font: fontBold,
    color: INK,
  });
  leftY -= 26;

  const lines: string[] = [];
  if (inv.companySnapshot.address) lines.push(...wrapText(safePdfText(inv.companySnapshot.address), font, 8.8, 280));
  const contact = [inv.companySnapshot.phone, inv.companySnapshot.email].filter(Boolean).map(safePdfText).join('  ·  ');
  if (contact) lines.push(contact);
  const authLine = buildAuthorityLine(inv);
  if (authLine) lines.push(authLine);
  if (inv.companySnapshot.gstHstNumber) lines.push(`GST/HST #: ${safePdfText(inv.companySnapshot.gstHstNumber)}`);
  if (inv.companySnapshot.businessRegNumber) lines.push(`Business Reg #: ${safePdfText(inv.companySnapshot.businessRegNumber)}`);

  for (const l of lines) {
    page.drawText(l, { x: MARGIN_X, y: leftY, size: 8.6, font, color: MUTED });
    leftY -= 12;
  }

  let rightY = y;
  const titleW = fontBold.widthOfTextAtSize('INVOICE', 22);
  page.drawText('INVOICE', { x: PAGE_W - MARGIN_X - titleW, y: rightY - 16, size: 22, font: fontBold, color: accent });
  rightY -= 36;

  const meta: Array<[string, string]> = [
    ['Invoice #', safePdfText(inv.invoiceNumber)],
    ['Date', safePdfText(formatReadableDate(inv.invoiceDate))],
  ];
  if (inv.dueDate) meta.push(['Due Date', safePdfText(formatReadableDate(inv.dueDate))]);
  if (inv.paymentTerms) meta.push(['Terms', safePdfText(inv.paymentTerms)]);
  meta.push(['Currency', inv.currency]);

  for (const [k, v] of meta) {
    const vw = fontBold.widthOfTextAtSize(v, 9);
    const kw = font.widthOfTextAtSize(k, 8.5);
    page.drawText(k, { x: PAGE_W - MARGIN_X - Math.max(vw, 90) - 18 - kw, y: rightY, size: 8.5, font, color: LIGHT_MUTED });
    page.drawText(v, { x: PAGE_W - MARGIN_X - vw, y: rightY, size: 9, font: fontBold, color: INK });
    rightY -= 14;
  }

  y = Math.min(leftY, rightY) - 16;
  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: PAGE_W - MARGIN_X, y }, thickness: 0.75, color: LINE });
  y -= 20;

  // Bill To & Load Details
  const colW = (CONTENT_W - 28) / 2;
  const col2X = MARGIN_X + colW + 28;

  let by = y;
  page.drawText('BILL TO', { x: MARGIN_X, y: by, size: 7.5, font: fontBold, color: accent });
  by -= 15;
  page.drawText(safePdfText(inv.broker.companyName || 'Not specified'), { x: MARGIN_X, y: by, size: 10.5, font: fontBold, color: INK });
  by -= 13.5;
  for (const l of wrapText(safePdfText(inv.broker.address), font, 8.8, colW)) {
    page.drawText(l, { x: MARGIN_X, y: by, size: 8.8, font, color: MUTED });
    by -= 12;
  }
  if (inv.broker.phone) {
    page.drawText(`Tel: ${safePdfText(inv.broker.phone)}`, { x: MARGIN_X, y: by, size: 8.8, font, color: MUTED });
    by -= 12;
  }
  if (inv.broker.email) {
    page.drawText(safePdfText(inv.broker.email), { x: MARGIN_X, y: by, size: 8.8, font, color: MUTED });
    by -= 12;
  }

  let ly = y;
  page.drawText('LOAD DETAILS', { x: col2X, y: ly, size: 7.5, font: fontBold, color: accent });
  ly -= 15;
  const pairs: Array<[string, string]> = [];
  if (inv.load.loadNumber) pairs.push(['Load #', safePdfText(inv.load.loadNumber)]);
  if (inv.load.referenceNumber) pairs.push(['Ref / PO #', safePdfText(inv.load.referenceNumber)]);
  if (inv.load.commodity) pairs.push(['Commodity', safePdfText(inv.load.commodity)]);
  if (inv.load.weight) pairs.push(['Weight', safePdfText(inv.load.weight)]);
  if (inv.load.dimensions) pairs.push(['Dimensions', safePdfText(inv.load.dimensions)]);
  if (inv.load.trailerType) pairs.push(['Equipment', safePdfText(inv.load.trailerType)]);
  for (const [k, v] of pairs) {
    page.drawText(k, { x: col2X, y: ly, size: 8.5, font, color: LIGHT_MUTED });
    page.drawText(v.slice(0, 32), { x: col2X + 66, y: ly, size: 8.8, font: fontBold, color: INK });
    ly -= 13;
  }

  y = Math.min(by, ly) - 18;

  // Route strip
  const puLines = wrapText(safePdfText(inv.load.pickupLocation || 'Not specified'), fontBold, 9.2, colW - 20);
  const doLines = wrapText(safePdfText(inv.load.deliveryLocation || 'Not specified'), fontBold, 9.2, colW - 20);
  const stripH = 42 + Math.max(puLines.length, doLines.length, 1) * 12;
  page.drawRectangle({ x: MARGIN_X, y: y - stripH, width: CONTENT_W, height: stripH, color: SURFACE, borderColor: LINE, borderWidth: 0.75 });
  const midX = MARGIN_X + CONTENT_W / 2;
  page.drawLine({ start: { x: midX, y: y - 10 }, end: { x: midX, y: y - stripH + 10 }, thickness: 0.75, color: LINE });

  page.drawText('PICKUP', { x: MARGIN_X + 12, y: y - 15, size: 7, font: fontBold, color: MUTED });
  if (inv.load.pickupDate) page.drawText(safePdfText(inv.load.pickupDate), { x: MARGIN_X + 12, y: y - 26, size: 8, font, color: MUTED });
  puLines.forEach((l, i) => page.drawText(l, { x: MARGIN_X + 12, y: y - 39 - i * 12, size: 9.2, font: fontBold, color: INK }));

  page.drawText('DELIVERY', { x: midX + 12, y: y - 15, size: 7, font: fontBold, color: MUTED });
  if (inv.load.deliveryDate) page.drawText(safePdfText(inv.load.deliveryDate), { x: midX + 12, y: y - 26, size: 8, font, color: MUTED });
  doLines.forEach((l, i) => page.drawText(l, { x: midX + 12, y: y - 39 - i * 12, size: 9.2, font: fontBold, color: INK }));

  y -= stripH + 24;

  // Rate table
  page.drawRectangle({ x: MARGIN_X, y: y - 22, width: CONTENT_W, height: 22, color: SURFACE });
  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: PAGE_W - MARGIN_X, y }, thickness: 0.75, color: LINE });
  page.drawLine({ start: { x: MARGIN_X, y: y - 22 }, end: { x: PAGE_W - MARGIN_X, y: y - 22 }, thickness: 0.75, color: LINE });
  page.drawText('DESCRIPTION', { x: MARGIN_X + 10, y: y - 14.5, size: 7.5, font: fontBold, color: MUTED });
  const ah = `AMOUNT (${inv.currency})`;
  page.drawText(ah, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(ah, 7.5), y: y - 14.5, size: 7.5, font: fontBold, color: MUTED });
  y -= 22;

  for (const row of buildLineItems(inv)) {
    const label = row.description === 'Amount' ? 'Linehaul Freight Rate' : row.description;
    page.drawText(label, { x: MARGIN_X + 10, y: y - 16, size: 9.5, font, color: row.isDeduction ? accent : INK });
    const amtTxt = row.isDeduction ? `-${formatMoney(Math.abs(Number(row.amount.replace(/[, -]/g, '')) || 0), inv.currency)}` : formatMoney(Number(row.amount.replace(/,/g, '')) || 0, inv.currency);
    page.drawText(amtTxt, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(amtTxt, 9.5), y: y - 16, size: 9.5, font: fontBold, color: row.isDeduction ? accent : INK });
    y -= 26;
    page.drawLine({ start: { x: MARGIN_X, y }, end: { x: PAGE_W - MARGIN_X, y }, thickness: 0.5, color: LINE });
  }

  y -= 18;
  const totalsX = PAGE_W - MARGIN_X - 220;
  page.drawText('Subtotal', { x: totalsX, y, size: 9, font, color: MUTED });
  const subS = formatMoney(inv.subtotal, inv.currency);
  page.drawText(subS, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(subS, 9.5), y, size: 9.5, font: fontBold, color: INK });
  y -= 16;

  page.drawText(inv.taxEnabled && inv.taxRate > 0 ? `${safePdfText(inv.taxLabel || 'GST/HST')} (${inv.taxRate}%)` : 'GST/HST', { x: totalsX, y, size: 9, font, color: MUTED });
  const taxS = inv.taxEnabled && inv.taxRate > 0 ? formatMoney(inv.taxAmount, inv.currency) : '$0.00';
  page.drawText(taxS, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(taxS, 9.5), y, size: 9.5, font: fontBold, color: INK });
  y -= 12;

  page.drawLine({ start: { x: totalsX, y }, end: { x: PAGE_W - MARGIN_X, y }, thickness: 1.25, color: accent });
  y -= 18;
  page.drawText(`Total Payable (${inv.currency})`, { x: totalsX, y, size: 10.5, font: fontBold, color: INK });
  const totS = formatMoney(inv.totalPayable, inv.currency);
  page.drawText(totS, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(totS, 12), y, size: 12, font: fontBold, color: accent });

  drawThankYouFooter(pdfDoc, inv.companySnapshot.companyName, font, false);
}

// ============================================================================
// TEMPLATE 3: DISPATCH LEDGER (Bold Accent Banner Header)
// ============================================================================
async function renderDispatchLedger(
  pdfDoc: PDFDocument,
  inv: InvoiceRecord,
  logoImage: PDFImage | null,
  accentRgb: [number, number, number]
) {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(accentRgb[0], accentRgb[1], accentRgb[2]);
  const white = rgb(1, 1, 1);

  const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  const bannerH = 98;
  page.drawRectangle({ x: 0, y: PAGE_H - bannerH, width: PAGE_W, height: bannerH, color: accent });

  let lx = MARGIN_X;
  if (logoImage) {
    const scale = Math.min(44 / logoImage.height, 90 / logoImage.width, 1);
    const dw = logoImage.width * scale;
    const dh = logoImage.height * scale;
    page.drawRectangle({ x: lx - 4, y: PAGE_H - 66, width: dw + 8, height: dh + 8, color: white });
    page.drawImage(logoImage, { x: lx, y: PAGE_H - 62, width: dw, height: dh });
    lx += dw + 16;
  }

  page.drawText(safePdfText(inv.companySnapshot.companyName || 'Freight Carrier'), {
    x: lx,
    y: PAGE_H - 42,
    size: 16,
    font: fontBold,
    color: white,
  });
  const subContact = [inv.companySnapshot.phone, inv.companySnapshot.email].filter(Boolean).map(safePdfText).join('  ·  ');
  if (subContact) {
    page.drawText(subContact, { x: lx, y: PAGE_H - 58, size: 8.8, font, color: rgb(0.93, 0.93, 0.95) });
  }
  const authLine = buildAuthorityLine(inv);
  if (authLine) {
    page.drawText(authLine, { x: lx, y: PAGE_H - 72, size: 8.2, font, color: rgb(0.9, 0.9, 0.93) });
  }

  const invTxt = 'FREIGHT INVOICE';
  page.drawText(invTxt, { x: PAGE_W - MARGIN_X - fontBold.widthOfTextAtSize(invTxt, 11), y: PAGE_H - 36, size: 11, font: fontBold, color: rgb(0.93, 0.93, 0.95) });
  const numTxt = safePdfText(`#${inv.invoiceNumber}`);
  page.drawText(numTxt, { x: PAGE_W - MARGIN_X - fontBold.widthOfTextAtSize(numTxt, 18), y: PAGE_H - 58, size: 18, font: fontBold, color: white });
  const totHead = `${formatMoney(inv.totalPayable, inv.currency)} ${inv.currency}`;
  page.drawText(totHead, { x: PAGE_W - MARGIN_X - fontBold.widthOfTextAtSize(totHead, 10.5), y: PAGE_H - 76, size: 10.5, font: fontBold, color: white });

  let y = PAGE_H - bannerH - 22;

  // Compact 4-column dispatch meta strip
  const cells: Array<[string, string]> = [
    ['INVOICE DATE', formatReadableDate(inv.invoiceDate)],
    ['DUE DATE', inv.dueDate ? formatReadableDate(inv.dueDate) : inv.paymentTerms || 'Upon Receipt'],
    ['LOAD #', inv.load.loadNumber || '—'],
    ['REF / PO #', inv.load.referenceNumber || '—'],
  ];
  const cellW = CONTENT_W / 4;
  page.drawRectangle({ x: MARGIN_X, y: y - 40, width: CONTENT_W, height: 40, color: SURFACE, borderColor: LINE, borderWidth: 0.75 });
  cells.forEach(([k, v], i) => {
    const cx = MARGIN_X + i * cellW;
    if (i > 0) page.drawLine({ start: { x: cx, y }, end: { x: cx, y: y - 40 }, thickness: 0.75, color: LINE });
    page.drawText(k, { x: cx + 10, y: y - 14, size: 6.8, font: fontBold, color: MUTED });
    page.drawText(safePdfText(v).slice(0, 18), { x: cx + 10, y: y - 30, size: 9.5, font: fontBold, color: INK });
  });

  y -= 62;

  // Broker & Carrier / Commodity split
  const colW = (CONTENT_W - 24) / 2;
  let by = y;
  page.drawText('BILL TO (BROKER)', { x: MARGIN_X, y: by, size: 7.5, font: fontBold, color: accent });
  by -= 15;
  page.drawText(safePdfText(inv.broker.companyName || 'Not specified'), { x: MARGIN_X, y: by, size: 10.5, font: fontBold, color: INK });
  by -= 13;
  for (const l of wrapText(safePdfText(inv.broker.address), font, 8.8, colW)) {
    page.drawText(l, { x: MARGIN_X, y: by, size: 8.8, font, color: MUTED });
    by -= 11.5;
  }
  const bc = [inv.broker.phone, inv.broker.email].filter(Boolean).map(safePdfText).join(' · ');
  if (bc) {
    page.drawText(bc.slice(0, 52), { x: MARGIN_X, y: by, size: 8.4, font, color: MUTED });
    by -= 12;
  }

  let ry = y;
  const rx = MARGIN_X + colW + 24;
  page.drawText('FREIGHT SUMMARY', { x: rx, y: ry, size: 7.5, font: fontBold, color: accent });
  ry -= 15;
  const desc = buildDescriptionLines(inv);
  page.drawText(desc.primary.slice(0, 40), { x: rx, y: ry, size: 10, font: fontBold, color: INK });
  ry -= 13;
  if (desc.secondary) {
    page.drawText(desc.secondary.slice(0, 48), { x: rx, y: ry, size: 8.8, font, color: MUTED });
    ry -= 12;
  }
  if (inv.companySnapshot.gstHstNumber) {
    page.drawText(`Carrier GST/HST: ${safePdfText(inv.companySnapshot.gstHstNumber)}`, { x: rx, y: ry, size: 8.4, font, color: MUTED });
    ry -= 12;
  }

  y = Math.min(by, ry) - 20;

  // Route rows
  page.drawRectangle({ x: MARGIN_X, y: y - 54, width: CONTENT_W, height: 54, borderColor: LINE, borderWidth: 0.75 });
  page.drawLine({ start: { x: MARGIN_X, y: y - 27 }, end: { x: PAGE_W - MARGIN_X, y: y - 27 }, thickness: 0.5, color: LINE });
  page.drawText('ORIGIN', { x: MARGIN_X + 10, y: y - 16.5, size: 7, font: fontBold, color: accent });
  page.drawText(safePdfText(inv.load.pickupLocation || 'Not specified').slice(0, 58), { x: MARGIN_X + 68, y: y - 17, size: 9, font: fontBold, color: INK });
  if (inv.load.pickupDate) {
    const pd = safePdfText(inv.load.pickupDate);
    page.drawText(pd, { x: PAGE_W - MARGIN_X - 10 - font.widthOfTextAtSize(pd, 8.2), y: y - 17, size: 8.2, font, color: MUTED });
  }
  page.drawText('DELIVERY', { x: MARGIN_X + 10, y: y - 43.5, size: 7, font: fontBold, color: accent });
  page.drawText(safePdfText(inv.load.deliveryLocation || 'Not specified').slice(0, 58), { x: MARGIN_X + 68, y: y - 44, size: 9, font: fontBold, color: INK });
  if (inv.load.deliveryDate) {
    const dd = safePdfText(inv.load.deliveryDate);
    page.drawText(dd, { x: PAGE_W - MARGIN_X - 10 - font.widthOfTextAtSize(dd, 8.2), y: y - 44, size: 8.2, font, color: MUTED });
  }

  y -= 76;

  // Alternating shaded ledger table
  page.drawRectangle({ x: MARGIN_X, y: y - 24, width: CONTENT_W, height: 24, color: INK });
  page.drawText('CHARGE DESCRIPTION', { x: MARGIN_X + 10, y: y - 15.5, size: 7.5, font: fontBold, color: white });
  const aH = `AMOUNT (${inv.currency})`;
  page.drawText(aH, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(aH, 7.5), y: y - 15.5, size: 7.5, font: fontBold, color: white });
  y -= 24;

  buildLineItems(inv).forEach((item, idx) => {
    if (idx % 2 === 1) {
      page.drawRectangle({ x: MARGIN_X, y: y - 26, width: CONTENT_W, height: 26, color: SURFACE });
    }
    const label = item.description === 'Amount' ? 'Linehaul Freight Rate' : item.description;
    page.drawText(label, { x: MARGIN_X + 10, y: y - 16.5, size: 9.2, font, color: item.isDeduction ? accent : INK });
    const rawNum = Number(item.amount.replace(/[, -]/g, '')) || 0;
    const amtTxt = item.isDeduction ? `-${formatMoney(rawNum, inv.currency)}` : formatMoney(rawNum, inv.currency);
    page.drawText(amtTxt, { x: PAGE_W - MARGIN_X - 10 - fontBold.widthOfTextAtSize(amtTxt, 9.2), y: y - 16.5, size: 9.2, font: fontBold, color: item.isDeduction ? accent : INK });
    y -= 26;
  });

  y -= 20;
  const cardW = 225;
  const cardX = PAGE_W - MARGIN_X - cardW;
  const cardH = inv.taxEnabled && inv.taxRate > 0 ? 78 : 58;
  page.drawRectangle({ x: cardX, y: y - cardH, width: cardW, height: cardH, color: SURFACE, borderColor: LINE, borderWidth: 0.75 });
  let cy = y - 18;
  page.drawText('Subtotal', { x: cardX + 12, y: cy, size: 9, font, color: MUTED });
  const subTxt = formatMoney(inv.subtotal, inv.currency);
  page.drawText(subTxt, { x: cardX + cardW - 12 - fontBold.widthOfTextAtSize(subTxt, 9), y: cy, size: 9, font: fontBold, color: INK });
  cy -= 16;
  if (inv.taxEnabled && inv.taxRate > 0) {
    page.drawText(`${safePdfText(inv.taxLabel || 'GST/HST')} (${inv.taxRate}%)`, { x: cardX + 12, y: cy, size: 9, font, color: MUTED });
    const txTxt = formatMoney(inv.taxAmount, inv.currency);
    page.drawText(txTxt, { x: cardX + cardW - 12 - fontBold.widthOfTextAtSize(txTxt, 9), y: cy, size: 9, font: fontBold, color: INK });
    cy -= 18;
  }
  page.drawLine({ start: { x: cardX + 12, y: cy + 8 }, end: { x: cardX + cardW - 12, y: cy + 8 }, thickness: 1, color: accent });
  page.drawText('TOTAL DUE', { x: cardX + 12, y: cy - 8, size: 9.5, font: fontBold, color: INK });
  const tTxt = `${formatMoney(inv.totalPayable, inv.currency)} ${inv.currency}`;
  page.drawText(tTxt, { x: cardX + cardW - 12 - fontBold.widthOfTextAtSize(tTxt, 11.5), y: cy - 8, size: 11.5, font: fontBold, color: accent });

  drawThankYouFooter(pdfDoc, inv.companySnapshot.companyName, font, false);
}

// ============================================================================
// TEMPLATE 4: EXECUTIVE SPLIT (Left Metadata Rail + Clean Rate Sheet)
// ============================================================================
async function renderExecutiveSplit(
  pdfDoc: PDFDocument,
  inv: InvoiceRecord,
  logoImage: PDFImage | null,
  accentRgb: [number, number, number]
) {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(accentRgb[0], accentRgb[1], accentRgb[2]);

  const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  const railW = 176;

  // Tinted left sidebar rail
  page.drawRectangle({ x: 0, y: 0, width: railW, height: PAGE_H, color: SURFACE });
  page.drawLine({ start: { x: railW, y: 0 }, end: { x: railW, y: PAGE_H }, thickness: 0.75, color: LINE });

  let ry = PAGE_H - 46;
  const rx = 24;
  if (logoImage) {
    const scale = Math.min(126 / logoImage.width, 38 / logoImage.height, 1);
    const dw = logoImage.width * scale;
    const dh = logoImage.height * scale;
    page.drawImage(logoImage, { x: rx, y: ry - dh, width: dw, height: dh });
    ry -= dh + 16;
  }

  page.drawText(safePdfText(inv.companySnapshot.companyName || 'Company'), {
    x: rx,
    y: ry - 10,
    size: 11.5,
    font: fontBold,
    color: INK,
  });
  ry -= 26;

  const railBlock = (label: string, values: string[]) => {
    const clean = values.filter((v) => v && v.trim());
    if (clean.length === 0) return;
    page.drawText(label, { x: rx, y: ry, size: 6.8, font: fontBold, color: accent });
    ry -= 12;
    for (const v of clean) {
      for (const l of wrapText(safePdfText(v), font, 8.2, railW - 44)) {
        page.drawText(l, { x: rx, y: ry, size: 8.2, font, color: MUTED });
        ry -= 11;
      }
    }
    ry -= 12;
  };

  railBlock('ADDRESS', [inv.companySnapshot.address]);
  railBlock('CONTACT', [inv.companySnapshot.phone, inv.companySnapshot.email]);
  railBlock('AUTHORITIES', [
    inv.companySnapshot.mcNumber ? `MC #: ${inv.companySnapshot.mcNumber}` : '',
    inv.companySnapshot.dotNumber ? `DOT #: ${inv.companySnapshot.dotNumber}` : '',
    inv.companySnapshot.nscNumber ? `NSC #: ${inv.companySnapshot.nscNumber}` : '',
    inv.companySnapshot.gstHstNumber ? `GST/HST: ${inv.companySnapshot.gstHstNumber}` : '',
    inv.companySnapshot.businessRegNumber ? `BN: ${inv.companySnapshot.businessRegNumber}` : '',
  ]);
  railBlock('INVOICE META', [
    `Invoice #: ${inv.invoiceNumber}`,
    `Date: ${formatReadableDate(inv.invoiceDate)}`,
    inv.dueDate ? `Due: ${formatReadableDate(inv.dueDate)}` : '',
    inv.paymentTerms ? `Terms: ${inv.paymentTerms}` : '',
    `Currency: ${inv.currency}`,
  ]);

  // Main right content area
  const mainX = railW + 30;
  const mainW = PAGE_W - mainX - 38;
  let my = PAGE_H - 54;

  page.drawText('INVOICE', { x: mainX, y: my, size: 22, font: fontBold, color: accent });
  const invNumTxt = safePdfText(`#${inv.invoiceNumber}`);
  page.drawText(invNumTxt, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(invNumTxt, 12), y: my + 3, size: 12, font: fontBold, color: INK });
  my -= 24;
  page.drawLine({ start: { x: mainX, y: my }, end: { x: PAGE_W - 38, y: my }, thickness: 1, color: accent });
  my -= 22;

  page.drawText('BILL TO', { x: mainX, y: my, size: 7.2, font: fontBold, color: LIGHT_MUTED });
  my -= 14;
  page.drawText(safePdfText(inv.broker.companyName || 'Not specified'), { x: mainX, y: my, size: 11, font: fontBold, color: INK });
  my -= 13;
  for (const l of wrapText(safePdfText(inv.broker.address), font, 8.6, mainW)) {
    page.drawText(l, { x: mainX, y: my, size: 8.6, font, color: MUTED });
    my -= 11.5;
  }
  const bc = [inv.broker.email, inv.broker.phone].filter(Boolean).map(safePdfText).join(' · ');
  if (bc) {
    page.drawText(bc, { x: mainX, y: my, size: 8.4, font, color: MUTED });
    my -= 12;
  }

  my -= 18;
  page.drawText('SHIPMENT & ROUTE', { x: mainX, y: my, size: 7.2, font: fontBold, color: LIGHT_MUTED });
  my -= 15;
  const shipRows: Array<[string, string]> = [
    ['Load #', inv.load.loadNumber || '—'],
    ['Pickup', [inv.load.pickupLocation, inv.load.pickupDate].filter(Boolean).join(' · ') || '—'],
    ['Delivery', [inv.load.deliveryLocation, inv.load.deliveryDate].filter(Boolean).join(' · ') || '—'],
    ['Freight', [inv.load.commodity, inv.load.weight, inv.load.dimensions, inv.load.trailerType].filter(Boolean).join(' · ') || '—'],
  ];
  for (const [k, v] of shipRows) {
    page.drawText(k, { x: mainX, y: my, size: 8.5, font: fontBold, color: MUTED });
    const vLines = wrapText(safePdfText(v), font, 8.6, mainW - 64);
    vLines.forEach((l, i) => page.drawText(l, { x: mainX + 64, y: my - i * 11, size: 8.6, font, color: INK }));
    my -= Math.max(15, vLines.length * 11 + 5);
  }

  my -= 16;
  page.drawLine({ start: { x: mainX, y: my }, end: { x: PAGE_W - 38, y: my }, thickness: 0.75, color: LINE });
  my -= 16;
  page.drawText('DESCRIPTION', { x: mainX, y: my, size: 7.2, font: fontBold, color: LIGHT_MUTED });
  const ea = `AMOUNT (${inv.currency})`;
  page.drawText(ea, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(ea, 7.2), y: my, size: 7.2, font: fontBold, color: LIGHT_MUTED });
  my -= 10;
  page.drawLine({ start: { x: mainX, y: my }, end: { x: PAGE_W - 38, y: my }, thickness: 0.75, color: LINE });
  my -= 18;

  for (const row of buildLineItems(inv)) {
    const label = row.description === 'Amount' ? 'Linehaul Freight Rate' : row.description;
    page.drawText(label, { x: mainX, y: my, size: 9.2, font, color: row.isDeduction ? accent : INK });
    const rawNum = Number(row.amount.replace(/[, -]/g, '')) || 0;
    const amtTxt = row.isDeduction ? `-${formatMoney(rawNum, inv.currency)}` : formatMoney(rawNum, inv.currency);
    page.drawText(amtTxt, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(amtTxt, 9.2), y: my, size: 9.2, font: fontBold, color: row.isDeduction ? accent : INK });
    my -= 20;
  }

  my -= 10;
  page.drawLine({ start: { x: mainX, y: my }, end: { x: PAGE_W - 38, y: my }, thickness: 0.75, color: LINE });
  my -= 16;
  page.drawText('Subtotal', { x: mainX, y: my, size: 8.8, font, color: MUTED });
  const subT = formatMoney(inv.subtotal, inv.currency);
  page.drawText(subT, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(subT, 9), y: my, size: 9, font: fontBold, color: INK });
  my -= 15;
  if (inv.taxEnabled && inv.taxRate > 0) {
    page.drawText(`${safePdfText(inv.taxLabel || 'GST/HST')} (${inv.taxRate}%)`, { x: mainX, y: my, size: 8.8, font, color: MUTED });
    const taxT = formatMoney(inv.taxAmount, inv.currency);
    page.drawText(taxT, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(taxT, 9), y: my, size: 9, font: fontBold, color: INK });
    my -= 15;
  }
  my -= 4;
  page.drawText('TOTAL PAYABLE', { x: mainX, y: my, size: 10, font: fontBold, color: INK });
  const tPay = `${formatMoney(inv.totalPayable, inv.currency)} ${inv.currency}`;
  page.drawText(tPay, { x: PAGE_W - 38 - fontBold.widthOfTextAtSize(tPay, 13), y: my, size: 13, font: fontBold, color: accent });

  page.drawText(`Thank you for your business with ${safePdfText(inv.companySnapshot.companyName || 'our company')}.`, {
    x: mainX,
    y: 34,
    size: 7.5,
    font,
    color: LIGHT_MUTED,
  });
}

// ============================================================================
// PUBLIC API: Generate Single Invoice PDF
// ============================================================================
export async function generateInvoicePdfBytes(
  invoice: InvoiceRecord,
  logoDataUrl = '',
  accentTheme: AccentTheme = 'burgundy',
  templateOverride?: InvoiceTemplate
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Invoice ${invoice.invoiceNumber}`);
  pdfDoc.setAuthor(safePdfText(invoice.companySnapshot.companyName || 'Freight Carrier'));
  pdfDoc.setSubject(safePdfText(`Freight Invoice for Load ${invoice.load.loadNumber || invoice.invoiceNumber}`));

  const theme = ACCENT_THEMES[accentTheme] || ACCENT_THEMES.burgundy;
  const logoImage = await embedLogo(pdfDoc, logoDataUrl);
  const template: InvoiceTemplate = templateOverride || invoice.template || 'classic';

  if (template === 'modern') {
    await renderModernMinimal(pdfDoc, invoice, logoImage, theme.pdfRgb);
  } else if (template === 'ledger') {
    await renderDispatchLedger(pdfDoc, invoice, logoImage, theme.pdfRgb);
  } else if (template === 'executive') {
    await renderExecutiveSplit(pdfDoc, invoice, logoImage, theme.pdfRgb);
  } else {
    await renderClassicFreight(pdfDoc, invoice, logoImage);
  }

  return pdfDoc.save();
}

// ============================================================================
// PUBLIC API: Merge Mixed Freight Packet (Invoices + Rate Cons + PODs + Images)
// ============================================================================
export type PacketMergeItem =
  | {
      kind: 'saved-invoice';
      invoice: InvoiceRecord;
      label: string;
    }
  | {
      kind: 'uploaded-pdf';
      bytes: Uint8Array;
      label: string;
    }
  | {
      kind: 'uploaded-image';
      bytes: Uint8Array;
      mimeType: string;
      dataUrl: string;
      label: string;
    };

export async function mergePacketToPdfBytes(
  items: PacketMergeItem[],
  logoDataUrl = '',
  accentTheme: AccentTheme = 'burgundy'
): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  merged.setTitle(`Merged Freight Packet (${items.length} documents)`);

  for (const item of items) {
    if (item.kind === 'saved-invoice') {
      const bytes = await generateInvoicePdfBytes(item.invoice, logoDataUrl, accentTheme);
      const doc = await PDFDocument.load(bytes);
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    } else if (item.kind === 'uploaded-pdf') {
      const doc = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    } else if (item.kind === 'uploaded-image') {
      let img: PDFImage | null = null;
      if (item.mimeType === 'image/png') {
        img = await merged.embedPng(item.bytes);
      } else if (item.mimeType === 'image/jpeg' || item.mimeType === 'image/jpg') {
        img = await merged.embedJpg(item.bytes);
      } else if (item.mimeType === 'image/webp') {
        const pngBytes = await convertWebpToPngBytes(item.dataUrl);
        if (pngBytes) img = await merged.embedPng(pngBytes);
      }
      if (img) {
        const isLandscape = img.width > img.height * 1.15;
        const pageW = isLandscape ? PAGE_H : PAGE_W;
        const pageH = isLandscape ? PAGE_W : PAGE_H;
        const margin = 24;
        const scale = Math.min((pageW - margin * 2) / img.width, (pageH - margin * 2) / img.height, 1);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const page = merged.addPage([pageW, pageH]);
        page.drawImage(img, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
    }
  }

  return merged.save();
}

export async function mergeInvoicesToPdfBytes(
  invoices: InvoiceRecord[],
  logoDataUrl = '',
  accentTheme: AccentTheme = 'burgundy'
): Promise<Uint8Array> {
  return mergePacketToPdfBytes(
    invoices.map((invoice) => ({
      kind: 'saved-invoice' as const,
      invoice,
      label: invoice.invoiceNumber,
    })),
    logoDataUrl,
    accentTheme
  );
}
