import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowRight,
  Eye,
  Network,
  Lock,
  Activity,
  CheckCircle2,
  PlusCircle,
  Search,
  MessageSquareLock,
  Sparkles,
} from 'lucide-react';
import { EvidenceImage } from './EvidenceImage.tsx';
import { TiltCard3D } from './TiltCard3D.tsx';
import { rankDetectiveSearchCases } from '../utils/safeRelay.ts';
import type {
  AgentActivityDTO,
  CaseRecordDTO,
  DivisionName,
  MatchRecordDTO,
  RecoveryRecordDTO,
} from '../types/caseZero.ts';

interface CommandDeckHomeProps {
  cases: CaseRecordDTO[];
  matches: MatchRecordDTO[];
  agentActivity: AgentActivityDTO[];
  recoveries: RecoveryRecordDTO[];
  stats: {
    totalCases: number;
    activeCases: number;
    resolvedCases: number;
    activeMatches: number;
  };
  onNavigate: (tab: string) => void;
  onSelectCase: (dossier: CaseRecordDTO) => void;
  onOpenVerification: (match: MatchRecordDTO) => void;
  onOpenSafeRelay: (match: MatchRecordDTO) => void;
  onShowRecoveryMoment: (recovery: RecoveryRecordDTO) => void;
}

const DIVISION_META: Record<
  Exclude<DivisionName, 'ORION'>,
  { code: string; label: string; icon: typeof Eye; color: string; glow: string }
> = {
  SPECTRA: {
    code: '01',
    label: 'Visual Intelligence',
    icon: Eye,
    color: 'text-[#35D6F2]',
    glow: 'rgba(53, 214, 242, 0.14)',
  },
  NEXUS: {
    code: '02',
    label: 'Case Connections',
    icon: Network,
    color: 'text-[#FFB547]',
    glow: 'rgba(255, 181, 71, 0.14)',
  },
  SENTINEL: {
    code: '03',
    label: 'Ownership Verification',
    icon: Lock,
    color: 'text-[#8B6CFF]',
    glow: 'rgba(139, 108, 255, 0.15)',
  },
  PULSE: {
    code: '04',
    label: 'Recovery Operations',
    icon: Activity,
    color: 'text-emerald-400',
    glow: 'rgba(52, 211, 153, 0.14)',
  },
};

