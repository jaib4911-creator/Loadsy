import React from 'react';
import {
  FileUp,
  History,
  Layers,
  Building2,
  LogOut,
  X,
  Crown,
  ArrowUpRight,
} from 'lucide-react';
import {
  ACCENT_THEMES,
  type AccentTheme,
  type AppSection,
  type BillingStatusSnapshot,
} from '../types';
import { BrandMark } from './AuthGate';

interface SidebarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  companyName: string;
  logoDataUrl: string;
  invoiceCount: number;
  userDisplayName: string;
  userEmail: string;
  billing: BillingStatusSnapshot | null;
  accentTheme: AccentTheme;
  onChangeTheme: (theme: AccentTheme) => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'generate', label: 'Generate Invoice', mobileLabel: 'Generate', icon: FileUp },
  { id: 'history', label: 'Invoice History', mobileLabel: 'History', icon: History },
  { id: 'merge', label: 'Merge', mobileLabel: 'Merge', icon: Layers },
  { id: 'company', label: 'Company Information', mobileLabel: 'Company', icon: Building2 },
];

const THEME_ORDER: AccentTheme[] = ['burgundy', 'navy', 'forest', 'slate'];

export function Sidebar({
  activeSection,
  onSelectSection,
  companyName,
  logoDataUrl,
  invoiceCount,
  userDisplayName,
  userEmail,
  billing,
  accentTheme,
  onChangeTheme,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: AppSection) => {
    onSelectSection(id);
    onCloseMobile();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white border-r border-neutral-200 select-none pt-safe pb-safe">
      {/* Brand header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-neutral-100 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark logoDataUrl={logoDataUrl} companyName={companyName} size="sm" />
          <span className="font-semibold text-[14.5px] text-neutral-900 tracking-tight truncate">
            {companyName || 'Loadsy'}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-md text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary navigation — strictly 4 sections */}
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-[14px] lg:text-[13.5px] font-medium cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'accent-nav-active'
                  : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'history' && invoiceCount > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ${
                    isActive ? 'text-white/85' : 'text-neutral-400'
                  }`}
                >
                  {invoiceCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom footer: plan summary + theme swatches + user account + sign out */}
      <div className="border-t border-neutral-200 px-4 py-4 space-y-3.5 shrink-0">
        {/* Compact Plan & Usage Entry to Plans & Billing */}
        <button
          type="button"
          onClick={() => handleSelect('billing')}
          className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors cursor-pointer ${
            activeSection === 'billing'
              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
              : 'border-neutral-200 bg-neutral-50/70 hover:bg-neutral-100/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 truncate">
              {billing?.isLifetime && <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
              <span className="truncate">{billing?.planName || 'Free Plan'}</span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold accent-text whitespace-nowrap shrink-0">
              {billing?.isLifetime ? 'Manage' : billing?.planId === 'free' ? 'Upgrade' : 'Plans'}
              <ArrowUpRight className="w-3 h-3" />
            </span>
          </div>
          {billing && (
            <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1 truncate">
              {billing.usage.invoicesLimit === null
                ? `${billing.usage.invoicesUsed} inv · ${billing.usage.aiExtractionsUsed}/${billing.usage.aiExtractionsLimit} AI`
                : `${billing.usage.invoicesUsed}/${billing.usage.invoicesLimit} inv · ${billing.usage.aiExtractionsUsed}/${billing.usage.aiExtractionsLimit} AI`}
            </p>
          )}
        </button>

        <div className="flex items-center justify-between">
          <span className="text-xs text-neutral-500">Theme</span>
          <div className="flex items-center gap-2" role="group" aria-label="Accent color theme">
            {THEME_ORDER.map((themeKey) => {
              const t = ACCENT_THEMES[themeKey];
              const selected = accentTheme === themeKey;
              return (
                <button
                  key={themeKey}
                  type="button"
                  title={t.label}
                  aria-label={`Use ${t.label} accent theme`}
                  aria-pressed={selected}
                  onClick={() => onChangeTheme(themeKey)}
                  className={`w-6 h-6 lg:w-4.5 lg:h-4.5 rounded-full cursor-pointer transition-transform ${
                    selected ? 'scale-105 ring-2 ring-offset-2' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{
                    backgroundColor: t.primary,
                    ...(selected ? ({ '--tw-ring-color': t.primary } as React.CSSProperties) : {}),
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="pt-2 border-t border-neutral-100">
          <p className="text-[13px] font-medium text-neutral-900 truncate">
            {userDisplayName || 'Account'}
          </p>
          <p className="text-xs text-neutral-500 truncate">{userEmail}</p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[44px] lg:min-h-0 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-[13px] font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          Sign out
        </button>

        <p className="text-center text-[11px] text-neutral-400 pt-0.5">
          Powered by <span className="font-semibold text-neutral-600">Loadsy</span>
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile slide-out drawer (account, theme, sign out) */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-neutral-900/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[280px] max-w-[85vw] h-[100dvh] shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Mobile fixed bottom tab bar — thumb-zone navigation for iPhone & Android */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-neutral-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 cursor-pointer transition-colors ${
                  isActive ? 'accent-text' : 'text-neutral-500 active:text-neutral-900'
                }`}
              >
                <span className="relative flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                  {item.id === 'history' && invoiceCount > 0 && (
                    <span className="ml-0.5 text-[10px] font-mono font-semibold tabular-nums">
                      {invoiceCount > 99 ? '99+' : invoiceCount}
                    </span>
                  )}
                </span>
                <span className={`text-[10.5px] leading-tight whitespace-nowrap ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
