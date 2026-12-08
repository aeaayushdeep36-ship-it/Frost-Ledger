import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export interface MaskedPreloaderProps {
  ready: boolean;
  error: string | null;
  onRetry?: () => void;
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Calm Pacific Northwest canopy mist-parting preloader:
 * Deep forest canopy surface with a whisper-thin sunlit moss progress filament
 * that dissolves seamlessly into the sunlit rainforest clearing.
 */
export function MaskedPreloader({ ready, error, onRetry }: MaskedPreloaderProps) {
  const [reducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [progress, setProgress] = useState<number>(() => (detectReducedMotion() ? 100 : 18));
  const [done, setDone] = useState<boolean>(() => detectReducedMotion());

  useEffect(() => {
    if (reducedMotion) {
      setProgress(100);
      setDone(true);
      return;
    }

    const t1 = window.setTimeout(() => setProgress(54), 160);
    const t2 = window.setTimeout(() => setProgress(86), 360);
    const t3 = window.setTimeout(() => setProgress(100), 580);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion || error) return;
    if (ready && progress >= 100) {
      const hold = window.setTimeout(() => setDone(true), 200);
      return () => window.clearTimeout(hold);
    }
  }, [ready, progress, reducedMotion, error]);

  const isVisible = Boolean(error) || !done;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="frostledger-canopy-preloader"
          role={error ? 'alert' : 'status'}
          aria-live={error ? 'assertive' : 'polite'}
          aria-busy={!error}
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
          }
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-canopy px-6 text-ivory select-none"
        >
          {error ? (
            <div className="max-w-md border-l-2 border-rust pl-5 py-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-rust">
                Local Database Hydration Fault
              </p>
              <p className="mt-2 text-sm text-ivory">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-4 rounded-sm bg-moss px-4 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-moss/85"
                >
                  Retry Hydration
                </button>
              )}
            </div>
          ) : (
            <div className="flex w-full max-w-xs flex-col items-center text-center">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/brand/frostledger-logo.png"
                  alt=""
                  aria-hidden="true"
                  className="h-10 w-auto shrink-0"
                />
                <img
                  src="/assets/brand/frostledger-wordmark.png"
                  alt="FrostLedger"
                  className="h-9 w-auto object-contain"
                />
              </div>
              <span className="mt-2.5 font-mono text-[10px] uppercase tracking-[0.22em] text-sage">
                40 CFR 84.106 · Entering Canopy
              </span>
              <div className="mt-6 h-[1.5px] w-full overflow-hidden rounded-full bg-ivory/15">
                <div
                  className="h-full bg-gradient-to-r from-moss via-stream to-sunlight transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="tabular-num mt-2.5 text-[10px] text-sage/80">{progress}%</span>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
