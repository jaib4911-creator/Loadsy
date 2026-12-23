import React from 'react';
import { Check } from 'lucide-react';
import { formatFileSize } from '../lib/fileUtils';

interface ExtractionScannerProps {
  fileName?: string;
  fileSize?: number;
}

const EXTRACTION_STEPS = [
  'Scanning document layout & text',
  'Separating broker & carrier details',
  'Mapping pickup, delivery & load info',
  'Verifying linehaul, fuel & total rates',
];

export function ExtractionScanner({ fileName, fileSize }: ExtractionScannerProps) {
  const [activeStep, setActiveStep] = React.useState(0);

  React.useEffect(() => {
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev < EXTRACTION_STEPS.length - 1 ? prev + 1 : prev));
    }, 950);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-[#090D16] text-white px-6 py-12 sm:py-14 border border-slate-800/90 shadow-lg"
      role="status"
      aria-live="polite"
    >
      {/* Subtle sci-fi coordinate grid & optical ambient glow */}
      <div className="pointer-events-none absolute inset-0 ai-scanner-grid opacity-80" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 ai-scanner-aura" aria-hidden="true" />

      <div className="relative z-10 flex flex-col items-center text-center">
        {/* Holographic Document Scanner Core */}
        <div className="relative w-44 h-44 flex items-center justify-center mb-6" aria-hidden="true">
          {/* Outer rotating orbital ring */}
          <svg
            viewBox="0 0 180 180"
            className="absolute inset-0 w-full h-full ai-orbit-slow"
            fill="none"
          >
            <circle
              cx="90"
              cy="90"
              r="82"
              stroke="rgba(56, 189, 248, 0.22)"
              strokeWidth="1"
              strokeDasharray="6 6"
            />
            <path
              d="M90 8 A82 82 0 0 1 148 32"
              stroke="rgba(56, 189, 248, 0.85)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M90 172 A82 82 0 0 1 32 148"
              stroke="var(--accent-primary)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="148" cy="32" r="2.6" fill="#38BDF8" />
            <circle cx="32" cy="148" r="2.6" fill="var(--accent-primary)" />
          </svg>

          {/* Inner counter-rotating precision reticle */}
          <svg
            viewBox="0 0 180 180"
            className="absolute inset-0 w-full h-full ai-orbit-reverse"
            fill="none"
          >
            <circle
              cx="90"
              cy="90"
              r="68"
              stroke="rgba(148, 163, 184, 0.16)"
              strokeWidth="1"
              strokeDasharray="2 8"
            />
            <path
              d="M158 90 A68 68 0 0 1 138 138"
              stroke="rgba(125, 211, 252, 0.55)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>

          {/* Optical targeting corner brackets */}
          <div className="relative w-24 h-30 flex items-center justify-center">
            <span className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 border-t-2 border-l-2 border-sky-400 rounded-tl-xs" />
            <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 border-t-2 border-r-2 border-sky-400 rounded-tr-xs" />
            <span className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 border-b-2 border-l-2 border-sky-400 rounded-bl-xs" />
            <span className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 border-b-2 border-r-2 border-sky-400 rounded-br-xs" />

            {/* Wireframe Rate Confirmation sheet */}
            <div className="relative w-22 h-28 rounded-lg border border-sky-400/35 bg-slate-900/85 overflow-hidden px-2.5 py-2.5 flex flex-col justify-between shadow-[0_0_24px_rgba(56,189,248,0.18)]">
              {/* Header row */}
              <div className="flex items-center justify-between gap-1.5 ai-field-pulse-1">
                <div className="h-2 w-9 rounded-xs bg-sky-300/80" />
                <div className="h-2 w-4 rounded-xs bg-white/40" />
              </div>

              {/* Broker / Carrier block */}
              <div className="space-y-1 ai-field-pulse-2">
                <div className="h-1.5 w-full rounded-xs bg-slate-400/45" />
                <div className="h-1.5 w-4/5 rounded-xs bg-slate-500/40" />
              </div>

              {/* Route vector box */}
              <div className="rounded-xs border border-sky-400/30 bg-sky-400/10 px-1.5 py-1.5 space-y-1 ai-field-pulse-3">
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-300" />
                  <div className="h-1.5 flex-1 rounded-xs bg-sky-200/70" />
                </div>
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
                  <div className="h-1.5 w-3/4 rounded-xs bg-emerald-200/65" />
                </div>
              </div>

              {/* Rate total row */}
              <div className="flex items-center justify-between pt-1 border-t border-slate-700/70 ai-field-pulse-4">
                <div className="h-1.5 w-6 rounded-xs bg-slate-400/50" />
                <div className="h-2 w-8 rounded-xs bg-emerald-300/85" />
              </div>

              {/* Luminous sweeping laser scanline */}
              <div className="pointer-events-none absolute inset-x-0 top-0 bottom-3">
                <div className="ai-scan-beam-track h-full">
                  <div className="relative w-full">
                    <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-sky-300 to-transparent shadow-[0_0_12px_2px_rgba(56,189,248,0.95)]" />
                    <div className="h-5 w-full bg-gradient-to-b from-sky-400/25 to-transparent" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Heading & uploaded file metadata */}
        <h2 className="text-[19px] font-semibold tracking-tight text-white mb-1.5">
          Analyzing Rate Confirmation
        </h2>
        <p className="text-xs font-mono text-slate-300/90 max-w-md truncate">
          {fileName || 'Document'}
          {typeof fileSize === 'number' ? ` · ${formatFileSize(fileSize)}` : ''}
        </p>

        {/* Sleek optical progress beam */}
        <div className="w-full max-w-xs h-1 rounded-full bg-slate-800 overflow-hidden mt-5 mb-5">
          <div className="ai-bar-sweep h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-sky-400 to-emerald-300" />
        </div>

        {/* Clean live step sequence */}
        <ol className="w-full max-w-xs space-y-2 text-left">
          {EXTRACTION_STEPS.map((label, idx) => {
            const done = idx < activeStep;
            const current = idx === activeStep;
            return (
              <li
                key={label}
                className={`flex items-center gap-2.5 text-xs transition-opacity duration-300 ${
                  done
                    ? 'text-emerald-300/90'
                    : current
                      ? 'text-white font-medium'
                      : 'text-slate-500'
                }`}
              >
                <span className="w-4 h-4 flex items-center justify-center shrink-0">
                  {done ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : current ? (
                    <span className="w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)] animate-pulse" />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-700" />
                  )}
                </span>
                <span>{label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
