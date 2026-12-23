import React from 'react';
import { X, Download, Copy, Check, Monitor, Smartphone } from 'lucide-react';
import highwayPoster from '../assets/images/loadsy_canada_bright_wide_1798060598844.jpg';
import verticalPoster from '../assets/images/loadsy_canada_bright_vertical_1798060600157.jpg';

interface PromoVideoModalProps {
  open: boolean;
  onClose: () => void;
}

type VideoFormat = '16x9' | '9x16';

const FORMATS: Record<
  VideoFormat,
  {
    label: string;
    src: string;
    downloadName: string;
    poster: string;
    specs: string;
    channels: string;
  }
> = {
  '16x9': {
    label: 'Widescreen 16:9',
    src: '/assets/loadsy-canada-ad-16x9.mp4',
    downloadName: 'Loadsy-AI-Canada-Carrier-Ad-16x9.mp4',
    poster: highwayPoster,
    specs: '12s · 1920×1080 Full HD MP4 · Audio included',
    channels: 'LinkedIn, YouTube, Facebook, and carrier websites',
  },
  '9x16': {
    label: 'Vertical 9:16',
    src: '/assets/loadsy-canada-ad-9x16.mp4',
    downloadName: 'Loadsy-AI-Canada-Carrier-Ad-9x16.mp4',
    poster: verticalPoster,
    specs: '12s · 1080×1920 Full HD Vertical MP4 · Audio included',
    channels: 'Instagram Reels, TikTok, YouTube Shorts, and WhatsApp Status',
  },
};

const AD_CAPTION =
  `AI-enabled freight invoicing built for Canadian trucking carriers.\n\n` +
  `Drop any broker Rate Confirmation PDF into Loadsy and let AI build your branded invoice in 5 seconds:\n` +
  `- Instant AI scan extracts broker, route, load #, linehaul & fuel automatically\n` +
  `- Self-learning AI remembers every broker's email, terms & tax preferences\n` +
  `- CAD & USD billing with Canadian GST/HST presets & MC/DOT/NSC fields\n` +
  `- 1-click Merge for Invoice + Rate Con + POD in one PDF\n` +
  `- Free unlimited invoices for Canadian fleets & owner-operators\n\n` +
  `Try Loadsy AI free today.\n` +
  `#Loadsy #CanadianTrucking #TruckingCanada #OwnerOperatorCanada #AIFreight #FreightDispatch`;

export function PromoVideoModal({ open, onClose }: PromoVideoModalProps) {
  const [format, setFormat] = React.useState<VideoFormat>('16x9');
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const active = FORMATS[format];

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(AD_CAPTION);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-neutral-950/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="promo-ad-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-white border border-neutral-200 rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="promo-ad-title" className="text-base font-semibold text-neutral-900 truncate">
              Loadsy AI — Canadian Carrier Video Ad
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5 truncate">
              {active.specs}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video preview"
            className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
              <button
                type="button"
                onClick={() => setFormat('16x9')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  format === '16x9'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Monitor className="w-3.5 h-3.5 shrink-0" />
                Widescreen 16:9
              </button>
              <button
                type="button"
                onClick={() => setFormat('9x16')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  format === '9x16'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                Vertical 9:16
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyCaption()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Caption copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    Copy Ad Caption
                  </>
                )}
              </button>
              <a
                href={active.src}
                download={active.downloadName}
                className="accent-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Download MP4
              </a>
            </div>
          </div>

          <div className="rounded-xl bg-neutral-100 overflow-hidden flex items-center justify-center border border-neutral-200">
            <video
              key={active.src}
              src={active.src}
              poster={active.poster}
              controls
              playsInline
              autoPlay
              loop
              className={
                format === '16x9'
                  ? 'w-full aspect-video max-h-[54vh] object-contain'
                  : 'h-[54vh] max-h-[560px] aspect-[9/16] object-contain'
              }
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-neutral-500">
            <span>Best for: {active.channels}</span>
            <span>Ready to upload · 1080p H.264 MP4 + AAC audio</span>
          </div>
        </div>
      </div>
    </div>
  );
}
