import React from 'react';
import { X, Download, Share2, Loader2, Trash2, AlertTriangle } from 'lucide-react';
import {
  INVOICE_TEMPLATES,
  formatMoney,
  type AccentTheme,
  type InvoiceRecord,
  type InvoiceTemplate,
} from '../types';
import { generateInvoicePdfBytes } from '../lib/pdf';
import { canSharePdfFiles, downloadPdfBytes, sanitizeFilename, sharePdfBytes } from '../lib/fileUtils';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface InvoicePreviewModalProps {
  invoice: InvoiceRecord;
  logoDataUrl: string;
  accentTheme: AccentTheme;
  onClose: () => void;
  onSaveAndDownload?: (selectedTemplate: InvoiceTemplate) => Promise<void>;
  saving?: boolean;
}

export function InvoicePreviewModal({
  invoice,
  logoDataUrl,
  accentTheme,
  onClose,
  onSaveAndDownload,
  saving = false,
}: InvoicePreviewModalProps) {
  const [template, setTemplate] = React.useState<InvoiceTemplate>(invoice.template || 'classic');
  const [pdfBytes, setPdfBytes] = React.useState<Uint8Array | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [generating, setGenerating] = React.useState(true);
  const [sharing, setSharing] = React.useState(false);
  const nativeShareAvailable = React.useMemo(() => canSharePdfFiles(), []);

  React.useEffect(() => {
    let active = true;
    setGenerating(true);
    setError(null);

    generateInvoicePdfBytes(invoice, logoDataUrl, accentTheme, template)
      .then((bytes) => {
        if (!active) return;
        setPdfBytes(bytes);
        setGenerating(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to render PDF preview.');
        setGenerating(false);
      });

    return () => {
      active = false;
    };
  }, [invoice, logoDataUrl, accentTheme, template]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const handleDownload = async () => {
    if (onSaveAndDownload) {
      await onSaveAndDownload(template);
      onClose();
      return;
    }
    if (!pdfBytes) return;
    downloadPdfBytes(pdfBytes, `Invoice_${sanitizeFilename(invoice.invoiceNumber)}.pdf`);
  };

  const handleShare = async () => {
    if (!pdfBytes) return;
    setSharing(true);
    try {
      await sharePdfBytes(
        pdfBytes,
        `Invoice_${sanitizeFilename(invoice.invoiceNumber)}.pdf`,
        `Invoice ${invoice.invoiceNumber}`
      );
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-900/50 flex items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${invoice.invoiceNumber} preview`}
    >
      <div className="bg-white sm:border sm:border-neutral-200 rounded-none sm:rounded-xl w-full max-w-5xl h-[100dvh] sm:h-[90vh] flex flex-col overflow-hidden shadow-xl pt-safe pb-safe">
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-neutral-900 truncate">
                Invoice {invoice.invoiceNumber}
              </h2>
              <p className="text-xs text-neutral-500 truncate tabular-nums">
                {invoice.broker.companyName || 'Broker not specified'} · Load{' '}
                {invoice.load.loadNumber || '—'} · {formatMoney(invoice.totalPayable, invoice.currency)}{' '}
                {invoice.currency}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close preview"
              className="sm:hidden min-h-[44px] min-w-[44px] -mt-1.5 -mr-1.5 flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer disabled:opacity-40 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <select
              value={template}
              onChange={(e) => setTemplate(e.target.value as InvoiceTemplate)}
              aria-label="Invoice format template"
              className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium text-neutral-700 accent-border-focus"
            >
              {INVOICE_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
            {nativeShareAvailable && !onSaveAndDownload && (
              <button
                type="button"
                onClick={() => void handleShare()}
                disabled={!pdfBytes || sharing}
                className="min-h-[42px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {sharing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />}
                Share
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={(!pdfBytes && !onSaveAndDownload) || saving}
              className="accent-btn min-h-[42px] sm:min-h-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {onSaveAndDownload
                ? saving
                  ? 'Saving...'
                  : 'Save & Download PDF'
                : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close preview"
              className="hidden sm:flex p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-neutral-100 relative overflow-hidden">
          {generating && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-sm text-neutral-600">
              <Loader2 className="w-5 h-5 animate-spin accent-text" />
              <span>Rendering {INVOICE_TEMPLATES.find((t) => t.id === template)?.name} PDF...</span>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-sm bg-white border border-red-200 rounded-xl p-5 text-sm text-red-800">
                <p className="font-medium mb-1">Preview unavailable</p>
                <p className="text-red-700">{error}</p>
              </div>
            </div>
          )}
          {pdfBytes && !generating && !error && (
            <PdfCanvasViewer pdfBytes={pdfBytes} className="w-full h-full" />
          )}
        </div>
      </div>
    </div>
  );
}

interface ConfirmDeleteModalProps {
  invoiceNumber: string;
  brokerName: string;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteModal({
  invoiceNumber,
  brokerName,
  deleting,
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, deleting]);

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-900/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm invoice deletion"
    >
      <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md p-5 sm:p-6 shadow-xl">
        <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-700 mb-4">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h2 className="text-base font-semibold text-neutral-900 mb-1.5">
          Delete invoice {invoiceNumber}?
        </h2>
        <p className="text-sm text-neutral-600 leading-relaxed mb-6">
          This permanently removes the invoice record{brokerName ? ` for ${brokerName}` : ''} from your invoice history. This action cannot be undone.
        </p>
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-neutral-200 bg-white text-sm font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-sm font-medium text-white cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            {deleting ? 'Deleting...' : 'Delete invoice'}
          </button>
        </div>
      </div>
    </div>
  );
}
