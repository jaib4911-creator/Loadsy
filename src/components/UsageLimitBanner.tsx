import React from 'react';
import { AlertTriangle, AlertCircle, ArrowUpRight, X, Lock } from 'lucide-react';
import type { BillingStatusSnapshot } from '../types';
import { formatPeriodResetDate } from '../lib/pricing';

interface UsageLimitBannerProps {
  billing: BillingStatusSnapshot | null;
  onOpenBilling: () => void;
}

export function UsageLimitBanner({ billing, onOpenBilling }: UsageLimitBannerProps) {
  if (!billing) return null;

  const { usage, planName } = billing;
  const invLevel = usage.invoicesWarningLevel;
  const aiLevel = usage.aiWarningLevel;

  const reachedInvoice = invLevel === 'reached';
  const reachedAi = aiLevel === 'reached';
  const warnInvoice = invLevel === 'warning';
  const warnAi = aiLevel === 'warning';

  if (!reachedInvoice && !reachedAi && !warnInvoice && !warnAi) {
    return null;
  }

  const isCritical = reachedInvoice || reachedAi;
  const resetDate = formatPeriodResetDate(usage.resetsAt);

  let headline = '';
  let detail = '';

  if (reachedInvoice && reachedAi) {
    headline = `Monthly ${planName} invoice & AI extraction limits reached (100%)`;
    detail = `You have used ${usage.invoicesUsed}/${usage.invoicesLimit} invoices and ${usage.aiExtractionsUsed}/${usage.aiExtractionsLimit} AI scans this month. Allowances reset ${resetDate}, or upgrade now to continue immediately.`;
  } else if (reachedInvoice) {
    headline = `Monthly invoice limit reached (${usage.invoicesUsed}/${usage.invoicesLimit})`;
    detail = `Your ${planName} monthly invoice allowance is 100% used. Existing invoices stay accessible in History. Upgrade to create more invoices now or wait until ${resetDate}.`;
  } else if (reachedAi) {
    headline = `Monthly AI extraction limit reached (${usage.aiExtractionsUsed}/${usage.aiExtractionsLimit})`;
    detail = `Your ${planName} monthly AI document extraction allowance is 100% used. Upgrade for more AI scans, or enter invoice details manually while invoice quota remains. Resets ${resetDate}.`;
  } else {
    const parts: string[] = [];
    if (warnInvoice && usage.invoicesLimit !== null) {
      parts.push(`${usage.invoicesUsed} of ${usage.invoicesLimit} monthly invoices`);
    }
    if (warnAi) {
      parts.push(`${usage.aiExtractionsUsed} of ${usage.aiExtractionsLimit} monthly AI extractions`);
    }
    headline = `Approaching your ${planName} monthly allowance (80%+)`;
    detail = `You have used ${parts.join(' and ')} this billing month. Allowances reset automatically on ${resetDate}.`;
  }

  return (
    <div
      role="status"
      className={`mb-5 sm:mb-6 rounded-xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        isCritical
          ? 'border-red-200 bg-red-50 text-red-950'
          : 'border-amber-200 bg-amber-50 text-amber-950'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {isCritical ? (
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        )}
        <div className="text-sm min-w-0">
          <p className={`font-semibold ${isCritical ? 'text-red-900' : 'text-amber-900'}`}>
            {headline}
          </p>
          <p
            className={`text-xs mt-0.5 leading-relaxed ${
              isCritical ? 'text-red-800/90' : 'text-amber-900/85'
            }`}
          >
            {detail}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenBilling}
        className={`min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
          isCritical
            ? 'bg-red-700 hover:bg-red-800 text-white'
            : 'bg-amber-900 hover:bg-amber-950 text-white'
        }`}
      >
        {isCritical ? 'Upgrade plan' : 'View plans'}
        <ArrowUpRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

interface UpgradePromptModalProps {
  open: boolean;
  title: string;
  description: string;
  recommendedPlan?: string;
  onClose: () => void;
  onOpenPricing: () => void;
}

export function UpgradePromptModal({
  open,
  title,
  description,
  recommendedPlan,
  onClose,
  onOpenPricing,
}: UpgradePromptModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
    >
      <div className="bg-white border border-neutral-200 rounded-xl max-w-md w-full p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="w-10 h-10 rounded-lg accent-soft-surface border flex items-center justify-center shrink-0">
            <Lock className="w-4.5 h-4.5" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade prompt"
            className="min-h-[40px] min-w-[40px] -mt-1 -mr-1 flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <h2
          id="upgrade-modal-title"
          className="text-lg font-semibold text-neutral-900 tracking-tight"
        >
          {title}
        </h2>
        <p className="text-sm text-neutral-600 mt-1.5 leading-relaxed">{description}</p>

        {recommendedPlan && (
          <p className="text-xs text-neutral-500 mt-3 pt-3 border-t border-neutral-100">
            Recommended: <span className="font-semibold text-neutral-800">{recommendedPlan}</span> — all prices in CAD, existing invoice records stay intact.
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPricing();
            }}
            className="min-h-[44px] sm:min-h-0 accent-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer whitespace-nowrap"
          >
            Compare plans &amp; upgrade
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
