import { ArrowRight, Eye, Network, Lock, Activity, CheckCircle2, PlusCircle } from 'lucide-react';
import { EvidenceImage } from './EvidenceImage.tsx';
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
  onShowRecoveryMoment: (recovery: RecoveryRecordDTO) => void;
}

const DIVISION_META: Record<
  Exclude<DivisionName, 'ORION'>,
  { code: string; label: string; icon: typeof Eye; color: string }
> = {
  SPECTRA: { code: '01', label: 'Visual Intelligence', icon: Eye, color: 'text-[#35D6F2]' },
  NEXUS: { code: '02', label: 'Case Connections', icon: Network, color: 'text-[#FFB547]' },
  SENTINEL: { code: '03', label: 'Ownership Verification', icon: Lock, color: 'text-[#8B6CFF]' },
  PULSE: { code: '04', label: 'Recovery Operations', icon: Activity, color: 'text-emerald-400' },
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
  onShowRecoveryMoment,
}: CommandDeckHomeProps) {
  const activeCases = cases.filter((c) => c.status !== 'RESOLVED').slice(0, 4);
  const topMatches = matches.filter((m) => m.status !== 'DISMISSED').slice(0, 3);
  const latestRecovery = recoveries[0] ?? null;

  return (
    <div className="space-y-8">
      {/* Command Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            ACTIVE INVESTIGATION COMMAND DECK
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Campus Recovery Operations
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Live cross-case connections, verified agent executions, and open field dossiers.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] transition-colors cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Report Lost
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="px-4 py-2 border border-white/15 text-[#F4F5F7] text-xs font-medium rounded-md hover:border-[#FFB547]/60 transition-colors cursor-pointer whitespace-nowrap"
          >
            Report Found
          </button>
        </div>
      </div>

      {/* Live Numeric Overview (Single Flat Row, Tabular Figures) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cz-surface p-4 rounded-md">
          <p className="text-xs text-slate-400">Open Investigations</p>
          <p className="font-mono text-2xl font-bold text-[#F4F5F7] mt-1 tabular-nums">
            {stats.activeCases}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">{stats.totalCases} total dossiers</p>
        </div>
        <div className="cz-surface p-4 rounded-md">
          <p className="text-xs text-slate-400">NEXUS Cross-Matches</p>
          <p className="font-mono text-2xl font-bold text-[#FFB547] mt-1 tabular-nums">
            {stats.activeMatches}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Weighted visual &amp; spatial links</p>
        </div>
        <div className="cz-surface p-4 rounded-md">
          <p className="text-xs text-slate-400">Confirmed Recoveries</p>
          <p className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {stats.resolvedCases}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Verified campus handovers</p>
        </div>
        <div className="cz-surface p-4 rounded-md">
          <p className="text-xs text-slate-400">Logged Agent Runs</p>
          <p className="font-mono text-2xl font-bold text-[#8B6CFF] mt-1 tabular-nums">
            {agentActivity.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Recorded in PostgreSQL</p>
        </div>
      </div>

      {/* Priority NEXUS Match Leads */}
      <section className="space-y-3.5">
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
            <div key={m.id} className="cz-surface p-4 rounded-md flex flex-col justify-between space-y-3">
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

              <div className="pt-2.5 border-t border-white/8 flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] text-slate-400">
                  {m.status.replace('_', ' ')}
                </span>
                {m.status !== 'CONFIRMED' ? (
                  <button
                    type="button"
                    onClick={() => onOpenVerification(m)}
                    className="text-[#8B6CFF] hover:underline font-medium cursor-pointer"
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
          ))}
        </div>
      </section>

      {/* Four Intelligence Divisions — Real Recorded Execution Status */}
      <section className="space-y-3.5">
        <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
          Four Intelligence Divisions — Latest Executions
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['SPECTRA', 'NEXUS', 'SENTINEL', 'PULSE'] as const).map((div) => {
            const meta = DIVISION_META[div];
            const Icon = meta.icon;
            const latest = agentActivity.find((a) => a.division === div);
            return (
              <div key={div} className="cz-surface p-4 rounded-md space-y-2.5">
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
            );
          })}
        </div>
      </section>

      {/* Active Dossiers + Latest Recovery Spotlight */}
      <section className="space-y-3.5">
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
            <button
              key={c.caseCode}
              type="button"
              onClick={() => onSelectCase(c)}
              className="cz-surface p-3.5 rounded-md flex items-center gap-3.5 text-left hover:border-white/25 transition-colors cursor-pointer"
            >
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
                <p className="text-sm font-semibold text-[#F4F5F7] truncate mt-0.5">{c.itemName}</p>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  {c.generalLocation} · {c.eventDate}
                </p>
              </div>
            </button>
          ))}
        </div>

        {latestRecovery && (
          <div className="cz-surface p-4 rounded-md border border-emerald-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
