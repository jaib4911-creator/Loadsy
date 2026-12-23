import React from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

interface BrandMarkProps {
  logoDataUrl?: string;
  companyName?: string;
  size?: 'sm' | 'md';
}

export function BrandMark({ logoDataUrl, companyName, size = 'sm' }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [logoDataUrl]);

  const boxClass = size === 'md' ? 'w-10 h-10' : 'w-8 h-8';

  if (logoDataUrl && !imgFailed) {
    return (
      <div
        className={`${boxClass} rounded-lg border border-neutral-200 bg-white overflow-hidden flex items-center justify-center shrink-0`}
      >
        <img
          src={logoDataUrl}
          alt={companyName || 'Company logo'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  const iconClass = size === 'md' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div
      className={`${boxClass} rounded-lg bg-[var(--accent-primary)] text-white shadow-xs flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 28 28" className={iconClass} fill="none">
        <rect x="2.5" y="7" width="13.5" height="10" rx="2" fill="currentColor" />
        <path
          d="M5.5 10.75h6.5M5.5 13.5h4.25"
          stroke="var(--accent-primary)"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M17.25 10h3.6c.58 0 1.1.32 1.38.82l1.8 3.25c.14.26.22.55.22.85V17a1 1 0 0 1-1 1h-6v-8Z"
          fill="currentColor"
        />
        <path
          d="M18.9 11.6h1.85l1.15 2.1h-3v-2.1Z"
          fill="var(--accent-primary)"
        />
        <circle
          cx="7.25"
          cy="18.75"
          r="2.45"
          fill="currentColor"
          stroke="var(--accent-primary)"
          strokeWidth="1.25"
        />
        <circle
          cx="20.25"
          cy="18.75"
          r="2.45"
          fill="currentColor"
          stroke="var(--accent-primary)"
          strokeWidth="1.25"
        />
      </svg>
    </div>
  );
}

interface AuthGateProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  loading: boolean;
  error: string | null;
  onClearError: () => void;
  onOpenPromoAd?: () => void;
}

type AuthMode = 'signin' | 'signup' | 'reset';

const inputCls =
  'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 accent-border-focus';

export function AuthGate({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onResetPassword,
  loading,
  error,
  onClearError,
  onOpenPromoAd,
}: AuthGateProps) {
  const [mode, setMode] = React.useState<AuthMode>('signin');
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    setNotice(null);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setNotice(null);
    onClearError();

    const cleanEmail = email.replace(/\s+/g, '').trim();
    if (cleanEmail !== email) {
      setEmail(cleanEmail);
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      try {
        await onResetPassword(cleanEmail);
        setNotice('Password reset email sent. Check your inbox.');
      } catch {
        // Handled by parent error state
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup') {
      if (!name.trim()) {
        setLocalError('Please enter your name.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onEmailSignUp(name.trim(), cleanEmail, password);
    } else {
      await onEmailSignIn(cleanEmail, password);
    }
  };

  const displayError = localError || error;

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col">
      <header className="h-14 border-b border-neutral-200 bg-white px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark size="sm" />
          <span className="font-semibold text-[15px] text-neutral-900 tracking-tight whitespace-nowrap shrink-0">
            MapleFreight Invoice
          </span>
        </div>
        <span className="text-xs text-neutral-500 whitespace-nowrap shrink-0">
          Canadian Freight Billing
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[440px] bg-white border border-neutral-200 rounded-xl p-7 sm:p-9">
          <h1 className="text-2xl font-semibold text-neutral-900 tracking-tight mb-1.5">
            {mode === 'signup'
              ? 'Create your account'
              : mode === 'reset'
                ? 'Reset your password'
                : 'Sign in to your workspace'}
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed mb-6">
            {mode === 'signup'
              ? 'Register with your email to start generating Canadian freight invoices.'
              : mode === 'reset'
                ? 'Enter your account email and we will send a reset link.'
                : 'Access your saved invoices, company authorities, and packet merger.'}
          </p>

          {mode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-lg mb-5">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-white text-neutral-900 shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-neutral-900 shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Create account
              </button>
            </div>
          )}

          {displayError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          {notice && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
              <span>{notice}</span>
            </div>
          )}

          <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === 'signup' && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Full name</span>
                <input
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ravi Singh"
                  className={inputCls}
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-600">Email address</span>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value.replace(/\s+/g, ''))}
                placeholder="billing@yourcarrier.ca"
                className={inputCls}
              />
            </label>

            {mode !== 'reset' && (
              <label className="block space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-neutral-600">Password</span>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs accent-text hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter password'}
                  className={inputCls}
                />
              </label>
            )}

            {mode === 'signup' && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className={inputCls}
                />
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full accent-btn flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-60 mt-1"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'signup'
                ? 'Create account'
                : mode === 'reset'
                  ? 'Send reset link'
                  : 'Sign in with email'}
            </button>
          </form>

          {mode === 'reset' ? (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="w-full mt-4 text-xs font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer"
            >
              Back to sign in
            </button>
          ) : (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-neutral-400">
                <div className="h-px bg-neutral-200 flex-1" />
                <span>or</span>
                <div className="h-px bg-neutral-200 flex-1" />
              </div>

              <button
                type="button"
                onClick={() => void onGoogleSignIn()}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-4 py-2.5 text-sm font-medium text-neutral-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                Continue with Google
              </button>
            </>
          )}
        </div>
      </main>

      <footer className="py-4 px-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span>
          Powered by <span className="font-semibold text-neutral-700">Loadsy</span>
        </span>
        {onOpenPromoAd && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenPromoAd}
              className="font-medium accent-text hover:underline cursor-pointer whitespace-nowrap"
            >
              Watch Promo Video Ad
            </button>
          </>
        )}
      </footer>
    </div>
  );
}
