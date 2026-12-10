import { useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2, XCircle, AlertTriangle, Users, Activity } from 'lucide-react';
import {
  fetchAdminOverview,
  submitAdminDecision,
  updateUserRole,
  type AdminOverviewDTO,
} from '../lib/api.ts';
import type { ProfileDTO, RecoveryRecordDTO } from '../types/caseZero.ts';

interface AdminCentreViewProps {
  profile: ProfileDTO | null;
  onSignIn: () => void;
  onRecoveryConfirmed: (recovery: RecoveryRecordDTO) => void;
  onRefreshGlobal: () => void;
}

export function AdminCentreView({
  profile,
  onSignIn,
  onRecoveryConfirmed,
  onRefreshGlobal,
}: AdminCentreViewProps) {
  const [data, setData] = useState<AdminOverviewDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyClaimId, setBusyClaimId] = useState<number | null>(null);
  const [handoverNotes, setHandoverNotes] = useState<Record<number, string>>({});
  const [thankYouNotes, setThankYouNotes] = useState<Record<number, string>>({});

  const isAdmin = profile?.role === 'admin';

  const loadAdmin = async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Administrator Centre.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdmin();
  }, [isAdmin]);

  const handleDecision = async (
    claimId: number,
    decision: 'APPROVE' | 'REJECT' | 'ESCALATE' | 'CONFIRM_RECOVERY',
  ) => {
    setBusyClaimId(claimId);
    setError(null);
    try {
      const res = await submitAdminDecision(claimId, {
        decision,
        adminNotes: handoverNotes[claimId] || undefined,
        handoverMethod: handoverNotes[claimId] || 'Campus Security Desk',
        thankYouMessage: thankYouNotes[claimId] || undefined,
      });
      await loadAdmin();
      onRefreshGlobal();
      if (res.recovery) {
        onRecoveryConfirmed(res.recovery);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision could not be recorded.');
    } finally {
      setBusyClaimId(null);
    }
  };

  const handleRoleToggle = async (userId: number, currentRole: 'investigator' | 'admin') => {
    try {
      await updateUserRole(userId, currentRole === 'admin' ? 'investigator' : 'admin');
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  if (!profile) {
    return (
      <div className="cz-surface p-8 rounded-md max-w-2xl space-y-4">
        <div className="flex items-center gap-3">
          <ShieldAlert className="w-5 h-5 text-[#FF5263]" />
          <h1 className="font-display text-xl font-bold text-[#F4F5F7]">
            Administrator Intelligence Centre
          </h1>
        </div>
        <p className="text-sm text-slate-300">
          Role-based access control is enforced server-side. Sign in with an authorized administrator Google account to review escalated claims, manage users, and seal recoveries.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="px-5 py-2.5 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] cursor-pointer"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="cz-surface p-8 rounded-md max-w-2xl space-y-3">
        <div className="flex items-center gap-3">
          <ShieldAlert className="w-5 h-5 text-[#FFB547]" />
          <h1 className="font-display text-xl font-bold text-[#F4F5F7]">
            Clearance Restricted — Investigator Account
          </h1>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">
          Signed in as <span className="font-mono text-[#35D6F2]">{profile.email}</span> (Role:{' '}
          <span className="font-mono">{profile.role}</span>). Only designated campus administrators can approve ownership claims, inspect suspicious flags, or release high-value custody items.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-white/8">
        <p className="text-xs font-mono text-[#FF5263] tracking-wider">ROLE-BASED COMMAND CLEARANCE</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
          Administrator Intelligence Centre
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Review SENTINEL evaluations, resolve disputes, confirm secure handovers, manage investigator roles, and audit division execution logs.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-md bg-[#FF5263]/10 border border-[#FF5263]/35 text-xs text-[#FF8C97] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF5263]" />
          <span>{error}</span>
        </div>
      )}

      {loading || !data ? (
        <p className="text-sm text-slate-400">Loading administrator telemetry...</p>
      ) : (
        <>
          {/* Live Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {[
              { label: 'Active Cases', value: data.metrics.activeCases, color: 'text-[#F4F5F7]' },
              { label: 'Unresolved', value: data.metrics.unresolvedCases, color: 'text-slate-300' },
              { label: 'Matches', value: data.metrics.potentialMatches, color: 'text-[#FFB547]' },
              { label: 'Pending Verify', value: data.metrics.pendingVerification, color: 'text-[#8B6CFF]' },
              { label: 'Approved', value: data.metrics.approvedClaims, color: 'text-[#35D6F2]' },
              { label: 'Recovered', value: data.metrics.successfulRecoveries, color: 'text-emerald-400' },
              { label: 'Suspicious', value: data.metrics.suspiciousSubmissions, color: 'text-[#FF5263]' },
            ].map((m) => (
              <div key={m.label} className="cz-surface p-3.5 rounded-md">
                <p className="text-[11px] text-slate-400">{m.label}</p>
                <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${m.color}`}>
                  {m.value}
                </p>
              </div>
            ))}
          </div>

          {/* Claims & Verification Queue */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
              Ownership Verification &amp; Release Queue ({data.claims.length})
            </h2>
            {data.claims.length === 0 ? (
              <p className="text-xs text-slate-400">No ownership claims submitted yet.</p>
            ) : (
              <div className="space-y-4">
                {data.claims.map((c) => (
                  <div
                    key={c.id}
                    className={`cz-surface p-5 rounded-md space-y-4 ${
                      c.isSuspicious ? 'border-[#FF5263]/45' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/8">
                      <div>
                        <p className="font-mono text-xs text-[#35D6F2]">
                          Claim #{c.id} · {c.lostCaseCode} ↔ {c.foundCaseCode} · {c.claimantName}
                          {c.claimantEmail ? ` (${c.claimantEmail})` : ''}
                        </p>
                        <h3 className="font-display text-base font-semibold text-[#F4F5F7] mt-1">
                          {c.itemName}
                        </h3>
                      </div>
                      <div className="text-right font-mono text-xs">
                        <span className="text-[#FFB547] font-semibold">{c.status}</span>
                        {c.sentinelConfidence !== null && (
                          <p className="text-slate-400 tabular-nums mt-0.5">
                            SENTINEL: {Math.round(c.sentinelConfidence)}%
                          </p>
                        )}
                      </div>
                    </div>

                    {c.sentinelSummary && (
                      <p className="text-xs text-slate-300 leading-relaxed">{c.sentinelSummary}</p>
                    )}

                    {c.isSuspicious && c.suspiciousReasons.length > 0 && (
                      <div className="p-3 rounded bg-[#FF5263]/10 border border-[#FF5263]/30 text-xs text-[#FF8C97]">
                        <p className="font-semibold text-[#FF5263] mb-1">Suspicious Activity Flagged</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {c.suspiciousReasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Sealed Questions & SENTINEL Grading */}
                    <div className="space-y-2">
                      {c.questions.map((q) => (
                        <div key={q.id} className="p-3 rounded bg-[#0C101B] border border-white/8 text-xs space-y-1">
                          <p className="text-slate-400">Q: {q.questionText}</p>
                          <p className="text-[#F4F5F7]">
                            Answer: {q.claimantAnswer || 'Awaiting claimant response'}
                          </p>
                          {q.aiMatchAssessment && (
                            <p className="font-mono text-[11px] text-[#8B6CFF]">
                              SENTINEL: {q.aiMatchAssessment}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {c.status !== 'RECOVERED' && c.status !== 'REJECTED' && (
                      <div className="pt-2 border-t border-white/8 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={handoverNotes[c.id] ?? ''}
                            onChange={(e) =>
                              setHandoverNotes((p) => ({ ...p, [c.id]: e.target.value }))
                            }
                            placeholder="Handover desk / admin notes (e.g. Security Desk B-14)"
                            className="bg-[#0C101B] border border-white/10 rounded px-3 py-2 text-xs text-[#F4F5F7]"
                          />
                          <input
                            type="text"
                            value={thankYouNotes[c.id] ?? ''}
                            onChange={(e) =>
                              setThankYouNotes((p) => ({ ...p, [c.id]: e.target.value }))
                            }
                            placeholder="Optional anonymous thank-you message for Recovery Moment"
                            className="bg-[#0C101B] border border-white/10 rounded px-3 py-2 text-xs text-[#F4F5F7]"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={busyClaimId === c.id}
                            onClick={() => void handleDecision(c.id, 'CONFIRM_RECOVERY')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-400 text-[#090B12] text-xs font-semibold rounded-md hover:bg-emerald-300 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirm Recovery &amp; Close Case
                          </button>
                          <button
                            type="button"
                            disabled={busyClaimId === c.id}
                            onClick={() => void handleDecision(c.id, 'APPROVE')}
                            className="px-3.5 py-2 bg-[#35D6F2]/15 border border-[#35D6F2]/40 text-[#35D6F2] text-xs font-medium rounded-md hover:bg-[#35D6F2]/25 cursor-pointer"
                          >
                            Approve for Pickup
                          </button>
                          <button
                            type="button"
                            disabled={busyClaimId === c.id}
                            onClick={() => void handleDecision(c.id, 'REJECT')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#FF5263]/40 text-[#FF5263] text-xs font-medium rounded-md hover:bg-[#FF5263]/10 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject Claim
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* User Roster & Agent Execution Logs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="cz-surface p-5 rounded-md space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#35D6F2]" />
                Investigator Roster ({data.users.length})
              </h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {data.users.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded bg-[#0C101B] border border-white/8 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#F4F5F7] truncate">{u.displayName}</p>
                      <p className="font-mono text-[11px] text-slate-400 truncate">
                        {u.email} · {u.xp} XP
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRoleToggle(u.id, u.role)}
                      className="px-2.5 py-1 border border-white/15 rounded font-mono text-[11px] text-slate-200 hover:border-[#35D6F2] whitespace-nowrap cursor-pointer"
                    >
                      {u.role.toUpperCase()}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="cz-surface p-5 rounded-md space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#FFB547]" />
                AI Division Execution Logs
              </h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {data.agentLogs.map((log) => (
                  <div key={log.id} className="p-3 rounded bg-[#0C101B] border border-white/8 text-xs">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[#35D6F2] font-semibold">
                        {log.division} · {log.action}
                      </span>
                      <span
                        className={
                          log.status === 'FAILED' ? 'text-[#FF5263]' : 'text-emerald-400'
                        }
                      >
                        {log.status} · {log.durationMs}ms
                      </span>
                    </div>
                    <p className="text-slate-300 mt-1 leading-relaxed">{log.details}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
