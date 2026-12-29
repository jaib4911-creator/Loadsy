import React from 'react';
import {
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Check,
  ArrowUpRight,
  Crown,
} from 'lucide-react';
import {
  CANADIAN_TAX_PRESETS,
  INVOICE_TEMPLATES,
  PAYMENT_TERMS_OPTIONS,
  INVOICE_PREFIX_PATTERN,
  type BillingStatusSnapshot,
  type BrokerMemory,
  type CompanyProfile,
  type CurrencyCode,
  type InvoiceTemplate,
} from '../types';
import { compressLogoToDataUrl } from '../lib/fileUtils';
import { formatPeriodResetDate } from '../lib/pricing';
import { BrandMark } from './AuthGate';

interface CompanyInfoViewProps {
  company: CompanyProfile;
  brokerMemories: BrokerMemory[];
  billing: BillingStatusSnapshot | null;
  onSave: (updated: CompanyProfile) => Promise<void>;
  onDeleteBrokerMemory: (brokerId: string) => Promise<void>;
  onGoToBilling: () => void;
}

const inputCls =
  'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 accent-border-focus';

export function CompanyInfoView({
  company,
  brokerMemories,
  billing,
  onSave,
  onDeleteBrokerMemory,
  onGoToBilling,
}: CompanyInfoViewProps) {
  const [form, setForm] = React.useState<CompanyProfile>(company);
  const [sequenceInput, setSequenceInput] = React.useState(String(company.nextInvoiceSequence || 1001));
  const [saving, setSaving] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const [deletingBrokerId, setDeletingBrokerId] = React.useState<string | null>(null);
  const logoInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setForm(company);
    setSequenceInput(String(company.nextInvoiceSequence || 1001));
  }, [company]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await compressLogoToDataUrl(file);
      setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setSavedAt(null);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to upload logo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedAt(null);

    if (!form.companyName.trim()) {
      setError('Company name is required.');
      return;
    }
    if (!INVOICE_PREFIX_PATTERN.test(form.invoicePrefix.trim())) {
      setError('Invoice prefix may only contain letters, numbers, hyphens, and underscores.');
      return;
    }

    const parsedSeq = Math.max(
      1,
      Math.min(9999999, Math.floor(Number(sequenceInput) || form.nextInvoiceSequence || 1001))
    );
    const payloadToSave: CompanyProfile = {
      ...form,
      nextInvoiceSequence: parsedSeq,
    };
    setForm(payloadToSave);
    setSequenceInput(String(parsedSeq));

    setSaving(true);
    try {
      await onSave(payloadToSave);
      setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save company information.');
    } finally {
      setSaving(false);
    }
  };

  const update = <K extends keyof CompanyProfile>(key: K, value: CompanyProfile[K]) => {
    setSavedAt(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const selectedTemplate: InvoiceTemplate = form.defaultTemplate || 'classic';

  return (
    <div className="max-w-[920px] mx-auto px-4 sm:px-10 py-6 sm:py-10">
      <div className="mb-6 sm:mb-7">
        <h1 className="text-[24px] sm:text-[28px] font-semibold text-neutral-900 tracking-tight mb-1">
          Company Information
        </h1>
        <p className="text-sm text-neutral-500">
          Your saved branding, MC/DOT/NSC authorities, tax numbers, and default invoice format populate every new PDF invoice automatically.
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 sm:space-y-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {savedAt && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-2.5 text-sm text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>Company information saved at {savedAt}. New invoices will use these details automatically.</span>
          </div>
        )}

        {/* Identity & Logo */}
        <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-5">
          <h2 className="text-[15px] font-semibold text-neutral-900">Company profile & logo</h2>

          <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-neutral-100">
            <BrandMark logoDataUrl={form.logoDataUrl} companyName={form.companyName} size="md" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-neutral-900">Company logo</p>
              <p className="text-xs text-neutral-500 mt-0.5">
                PNG, JPG, or WEBP. Appears in the sidebar and at the top of every generated PDF invoice.
              </p>
              {logoError && <p className="text-xs text-red-700 mt-1">{logoError}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleLogoUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload logo
              </button>
              {form.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => update('logoDataUrl', '')}
                  aria-label="Remove logo"
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Field label="Company name">
                <input
                  type="text"
                  required
                  value={form.companyName}
                  placeholder="e.g. National Freight Corp"
                  onChange={(e) => update('companyName', e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Business address">
                <textarea
                  rows={2}
                  value={form.address}
                  placeholder="Unit, street address, city, province, postal code"
                  onChange={(e) => update('address', e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <Field label="Phone number">
              <input
                type="text"
                value={form.phone}
                placeholder="e.g. (604) 555-0148"
                onChange={(e) => update('phone', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Billing email address">
              <input
                type="email"
                value={form.email}
                placeholder="billing@yourcompany.ca"
                onChange={(e) => update('email', e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
        </section>

        {/* Operating Authorities: MC / DOT / NSC */}
        <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Carrier operating authorities (MC / DOT / NSC)
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Optional regulatory identifiers printed cleanly on your generated invoices.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="MC number">
              <input
                type="text"
                value={form.mcNumber || ''}
                placeholder="e.g. MC-123456"
                onChange={(e) => update('mcNumber', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
            <Field label="US DOT number">
              <input
                type="text"
                value={form.dotNumber || ''}
                placeholder="e.g. 3456789"
                onChange={(e) => update('dotNumber', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
            <Field label="NSC number">
              <input
                type="text"
                value={form.nscNumber || ''}
                placeholder="e.g. AB123-4567"
                onChange={(e) => update('nscNumber', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
          </div>
        </section>

        {/* Canadian Tax & Registration */}
        <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-5">
          <div>
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Tax & business registration
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Printed on invoices for Canadian GST/HST compliance.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="GST / HST number">
              <input
                type="text"
                value={form.gstHstNumber}
                placeholder="e.g. 123456789 RT0001"
                onChange={(e) => update('gstHstNumber', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
            <Field label="Business registration number">
              <input
                type="text"
                value={form.businessRegNumber}
                placeholder="e.g. 123456789"
                onChange={(e) => update('businessRegNumber', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
          </div>

          <div className="pt-4 border-t border-neutral-100 space-y-4">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.defaultTaxEnabled}
                onChange={(e) => update('defaultTaxEnabled', e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] rounded"
              />
              <span className="text-sm text-neutral-800">
                Enable default GST/HST on new invoices
                <span className="block text-xs text-neutral-500 mt-0.5">
                  Only applied automatically when a GST/HST number is entered above. You can toggle tax per invoice during review.
                </span>
              </span>
            </label>

            {form.defaultTaxEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Provincial preset">
                  <select
                    value={
                      CANADIAN_TAX_PRESETS.find(
                        (pr) => pr.label === form.defaultTaxLabel && pr.rate === form.defaultTaxRate
                      )?.label || 'custom'
                    }
                    onChange={(e) => {
                      const preset = CANADIAN_TAX_PRESETS.find((pr) => pr.label === e.target.value);
                      if (preset && preset.rate > 0) {
                        setForm((prev) => ({
                          ...prev,
                          defaultTaxLabel: preset.label,
                          defaultTaxRate: preset.rate,
                        }));
                        setSavedAt(null);
                      }
                    }}
                    className={inputCls}
                  >
                    {CANADIAN_TAX_PRESETS.filter((pr) => pr.rate > 0).map((pr) => (
                      <option key={pr.label} value={pr.label}>
                        {pr.label} ({pr.rate}%)
                      </option>
                    ))}
                    <option value="custom">Custom rate</option>
                  </select>
                </Field>
                <Field label="Tax label">
                  <input
                    type="text"
                    value={form.defaultTaxLabel}
                    onChange={(e) => update('defaultTaxLabel', e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Default tax rate (%)">
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    max="25"
                    value={form.defaultTaxRate}
                    onChange={(e) =>
                      update('defaultTaxRate', Math.min(25, Math.max(0, Number(e.target.value) || 0)))
                    }
                    className={inputCls + ' font-mono tabular-nums'}
                  />
                </Field>
              </div>
            )}
          </div>
        </section>

        {/* Default Invoice Format (4 templates) */}
        <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-neutral-900">Default invoice format</h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Choose your preferred PDF layout. You can also switch formats on any invoice before downloading.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {INVOICE_TEMPLATES.map((tpl) => {
              const active = selectedTemplate === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => update('defaultTemplate', tpl.id)}
                  className={`text-left rounded-xl border p-3.5 cursor-pointer transition-colors relative ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-neutral-200 bg-white hover:border-neutral-300'
                  }`}
                >
                  <MiniTemplatePreview template={tpl.id} />
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-900">{tpl.name}</span>
                    {active && <Check className="w-3.5 h-3.5 accent-text shrink-0" />}
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-0.5 leading-snug">
                    {tpl.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Invoice Defaults */}
        <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-4">
          <h2 className="text-[15px] font-semibold text-neutral-900">Invoice defaults</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label="Default payment terms">
              <select
                value={form.defaultPaymentTerms}
                onChange={(e) => update('defaultPaymentTerms', e.target.value)}
                className={inputCls}
              >
                {PAYMENT_TERMS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Default currency">
              <select
                value={form.defaultCurrency}
                onChange={(e) => update('defaultCurrency', e.target.value as CurrencyCode)}
                className={inputCls}
              >
                <option value="CAD">CAD ($)</option>
                <option value="USD">USD ($)</option>
              </select>
            </Field>
            <Field label="Invoice prefix">
              <input
                type="text"
                value={form.invoicePrefix}
                placeholder="INV-"
                onChange={(e) => update('invoicePrefix', e.target.value)}
                className={inputCls + ' font-mono'}
              />
            </Field>
            <Field label="Next sequence #">
              <input
                type="text"
                inputMode="numeric"
                value={sequenceInput}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/[^\d]/g, '').slice(0, 7);
                  setSequenceInput(digitsOnly);
                  setSavedAt(null);
                  if (digitsOnly) {
                    const num = Math.max(1, Math.min(9999999, parseInt(digitsOnly, 10)));
                    setForm((prev) => ({ ...prev, nextInvoiceSequence: num }));
                  }
                }}
                onBlur={() => {
                  const clamped = Math.max(
                    1,
                    Math.min(9999999, parseInt(sequenceInput, 10) || form.nextInvoiceSequence || 1001)
                  );
                  setSequenceInput(String(clamped));
                  setForm((prev) => ({ ...prev, nextInvoiceSequence: clamped }));
                }}
                className={inputCls + ' font-mono tabular-nums'}
              />
            </Field>
          </div>
          <p className="text-xs text-neutral-500">
            Next generated invoice number:{' '}
            <span className="font-mono font-medium text-neutral-800">
              {form.invoicePrefix}
              {form.nextInvoiceSequence}
            </span>
          </p>
        </section>

        <div className="flex items-center justify-end pt-1">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 accent-btn inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {saving ? 'Saving...' : 'Save company information'}
          </button>
        </div>
      </form>

      {/* Subscription & Monthly Allowance Overview */}
      <section className="mt-6 sm:mt-8 bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            {billing?.isLifetime && <Crown className="w-4 h-4 text-amber-600 shrink-0" />}
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Subscription &amp; monthly usage
            </h2>
          </div>
          <p className="text-xs text-neutral-500">
            Current plan:{' '}
            <span className="font-semibold text-neutral-800">
              {billing?.planName || 'Free Plan'}
            </span>
            {billing && (
              <>
                {' '}·{' '}
                <span className="font-mono tabular-nums text-neutral-700">
                  {billing.usage.invoicesLimit === null
                    ? `${billing.usage.invoicesUsed} invoices (Unlimited)`
                    : `${billing.usage.invoicesUsed}/${billing.usage.invoicesLimit} invoices`}
                </span>
                {' '}·{' '}
                <span className="font-mono tabular-nums text-neutral-700">
                  {billing.usage.aiExtractionsUsed}/{billing.usage.aiExtractionsLimit} AI extractions
                </span>
                {' '}· Resets {formatPeriodResetDate(billing.usage.resetsAt)}
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToBilling}
          className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-semibold text-neutral-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          Manage plan &amp; billing
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </section>

      {/* Self-Learned Broker Memory */}
      <section className="mt-6 sm:mt-8 bg-white border border-neutral-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-neutral-900">
              Learned broker memory
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Every edit you save teaches the app that broker&apos;s billing email, terms, currency, and name—automatically improving future AI scans for your account.
            </p>
          </div>
          {brokerMemories.length > 0 && (
            <span className="text-xs font-mono text-neutral-500 shrink-0 tabular-nums">
              {brokerMemories.length} {brokerMemories.length === 1 ? 'broker' : 'brokers'}
            </span>
          )}
        </div>

        {brokerMemories.length === 0 ? (
          <p className="text-xs text-neutral-500 pt-1">
            No brokers learned yet. Save an invoice after reviewing a Rate Confirmation and its broker profile will appear here automatically.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
            {brokerMemories.map((b) => {
              const meta = [
                b.email || null,
                b.preferredPaymentTerms || null,
                b.preferredCurrency,
                b.preferredTaxEnabled && b.preferredTaxRate > 0
                  ? `${b.preferredTaxLabel || 'Tax'} ${b.preferredTaxRate}%`
                  : null,
                `${b.invoiceCount} ${b.invoiceCount === 1 ? 'invoice' : 'invoices'}`,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <li
                  key={b.id}
                  className="py-3 flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 truncate">
                      {b.companyName}
                    </p>
                    <p className="text-xs text-neutral-500 mt-0.5 truncate">{meta}</p>
                    {b.aliases.length > 0 && (
                      <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
                        Also recognized as: {b.aliases.join(', ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={deletingBrokerId === b.id}
                    aria-label={`Forget learned details for ${b.companyName}`}
                    onClick={async () => {
                      setDeletingBrokerId(b.id);
                      try {
                        await onDeleteBrokerMemory(b.id);
                      } finally {
                        setDeletingBrokerId(null);
                      }
                    }}
                    className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-lg text-neutral-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    {deletingBrokerId === b.id ? (
                      <Loader2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function MiniTemplatePreview({ template }: { template: InvoiceTemplate }) {
  if (template === 'classic') {
    return (
      <div className="h-20 rounded border border-neutral-200 bg-white p-2 flex flex-col justify-between">
        <div className="flex justify-between">
          <div className="w-10 h-1.5 bg-neutral-800 rounded-sm" />
          <div className="w-7 h-2 bg-neutral-900 rounded-sm" />
        </div>
        <div className="grid grid-cols-2 border border-neutral-500 h-6">
          <div className="border-r border-neutral-500" />
          <div />
        </div>
        <div className="border border-neutral-500 h-4 grid grid-cols-4">
          <div className="border-r border-neutral-400" />
          <div className="border-r border-neutral-400" />
          <div className="border-r border-neutral-400" />
          <div />
        </div>
      </div>
    );
  }
  if (template === 'modern') {
    return (
      <div className="h-20 rounded border border-neutral-200 bg-white overflow-hidden flex flex-col justify-between">
        <div className="h-1.5 w-full" style={{ backgroundColor: 'var(--accent-primary)' }} />
        <div className="px-2 flex-1 flex flex-col justify-between py-2">
          <div className="flex justify-between">
            <div className="w-9 h-1.5 bg-neutral-700 rounded-sm" />
            <div className="w-6 h-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-primary)' }} />
          </div>
          <div className="h-4 bg-neutral-100 rounded-sm border border-neutral-200" />
          <div className="space-y-1">
            <div className="h-1 bg-neutral-200 w-full rounded-sm" />
            <div className="h-1 bg-neutral-300 w-1/2 ml-auto rounded-sm" />
          </div>
        </div>
      </div>
    );
  }
  if (template === 'ledger') {
    return (
      <div className="h-20 rounded border border-neutral-200 bg-white overflow-hidden flex flex-col justify-between">
        <div className="h-5 w-full px-2 flex items-center justify-between" style={{ backgroundColor: 'var(--accent-primary)' }}>
          <div className="w-8 h-1.5 bg-white/90 rounded-sm" />
          <div className="w-5 h-1.5 bg-white/80 rounded-sm" />
        </div>
        <div className="px-2 pb-2 space-y-1.5">
          <div className="h-3 bg-neutral-100 border border-neutral-200 rounded-sm" />
          <div className="h-2 bg-neutral-800 rounded-sm" />
          <div className="h-1.5 bg-neutral-100 rounded-sm" />
          <div className="h-2.5 w-8 ml-auto bg-neutral-100 border border-neutral-200 rounded-sm" />
        </div>
      </div>
    );
  }
  return (
    <div className="h-20 rounded border border-neutral-200 bg-white overflow-hidden flex">
      <div className="w-7 bg-neutral-100 border-r border-neutral-200 p-1.5 space-y-1.5">
        <div className="h-1.5 bg-neutral-700 rounded-sm" />
        <div className="h-1 bg-neutral-300 rounded-sm" />
        <div className="h-1 bg-neutral-300 rounded-sm" />
      </div>
      <div className="flex-1 p-2 flex flex-col justify-between">
        <div className="w-8 h-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-primary)' }} />
        <div className="space-y-1">
          <div className="h-1 bg-neutral-200 rounded-sm" />
          <div className="h-1 bg-neutral-200 rounded-sm w-3/4" />
        </div>
        <div className="h-1.5 w-9 ml-auto rounded-sm" style={{ backgroundColor: 'var(--accent-primary)' }} />
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {children}
    </label>
  );
}
