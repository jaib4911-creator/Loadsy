import React from 'react';
import {
  Search,
  Layers,
  Download,
  Loader2,
  ArrowUp,
  ArrowDown,
  X,
  FileUp,
  Eye,
  AlertCircle,
  Upload,
  FileText,
  Camera,
  Share2,
  Lock,
  ArrowUpRight,
} from 'lucide-react';
import {
  formatMoney,
  type AccentTheme,
  type BillingStatusSnapshot,
  type InvoiceRecord,
} from '../types';
import { PLANS_BY_ID } from '../lib/pricing';
import { mergePacketToPdfBytes, type PacketMergeItem } from '../lib/pdf';
import { canSharePdfFiles, downloadPdfBytes, formatFileSize, sharePdfBytes } from '../lib/fileUtils';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { UpgradePromptModal } from './UsageLimitBanner';

interface MergeInvoicesViewProps {
  invoices: InvoiceRecord[];
  loading: boolean;
  logoDataUrl: string;
  accentTheme: AccentTheme;
  billing: BillingStatusSnapshot | null;
  onGoToGenerate: () => void;
  onGoToBilling: () => void;
}

type PacketDocTag = 'Invoice' | 'Rate Con' | 'POD' | 'Other';

interface QueueEntry {
  uid: string;
  source: 'history' | 'upload';
  docTag: PacketDocTag;
  title: string;
  subtitle: string;
  invoiceId?: string;
  bytes?: Uint8Array;
  mimeType?: string;
  dataUrl?: string;
}

