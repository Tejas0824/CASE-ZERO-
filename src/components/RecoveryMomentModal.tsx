import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Award, X, ShieldCheck } from 'lucide-react';
import type { RecoveryRecordDTO } from '../types/caseZero.ts';

interface RecoveryMomentModalProps {
  recovery: RecoveryRecordDTO;
  onClose: () => void;
}

export function RecoveryMomentModal({ recovery, onClose }: RecoveryMomentModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#090B12]/90 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-moment-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="w-full max-w-2xl bg-[#0E1422] border border-emerald-400/40 rounded-lg overflow-hidden shadow-2xl"
      >
        <div className="p-6 sm:p-8 border-b border-white/10 relative">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close recovery celebration"
            className="absolute top-5 right-5 p-2 text-slate-400 hover:text-[#F4F5F7] border border-white/10 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-3 font-mono text-xs text-emerald-400 mb-3">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            <span>STATUS TRANSITION: ACTIVE → RESOLVED</span>
          </div>

          <h2
            id="recovery-moment-title"
            className="font-display text-3xl sm:text-4xl font-bold text-[#F4F5F7] leading-tight"
          >
            CASE SOLVED.
            <br />
            RECOVERY CONFIRMED.
          </h2>

          <p className="text-sm text-slate-300 mt-3">
            <strong className="text-[#F4F5F7]">{recovery.itemName}</strong> ({recovery.lostCaseCode} ↔{' '}
            {recovery.foundCaseCode}) has been verified and returned via{' '}
            <span className="text-[#35D6F2]">{recovery.handoverMethod}</span>.
          </p>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Recovery Timeline */}
          <div>
            <p className="font-mono text-xs text-slate-400 mb-3">INVESTIGATION RECOVERY TIMELINE</p>
            <ol className="space-y-3 border-l border-white/15 pl-4">
              {recovery.timeline.map((step, i) => (
                <li key={i} className="relative">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F4F5F7]">{step.label}</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {step.division} · {step.timestamp}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Anonymous Thank You Note */}
          {recovery.thankYouMessage && (
            <div className="p-4 rounded-md bg-[#111827] border border-white/10">
              <p className="font-mono text-[11px] text-[#FFB547] mb-1">
                ANONYMIZED OWNER NOTE (PRIVACY PROTECTED)
              </p>
              <p className="text-sm text-slate-200 italic">&ldquo;{recovery.thankYouMessage}&rdquo;</p>
            </div>
          )}

          {/* XP & Privacy Footer */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10">
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-[#FFB547] font-mono">
                <Award className="w-4 h-4" />
                +150–250 XP Awarded
              </span>
              <span className="flex items-center gap-1.5 text-slate-400">
                <ShieldCheck className="w-4 h-4 text-[#35D6F2]" />
                Personal identities kept private
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-emerald-400 text-[#090B12] text-xs font-semibold rounded-md hover:bg-emerald-300 transition-colors cursor-pointer"
            >
              Return to Command Deck
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
