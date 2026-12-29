import React from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Menu, Loader2, MailCheck, RefreshCw, FileUp, Crown } from 'lucide-react';
import {
  ACCENT_THEMES,
  createEmptyCompanyProfile,
  type AccentTheme,
  type AppSection,
  type BillingStatusSnapshot,
  type BrokerMemory,
  type CompanyProfile,
  type ExtractedRateCon,
  type InvoiceRecord,
  type InvoiceStatus,
} from './types';
import {
  auth,
  testConnection,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  resendVerificationEmail,
  sendResetPasswordEmail,
  refreshCurrentUser,
  signOutUser,
  loadCompanyProfile,
  saveCompanyProfile,
  updateAccentTheme,
  loadInvoices,
  createInvoiceAndBumpSequence,
  updateInvoiceStatus,
  deleteInvoiceRecord,
  loadBrokerMemories,
  upsertBrokerMemory,
  deleteBrokerMemory,
} from './lib/firebase';
import { consumeInvoiceQuota, fetchBillingStatus } from './lib/billing';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate, BrandMark } from './components/AuthGate';
import { Sidebar } from './components/Sidebar';
import { GenerateInvoiceView } from './components/GenerateInvoiceView';
import { InvoiceHistoryView } from './components/InvoiceHistoryView';
import { MergeInvoicesView } from './components/MergeInvoicesView';
import { CompanyInfoView } from './components/CompanyInfoView';
import { PricingBillingView } from './components/PricingBillingView';

const SECTION_LABELS: Record<AppSection, string> = {
  generate: 'Generate Invoice',
  history: 'Invoice History',
  merge: 'Merge',
  company: 'Company Information',
  billing: 'Plans & Billing',
};

function applyAccentTheme(theme: AccentTheme) {
  const palette = ACCENT_THEMES[theme] || ACCENT_THEMES.burgundy;
  const root = document.documentElement;
  root.style.setProperty('--accent-primary', palette.primary);
  root.style.setProperty('--accent-hover', palette.hover);
  root.style.setProperty('--accent-soft', palette.soft);
  root.style.setProperty('--accent-border', palette.border);
}

function mapFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('operation-not-allowed')) {
    return 'Email/password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use Google Sign-In or enable it in the console.';
  }
  if (msg.includes('email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign in instead.';
  }
  if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (msg.includes('weak-password')) {
    return 'Password is too weak. Use at least 6 characters.';
  }
  if (msg.includes('invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('too-many-requests')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  return 'Authentication could not be completed. Please try again.';
}

function WorkspaceApp() {
  const [authReady, setAuthReady] = React.useState(false);
  const [user, setUser] = React.useState<User | null>(null);
  const [signingIn, setSigningIn] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = React.useState<string | null>(null);
  const [checkingVerify, setCheckingVerify] = React.useState(false);

  const [activeSection, setActiveSection] = React.useState<AppSection>('generate');
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const [company, setCompany] = React.useState<CompanyProfile>(() =>
    createEmptyCompanyProfile('')
  );
  const [accentTheme, setAccentTheme] = React.useState<AccentTheme>('burgundy');
  const [invoices, setInvoices] = React.useState<InvoiceRecord[]>([]);
  const [brokerMemories, setBrokerMemories] = React.useState<BrokerMemory[]>([]);
  const [billing, setBilling] = React.useState<BillingStatusSnapshot | null>(null);
  const [loadingBilling, setLoadingBilling] = React.useState(false);
  const [loadingData, setLoadingData] = React.useState(false);

  React.useEffect(() => {
    void testConnection();
  }, []);

  React.useEffect(() => {
    applyAccentTheme(accentTheme);
  }, [accentTheme]);

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const refreshBilling = React.useCallback(async () => {
    setLoadingBilling(true);
    try {
      const status = await fetchBillingStatus();
      setBilling(status);
    } catch (err) {
      console.error('Could not load billing status:', err);
    } finally {
      setLoadingBilling(false);
    }
  }, []);

  React.useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    let active = true;
    setLoadingData(true);
    setLoadingBilling(true);

    Promise.all([
      loadCompanyProfile(user.uid, user.email || ''),
      loadInvoices(user.uid),
      loadBrokerMemories(user.uid).catch((err) => {
        console.error('Could not load learned broker memories:', err);
        return [] as BrokerMemory[];
      }),
      fetchBillingStatus().catch((err) => {
        console.error('Could not load billing status:', err);
        return null;
      }),
    ])
      .then(([loadedCompany, loadedInvoices, loadedBrokers, loadedBilling]) => {
        if (!active) return;
        setCompany(loadedCompany);
        setAccentTheme(loadedCompany.accentTheme || 'burgundy');
        setInvoices(loadedInvoices);
        setBrokerMemories(loadedBrokers);
        if (loadedBilling) setBilling(loadedBilling);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed loading workspace data:', err);
      })
      .finally(() => {
        if (active) {
          setLoadingData(false);
          setLoadingBilling(false);
        }
      });

    return () => {
      active = false;
    };
  }, [authReady, user]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(mapFirebaseAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignUp = async (name: string, email: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signUpWithEmail(name, email, password);
      setVerificationNotice('Verification link sent. Please check your inbox and confirm your email.');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleResetPassword = async (email: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await sendResetPasswordEmail(email);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
      throw err;
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendVerification = async () => {
    setVerificationNotice(null);
    try {
      await resendVerificationEmail();
      setVerificationNotice('A new verification email has been sent. Check your inbox and spam folder.');
    } catch (err) {
      setVerificationNotice(mapFirebaseAuthError(err));
    }
  };

  const handleRefreshVerification = async () => {
    setCheckingVerify(true);
    try {
      const updated = await refreshCurrentUser();
      if (updated) {
        setUser(updated);
        if (!updated.emailVerified) {
          setVerificationNotice('Email is not verified yet. Click the link in your inbox, then try again.');
        }
      }
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setInvoices([]);
    setBrokerMemories([]);
    setBilling(null);
    setCompany(createEmptyCompanyProfile(''));
    setActiveSection('generate');
    setVerificationNotice(null);
  };

  const handleChangeTheme = async (theme: AccentTheme) => {
    setAccentTheme(theme);
    setCompany((prev) => ({ ...prev, accentTheme: theme }));
    if (user && user.emailVerified) {
      try {
        await updateAccentTheme(user.uid, theme, company);
      } catch (err) {
        console.error('Could not persist theme preference:', err);
      }
    }
  };

  const handleSaveCompany = async (updated: CompanyProfile) => {
    if (!user) return;
    const saved = await saveCompanyProfile(user.uid, { ...updated, accentTheme });
    setCompany({ ...saved, accentTheme });
  };

  const handleSaveInvoice = async (
    invoice: InvoiceRecord,
    shouldIncrementSequence: boolean,
    rawExtraction?: ExtractedRateCon | null
  ): Promise<InvoiceRecord> => {
    if (!user) throw new Error('Please sign in to save invoices.');

    // Authoritative server-side monthly invoice entitlement check before persisting
    const quotaResult = await consumeInvoiceQuota();
    setBilling(quotaResult.billing);

    const { saved, nextPrefix, nextSequence, invoicesCreatedCount } = await createInvoiceAndBumpSequence(
      user.uid,
      invoice,
      { ...company, accentTheme },
      shouldIncrementSequence
    );
    setInvoices((prev) => [saved, ...prev]);
    setCompany((prev) => ({
      ...prev,
      invoicePrefix: nextPrefix,
      nextInvoiceSequence: nextSequence,
      invoicesCreatedCount,
    }));

    // Self-learn broker defaults, aliases, and correction hints in background
    void upsertBrokerMemory(user.uid, saved, rawExtraction || null, brokerMemories)
      .then((updatedBroker) => {
        if (!updatedBroker) return;
        setBrokerMemories((prev) => {
          const rest = prev.filter((b) => b.id !== updatedBroker.id);
          return [updatedBroker, ...rest].sort((a, b) => (b.invoiceCount || 0) - (a.invoiceCount || 0));
        });
      })
      .catch((err) => {
        console.error('Could not update learned broker memory:', err);
      });

    return saved;
  };

  const handleDeleteBrokerMemory = async (brokerId: string) => {
    if (!user) return;
    await deleteBrokerMemory(user.uid, brokerId);
    setBrokerMemories((prev) => prev.filter((b) => b.id !== brokerId));
  };

  const handleUpdateStatus = async (invoiceId: string, status: InvoiceStatus) => {
    if (!user) return;
    await updateInvoiceStatus(user.uid, invoiceId, status);
    setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? { ...inv, status } : inv)));
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    if (!user) return;
    await deleteInvoiceRecord(user.uid, invoiceId);
    setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
  };

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-[#F7F8FA] flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin accent-text" />
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onResetPassword={handleResetPassword}
        loading={signingIn}
        error={authError}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  // Require email verification before accessing database records (enforced by firestore.rules)
  if (!user.emailVerified) {
    return (
      <div className="min-h-[100dvh] bg-[#F7F8FA] flex flex-col pt-safe pb-safe">
        <header className="h-14 border-b border-neutral-200 bg-white px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark size="sm" />
            <span className="font-semibold text-[15px] text-neutral-900">Loadsy</span>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="min-h-[44px] px-2 text-xs font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer"
          >
            Sign out
          </button>
        </header>
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-6 sm:p-8">
            <div className="w-10 h-10 rounded-lg accent-soft-surface border flex items-center justify-center mb-4">
              <MailCheck className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-semibold text-neutral-900 mb-2">Verify your email</h1>
            <p className="text-sm text-neutral-600 leading-relaxed mb-5">
              We sent a verification link to <span className="font-medium text-neutral-900 break-all">{user.email}</span>. Click it to unlock your private billing workspace and saved invoice history.
            </p>
            {verificationNotice && (
              <p className="text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-lg p-3 mb-5">
                {verificationNotice}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={checkingVerify}
                onClick={() => void handleRefreshVerification()}
                className="accent-btn inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${checkingVerify ? 'animate-spin' : ''}`} />
                I&apos;ve verified my email
              </button>
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                className="min-h-[44px] px-4 py-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium text-neutral-700 cursor-pointer"
              >
                Resend email
              </button>
            </div>
          </div>
        </main>
        <footer className="py-4 text-center text-xs text-neutral-500">
          Powered by <span className="font-semibold text-neutral-700">Loadsy</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex bg-[#F7F8FA] text-neutral-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        companyName={company.companyName}
        logoDataUrl={company.logoDataUrl}
        invoiceCount={invoices.length}
        userDisplayName={user.displayName || 'Billing Account'}
        userEmail={user.email || ''}
        billing={billing}
        accentTheme={accentTheme}
        onChangeTheme={(t) => void handleChangeTheme(t)}
        onSignOut={() => void handleSignOut()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean single-row breadcrumb top bar (compact on mobile to respect 15% sticky cap) */}
        <header className="h-12 lg:h-14 pt-safe bg-white/95 backdrop-blur-md border-b border-neutral-200 px-3 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-20 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open account menu"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-lg text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="lg:hidden shrink-0">
              <BrandMark
                logoDataUrl={company.logoDataUrl}
                companyName={company.companyName}
                size="sm"
              />
            </div>

            <div className="flex items-center gap-2 text-[14px] lg:text-[13.5px] min-w-0 whitespace-nowrap">
              <span className="hidden lg:inline text-neutral-400">Freight Billing</span>
              <span className="hidden lg:inline text-neutral-300" aria-hidden="true">/</span>
              <span className="font-semibold text-neutral-900 truncate">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection === 'history' ? (
              <button
                type="button"
                onClick={() => setActiveSection('generate')}
                className="accent-btn inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Upload Rate Con</span>
                <span className="sm:hidden">New</span>
              </button>
            ) : activeSection !== 'billing' ? (
              <button
                type="button"
                onClick={() => setActiveSection('billing')}
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  billing?.planId === 'free'
                    ? 'accent-btn'
                    : 'border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-700'
                }`}
              >
                {billing?.isLifetime && <Crown className="w-3.5 h-3.5 text-amber-600" />}
                <span>
                  {billing?.isLifetime
                    ? 'Infinite'
                    : billing?.planId === 'free'
                      ? 'Upgrade'
                      : billing?.planName || 'Plans'}
                </span>
              </button>
            ) : null}
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-20 lg:pb-0">
          {activeSection === 'generate' && (
            <GenerateInvoiceView
              company={company}
              userId={user.uid}
              existingInvoices={invoices}
              brokerMemories={brokerMemories}
              accentTheme={accentTheme}
              billing={billing}
              onBillingUpdated={setBilling}
              onSaveInvoice={handleSaveInvoice}
              onGoToCompany={() => setActiveSection('company')}
              onGoToHistory={() => setActiveSection('history')}
              onGoToMerge={() => setActiveSection('merge')}
              onGoToBilling={() => setActiveSection('billing')}
            />
          )}

          {activeSection === 'history' && (
            <InvoiceHistoryView
              invoices={invoices}
              loading={loadingData}
              logoDataUrl={company.logoDataUrl}
              accentTheme={accentTheme}
              onDeleteInvoice={handleDeleteInvoice}
              onUpdateStatus={handleUpdateStatus}
              onGoToGenerate={() => setActiveSection('generate')}
            />
          )}

          {activeSection === 'merge' && (
            <MergeInvoicesView
              invoices={invoices}
              loading={loadingData}
              logoDataUrl={company.logoDataUrl}
              accentTheme={accentTheme}
              billing={billing}
              onGoToGenerate={() => setActiveSection('generate')}
              onGoToBilling={() => setActiveSection('billing')}
            />
          )}

          {activeSection === 'company' && (
            <CompanyInfoView
              company={company}
              brokerMemories={brokerMemories}
              billing={billing}
              onSave={handleSaveCompany}
              onDeleteBrokerMemory={handleDeleteBrokerMemory}
              onGoToBilling={() => setActiveSection('billing')}
            />
          )}

          {activeSection === 'billing' && (
            <PricingBillingView
              billing={billing}
              loading={loadingBilling}
              onBillingUpdated={setBilling}
              onRefreshBilling={refreshBilling}
            />
          )}
        </main>

        <footer className="hidden lg:block py-4 px-6 border-t border-neutral-200/70 text-center text-xs text-neutral-500">
          Powered by <span className="font-semibold text-neutral-700">Loadsy</span>
        </footer>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