export function MergeInvoicesView({
  invoices,
  loading,
  logoDataUrl,
  accentTheme,
  billing,
  onGoToGenerate,
  onGoToBilling,
}: MergeInvoicesViewProps) {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [queue, setQueue] = React.useState<QueueEntry[]>([]);
  const [merging, setMerging] = React.useState(false);
  const [mergedBytes, setMergedBytes] = React.useState<Uint8Array | null>(null);
  const [dragActive, setDragActive] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingUploadTag, setPendingUploadTag] = React.useState<PacketDocTag>('Rate Con');
  const [upgradeOpen, setUpgradeOpen] = React.useState(false);
  const canMergePackets = PLANS_BY_ID[billing?.planId || 'free'].capabilities.combinedPdfPackage;
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);
  const nativeShareAvailable = React.useMemo(() => canSharePdfFiles(), []);

  React.useEffect(() => {
    setMergedBytes(null);
  }, [queue]);

  const invoiceById = React.useMemo(() => {
    const map = new Map<string, InvoiceRecord>();
    invoices.forEach((inv) => {
      if (inv.id) map.set(inv.id, inv);
    });
    return map;
  }, [invoices]);

  // Prune any deleted history invoices
  React.useEffect(() => {
    setQueue((prev) =>
      prev.filter((item) => item.source === 'upload' || (item.invoiceId && invoiceById.has(item.invoiceId)))
    );
  }, [invoiceById]);

  const filteredInvoices = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter(
      (inv) =>
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.load.loadNumber.toLowerCase().includes(q) ||
        inv.broker.companyName.toLowerCase().includes(q)
    );
  }, [invoices, searchQuery]);

  const selectedHistoryIds = React.useMemo(
    () => new Set(queue.filter((q) => q.source === 'history' && q.invoiceId).map((q) => q.invoiceId!)),
    [queue]
  );

  const toggleHistoryInvoice = (inv: InvoiceRecord) => {
    if (!inv.id) return;
    setQueue((prev) => {
      const exists = prev.some((item) => item.source === 'history' && item.invoiceId === inv.id);
      if (exists) {
        return prev.filter((item) => !(item.source === 'history' && item.invoiceId === inv.id));
      }
      return [
        ...prev,
        {
          uid: `hist_${inv.id}`,
          source: 'history',
          docTag: 'Invoice',
          title: inv.invoiceNumber,
          subtitle: `${inv.broker.companyName || 'Broker'} · Load ${inv.load.loadNumber || '—'}`,
          invoiceId: inv.id,
        },
      ];
    });
  };

  const addUploadedFiles = async (fileList: FileList | File[]) => {
    setError(null);
    const files = Array.from(fileList);
    const allowedExt = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
    const newEntries: QueueEntry[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      const ok =
        file.type === 'application/pdf' ||
        file.type.startsWith('image/') ||
        allowedExt.some((ext) => lower.endsWith(ext));

      if (!ok) {
        setError(`Unsupported file "${file.name}". Upload PDF, JPG, JPEG, PNG, or WEBP files.`);
        continue;
      }
      if (file.size > 20 * 1024 * 1024) {
        setError(`"${file.name}" exceeds the 20 MB limit.`);
        continue;
      }

      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      let dataUrl = '';
      if (!isPdf) {
        dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
      }

      // Auto-infer helpful tag from filename if obvious
      let inferredTag: PacketDocTag = pendingUploadTag;
      if (lower.includes('pod') || lower.includes('proof') || lower.includes('bol')) {
        inferredTag = 'POD';
      } else if (lower.includes('rate') || lower.includes('rc')) {
        inferredTag = 'Rate Con';
      } else if (lower.includes('inv')) {
        inferredTag = 'Invoice';
      }

      newEntries.push({
        uid: `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: 'upload',
        docTag: inferredTag,
        title: file.name,
        subtitle: `${isPdf ? 'PDF' : 'Image'} · ${formatFileSize(file.size)}`,
        bytes,
        mimeType: isPdf ? 'application/pdf' : file.type || 'image/jpeg',
        dataUrl,
      });
    }

    if (newEntries.length > 0) {
      setQueue((prev) => [...prev, ...newEntries]);
    }
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    setQueue((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removeItem = (uid: string) => {
    setQueue((prev) => prev.filter((item) => item.uid !== uid));
  };

  const updateTag = (uid: string, docTag: PacketDocTag) => {
    setQueue((prev) => prev.map((item) => (item.uid === uid ? { ...item, docTag } : item)));
  };

  const buildMerged = async (shouldDownload: boolean) => {
    if (!canMergePackets) {
      setUpgradeOpen(true);
      return;
    }
    if (queue.length < 2) {
      setError('Add at least two documents (for example: Invoice, Rate Con, and POD) to merge.');
      return;
    }
    setError(null);
    setMerging(true);
    try {
      let bytes = mergedBytes;
      if (!bytes) {
        const packetItems: PacketMergeItem[] = [];
        for (const entry of queue) {
          if (entry.source === 'history' && entry.invoiceId) {
            const inv = invoiceById.get(entry.invoiceId);
            if (inv) {
              packetItems.push({ kind: 'saved-invoice', invoice: inv, label: inv.invoiceNumber });
            }
          } else if (entry.source === 'upload' && entry.bytes) {
            if (entry.mimeType === 'application/pdf') {
              packetItems.push({ kind: 'uploaded-pdf', bytes: entry.bytes, label: entry.title });
            } else {
              packetItems.push({
                kind: 'uploaded-image',
                bytes: entry.bytes,
                mimeType: entry.mimeType || 'image/jpeg',
                dataUrl: entry.dataUrl || '',
                label: entry.title,
              });
            }
          }
        }
        bytes = await mergePacketToPdfBytes(packetItems, logoDataUrl, accentTheme);
        setMergedBytes(bytes);
      }

      if (shouldDownload) {
        const stamp = new Date().toISOString().slice(0, 10);
        downloadPdfBytes(bytes, `Freight_Packet_${queue.length}_docs_${stamp}.pdf`);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not merge PDFs: ${err.message}`
          : 'Unable to merge the selected documents. Check that all uploaded PDFs are readable.'
      );
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-10 py-6 sm:py-10">
      <div className="mb-6 sm:mb-7">
        <h1 className="text-[24px] sm:text-[28px] font-semibold text-neutral-900 tracking-tight mb-1">
          Merge Invoices & Packet Documents
        </h1>
        <p className="text-sm text-neutral-500">
          Combine saved invoices with uploaded Rate Confirmations, PODs, BOLs, or external invoice PDFs into one clean packet while keeping original formatting intact.
        </p>
      </div>

      {!canMergePackets && (
        <div className="mb-6 rounded-xl border border-neutral-200 bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Lock className="w-4.5 h-4.5 accent-text shrink-0 mt-0.5" />
            <div className="text-sm min-w-0">
              <p className="font-semibold text-neutral-900">
                Combined Invoice + Rate Confirmation + POD PDFs require Pro, Fleet, or Infinite
              </p>
              <p className="text-xs text-neutral-500 mt-0.5 leading-relaxed">
                Upgrade to the Pro Plan (CA$19.99/month or CA$199/year) to merge multi-document freight billing packets. Individual invoice PDF downloads remain available in Invoice History.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToBilling}
            className="min-h-[42px] sm:min-h-0 accent-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            Upgrade to Pro
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <UpgradePromptModal
        open={upgradeOpen}
        title="Combined PDF packets are a Pro feature"
        description="Merging Invoices, Rate Confirmations, and PODs into one combined billing PDF is included in Pro (CA$19.99/mo), Fleet (CA$39.99/mo), and Loadsy Infinite (CA$999 one-time)."
        recommendedPlan="Pro Plan — CA$19.99/month or CA$199/year"
        onClose={() => setUpgradeOpen(false)}
        onOpenPricing={onGoToBilling}
      />

      {error && (
        <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_390px] gap-5 sm:gap-6 items-start">
        <div className="space-y-5 sm:space-y-6">
          {/* Upload Rate Con / POD / Invoice PDFs */}
          <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15px] font-semibold text-neutral-900">
                  Upload PDFs or images (Rate Con, POD, Invoice)
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Add external PDF files or scans (JPG, PNG, WEBP up to 20 MB each) to combine with your invoice.
                </p>
              </div>
              <div className="grid grid-cols-4 w-full sm:inline-flex sm:w-auto items-center gap-1 p-1 bg-neutral-100 rounded-lg shrink-0 self-start sm:self-auto">
                {(['Rate Con', 'POD', 'Invoice', 'Other'] as PacketDocTag[]).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setPendingUploadTag(tag)}
                    className={`min-h-[34px] sm:min-h-0 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      pendingUploadTag === tag
                        ? 'bg-white text-neutral-900 shadow-sm'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                if (e.target.files) void addUploadedFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                if (e.target.files) void addUploadedFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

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
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragActive(false);
                if (e.dataTransfer.files) void addUploadedFiles(e.dataTransfer.files);
              }}
              className={`rounded-xl border-2 border-dashed px-4 sm:px-6 py-7 sm:py-9 text-center transition-colors ${
                dragActive
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                  : 'border-neutral-200 hover:border-neutral-300'
              }`}
            >
              <Upload className="w-5 h-5 accent-text mx-auto mb-2.5" />
              <p className="text-sm font-medium text-neutral-900 mb-1">
                <span className="hidden sm:inline">Drop {pendingUploadTag} PDFs or images here</span>
                <span className="sm:hidden">Add {pendingUploadTag} PDFs or photos</span>
              </p>
              <p className="text-xs text-neutral-500 mb-4">
                You can add multiple files at once (e.g., Rate Con + POD + Lumper receipt)
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="accent-btn min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Add {pendingUploadTag} files
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="sm:hidden min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-neutral-200 bg-white active:bg-neutral-50 text-xs font-medium text-neutral-800 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-4 h-4 accent-text" />
                  Take photo of {pendingUploadTag}
                </button>
              </div>
            </div>
          </section>

          {/* Select Saved Invoices from History */}
          <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-neutral-900">
                  Add from Invoice History
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Select one or more generated invoices to include in your merged packet.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter invoices..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-neutral-200 text-xs text-neutral-900 placeholder:text-neutral-400 accent-border-focus"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-sm text-neutral-500">Loading invoices...</div>
            ) : invoices.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm text-neutral-600 mb-3">
                  No saved invoices yet. You can still merge uploaded PDFs above or generate your first invoice.
                </p>
                <button
                  type="button"
                  onClick={onGoToGenerate}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold accent-text hover:underline cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Generate Invoice
                </button>
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="p-8 text-center text-sm text-neutral-500">
                No invoices match your filter.
              </div>
            ) : (
              <div className="divide-y divide-neutral-100 max-h-[340px] overflow-y-auto">
                {filteredInvoices.map((inv) => {
                  if (!inv.id) return null;
                  const checked = selectedHistoryIds.has(inv.id);
                  return (
                    <label
                      key={inv.id}
                      className={`flex items-center gap-3.5 px-5 py-3 cursor-pointer transition-colors ${
                        checked ? 'bg-[var(--accent-soft)]' : 'hover:bg-neutral-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleHistoryInvoice(inv)}
                        className="w-4 h-4 accent-[var(--accent-primary)] rounded shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-mono font-semibold text-neutral-900 tabular-nums">
                            {inv.invoiceNumber}
                          </span>
                          <span className="text-neutral-300" aria-hidden="true">·</span>
                          <span className="text-neutral-800 truncate">
                            {inv.broker.companyName || 'Broker not specified'}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5 truncate">
                          {inv.invoiceDate} · Load {inv.load.loadNumber || '—'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-[13px] font-medium text-neutral-900 tabular-nums">
                          {formatMoney(inv.totalPayable, inv.currency)}
                        </p>
                        <p className="text-[11px] text-neutral-400">{inv.currency}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Ordered Merge Packet Queue */}
        <aside className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-5 lg:sticky lg:top-8">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-neutral-900">Combined PDF order</h2>
              <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                {queue.length} document{queue.length === 1 ? '' : 's'} queued
              </p>
            </div>
            {queue.length > 0 && (
              <button
                type="button"
                onClick={() => setQueue([])}
                className="text-xs font-medium text-neutral-500 hover:text-neutral-900 cursor-pointer"
              >
                Clear all
              </button>
            )}
          </div>

          {queue.length === 0 ? (
            <div className="rounded-lg border border-dashed border-neutral-200 px-4 py-8 text-center">
              <Layers className="w-5 h-5 text-neutral-400 mx-auto mb-2" />
              <p className="text-xs text-neutral-500 leading-relaxed">
                Add your Invoice, Rate Confirmation, and POD PDFs to merge them in exact page order.
              </p>
            </div>
          ) : (
            <ol className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden max-h-[360px] overflow-y-auto">
              {queue.map((entry, idx) => (
                <li key={entry.uid} className="p-3 bg-white space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded bg-neutral-100 text-neutral-600 font-mono text-[11px] flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-neutral-900 truncate">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-neutral-500 truncate">{entry.subtitle}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        aria-label={`Move ${entry.title} up`}
                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:p-1 flex items-center justify-center rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === queue.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        aria-label={`Move ${entry.title} down`}
                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:p-1 flex items-center justify-center rounded text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(entry.uid)}
                        aria-label={`Remove ${entry.title}`}
                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:p-1 flex items-center justify-center rounded text-neutral-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="pl-7.5">
                    <select
                      value={entry.docTag}
                      onChange={(e) => updateTag(entry.uid, e.target.value as PacketDocTag)}
                      aria-label="Document type label"
                      className="text-[11px] text-neutral-600 border border-neutral-200 rounded px-2 py-1 sm:py-0.5 bg-neutral-50"
                    >
                      <option value="Invoice">Invoice</option>
                      <option value="Rate Con">Rate Con</option>
                      <option value="POD">POD</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </li>
              ))}
            </ol>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={merging || queue.length < 2}
              onClick={() => void buildMerged(false)}
              className="w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer disabled:opacity-50"
            >
              {merging ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              Preview merged PDF
            </button>
            <button
              type="button"
              disabled={merging || queue.length < 2}
              onClick={() => void buildMerged(true)}
              className="w-full min-h-[44px] sm:min-h-0 accent-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              {merging ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Download merged PDF
            </button>
          </div>
        </aside>
      </div>

      {/* Inline Combined PDF Preview */}
      {mergedBytes && (
        <section className="mt-6 sm:mt-8 bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-neutral-900">
                Combined PDF preview
              </h2>
              <p className="text-xs text-neutral-500 tabular-nums">
                {queue.length} documents merged in exact order above
              </p>
            </div>
            <div className="flex items-center gap-2">
              {nativeShareAvailable && (
                <button
                  type="button"
                  onClick={() => {
                    const stamp = new Date().toISOString().slice(0, 10);
                    void sharePdfBytes(
                      mergedBytes,
                      `Freight_Packet_${queue.length}_docs_${stamp}.pdf`,
                      'Merged Freight Packet'
                    );
                  }}
                  className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
              )}
              <button
                type="button"
                onClick={() => void buildMerged(true)}
                className="accent-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>
          </div>
          <PdfCanvasViewer pdfBytes={mergedBytes} className="w-full h-[62dvh] sm:h-[680px]" />
        </section>
      )}
    </div>
  );
}
