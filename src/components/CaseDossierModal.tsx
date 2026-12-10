import { useEffect, useRef, useState } from 'react';
import { X, Shield, Eye, Network, MessageSquarePlus, CheckCircle2, MapPin, Calendar, Mail } from 'lucide-react';
import { EvidenceImage } from './EvidenceImage.tsx';
import { postCaseNote } from '../lib/api.ts';
import type { CaseRecordDTO, MatchRecordDTO, RecoveryRecordDTO } from '../types/caseZero.ts';

interface CaseDossierModalProps {
  dossier: CaseRecordDTO;
  matches: MatchRecordDTO[];
  recovery: RecoveryRecordDTO | null;
  isAuthenticated: boolean;
  onClose: () => void;
  onOpenVerification: (match: MatchRecordDTO) => void;
  onShowRecoveryMoment: (recovery: RecoveryRecordDTO) => void;
  onDraftCaseEmail?: (dossier: CaseRecordDTO) => void;
  onSignIn: () => void;
  onRefreshData: () => void;
}

export function CaseDossierModal({
  dossier,
  matches,
  recovery,
  isAuthenticated,
  onClose,
  onOpenVerification,
  onShowRecoveryMoment,
  onDraftCaseEmail,
  onSignIn,
  onRefreshData,
}: CaseDossierModalProps) {
  const [noteInput, setNoteInput] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (
        previouslyFocused &&
        previouslyFocused !== document.body &&
        document.contains(previouslyFocused)
      ) {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  const relatedMatches = matches.filter(
    (m) => m.lostCaseCode === dossier.caseCode || m.foundCaseCode === dossier.caseCode,
  );

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    setNoteError(null);
    setSavingNote(true);
    try {
      await postCaseNote(dossier.caseCode, noteInput.trim());
      setNoteInput('');
      onRefreshData();
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-dossier-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-2xl h-full bg-[#0C101B] border-l border-white/12 overflow-y-auto p-6 space-y-6"
      >
        {/* Top Bar */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
              <span className="text-[#35D6F2] font-semibold">{dossier.caseCode}</span>
              <span aria-hidden="true">·</span>
              <span>{dossier.reportType === 'lost' ? 'LOST REPORT' : 'FOUND EVIDENCE'}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  dossier.status === 'RESOLVED'
                    ? 'text-emerald-400'
                    : dossier.status === 'MATCH_FOUND' || dossier.status === 'VERIFICATION'
                      ? 'text-[#FFB547]'
                      : 'text-slate-300'
                }
              >
                {dossier.status.replace('_', ' ')}
              </span>
              {dossier.isDemo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#8B6CFF]">DEMO SEED</span>
                </>
              )}
            </div>
            <h2 id="case-dossier-title" className="font-display text-2xl font-bold text-[#F4F5F7] mt-1.5">
              {dossier.itemName}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Classification: {dossier.category} · Filed by {dossier.reporterName}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onDraftCaseEmail && (
              <button
                type="button"
                onClick={() => onDraftCaseEmail(dossier)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#35D6F2]/35 bg-[#35D6F2]/10 text-[#35D6F2] hover:bg-[#35D6F2]/20 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Draft Gmail</span>
              </button>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close case dossier"
              className="p-2 text-slate-400 hover:text-[#F4F5F7] border border-white/10 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Evidence Photograph + Core Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
          <div className="sm:col-span-5">
            <EvidenceImage
              src={dossier.photoUrl}
              alt={dossier.itemName}
              label={dossier.caseCode}
              className="w-full aspect-[4/3] rounded-md border border-white/10"
            />
          </div>
          <div className="sm:col-span-7 space-y-3 text-sm">
            <p className="text-slate-200 leading-relaxed">{dossier.description}</p>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/8 text-xs">
              <div>
                <p className="text-slate-400">Primary Color</p>
                <p className="text-[#F4F5F7] font-medium mt-0.5">{dossier.color}</p>
              </div>
              <div>
                <p className="text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Date
                </p>
                <p className="text-[#F4F5F7] font-mono mt-0.5">
                  {dossier.eventDate}
                  {dossier.approximateTime ? ` · ${dossier.approximateTime}` : ''}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-400 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> General Location (Privacy Protected)
                </p>
                <p className="text-[#F4F5F7] font-medium mt-0.5">{dossier.generalLocation}</p>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Approx. Grid: {dossier.publicLat.toFixed(4)}, {dossier.publicLng.toFixed(4)}
                </p>
              </div>
              {dossier.custodySummary && (
                <div className="col-span-2">
                  <p className="text-slate-400">Custody Status</p>
                  <p className="text-[#F4F5F7] mt-0.5">{dossier.custodySummary}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sealed Ownership Privacy Notice */}
        <div className="flex items-start gap-3 p-3.5 rounded-md bg-[#111827] border border-white/8 text-xs text-slate-300">
          <Shield className="w-4 h-4 text-[#8B6CFF] shrink-0 mt-0.5" />
          <p>
            Private identifying traits and exact verification answers are sealed inside SENTINEL and
            are never exposed in public case dossiers.
          </p>
        </div>

        {/* Recovery Moment Trigger if Resolved */}
        {recovery && (
          <div className="p-4 rounded-md bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[#F4F5F7]">Case Solved · Recovery Confirmed</p>
                <p className="text-xs text-slate-300">
                  Handover via {recovery.handoverMethod}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onShowRecoveryMoment(recovery)}
              className="px-3.5 py-2 bg-emerald-400 text-[#090B12] text-xs font-semibold rounded-md hover:bg-emerald-300 transition-colors whitespace-nowrap cursor-pointer"
            >
              View Recovery Moment
            </button>
          </div>
        )}

        {/* SPECTRA Visual Intelligence Analysis */}
        <section className="space-y-2.5 pt-2 border-t border-white/8">
          <h3 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <Eye className="w-4 h-4 text-[#35D6F2]" />
            SPECTRA Visual Intelligence
          </h3>
          {dossier.analysis ? (
            <div className="p-4 rounded-md bg-[#111827] border border-white/8 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sm text-[#F4F5F7]">
                  {dossier.analysis.detectedObject}
                </span>
                <span className="font-mono text-[#35D6F2]">
                  Photo Quality: {dossier.analysis.qualityAssessment}
                </span>
              </div>
              <p className="text-slate-300 leading-relaxed">{dossier.analysis.summary}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8">
                <div>
                  <p className="text-slate-400">Dominant Colors</p>
                  <p className="text-slate-200 mt-0.5">
                    {dossier.analysis.dominantColors.join(' · ') || dossier.color}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Geometry &amp; Form</p>
                  <p className="text-slate-200 mt-0.5">{dossier.analysis.shape}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-400">Visible Characteristics</p>
                  <p className="text-slate-200 mt-0.5">
                    {dossier.analysis.distinguishingMarks.join(' · ') || 'None noted'}
                  </p>
                </div>
                <div className="sm:col-span-2 font-mono text-[11px] text-slate-400">
                  Method: {dossier.analysis.embeddingMethod}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              SPECTRA visual extraction has not yet completed for this dossier.
            </p>
          )}
        </section>

        {/* NEXUS Cross-Case Matches */}
        <section className="space-y-2.5 pt-2 border-t border-white/8">
          <h3 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <Network className="w-4 h-4 text-[#FFB547]" />
            NEXUS Potential Connections ({relatedMatches.length})
          </h3>
          {relatedMatches.length === 0 ? (
            <p className="text-xs text-slate-400">
              No counterpart matches recorded yet. NEXUS automatically sweeps whenever new evidence arrives.
            </p>
          ) : (
            <div className="space-y-3">
              {relatedMatches.map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-md bg-[#111827] border border-white/10 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs font-mono text-[#FFB547]">
                      {m.lostCaseCode} ↔ {m.foundCaseCode}
                    </div>
                    <span className="font-mono text-sm font-semibold text-[#35D6F2] tabular-nums">
                      {Math.round(m.overallScore)}% Confidence
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{m.explanation}</p>
                  <div className="grid grid-cols-4 gap-2 text-[11px] font-mono text-slate-400 pt-2 border-t border-white/8">
                    <div>Visual: {Math.round(m.visualScore)}%</div>
                    <div>Text: {Math.round(m.textScore)}%</div>
                    <div>Zone: {Math.round(m.locationScore)}%</div>
                    <div>Time: {Math.round(m.timeScore)}%</div>
                  </div>
                  {m.status !== 'CONFIRMED' && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => onOpenVerification(m)}
                        className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] transition-colors cursor-pointer"
                      >
                        Open Ownership Verification Chamber
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Investigation Notes */}
        <section className="space-y-3 pt-2 border-t border-white/8">
          <h3 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-[#8B6CFF]" />
            Investigation Notes ({dossier.notes.length})
          </h3>

          {dossier.notes.length > 0 && (
            <div className="space-y-2">
              {dossier.notes.map((n) => (
                <div key={n.id} className="p-3 rounded bg-[#111827] border border-white/8 text-xs">
                  <div className="flex items-center justify-between text-slate-400 mb-1">
                    <span className="font-medium text-slate-200">{n.authorName}</span>
                    <span className="font-mono text-[11px]">
                      {n.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{n.noteText}</p>
                </div>
              ))}
            </div>
          )}

          {isAuthenticated ? (
            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                rows={2}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Add a factual clue, sighting, or follow-up note (+35 XP)..."
                aria-label="Add investigation note"
                className="w-full bg-[#111827] border border-white/10 rounded-md px-3 py-2 text-sm text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
              />
              {noteError && <p className="text-xs text-[#FF5263]">{noteError}</p>}
              <button
                type="submit"
                disabled={savingNote || noteInput.trim().length < 3}
                className="px-4 py-2 bg-white/10 hover:bg-white/15 text-[#F4F5F7] text-xs font-medium rounded-md disabled:opacity-40 transition-colors cursor-pointer"
              >
                {savingNote ? 'Saving Note...' : 'Append Investigation Note'}
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3 p-3 rounded bg-[#111827] border border-white/8 text-xs text-slate-300">
              <span>Sign in with Google to append verified notes to this case file.</span>
              <button
                type="button"
                onClick={onSignIn}
                className="px-3 py-1.5 bg-[#35D6F2] text-[#090B12] font-semibold rounded whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
