import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, AlertTriangle, CheckCircle2, FileKey } from 'lucide-react';
import { fetchClaims, initiateClaim, submitClaimAnswers } from '../lib/api.ts';
import type { ClaimRecordDTO, MatchRecordDTO } from '../types/caseZero.ts';

interface VerificationChamberViewProps {
  matches: MatchRecordDTO[];
  focusedMatch: MatchRecordDTO | null;
  isAuthenticated: boolean;
  onSignIn: () => void;
  onRefreshGlobal: () => void;
}

export function VerificationChamberView({
  matches,
  focusedMatch,
  isAuthenticated,
  onSignIn,
  onRefreshGlobal,
}: VerificationChamberViewProps) {
  const [claims, setClaims] = useState<ClaimRecordDTO[]>([]);
  const [activeClaimId, setActiveClaimId] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadClaims = async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchClaims();
      setClaims(res.claims);
      if (res.claims.length > 0 && !activeClaimId) {
        setActiveClaimId(res.claims[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification claims.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClaims();
  }, [isAuthenticated]);

  const handleOpenClaim = async (matchId: number) => {
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await initiateClaim(matchId);
      await loadClaims();
      setActiveClaimId(res.claim.id);
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SENTINEL could not open private claim.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAnswers = async (claim: ClaimRecordDTO) => {
    const payload = claim.questions.map((q) => ({
      questionId: q.id,
      answer: (answers[q.id] ?? '').trim(),
    }));
    if (payload.some((p) => p.answer.length < 2)) {
      setError('Please answer every SENTINEL ownership verification question thoroughly.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitClaimAnswers(claim.id, payload);
      setClaims((prev) => prev.map((c) => (c.id === res.claim.id ? res.claim : c)));
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SENTINEL evaluation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeClaim = claims.find((c) => c.id === activeClaimId) ?? null;
  const openMatches = matches.filter((m) => m.status !== 'CONFIRMED' && m.status !== 'DISMISSED');

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-white/8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#8B6CFF] tracking-wider">
            DIVISION 03 · SENTINEL SECURITY PROTOCOL
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Ownership Verification Chamber
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Private ownership challenges are evaluated confidentially. Finders never see owner answers, and valuable items require administrator sign-off before release.
          </p>
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="cz-surface p-8 rounded-md max-w-2xl space-y-4">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-[#8B6CFF]" />
            <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
              Authenticate to Enter the Private Verification Chamber
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            SENTINEL binds every ownership claim to a verified Google account so private verification responses stay strictly isolated between you and authorized campus administrators.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Eligible Matches & Active Claims */}
          <div className="lg:col-span-5 space-y-5">
            {focusedMatch && (
              <div className="cz-surface p-4 rounded-md border border-[#35D6F2]/40 space-y-2.5">
                <p className="font-mono text-[11px] text-[#35D6F2]">SELECTED MATCH</p>
                <p className="text-sm font-semibold text-[#F4F5F7]">{focusedMatch.lostItemName}</p>
                <p className="text-xs text-slate-400 font-mono">
                  {focusedMatch.lostCaseCode} ↔ {focusedMatch.foundCaseCode} ·{' '}
                  {Math.round(focusedMatch.overallScore)}%
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOpenClaim(focusedMatch.id)}
                  className="w-full py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] disabled:opacity-45 cursor-pointer"
                >
                  {submitting ? 'Generating SENTINEL Challenge...' : 'Initiate Private Ownership Claim'}
                </button>
              </div>
            )}

            <div className="cz-surface p-4 rounded-md space-y-3">
              <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
                Your Verification Claims ({claims.length})
              </h2>
              {loading ? (
                <p className="text-xs text-slate-400">Loading private claims...</p>
              ) : claims.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No private claims opened yet. Select a potential NEXUS match below to begin.
                </p>
              ) : (
                <div className="space-y-2">
                  {claims.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setActiveClaimId(c.id)}
                      className={`w-full text-left p-3 rounded border transition-colors cursor-pointer ${
                        activeClaimId === c.id
                          ? 'bg-[#172135] border-[#8B6CFF]/60'
                          : 'bg-[#0C101B] border-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-[#35D6F2]">
                          Claim #{c.id} · {c.lostCaseCode}
                        </span>
                        <span
                          className={
                            c.status === 'RECOVERED' || c.status === 'APPROVED'
                              ? 'text-emerald-400'
                              : c.isSuspicious
                                ? 'text-[#FF5263]'
                                : 'text-[#FFB547]'
                          }
                        >
                          {c.status}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#F4F5F7] mt-1">{c.itemName}</p>
                      {c.sentinelConfidence !== null && (
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                          SENTINEL Confidence: {Math.round(c.sentinelConfidence)}%
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="cz-surface p-4 rounded-md space-y-3">
              <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
                Potential Matches Ready to Claim ({openMatches.length})
              </h2>
              <div className="space-y-2">
                {openMatches.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded bg-[#0C101B] border border-white/8 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F4F5F7] truncate">
                        {m.lostItemName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400">
                        {m.lostCaseCode} ↔ {m.foundCaseCode} · {Math.round(m.overallScore)}%
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleOpenClaim(m.id)}
                      className="px-3 py-1.5 text-xs font-medium border border-[#8B6CFF]/50 text-[#8B6CFF] hover:bg-[#8B6CFF]/10 rounded whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Claim
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Active Claim Challenge Room */}
          <div className="lg:col-span-7">
            {error && (
              <div className="mb-4 p-3.5 rounded-md bg-[#FF5263]/10 border border-[#FF5263]/35 text-xs text-[#FF8C97] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF5263]" />
                <span>{error}</span>
              </div>
            )}

            {!activeClaim ? (
              <div className="cz-surface p-10 rounded-md text-center space-y-3">
                <FileKey className="w-8 h-8 text-[#8B6CFF] mx-auto" />
                <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                  Select or Open a Private Claim
                </h2>
                <p className="text-sm text-slate-400 max-w-md mx-auto">
                  When you initiate a claim, SENTINEL creates tailored private ownership questions from the sealed dossier without disclosing confidential traits.
                </p>
              </div>
            ) : (
              <div className="cz-surface p-6 rounded-md space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/8">
                  <div>
                    <p className="font-mono text-xs text-[#8B6CFF]">
                      PRIVATE CLAIM #{activeClaim.id} · {activeClaim.lostCaseCode} ↔{' '}
                      {activeClaim.foundCaseCode}
                    </p>
                    <h2 className="font-display text-xl font-bold text-[#F4F5F7] mt-1">
                      {activeClaim.itemName}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Classification: {activeClaim.category} · Value Tier:{' '}
                      {activeClaim.estimatedValue === 'HIGH_VALUE' ? 'High-Value (Strict Admin Release)' : 'Standard'}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#FFB547] font-semibold">
                    {activeClaim.status}
                  </span>
                </div>

                {/* SENTINEL Evaluation Banner if already evaluated */}
                {activeClaim.sentinelSummary && (
                  <div
                    className={`p-4 rounded-md border space-y-2 text-xs ${
                      activeClaim.isSuspicious
                        ? 'bg-[#FF5263]/10 border-[#FF5263]/40'
                        : 'bg-[#111827] border-[#8B6CFF]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-[#8B6CFF] font-semibold flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" />
                        SENTINEL EVALUATION
                      </span>
                      <span className="text-[#F4F5F7] tabular-nums">
                        {Math.round(activeClaim.sentinelConfidence ?? 0)}% Confidence
                      </span>
                    </div>
                    <p className="text-slate-200 leading-relaxed">{activeClaim.sentinelSummary}</p>
                    {activeClaim.requiresAdminApproval && activeClaim.status !== 'RECOVERED' && (
                      <p className="text-[#FFB547]">
                        Safeguard active: Final handover requires approval from the Administrator Intelligence Centre.
                      </p>
                    )}
                  </div>
                )}

                {/* Verification Questions */}
                <div className="space-y-4">
                  {activeClaim.questions.map((q, index) => {
                    const alreadyAnswered = Boolean(q.claimantAnswer);
                    return (
                      <div key={q.id} className="space-y-1.5">
                        <label
                          htmlFor={`sentinel-q-${q.id}`}
                          className="block text-sm font-medium text-[#F4F5F7]"
                        >
                          {index + 1}. {q.questionText}
                        </label>
                        {alreadyAnswered ? (
                          <div className="p-3 rounded bg-[#0C101B] border border-white/10 text-xs text-slate-300">
                            <p className="font-mono text-[10px] text-slate-400 mb-1">
                              YOUR SEALED RESPONSE
                            </p>
                            <p>{q.claimantAnswer}</p>
                          </div>
                        ) : (
                          <textarea
                            id={`sentinel-q-${q.id}`}
                            rows={2}
                            value={answers[q.id] ?? ''}
                            onChange={(e) =>
                              setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder="Provide specific details only the rightful owner would know..."
                            className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#8B6CFF]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {activeClaim.status === 'OPEN' && (
                  <div className="pt-2 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitAnswers(activeClaim)}
                      className="px-5 py-2.5 bg-[#8B6CFF] text-white text-xs font-semibold rounded-md hover:bg-[#9c82ff] disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      {submitting ? 'SENTINEL Evaluating...' : 'Submit Sealed Verification Answers'}
                    </button>
                  </div>
                )}

                {activeClaim.status === 'RECOVERED' && (
                  <div className="p-4 rounded bg-emerald-500/10 border border-emerald-400/30 flex items-center gap-3 text-xs text-emerald-300">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>
                      Recovery confirmed and sealed by PULSE. This case has moved to RESOLVED status.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
