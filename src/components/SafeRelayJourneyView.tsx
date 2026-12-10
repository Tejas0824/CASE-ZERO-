import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  MapPin,
  MessageSquareLock,
  Send,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import {
  fetchSafeRelayThread,
  requestAiRelayDraft,
  scheduleSafeHandover,
  sendSafeRelayMessage,
  type SafeRelayThreadDTO,
} from '../lib/api.ts';
import { SAFE_HANDOVER_SPOTS } from '../utils/safeRelay.ts';
import type { MatchRecordDTO } from '../types/caseZero.ts';

interface SafeRelayJourneyViewProps {
  matches: MatchRecordDTO[];
  initialMatchId?: number | null;
  isAuthenticated: boolean;
  onSignIn: () => void;
  onOpenVerification: (match: MatchRecordDTO) => void;
}

const TIME_WINDOWS = [
  'Today · 16:00 – 17:00',
  'Today · 18:00 – 19:00',
  'Tomorrow · 10:30 – 11:30',
  'Tomorrow · 14:00 – 15:00',
] as const;

export function SafeRelayJourneyView({
  matches,
  initialMatchId,
  isAuthenticated,
  onSignIn,
  onOpenVerification,
}: SafeRelayJourneyViewProps) {
  const activeMatches = matches.filter((m) => m.status !== 'DISMISSED');
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(() => {
    if (initialMatchId && activeMatches.some((m) => m.id === initialMatchId)) {
      return initialMatchId;
    }
    return activeMatches[0]?.id ?? null;
  });

  const [thread, setThread] = useState<SafeRelayThreadDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draftBody, setDraftBody] = useState('');
  const [sending, setSending] = useState(false);
  const [redactionNotice, setRedactionNotice] = useState<string | null>(null);

  const [selectedSpot, setSelectedSpot] = useState<string>(SAFE_HANDOVER_SPOTS[0].name);
  const [selectedWindow, setSelectedWindow] = useState<string>(TIME_WINDOWS[0]);
  const [savingHandover, setSavingHandover] = useState(false);

  const [aiDrafting, setAiDrafting] = useState(false);
  const [safetyTips, setSafetyTips] = useState<string[]>([]);

  useEffect(() => {
    if (initialMatchId && activeMatches.some((m) => m.id === initialMatchId)) {
      setSelectedMatchId(initialMatchId);
    } else if (!selectedMatchId && activeMatches[0]) {
      setSelectedMatchId(activeMatches[0].id);
    }
  }, [initialMatchId, activeMatches, selectedMatchId]);

  const loadThread = useCallback(async (matchId: number) => {
    setLoading(true);
    setError(null);
    setRedactionNotice(null);
    try {
      const data = await fetchSafeRelayThread(matchId);
      setThread(data);
      if (data.handoverPlan?.safeSpot) {
        setSelectedSpot(data.handoverPlan.safeSpot);
      }
      if (data.handoverPlan?.scheduledWindow) {
        setSelectedWindow(data.handoverPlan.scheduledWindow);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Safe Relay thread.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedMatchId) {
      void loadThread(selectedMatchId);
    }
  }, [selectedMatchId, loadThread]);

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMatchId || !draftBody.trim()) return;
    setSending(true);
    setError(null);
    setRedactionNotice(null);
    try {
      const result = await sendSafeRelayMessage(selectedMatchId, draftBody.trim());
      setDraftBody('');
      if (result.redactedTypes.length > 0) {
        setRedactionNotice(
          `Privacy Shield automatically masked ${result.redactedTypes.join(', ')} to protect your identity.`,
        );
      }
      await loadThread(selectedMatchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send relay message.');
    } finally {
      setSending(false);
    }
  };

  const handleScheduleHandover = async () => {
    if (!selectedMatchId) return;
    setSavingHandover(true);
    setError(null);
    try {
      await scheduleSafeHandover(selectedMatchId, {
        safeSpot: selectedSpot,
        scheduledWindow: selectedWindow,
      });
      await loadThread(selectedMatchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save safe handover schedule.');
    } finally {
      setSavingHandover(false);
    }
  };

  const handleAiSuggest = async () => {
    if (!selectedMatchId) return;
    setAiDrafting(true);
    setError(null);
    try {
      const suggestion = await requestAiRelayDraft(selectedMatchId);
      setDraftBody(suggestion.draftMessage);
      setSafetyTips(suggestion.safetyTips);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ORION Safety Coach could not generate a draft.');
    } finally {
      setAiDrafting(false);
    }
  };

  const activeMatch = activeMatches.find((m) => m.id === selectedMatchId) ?? null;

  return (
    <section className="max-w-6xl space-y-6" aria-label="Safe Relay and Recovery Journey Hub">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            LOST &amp; FOUND DETECTIVE · PRIVACY-SHIELDED COORDINATION
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Safe Relay &amp; Recovery Journey
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Track every recovery milestone in real time, message finders anonymously with automatic PII redaction, and schedule handovers at CCTV-monitored public desks.
          </p>
        </div>

        {activeMatch && activeMatch.status !== 'CONFIRMED' && (
          <button
            type="button"
            onClick={() => onOpenVerification(activeMatch)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#1D163D] border border-[#8B6CFF]/50 text-[#D4C7FF] text-xs font-semibold hover:bg-[#281E52] transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Open SENTINEL Verification</span>
          </button>
        )}
      </div>

      {activeMatches.length === 0 ? (
        <div className="cz-surface rounded-xl p-8 text-center space-y-2">
          <MessageSquareLock className="w-8 h-8 text-[#35D6F2] mx-auto" />
          <p className="font-display text-lg font-semibold text-[#F4F5F7]">
            No Linked Matches Yet
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Once NEXUS connects a lost report with a found report, the 5-stage recovery journey and privacy-shielded finder relay open here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Rail: Active Matched Cases */}
          <div className="lg:col-span-4 space-y-2.5">
            <p className="text-[11px] font-mono text-slate-400 uppercase tracking-wider px-1">
              Active Recovery Pipelines ({activeMatches.length})
            </p>
            {activeMatches.map((m) => {
              const selected = m.id === selectedMatchId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMatchId(m.id)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#0F1E36] border-[#35D6F2]/55 shadow-[0_10px_28px_-14px_rgba(53,214,242,0.5)]'
                      : 'cz-surface border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-[#FFB547]">
                      {m.lostCaseCode} ↔ {m.foundCaseCode}
                    </span>
                    <span className="text-[#35D6F2] font-semibold tabular-nums">
                      {Math.round(m.overallScore)}%
                    </span>
                  </div>
                  <p className="font-display text-sm font-semibold text-[#F4F5F7] mt-1">
                    {m.lostItemName}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                    Status: {m.status.replace('_', ' ')}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right Stage: 5-Stage Journey + Safe Relay Chat + Handover Desk */}
          <div className="lg:col-span-8 space-y-5">
            {error && (
              <div className="bg-[#FF5263]/12 border border-[#FF5263]/35 rounded-lg p-3.5 text-xs text-[#FFB3BB] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF5263]" />
                <span>{error}</span>
              </div>
            )}

            {loading && !thread ? (
              <div className="cz-surface rounded-xl p-6 animate-pulse space-y-3">
                <div className="h-5 w-48 bg-white/8 rounded" />
                <div className="h-24 bg-white/5 rounded" />
              </div>
            ) : thread ? (
              <>
                {/* 5-Stage Recovery Journey Tracker */}
                <div className="cz-surface rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-[#35D6F2]">
                        LIVE RECOVERY JOURNEY · {thread.lostCaseCode} ↔ {thread.foundCaseCode}
                      </p>
                      <h2 className="font-display text-lg font-bold text-[#F4F5F7] mt-0.5">
                        {thread.itemName}
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-white/[0.04] border border-white/12 text-slate-300">
                      {thread.isRecovered ? 'SOLVED & RETURNED' : thread.matchStatus.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                    {thread.stages.map((stage) => (
                      <div
                        key={stage.id}
                        className={`p-3 rounded-lg border text-xs flex flex-col justify-between gap-2 ${
                          stage.state === 'completed'
                            ? 'bg-emerald-500/10 border-emerald-400/35'
                            : stage.state === 'active'
                              ? 'bg-[#112442] border-[#35D6F2]/50'
                              : 'bg-white/[0.02] border-white/8 opacity-70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 font-mono text-[10px]">
                          <span
                            className={`truncate ${
                              stage.state === 'completed'
                                ? 'text-emerald-400'
                                : stage.state === 'active'
                                  ? 'text-[#35D6F2]'
                                  : 'text-slate-500'
                            }`}
                          >
                            0{stage.step} · {stage.division}
                          </span>
                          {stage.state === 'completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          )}
                        </div>
                        <p className="font-semibold text-[#F4F5F7] leading-snug">{stage.label}</p>
                        <p className="text-[10px] text-slate-400 leading-relaxed">{stage.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Safe Public Handover Desk Scheduler */}
                <div className="cz-surface rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#FFB547]" />
                      <h3 className="font-display text-sm font-semibold text-[#F4F5F7]">
                        Verified Public Handover Desk
                      </h3>
                    </div>
                    {thread.handoverPlan && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#182742] border border-[#35D6F2]/40 font-mono text-[11px] text-[#35D6F2]">
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>PIN: {thread.handoverPlan.handoverPin}</span>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-mono text-slate-400 uppercase block">
                        CCTV-Monitored Handover Spot
                      </label>
                      <select
                        value={selectedSpot}
                        onChange={(e) => setSelectedSpot(e.target.value)}
                        className="w-full bg-[#060911] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
                      >
                        {SAFE_HANDOVER_SPOTS.map((spot) => (
                          <option key={spot.id} value={spot.name}>
                            {spot.name} ({spot.hours})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-mono text-slate-400 uppercase block">
                        Time Window
                      </label>
                      <select
                        value={selectedWindow}
                        onChange={(e) => setSelectedWindow(e.target.value)}
                        className="w-full bg-[#060911] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
                      >
                        {TIME_WINDOWS.map((win) => (
                          <option key={win} value={win}>
                            {win}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-slate-400">
                      {SAFE_HANDOVER_SPOTS.find((s) => s.name === selectedSpot)?.securityNote}
                    </p>
                    {isAuthenticated ? (
                      <button
                        type="button"
                        disabled={savingHandover}
                        onClick={() => void handleScheduleHandover()}
                        className="px-4 py-2 rounded-md bg-[#35D6F2] hover:bg-[#5ce0f7] text-[#070B14] text-xs font-bold transition-colors cursor-pointer disabled:opacity-55 shrink-0"
                      >
                        {savingHandover
                          ? 'Saving Plan…'
                          : thread.handoverPlan
                            ? 'Update Handover Plan'
                            : 'Lock Safe Handover & Issue PIN'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="px-4 py-2 rounded-md bg-white text-[#090B12] text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Sign in to Lock Handover
                      </button>
                    )}
                  </div>
                </div>

                {/* Privacy-Shielded Safe Relay Chat */}
                <div className="cz-surface rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/8">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-[#35D6F2]" />
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[#F4F5F7]">
                          Anonymous Owner ↔ Finder Relay
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          Emails, phone numbers, and external links are automatically masked by Privacy Shield.
                        </p>
                      </div>
                    </div>

                    {isAuthenticated && (
                      <button
                        type="button"
                        disabled={aiDrafting}
                        onClick={() => void handleAiSuggest()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1D163D] border border-[#8B6CFF]/45 text-[#D4C7FF] text-xs font-medium hover:bg-[#2A2056] cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{aiDrafting ? 'Drafting…' : 'AI Draft Safe Message'}</span>
                      </button>
                    )}
                  </div>

                  {safetyTips.length > 0 && (
                    <div className="bg-[#0B1424] border border-[#35D6F2]/25 rounded-lg p-3 space-y-1">
                      <p className="text-[10px] font-mono text-[#35D6F2] uppercase">
                        ORION Safety Checklist
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                        {safetyTips.map((tip) => (
                          <li key={tip}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {redactionNotice && (
                    <div className="bg-[#FFB547]/12 border border-[#FFB547]/35 rounded-md px-3 py-2 text-[11px] text-[#FFD79A]">
                      {redactionNotice}
                    </div>
                  )}

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {thread.messages.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">
                        No relay messages yet. Send an anonymous coordination note or use AI Draft Safe Message above.
                      </div>
                    ) : (
                      thread.messages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                            msg.senderRole === 'AI_COACH'
                              ? 'bg-[#0C1D2E] border-[#35D6F2]/30 text-slate-100'
                              : msg.senderRole === 'FINDER'
                                ? 'bg-emerald-500/10 border-emerald-400/25 text-slate-100'
                                : 'bg-white/[0.04] border-white/10 text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                            <span className="text-[#35D6F2]">{msg.callsign}</span>
                            <span className="text-slate-500">
                              {new Date(msg.createdAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                          {msg.piiRedacted && (
                            <p className="text-[10px] font-mono text-[#FFB547] mt-1">
                              Privacy Shield redacted sensitive contact details
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {isAuthenticated ? (
                    <form onSubmit={(e) => void handleSendMessage(e)} className="flex items-center gap-2 pt-2 border-t border-white/8">
                      <input
                        type="text"
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        maxLength={600}
                        placeholder="Coordinate handover time & desk safely (no personal phone/email needed)…"
                        className="flex-1 bg-[#060911] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
                      />
                      <button
                        type="submit"
                        disabled={sending || !draftBody.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#35D6F2] text-[#070B14] text-xs font-bold hover:bg-[#5ce0f7] disabled:opacity-45 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sending ? 'Sending…' : 'Send'}</span>
                      </button>
                    </form>
                  ) : (
                    <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-3 text-xs text-slate-400">
                      <span>Sign in with Google to message anonymously through Safe Relay.</span>
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="px-3.5 py-1.5 rounded-md bg-white text-[#090B12] text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Sign in
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
