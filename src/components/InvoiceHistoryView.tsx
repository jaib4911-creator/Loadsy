import React from 'react';
import {
  Search,
  Eye,
  Download,
  Trash2,
  FileUp,
  X,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
} from 'lucide-react';
import {
  formatLaneShort,
  formatMoney,
  formatReadableDate,
  type AccentTheme,
  type InvoiceRecord,
  type InvoiceStatus,
} from '../types';
import { generateInvoicePdfBytes } from '../lib/pdf';
import { downloadPdfBytes, sanitizeFilename } from '../lib/fileUtils';
import { ConfirmDeleteModal, InvoicePreviewModal } from './InvoicePreviewModal';

interface InvoiceHistoryViewProps {
  invoices: InvoiceRecord[];
  loading: boolean;
  logoDataUrl: string;
  accentTheme: AccentTheme;
  onDeleteInvoice: (invoiceId: string) => Promise<void>;
  onUpdateStatus: (invoiceId: string, status: InvoiceStatus) => Promise<void>;
  onGoToGenerate: () => void;
}

type StatusTab = 'all' | 'ready' | 'draft';

export function InvoiceHistoryView({
  invoices,
  loading,
  logoDataUrl,
  accentTheme,
  onDeleteInvoice,
  onUpdateStatus,
  onGoToGenerate,
}: InvoiceHistoryViewProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusTab, setStatusTab] = React.useState<StatusTab>('all');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [previewInvoice, setPreviewInvoice] = React.useState<InvoiceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<InvoiceRecord | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const summary = React.useMemo(() => {
    let totalCad = 0;
    let totalUsd = 0;
    let draftCount = 0;
    invoices.forEach((inv) => {
      if (inv.currency === 'USD') totalUsd += inv.totalPayable;
      else totalCad += inv.totalPayable;
      if (inv.status === 'draft') draftCount += 1;
    });
    return { totalCount: invoices.length, totalCad, totalUsd, draftCount };
  }, [invoices]);

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const invStatus: InvoiceStatus = inv.status === 'draft' ? 'draft' : 'ready';
      const matchesTab = statusTab === 'all' || invStatus === statusTab;
      const matchesQuery =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.load.loadNumber.toLowerCase().includes(q) ||
        inv.broker.companyName.toLowerCase().includes(q);
      const matchesFrom = !dateFrom || inv.invoiceDate >= dateFrom;
      const matchesTo = !dateTo || inv.invoiceDate <= dateTo;
      return matchesTab && matchesQuery && matchesFrom && matchesTo;
    });
  }, [invoices, searchQuery, statusTab, dateFrom, dateTo]);

  const hasFilters = Boolean(searchQuery || dateFrom || dateTo || statusTab !== 'all');

  const handleDownload = async (inv: InvoiceRecord) => {
    setActionError(null);
    setDownloadingId(inv.id || inv.invoiceNumber);
    try {
      const bytes = await generateInvoicePdfBytes(inv, logoDataUrl, accentTheme, inv.template);
      downloadPdfBytes(bytes, `Invoice_${sanitizeFilename(inv.invoiceNumber)}.pdf`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate PDF download.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleToggleStatus = async (inv: InvoiceRecord) => {
    if (!inv.id) return;
    const nextStatus: InvoiceStatus = inv.status === 'draft' ? 'ready' : 'draft';
    setUpdatingStatusId(inv.id);
    setActionError(null);
    try {
      await onUpdateStatus(inv.id, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update invoice status.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    setActionError(null);
    try {
      await onDeleteInvoice(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete invoice.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-10 py-6 sm:py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5 sm:mb-6">
        <div>
          <h1 className="text-[24px] sm:text-[30px] font-semibold text-neutral-900 tracking-tight mb-1">
            Invoice History
          </h1>
          <p className="text-sm text-neutral-500">
            Search generated invoices by invoice number, load number, or broker and download any PDF again.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToGenerate}
          className="hidden sm:inline-flex accent-btn items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer whitespace-nowrap shrink-0"
        >
          <FileUp className="w-4 h-4" />
          Upload Rate Con
        </button>
      </div>

      {/* 4-column summary strip (2x2 on phones, 4-col on desktop) */}
      <div className="bg-white border border-neutral-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 mb-5 sm:mb-6 overflow-hidden">
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-r lg:border-b-0 border-neutral-200 min-w-0">
          <p className="text-[11.5px] sm:text-xs text-neutral-500 mb-1 sm:mb-1.5 truncate">Invoices generated</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold text-neutral-900 tabular-nums truncate">
            {summary.totalCount}
          </p>
        </div>
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b lg:border-b-0 lg:border-r border-neutral-200 min-w-0">
          <p className="text-[11.5px] sm:text-xs text-neutral-500 mb-1 sm:mb-1.5 truncate">Total invoiced (CAD)</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold text-neutral-900 tabular-nums truncate">
            {formatMoney(summary.totalCad, 'CAD')}
          </p>
        </div>
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-r border-neutral-200 min-w-0">
          <p className="text-[11.5px] sm:text-xs text-neutral-500 mb-1 sm:mb-1.5 truncate">Total invoiced (USD)</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold text-neutral-900 tabular-nums truncate">
            US{formatMoney(summary.totalUsd, 'USD').replace('US', '')}
          </p>
        </div>
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[11.5px] sm:text-xs text-neutral-500 mb-1 sm:mb-1.5 truncate">Drafts needing review</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold text-amber-700 tabular-nums truncate">
            {summary.draftCount}
          </p>
        </div>
      </div>

      {/* Search + Segmented Tabs + Date Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 lg:max-w-md min-w-0">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, load #, or broker..."
              aria-label="Search invoices"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 accent-border-focus"
            />
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:flex items-center gap-1.5 sm:gap-2 shrink-0">
            <input
              type="date"
              value={dateFrom}
              aria-label="Filter from date"
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-w-0 px-2 sm:px-2.5 py-2 rounded-lg border border-neutral-200 bg-white text-xs font-mono text-neutral-700 accent-border-focus"
            />
            <span className="text-xs text-neutral-400 text-center">to</span>
            <input
              type="date"
              value={dateTo}
              aria-label="Filter to date"
              onChange={(e) => setDateTo(e.target.value)}
              className="min-w-0 px-2 sm:px-2.5 py-2 rounded-lg border border-neutral-200 bg-white text-xs font-mono text-neutral-700 accent-border-focus"
            />
            {hasFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDateFrom('');
                  setDateTo('');
                  setStatusTab('all');
                }}
                aria-label="Clear filters"
                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            ) : (
              <span className="hidden" />
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto items-center gap-1 p-1 bg-neutral-100 border border-neutral-200/80 rounded-lg self-start lg:self-auto shrink-0">
          {([
            { id: 'all', label: 'All' },
            { id: 'ready', label: 'Ready' },
            { id: 'draft', label: 'Drafts' },
          ] as Array<{ id: StatusTab; label: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                statusTab === tab.id
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      {/* Invoice list: mobile cards (< md) + desktop table (md+) */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-neutral-100">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="h-4 w-24 bg-neutral-100 rounded" />
                <div className="h-4 w-44 bg-neutral-100 rounded" />
                <div className="h-4 w-28 bg-neutral-100 rounded hidden sm:block" />
                <div className="h-4 w-20 bg-neutral-100 rounded" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 sm:py-16 text-center">
            <h2 className="text-[15px] font-semibold text-neutral-900 mb-1">
              {hasFilters ? 'No matching invoices' : 'No invoices generated yet'}
            </h2>
            <p className="text-sm text-neutral-500 max-w-sm mx-auto mb-5">
              {hasFilters
                ? 'Try clearing your search, status filter, or date range.'
                : 'Upload a Rate Confirmation in Generate Invoice to create your first saved PDF invoice.'}
            </p>
            {!hasFilters && (
              <button
                type="button"
                onClick={onGoToGenerate}
                className="accent-btn min-h-[44px] sm:min-h-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-4 h-4" />
                Upload Rate Con
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile card list (iPhone / Android) */}
            <div className="md:hidden divide-y divide-neutral-200">
              {filtered.map((inv) => {
                const rowKey = inv.id || inv.invoiceNumber;
                const isDraft = inv.status === 'draft';
                const isDownloading = downloadingId === rowKey;
                const isUpdatingStatus = updatingStatusId === inv.id;

                return (
                  <div key={rowKey} className="p-4">
                    <div className="flex items-start justify-between gap-3 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="font-mono text-[14px] font-semibold accent-text tabular-nums">
                          {inv.invoiceNumber}
                        </span>
                        <span className="text-neutral-300" aria-hidden="true">·</span>
                        {isDraft ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            Draft
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Ready
                          </span>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono text-[14px] font-semibold text-neutral-900 tabular-nums">
                          {formatMoney(inv.totalPayable, inv.currency)}
                        </span>{' '}
                        <span className="text-[11px] text-neutral-400">{inv.currency}</span>
                      </div>
                    </div>

                    <p className="text-[14px] font-semibold text-neutral-900 truncate">
                      {inv.broker.companyName || 'Broker not specified'}
                    </p>
                    <p className="text-xs text-neutral-500 mt-0.5 truncate tabular-nums">
                      Load {inv.load.loadNumber || '—'} ·{' '}
                      {formatLaneShort(inv.load.pickupLocation, inv.load.deliveryLocation)} ·{' '}
                      {formatReadableDate(inv.invoiceDate)}
                    </p>

                    <div className="grid grid-cols-4 gap-1.5 mt-3 pt-2.5 border-t border-neutral-100">
                      <button
                        type="button"
                        onClick={() => setPreviewInvoice(inv)}
                        className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-neutral-600 active:bg-neutral-100 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        <span className="text-[10.5px] font-medium">View</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDownloading}
                        onClick={() => void handleDownload(inv)}
                        className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-neutral-600 active:bg-neutral-100 cursor-pointer disabled:opacity-50"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span className="text-[10.5px] font-medium">PDF</span>
                      </button>
                      {inv.id ? (
                        <button
                          type="button"
                          disabled={isUpdatingStatus}
                          onClick={() => void handleToggleStatus(inv)}
                          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-neutral-600 active:bg-neutral-100 cursor-pointer disabled:opacity-50"
                        >
                          {isUpdatingStatus ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <FileCheck2 className="w-4 h-4" />
                          )}
                          <span className="text-[10.5px] font-medium">
                            {isDraft ? 'Ready' : 'Draft'}
                          </span>
                        </button>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(inv)}
                        className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-neutral-500 active:bg-red-50 active:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span className="text-[10.5px] font-medium">Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
                    <th className="py-3.5 px-5 whitespace-nowrap">Invoice #</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Load #</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Customer / Bill To</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Lane</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3.5 px-4 whitespace-nowrap text-right">Total</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Created</th>
                    <th className="py-3.5 px-5 whitespace-nowrap text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-[13.5px]">
                  {filtered.map((inv) => {
                    const rowKey = inv.id || inv.invoiceNumber;
                    const isDraft = inv.status === 'draft';
                    const isDownloading = downloadingId === rowKey;
                    const isUpdatingStatus = updatingStatusId === inv.id;

                    return (
                      <tr
                        key={rowKey}
                        className="hover:bg-neutral-50/80 transition-colors"
                      >
                        <td className="py-4 px-5 font-mono text-[13px] font-semibold accent-text tabular-nums whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-4 px-4 font-mono text-[13px] text-neutral-800 tabular-nums whitespace-nowrap">
                          {inv.load.loadNumber || '—'}
                        </td>
                        <td className="py-4 px-4 min-w-[180px] max-w-[260px]">
                          <p className="font-semibold text-neutral-900 truncate">
                            {inv.broker.companyName || 'Broker not specified'}
                          </p>
                          <p className="text-xs text-neutral-500 truncate">
                            Carrier invoice to broker
                          </p>
                        </td>
                        <td className="py-4 px-4 text-[13px] text-neutral-700 whitespace-nowrap">
                          {formatLaneShort(inv.load.pickupLocation, inv.load.deliveryLocation)}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          {isDraft ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              Draft
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Ready
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-4 text-right font-mono text-[13px] font-semibold text-neutral-900 tabular-nums whitespace-nowrap">
                          {formatMoney(inv.totalPayable, inv.currency)}{' '}
                          <span className="text-[11px] font-normal text-neutral-400">
                            {inv.currency}
                          </span>
                        </td>
                        <td className="py-4 px-4 font-mono text-[12.5px] text-neutral-500 tabular-nums whitespace-nowrap">
                          {formatReadableDate(inv.invoiceDate)}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewInvoice(inv)}
                              title="View invoice"
                              aria-label={`View invoice ${inv.invoiceNumber}`}
                              className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() => void handleDownload(inv)}
                              title="Download PDF"
                              aria-label={`Download PDF for invoice ${inv.invoiceNumber}`}
                              className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer disabled:opacity-50"
                            >
                              {isDownloading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Download className="w-4 h-4" />
                              )}
                            </button>
                            {inv.id && (
                              <button
                                type="button"
                                disabled={isUpdatingStatus}
                                onClick={() => void handleToggleStatus(inv)}
                                title={isDraft ? 'Mark Ready' : 'Move to Draft'}
                                aria-label={isDraft ? `Mark invoice ${inv.invoiceNumber} ready` : `Move invoice ${inv.invoiceNumber} to draft`}
                                className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer disabled:opacity-50"
                              >
                                {isUpdatingStatus ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <FileCheck2 className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(inv)}
                              title="Delete invoice"
                              aria-label={`Delete invoice ${inv.invoiceNumber}`}
                              className="p-2 rounded-lg text-neutral-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {filtered.length > 0 && (
        <p className="mt-3 text-xs text-neutral-500 tabular-nums">
          Showing {filtered.length} of {invoices.length} invoice{invoices.length === 1 ? '' : 's'}
        </p>
      )}

      {previewInvoice && (
        <InvoicePreviewModal
          invoice={previewInvoice}
          logoDataUrl={logoDataUrl}
          accentTheme={accentTheme}
          onClose={() => setPreviewInvoice(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDeleteModal
          invoiceNumber={deleteTarget.invoiceNumber}
          brokerName={deleteTarget.broker.companyName}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
}
