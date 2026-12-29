import React from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Loader2, ZoomIn, ZoomOut, RotateCcw, AlertCircle } from 'lucide-react';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  pdfBytes: Uint8Array;
  className?: string;
}

interface PageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}

function PdfPageCanvas({ pdfDoc, pageNumber, scale }: PageCanvasProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const outputViewport = page.getViewport({ scale: scale * dpr });

        canvas.width = Math.floor(outputViewport.width);
        canvas.height = Math.floor(outputViewport.height);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const task = page.render({
          canvasContext: ctx,
          viewport: outputViewport,
          canvas,
        });
        renderTask = task;
        return task.promise;
      })
      .then(() => {
        if (!cancelled) setRendered(true);
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          console.error(`Failed rendering PDF page ${pageNumber}:`, err);
        }
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore cancel error
        }
      }
    };
  }, [pdfDoc, pageNumber, scale]);

  return (
    <div className="relative bg-white shadow-md border border-neutral-200/80 rounded-sm overflow-hidden">
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/80 min-h-[320px]">
          <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
        </div>
      )}
      <canvas ref={canvasRef} className="block max-w-full h-auto" />
    </div>
  );
}

export function PdfCanvasViewer({ pdfBytes, className = '' }: PdfCanvasViewerProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = React.useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = React.useState(0);
  const [baseScale, setBaseScale] = React.useState(1.15);
  const [scale, setScale] = React.useState(1.15);
  const userZoomedRef = React.useRef(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateFitScale = (width: number) => {
      if (width <= 0) return;
      const horizontalPadding = width < 640 ? 24 : 56;
      const fit = Math.min(1.15, Math.max(0.45, (width - horizontalPadding) / 612));
      const roundedFit = Math.round(fit * 100) / 100;
      setBaseScale(roundedFit);
      if (!userZoomedRef.current) {
        setScale(roundedFit);
      }
    };

    updateFitScale(el.clientWidth);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateFitScale(entry.contentRect.width);
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, [loading, pdfDoc]);

  React.useEffect(() => {
    let active = true;
    let loadedDoc: PDFDocumentProxy | null = null;
    userZoomedRef.current = false;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);

    // Clone bytes so PDF.js worker transfer never detaches the caller's Uint8Array
    const loadingTask = getDocument({ data: pdfBytes.slice() });

    loadingTask.promise
      .then((doc) => {
        if (!active) {
          void doc.cleanup();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to render PDF document.');
        setLoading(false);
      });

    return () => {
      active = false;
      if (loadedDoc) {
        void loadedDoc.cleanup().catch(() => {});
      }
      void loadingTask.destroy().catch(() => {});
    };
  }, [pdfBytes]);

  const zoomOut = () => {
    userZoomedRef.current = true;
    setScale((s) => Math.max(0.45, Math.round((s - 0.15) * 100) / 100));
  };
  const zoomIn = () => {
    userZoomedRef.current = true;
    setScale((s) => Math.min(2.2, Math.round((s + 0.15) * 100) / 100));
  };
  const resetZoom = () => {
    userZoomedRef.current = false;
    setScale(baseScale);
  };

  if (loading) {
    return (
      <div className={`flex flex-col items-center justify-center gap-2.5 text-sm text-neutral-600 bg-neutral-100 ${className}`}>
        <Loader2 className="w-5 h-5 animate-spin accent-text" />
        <span>Rendering PDF pages...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`flex items-center justify-center p-6 bg-neutral-100 ${className}`}>
        <div className="max-w-sm bg-white border border-red-200 rounded-xl p-5 text-sm text-red-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium mb-1">Preview unavailable</p>
            <p className="text-red-700">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col bg-neutral-100 ${className}`}>
      <div className="px-3 sm:px-4 py-1.5 sm:py-2 bg-white/95 border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0 text-xs text-neutral-600">
        <span className="font-medium tabular-nums">
          {numPages} {numPages === 1 ? 'page' : 'pages'}
        </span>
        <div className="flex items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-md hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
          <span className="font-mono tabular-nums w-11 text-center text-[11px]">
            {Math.round((scale / baseScale) * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-md hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            aria-label="Reset zoom"
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-md hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-auto p-3 sm:p-7">
        <div className="flex flex-col items-center gap-4 sm:gap-5">
          {pdfDoc &&
            Array.from({ length: numPages }, (_, idx) => (
              <div key={idx + 1} className="flex flex-col items-center gap-1.5 max-w-full">
                <PdfPageCanvas pdfDoc={pdfDoc} pageNumber={idx + 1} scale={scale} />
                {numPages > 1 && (
                  <span className="text-[11px] font-mono text-neutral-400 tabular-nums">
                    Page {idx + 1} of {numPages}
                  </span>
                )}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
