import React from 'react';
import {
  FileUp,
  History,
  Layers,
  Building2,
  Film,
  LogOut,
  X,
} from 'lucide-react';
import { ACCENT_THEMES, type AccentTheme, type AppSection } from '../types';
import { BrandMark } from './AuthGate';

interface SidebarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  companyName: string;
  logoDataUrl: string;
  invoiceCount: number;
  userDisplayName: string;
  userEmail: string;
  accentTheme: AccentTheme;
  onChangeTheme: (theme: AccentTheme) => void;
  onOpenPromoAd: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'generate', label: 'Generate Invoice', icon: FileUp },
  { id: 'history', label: 'Invoice History', icon: History },
  { id: 'merge', label: 'Merge', icon: Layers },
  { id: 'company', label: 'Company Information', icon: Building2 },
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
  accentTheme,
  onChangeTheme,
  onOpenPromoAd,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: AppSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white border-r border-neutral-200 select-none">
      {/* Brand header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-neutral-100 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark logoDataUrl={logoDataUrl} companyName={companyName} size="sm" />
          <span className="font-semibold text-[14.5px] text-neutral-900 tracking-tight truncate">
            {companyName || 'MapleFreight'}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary navigation — strictly 4 sections */}
      <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-[13.5px] font-medium cursor-pointer whitespace-nowrap ${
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

      {/* Bottom footer: theme swatches + user account + sign out */}
      <div className="border-t border-neutral-200 px-4 py-4 space-y-3.5 shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-xs text-neutral-500">Theme</span>
          <div className="flex items-center gap-1.5" role="group" aria-label="Accent color theme">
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
                  className={`w-4.5 h-4.5 rounded-full cursor-pointer transition-transform ${
                    selected ? 'scale-105 ring-2 ring-offset-2' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{
                    backgroundColor: t.primary,
                    ...(selected ? { '--tw-ring-color': t.primary } as React.CSSProperties : {}),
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

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              onOpenPromoAd();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-[13px] font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            Promo Video Ad
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-[13px] font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            Sign out
          </button>
        </div>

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

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-neutral-900/35"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
