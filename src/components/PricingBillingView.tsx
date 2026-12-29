import React from 'react';
import {
  Check,
  Crown,
  ExternalLink,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  CreditCard,
  X,
} from 'lucide-react';
import type { BillingStatusSnapshot } from '../types';
import {
  CANADIAN_TAX_DISCLOSURE,
  INFINITE_PLAN,
  PLAN_RANK,
  PRICING_COMPARISON_ROWS,
  RECURRING_PLANS,
  computeUsagePercent,
  formatCad,
  formatPeriodResetDate,
  formatPlanPriceCad,
  getAnnualMonthlyEquivalent,
  getAnnualSavingsCad,
  getAnnualSavingsPercent,
  type BillingCycle,
  type PlanDefinition,
  type PlanId,
} from '../lib/pricing';
import {
  cancelBillingSubscription,
  createAirwallexCheckout,
  isTrustedAirwallexUrl,
  reactivateBillingSubscription,
  verifyAirwallexCheckout,
  type BillingApiError,
} from '../lib/billing';

interface PricingBillingViewProps {
  billing: BillingStatusSnapshot | null;
  loading: boolean;
  onBillingUpdated: (next: BillingStatusSnapshot) => void;
  onRefreshBilling: () => Promise<void>;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-CA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatCycleLabel(cycle: BillingCycle | null): string {
  if (cycle === 'annual') return 'Annual';
  if (cycle === 'monthly') return 'Monthly';
  if (cycle === 'lifetime') return 'Lifetime (One-time)';
  return 'Free';
}

export function PricingBillingView({
  billing,
  loading,
  onBillingUpdated,
  onRefreshBilling,
}: PricingBillingViewProps) {
  const [cadence, setCadence] = React.useState<'monthly' | 'annual'>('annual');
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: 'success' | 'info' | 'error';
    title: string;
    detail?: string;
  } | null>(null);
  const [activeCheckout, setActiveCheckout] = React.useState<{
    planName: string;
    cycleLabel: string;
    amountCad: number;
    paymentLinkId: string;
    checkoutUrl: string;
  } | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);

  const currentPlanId: PlanId = billing?.planId || 'free';
  const currentRank = PLAN_RANK[currentPlanId] ?? 0;

  // Hydrate pending checkout notice if server already tracks an active pending link
  React.useEffect(() => {
    if (!activeCheckout && billing?.pendingCheckout && isTrustedAirwallexUrl(billing.pendingCheckout.checkoutUrl)) {
      const p = billing.pendingCheckout;
      const planMatch = [...RECURRING_PLANS, INFINITE_PLAN].find((pl) => pl.id === p.planId);
      setActiveCheckout({
        planName: planMatch?.name || p.planId,
        cycleLabel: formatCycleLabel(p.billingCycle),
        amountCad: p.amountCad,
        paymentLinkId: p.paymentLinkId,
        checkoutUrl: p.checkoutUrl,
      });
    }
  }, [billing?.pendingCheckout, activeCheckout]);

  const handleSelectPlan = async (plan: PlanDefinition) => {
    setFeedback(null);

    if (plan.id === 'free') {
      if (billing?.isLifetime) {
        setFeedback({
          tone: 'info',
          title: 'Lifetime access is permanently active',
          detail: 'Loadsy Infinite has no recurring billing and does not need to be downgraded.',
        });
        return;
      }
      if (currentPlanId === 'free') return;
      setConfirmCancelOpen(true);
      return;
    }

    const cycle: BillingCycle = plan.isLifetime ? 'lifetime' : cadence;
    const actionKey = `${plan.id}:${cycle}`;
    setBusyAction(actionKey);

    try {
      const result = await createAirwallexCheckout(plan.id, cycle);
      onBillingUpdated(result.billing);
      setActiveCheckout({
        planName: plan.name,
        cycleLabel: formatCycleLabel(cycle),
        amountCad: result.amountCad,
        paymentLinkId: result.paymentLinkId,
        checkoutUrl: result.checkoutUrl,
      });
      setFeedback({
        tone: 'info',
        title: `Airwallex checkout ready for ${plan.name}`,
        detail: `Complete your ${formatPlanPriceCad(result.amountCad)} CAD payment on Airwallex below. Your plan activates automatically once Airwallex confirms payment.`,
      });
    } catch (err) {
      const apiErr = err as BillingApiError;
      if (apiErr.billing) onBillingUpdated(apiErr.billing);
      setFeedback({
        tone: 'error',
        title: apiErr.message || 'Unable to start checkout.',
        detail: apiErr.detail,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyPayment = async (paymentLinkId?: string) => {
    setFeedback(null);
    setBusyAction('verify');
    try {
      const res = await verifyAirwallexCheckout(paymentLinkId);
      onBillingUpdated(res.billing);
      if (res.confirmed) {
        setActiveCheckout(null);
        setFeedback({
          tone: 'success',
          title: 'Payment confirmed',
          detail: res.message,
        });
      } else {
        setFeedback({
          tone: 'info',
          title: `Payment status: ${res.paymentStatus || 'UNPAID'}`,
          detail: res.message,
        });
      }
    } catch (err) {
      const apiErr = err as BillingApiError;
      setFeedback({
        tone: 'error',
        title: apiErr.message || 'Could not verify payment status.',
        detail: apiErr.detail,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmCancel = async () => {
    setConfirmCancelOpen(false);
    setFeedback(null);
    setBusyAction('cancel');
    try {
      const res = await cancelBillingSubscription();
      onBillingUpdated(res.billing);
      setFeedback({
        tone: 'info',
        title: 'Cancellation scheduled',
        detail: res.message,
      });
    } catch (err) {
      const apiErr = err as BillingApiError;
      setFeedback({
        tone: 'error',
        title: apiErr.message || 'Could not cancel subscription.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReactivate = async () => {
    setFeedback(null);
    setBusyAction('reactivate');
    try {
      const res = await reactivateBillingSubscription();
      onBillingUpdated(res.billing);
      setFeedback({
        tone: 'success',
        title: 'Subscription reactivated',
        detail: res.message,
      });
    } catch (err) {
      const apiErr = err as BillingApiError;
      setFeedback({
        tone: 'error',
        title: apiErr.message || 'Could not reactivate subscription.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const invoicesPct = billing
    ? computeUsagePercent(billing.usage.invoicesUsed, billing.usage.invoicesLimit)
    : 0;
  const aiPct = billing
    ? computeUsagePercent(billing.usage.aiExtractionsUsed, billing.usage.aiExtractionsLimit)
    : 0;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-8 lg:px-10 py-6 sm:py-10 space-y-10">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[26px] sm:text-[32px] font-semibold text-neutral-900 tracking-tight leading-tight text-balance">
            Plans &amp; Billing
          </h1>
          <p className="text-sm sm:text-[15px] text-neutral-600 mt-1.5 leading-relaxed">
            Transparent Canadian Dollar (CAD) pricing built for independent owner-operators and growing trucking fleets. Your invoice records remain safe whenever you change plans.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-neutral-500">All prices in CAD</span>
          <span className="text-neutral-300" aria-hidden="true">·</span>
          <button
            type="button"
            disabled={loading || busyAction === 'refresh'}
            onClick={async () => {
              setBusyAction('refresh');
              try {
                await onRefreshBilling();
              } finally {
                setBusyAction(null);
              }
            }}
            className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
            Refresh status
          </button>
        </div>
      </div>

      {/* Feedback Notice */}
      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3.5 flex items-start justify-between gap-3 text-sm ${
            feedback.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : feedback.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-950'
                : 'border-neutral-200 bg-white text-neutral-900'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {feedback.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : feedback.tone === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-4 h-4 accent-text shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{feedback.title}</p>
              {feedback.detail && (
                <p className="text-xs opacity-85 mt-0.5 leading-relaxed">{feedback.detail}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pending Airwallex Checkout Action Panel */}
      {activeCheckout && isTrustedAirwallexUrl(activeCheckout.checkoutUrl) && (
        <section className="rounded-xl border border-neutral-900 bg-neutral-900 text-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1 min-w-0">
            <p className="text-xs text-neutral-300">
              Airwallex Secure Checkout · {activeCheckout.cycleLabel} · CAD
            </p>
            <h2 className="text-lg font-semibold text-white">
              Complete payment for {activeCheckout.planName} ({formatPlanPriceCad(activeCheckout.amountCad)} CAD)
            </h2>
            <p className="text-xs text-neutral-300 leading-relaxed max-w-2xl">
              Open the Airwallex hosted checkout page to complete payment. You will not be upgraded until Airwallex confirms your payment. Once paid, return here and click Verify payment (or wait a few seconds for automatic webhook confirmation).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href={activeCheckout.checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-100 text-sm font-semibold whitespace-nowrap"
            >
              Pay with Airwallex
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              disabled={busyAction === 'verify'}
              onClick={() => void handleVerifyPayment(activeCheckout.paymentLinkId)}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-sm font-medium text-white cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {busyAction === 'verify' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Verify payment
            </button>
          </div>
        </section>
      )}

      {/* Current Subscription & Usage Overview */}
      <section className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 pb-6 border-b border-neutral-100">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500">
              <span>Current subscription</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-neutral-700">
                {billing?.isLifetime
                  ? 'Lifetime entitlement (never resets)'
                  : billing?.status === 'canceling'
                    ? 'Canceling at period end'
                    : billing?.status === 'active'
                      ? `Active (${formatCycleLabel(billing.billingCycle)})`
                      : 'Free tier'}
              </span>
              {billing?.processor && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Airwallex ({billing.processor.configured ? billing.processor.environment : 'awaiting API keys'})
                  </span>
                </>
              )}
            </div>

            <h2 className="text-xl sm:text-2xl font-semibold text-neutral-900 tracking-tight flex items-center gap-2">
              {billing?.isLifetime && <Crown className="w-5 h-5 text-amber-600 shrink-0" />}
              <span>{billing?.planName || 'Free Plan'}</span>
            </h2>

            <p className="text-xs text-neutral-500">
              {billing?.isLifetime
                ? 'One-time purchase confirmed. Monthly AI fair-use allowance resets automatically without ever affecting your lifetime access.'
                : billing?.currentPeriodEnd
                  ? billing.cancelAtPeriodEnd
                    ? `Access remains active until ${formatDateTime(billing.currentPeriodEnd)}, then switches to the Free Plan while keeping all invoices intact.`
                    : `Current billing period runs through ${formatDateTime(billing.currentPeriodEnd)}.`
                  : `Monthly allowances reset automatically on ${formatPeriodResetDate(billing?.usage.resetsAt)}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {billing && !billing.isLifetime && billing.planId !== 'free' && !billing.cancelAtPeriodEnd && (
              <button
                type="button"
                disabled={busyAction === 'cancel'}
                onClick={() => setConfirmCancelOpen(true)}
                className="min-h-[42px] sm:min-h-0 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
              >
                Cancel subscription
              </button>
            )}
            {billing && billing.cancelAtPeriodEnd && !billing.isLifetime && (
              <button
                type="button"
                disabled={busyAction === 'reactivate'}
                onClick={() => void handleReactivate()}
                className="min-h-[42px] sm:min-h-0 accent-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {busyAction === 'reactivate' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Keep current plan
              </button>
            )}
          </div>
        </div>

        {/* Usage Meters */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6">
          {/* Monthly Invoices Usage */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-neutral-900">Monthly invoices</span>
              <span className="text-sm font-mono tabular-nums text-neutral-900">
                {billing ? (
                  billing.usage.invoicesLimit === null ? (
                    <>
                      {billing.usage.invoicesUsed} <span className="text-neutral-400">/ Unlimited</span>
                    </>
                  ) : (
                    <>
                      {billing.usage.invoicesUsed}{' '}
                      <span className="text-neutral-400">/ {billing.usage.invoicesLimit}</span>
                    </>
                  )
                ) : (
                  '—'
                )}
              </span>
            </div>
            <div className="h-2 rounded-full bg-neutral-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  billing?.usage.invoicesWarningLevel === 'reached'
                    ? 'bg-red-600'
                    : billing?.usage.invoicesWarningLevel === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-[var(--accent-primary)]'
                }`}
                style={{
                  width:
                    billing?.usage.invoicesLimit === null
                      ? '12%'
                      : `${Math.max(billing && billing.usage.invoicesUsed > 0 ? 4 : 0, invoicesPct)}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>
                {billing?.usage.invoicesLimit === null
                  ? 'Unlimited invoice creation included'
                  : billing?.usage.invoicesWarningLevel === 'reached'
                    ? '100% limit reached — upgrade to create more'
                    : billing?.usage.invoicesWarningLevel === 'warning'
                      ? `${invoicesPct}% used — approaching monthly limit`
                      : `${invoicesPct}% of monthly allowance used`}
              </span>
              <span className="tabular-nums">
                Resets {formatPeriodResetDate(billing?.usage.resetsAt)}
              </span>
            </div>
          </div>

          {/* Monthly AI Document Extractions Usage */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-neutral-900">
                Monthly AI document extractions
              </span>
              <span className="text-sm font-mono tabular-nums text-neutral-900">
                {billing ? (
                  <>
                    {billing.usage.aiExtractionsUsed}{' '}
                    <span className="text-neutral-400">/ {billing.usage.aiExtractionsLimit}</span>
                  </>
                ) : (
                  '—'
                )}
              </span>
            </div>
            <div className="h-2 rounded-full bg-neutral-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  billing?.usage.aiWarningLevel === 'reached'
                    ? 'bg-red-600'
                    : billing?.usage.aiWarningLevel === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-[var(--accent-primary)]'
                }`}
                style={{
                  width: `${Math.max(billing && billing.usage.aiExtractionsUsed > 0 ? 4 : 0, aiPct)}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>
                {billing?.usage.aiWarningLevel === 'reached'
                  ? '100% limit reached — upgrade for more AI scans'
                  : billing?.usage.aiWarningLevel === 'warning'
                    ? `${aiPct}% used — approaching monthly AI limit`
                    : billing?.isLifetime
                      ? `${aiPct}% of monthly fair-use allowance used`
                      : `${aiPct}% of monthly AI allowance used`}
              </span>
              <span className="tabular-nums">
                Resets {formatPeriodResetDate(billing?.usage.resetsAt)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Recurring Plans Header & Monthly / Annual Segmented Switch */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-neutral-900 tracking-tight">
              Choose your plan
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 mt-0.5">
              Save roughly two months free when billed annually in CAD.
            </p>
          </div>

          <div
            role="group"
            aria-label="Billing interval"
            className="inline-flex items-center p-1 rounded-lg bg-neutral-200/75 self-start sm:self-auto"
          >
            <button
              type="button"
              onClick={() => setCadence('monthly')}
              aria-pressed={cadence === 'monthly'}
              className={`min-h-[38px] px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                cadence === 'monthly'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setCadence('annual')}
              aria-pressed={cadence === 'annual'}
              className={`min-h-[38px] px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                cadence === 'annual'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Annual · 2 months free
            </button>
          </div>
        </div>

        {/* 4 Recurring Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5 items-stretch">
          {RECURRING_PLANS.map((plan) => {
            const isAnnual = cadence === 'annual' && plan.annualPriceCad !== null && plan.annualPriceCad > 0;
            const monthlyEq = getAnnualMonthlyEquivalent(plan);
            const annualSavings = getAnnualSavingsCad(plan);
            const savingsPct = getAnnualSavingsPercent(plan);
            const displayPrice =
              plan.id === 'free'
                ? 'CA$0'
                : isAnnual && plan.annualPriceCad !== null
                  ? formatPlanPriceCad(plan.annualPriceCad)
                  : formatPlanPriceCad(plan.monthlyPriceCad);
            const displayUnit = plan.id === 'free' ? '/month' : isAnnual ? '/year' : '/month';

            const isCurrent =
              !billing?.isLifetime &&
              currentPlanId === plan.id &&
              (plan.id === 'free' || billing?.billingCycle === cadence);
            const isSameTierDifferentCycle =
              !billing?.isLifetime &&
              currentPlanId === plan.id &&
              plan.id !== 'free' &&
              billing?.billingCycle !== cadence;
            const planRank = PLAN_RANK[plan.id];
            const actionKey = `${plan.id}:${cadence}`;
            const isBusy = busyAction === actionKey;

            let buttonLabel = `Choose ${plan.shortName}`;
            if (billing?.isLifetime) {
              buttonLabel = 'Included in Infinite';
            } else if (isCurrent) {
              buttonLabel = 'Current plan';
            } else if (isSameTierDifferentCycle) {
              buttonLabel = cadence === 'annual' ? 'Switch to Annual' : 'Switch to Monthly';
            } else if (plan.id === 'free') {
              buttonLabel = billing?.cancelAtPeriodEnd ? 'Downgrade scheduled' : 'Downgrade to Free';
            } else if (planRank > currentRank) {
              buttonLabel = `Upgrade to ${plan.shortName}`;
            } else {
              buttonLabel = `Switch to ${plan.shortName}`;
            }

            const disabled =
              isBusy ||
              Boolean(billing?.isLifetime) ||
              isCurrent ||
              (plan.id === 'free' && Boolean(billing?.cancelAtPeriodEnd));

            return (
              <div
                key={plan.id}
                className={`rounded-xl bg-white flex flex-col justify-between overflow-hidden ${
                  plan.isPopular
                    ? 'border-2 border-[var(--accent-primary)] shadow-sm'
                    : 'border border-neutral-200'
                }`}
              >
                <div>
                  {/* Editorial Popular Header Bar */}
                  <div
                    className={`h-1.5 w-full ${
                      plan.isPopular ? 'bg-[var(--accent-primary)]' : 'bg-transparent'
                    }`}
                  />

                  <div className="p-5 sm:p-6">
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <h3 className="text-base font-semibold text-neutral-900">{plan.name}</h3>
                      {plan.isPopular && (
                        <span className="text-[11px] font-semibold accent-text whitespace-nowrap">
                          Most Popular
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500 min-h-[32px] leading-relaxed">
                      {plan.targetAudience}
                    </p>

                    {/* CAD Price Display */}
                    <div className="mt-4 pb-4 border-b border-neutral-100">
                      <div className="flex items-baseline gap-1">
                        <span className="text-[28px] font-semibold text-neutral-900 font-mono tabular-nums tracking-tight">
                          {displayPrice}
                        </span>
                        <span className="text-xs text-neutral-500">{displayUnit}</span>
                      </div>

                      <div className="mt-1.5 min-h-[32px] text-xs text-neutral-500 tabular-nums">
                        {plan.id === 'free' ? (
                          <span>No card required · CAD</span>
                        ) : isAnnual && monthlyEq !== null ? (
                          <>
                            <span className="font-medium text-neutral-800">
                              {formatCad(monthlyEq)}/mo equivalent
                            </span>
                            <span className="block text-emerald-700 font-medium">
                              Save {formatCad(annualSavings)}/yr ({savingsPct}% off)
                            </span>
                          </>
                        ) : plan.annualPriceCad !== null ? (
                          <span>
                            Or {formatPlanPriceCad(plan.annualPriceCad)}/yr (save {formatCad(annualSavings)})
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Explicit Usage Limits Summary */}
                    <div className="py-3.5 border-b border-neutral-100 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-neutral-500">Invoices</span>
                        <span className="font-semibold text-neutral-900 font-mono tabular-nums">
                          {plan.monthlyInvoiceLimit === null
                            ? 'Unlimited'
                            : `${plan.monthlyInvoiceLimit} / mo`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-neutral-500">AI extractions</span>
                        <span className="font-semibold text-neutral-900 font-mono tabular-nums">
                          {plan.monthlyAiExtractionLimit} / mo
                        </span>
                      </div>
                    </div>

                    {/* Features */}
                    <ul className="mt-4 space-y-2.5 text-[13px] text-neutral-700">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="w-4 h-4 accent-text shrink-0 mt-0.5" />
                          <span className="leading-snug">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="p-5 sm:p-6 pt-0">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void handleSelectPlan(plan)}
                    className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                      disabled
                        ? 'border border-neutral-200 bg-neutral-50 text-neutral-400 cursor-default'
                        : plan.isPopular
                          ? 'accent-btn cursor-pointer'
                          : 'border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-900 cursor-pointer'
                    }`}
                  >
                    {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    {buttonLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Visually Premium Loadsy Infinite – Lifetime Card */}
        <div className="rounded-xl bg-[#0F172A] text-white border border-slate-800 overflow-hidden">
          <div className="h-1 w-full bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400" />
          <div className="p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center gap-2 text-xs text-amber-300 font-medium tracking-wide">
                <Crown className="w-4 h-4 shrink-0" />
                <span>One-Time Purchase · No Monthly Subscription</span>
              </div>

              <div>
                <h3 className="text-2xl sm:text-[28px] font-semibold text-white tracking-tight">
                  {INFINITE_PLAN.name}
                </h3>
                <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                  {INFINITE_PLAN.targetAudience}. Lock in standard Loadsy invoicing, load records, and combined PDF packages with a single CAD payment.
                </p>
              </div>

              <div className="pt-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-semibold font-mono tabular-nums text-white tracking-tight">
                    CA$999
                  </span>
                  <span className="text-sm text-slate-300">CAD one-time</span>
                </div>
                <p className="text-xs text-slate-400 mt-1.5">
                  Unlimited invoices &amp; load records · 500 AI extractions/month fair-use allowance
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={Boolean(billing?.isLifetime) || busyAction === 'infinite:lifetime'}
                  onClick={() => void handleSelectPlan(INFINITE_PLAN)}
                  className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    billing?.isLifetime
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 cursor-default'
                      : 'bg-white text-slate-950 hover:bg-amber-50 cursor-pointer'
                  }`}
                >
                  {busyAction === 'infinite:lifetime' && <Loader2 className="w-4 h-4 animate-spin" />}
                  {billing?.isLifetime
                    ? 'Lifetime Access Active'
                    : 'Get Loadsy Infinite — CA$999'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-[13.5px] text-slate-200">
                {INFINITE_PLAN.features.map((feat) => (
                  <div key={feat} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <span className="leading-snug">{feat}</span>
                  </div>
                ))}
              </div>

              {/* Explicit AI Fair-Use & Lifetime Terms Disclosure */}
              <div className="pt-4 border-t border-slate-800 space-y-2 text-xs text-slate-400 leading-relaxed">
                <p>
                  <span className="font-semibold text-slate-200">AI Document Processing Fair-Use Policy:</span>{' '}
                  {INFINITE_PLAN.aiFairUseNote}
                </p>
                <p>
                  <span className="font-semibold text-slate-200">Lifetime Service Terms:</span>{' '}
                  {INFINITE_PLAN.lifetimeTermsNote}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Full Pricing Comparison Table */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-neutral-900 tracking-tight">
            Compare all plans
          </h2>
          <p className="text-xs sm:text-sm text-neutral-500 mt-0.5">
            Concrete invoice limits, AI allowances, and trucking workflow features side by side in CAD.
          </p>
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/80 text-xs font-semibold text-neutral-600">
                  <th className="py-3.5 px-4 sm:px-5 w-[28%]">Feature &amp; allowance</th>
                  <th className="py-3.5 px-3">Free</th>
                  <th className="py-3.5 px-3">Solo</th>
                  <th className="py-3.5 px-3 accent-text">Pro (Popular)</th>
                  <th className="py-3.5 px-3">Fleet</th>
                  <th className="py-3.5 px-4 text-neutral-900">Infinite</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-[13px]">
                {PRICING_COMPARISON_ROWS.map((row) => (
                  <tr key={row.label} className="hover:bg-neutral-50/60">
                    <td className="py-3 px-4 sm:px-5 font-medium text-neutral-800">{row.label}</td>
                    <td className="py-3 px-3 text-neutral-600 tabular-nums">{row.values.free}</td>
                    <td className="py-3 px-3 text-neutral-600 tabular-nums">{row.values.solo}</td>
                    <td className="py-3 px-3 font-medium text-neutral-900 tabular-nums bg-[var(--accent-soft)]/50">
                      {row.values.pro}
                    </td>
                    <td className="py-3 px-3 text-neutral-700 tabular-nums">{row.values.fleet}</td>
                    <td className="py-3 px-4 font-medium text-neutral-900 tabular-nums">
                      {row.values.infinite}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Payment History & Tax Disclosure */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-neutral-900 tracking-tight">
              Payment history
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 mt-0.5">
              Server-confirmed CAD transactions processed securely via Airwallex.
            </p>
          </div>
          {billing && billing.paymentHistory.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-neutral-500">
              {billing.paymentHistory.length}{' '}
              {billing.paymentHistory.length === 1 ? 'receipt' : 'receipts'}
            </span>
          )}
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          {!billing || billing.paymentHistory.length === 0 ? (
            <div className="p-6 sm:p-8 text-center">
              <CreditCard className="w-5 h-5 text-neutral-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-800">No payments recorded yet</p>
              <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
                Confirmed CAD subscription charges and Loadsy Infinite receipts appear here automatically once Airwallex verifies payment.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50/80 text-xs font-semibold text-neutral-600">
                    <th className="py-3 px-4 sm:px-5">Date</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Cycle</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Amount (CAD)</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-[13px]">
                  {billing.paymentHistory.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 px-4 sm:px-5 text-neutral-700 tabular-nums whitespace-nowrap">
                        {formatDateTime(item.paidAt)}
                      </td>
                      <td className="py-3 px-4 font-medium text-neutral-900">{item.planName}</td>
                      <td className="py-3 px-4 text-neutral-600">
                        {formatCycleLabel(item.billingCycle)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-neutral-500">
                        {item.providerReference}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-neutral-900 tabular-nums">
                        {formatCad(item.amountCad)}
                      </td>
                      <td className="py-3 px-4 sm:px-5 text-right text-xs font-medium text-emerald-700">
                        {item.status === 'paid' ? 'Paid' : 'Refunded'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Tax & Billing Policy Footer Note */}
        <div className="pt-2 text-xs text-neutral-500 space-y-1.5 leading-relaxed">
          <p>{CANADIAN_TAX_DISCLOSURE}</p>
          <p>
            Charges are never activated until Airwallex confirms payment via server-side verification or signed webhook. Downgrading or canceling never deletes your existing invoice history or learned broker records.
          </p>
          <p className="text-[11px] text-neutral-400 pt-1">
            Refund Policy: All subscription charges (monthly and annual) and one-time Loadsy Infinite purchases are final and non-refundable once confirmed, except where required by applicable law. Canceling a recurring plan stops future renewals while preserving access through the end of the current billing period.
          </p>
        </div>
      </section>

      {/* Cancel / Downgrade Confirmation Modal */}
      {confirmCancelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-sub-title"
        >
          <div className="bg-white border border-neutral-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-start gap-3 mb-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 id="cancel-sub-title" className="text-base font-semibold text-neutral-900">
                  Cancel subscription at period end?
                </h3>
                <p className="text-sm text-neutral-600 mt-1.5 leading-relaxed">
                  You will keep full {billing?.planName} access until{' '}
                  <span className="font-medium text-neutral-900">
                    {formatDateTime(billing?.currentPeriodEnd)}
                  </span>
                  . After that, your account moves to the Free Plan (5 invoices &amp; 5 AI extractions per month). All of your existing invoices remain completely intact.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCancelOpen(false)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer"
              >
                Keep subscription
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCancel()}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-sm font-semibold text-white cursor-pointer"
              >
                Confirm cancellation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