export function CommandDeckHome({
  cases,
  matches,
  agentActivity,
  recoveries,
  stats,
  onNavigate,
  onSelectCase,
  onOpenVerification,
  onOpenSafeRelay,
  onShowRecoveryMoment,
}: CommandDeckHomeProps) {
  const deckRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const activeCases = cases.filter((c) => c.status !== 'RESOLVED').slice(0, 4);
  const topMatches = matches.filter((m) => m.status !== 'DISMISSED').slice(0, 3);
  const latestRecovery = recoveries[0] ?? null;

  const quickSearchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return rankDetectiveSearchCases(cases, searchQuery).slice(0, 4);
  }, [cases, searchQuery]);

  useEffect(() => {
    if (!deckRef.current) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const ctx = gsap.context(() => {
      gsap.from('.cz-deck-stagger', {
        y: 16,
        opacity: 0,
        duration: 0.45,
        stagger: 0.05,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    }, deckRef);
    return () => ctx.revert();
  }, []);

  return (
    <div ref={deckRef} className="space-y-8">
      {/* Command Header */}
      <div className="cz-deck-stagger flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/10">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            LOST &amp; FOUND DETECTIVE · ACTIVE COMMAND DECK
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            AI Recovery Operations
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Search live lost &amp; found cases, inspect explainable NEXUS matches, and coordinate safely with finders.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="cz-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Report Lost
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="px-4 py-2 border border-white/15 bg-white/[0.02] text-[#F4F5F7] text-xs font-medium rounded-md hover:border-[#FFB547]/60 hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap"
          >
            Report Found
          </button>
        </div>
      </div>

      {/* Instant Detective Search Interface */}
      <div className="cz-deck-stagger cz-surface rounded-xl p-4 space-y-3 border border-[#35D6F2]/20">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#35D6F2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search lost or found items by name, color, category, or Hyderabad / campus zone..."
              aria-label="Instant detective search across lost and found dossiers"
              className="w-full bg-[#060911] border border-white/12 rounded-lg pl-9 pr-3 py-2.5 text-xs sm:text-sm text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
            />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('orion')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#181336] border border-[#8B6CFF]/45 text-[#D2C4FF] text-xs font-semibold hover:bg-[#231B4B] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Visual Search</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('safe-relay')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#0D1E34] border border-[#35D6F2]/40 text-[#35D6F2] text-xs font-semibold hover:bg-[#132B49] transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquareLock className="w-3.5 h-3.5" />
            <span>Safe Relay</span>
          </button>
        </div>

        {searchQuery.trim().length > 0 && (
          <div className="pt-2 border-t border-white/8">
            {quickSearchResults.length === 0 ? (
              <p className="text-xs text-slate-400">
                No direct keyword match for “{searchQuery.trim()}”. Try{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('orion')}
                  className="text-[#35D6F2] underline cursor-pointer"
                >
                  ORION AI Semantic Search
                </button>{' '}
                or file a new report.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {quickSearchResults.map((c) => (
                  <button
                    key={c.caseCode}
                    type="button"
                    onClick={() => onSelectCase(c)}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#060911]/85 border border-white/10 hover:border-[#35D6F2]/45 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-[#35D6F2]">
                        {c.caseCode} · {c.reportType.toUpperCase()}
                      </p>
                      <p className="text-xs font-semibold text-[#F4F5F7] truncate">{c.itemName}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {c.color} · {c.generalLocation}
                      </p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Numeric Overview (3D Specular Glass Tiles, Tabular Figures) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Open Investigations',
            value: stats.activeCases,
            sub: `${stats.totalCases} total dossiers`,
            valueClass: 'text-[#F4F5F7]',
            glow: 'rgba(53, 214, 242, 0.14)',
          },
          {
            label: 'NEXUS Cross-Matches',
            value: stats.activeMatches,
            sub: 'Weighted visual & spatial links',
            valueClass: 'text-[#FFB547]',
            glow: 'rgba(255, 181, 71, 0.14)',
          },
          {
            label: 'Confirmed Recoveries',
            value: stats.resolvedCases,
            sub: 'Verified campus handovers',
            valueClass: 'text-emerald-400',
            glow: 'rgba(52, 211, 153, 0.14)',
          },
          {
            label: 'Logged Agent Runs',
            value: agentActivity.length,
            sub: 'Recorded in PostgreSQL',
            valueClass: 'text-[#8B6CFF]',
            glow: 'rgba(139, 108, 255, 0.15)',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="cz-deck-stagger">
            <TiltCard3D
              maxTilt={5}
              glowColor={kpi.glow}
              className="cz-surface cz-surface-interactive p-4 rounded-lg h-full"
            >
              <p className="text-xs text-slate-400">{kpi.label}</p>
              <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${kpi.valueClass}`}>
                {kpi.value}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">{kpi.sub}</p>
            </TiltCard3D>
          </div>
        ))}
      </div>

      {/* Priority NEXUS Match Leads */}
      <section className="cz-deck-stagger space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
            High-Confidence NEXUS Connections
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('evidence')}
            className="text-xs text-[#35D6F2] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            Open Evidence Wall <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {topMatches.map((m) => (
            <TiltCard3D
              key={m.id}
              maxTilt={5}
              glowColor="rgba(53, 214, 242, 0.14)"
              className="cz-surface cz-surface-interactive p-4 rounded-lg flex flex-col justify-between"
            >
              <div className="flex flex-col justify-between h-full space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-[#FFB547]">
                      {m.lostCaseCode} ↔ {m.foundCaseCode}
                    </span>
                    <span className="text-[#35D6F2] font-semibold tabular-nums">
                      {Math.round(m.overallScore)}%
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-[#F4F5F7]">
                    {m.lostItemName}
                  </h3>
                  <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                    {m.explanation}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-white/8 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenSafeRelay(m)}
                    className="text-[#35D6F2] hover:underline font-medium cursor-pointer"
                  >
                    Safe Relay
                  </button>
                  {m.status !== 'CONFIRMED' ? (
                    <button
                      type="button"
                      onClick={() => onOpenVerification(m)}
                      className="text-[#8B6CFF] hover:text-[#b49fff] font-medium cursor-pointer"
                    >
                      Verify Claim
                    </button>
                  ) : latestRecovery ? (
                    <button
                      type="button"
                      onClick={() => onShowRecoveryMoment(latestRecovery)}
                      className="text-emerald-400 hover:underline font-medium cursor-pointer"
                    >
                      Recovery Moment
                    </button>
                  ) : null}
                </div>
              </div>
            </TiltCard3D>
          ))}
        </div>
      </section>

      {/* Four Intelligence Divisions — Real Recorded Execution Status */}
      <section className="cz-deck-stagger space-y-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
          Four Intelligence Divisions — Latest Executions
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['SPECTRA', 'NEXUS', 'SENTINEL', 'PULSE'] as const).map((div) => {
            const meta = DIVISION_META[div];
            const Icon = meta.icon;
            const latest = agentActivity.find((a) => a.division === div);
            return (
              <TiltCard3D
                key={div}
                maxTilt={4}
                glowColor={meta.glow}
                className="cz-surface cz-surface-interactive p-4 rounded-lg"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Icon className={`w-4 h-4 ${meta.color}`} />
                      <span className="font-display text-sm font-semibold text-[#F4F5F7]">
                        Division {meta.code} · {div}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] ${
                        latest?.status === 'FAILED'
                          ? 'text-[#FF5263]'
                          : latest?.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {latest ? `${latest.status} · ${latest.durationMs}ms` : 'STANDBY'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{meta.label}</p>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {latest ? latest.details : 'Awaiting next case event.'}
                  </p>
                </div>
              </TiltCard3D>
            );
          })}
        </div>
      </section>

      {/* Active Dossiers + Latest Recovery Spotlight */}
      <section className="cz-deck-stagger space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
            Recent Active Dossiers
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('archive')}
            className="text-xs text-[#35D6F2] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            Full Case Archive <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {activeCases.map((c) => (
            <TiltCard3D
              key={c.caseCode}
              asButton
              maxTilt={4}
              glowColor="rgba(53, 214, 242, 0.14)"
              onClick={() => onSelectCase(c)}
              className="cz-surface cz-surface-interactive rounded-lg"
            >
              <div className="p-3.5 flex items-center gap-3.5">
                <EvidenceImage
                  src={c.photoUrl}
                  alt={c.itemName}
                  label={c.caseCode}
                  className="w-20 h-16 rounded shrink-0 border border-white/10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="text-[#35D6F2]">{c.caseCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className={c.reportType === 'lost' ? 'text-[#FF5263]' : 'text-emerald-400'}>
                      {c.reportType.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#F4F5F7] truncate mt-0.5">
                    {c.itemName}
                  </p>
                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    {c.generalLocation} · {c.eventDate}
                  </p>
                </div>
              </div>
            </TiltCard3D>
          ))}
        </div>

        {latestRecovery && (
          <div className="cz-surface p-4 rounded-lg border border-emerald-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <p className="font-mono text-[11px] text-emerald-400">
                  RECENT RECOVERY · {latestRecovery.lostCaseCode}
                </p>
                <p className="text-sm font-semibold text-[#F4F5F7]">
                  {latestRecovery.itemName} successfully returned via {latestRecovery.handoverMethod}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onShowRecoveryMoment(latestRecovery)}
              className="px-4 py-2 bg-emerald-400 text-[#090B12] text-xs font-semibold rounded-md hover:bg-emerald-300 whitespace-nowrap cursor-pointer shrink-0"
            >
              Replay Recovery Moment
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
