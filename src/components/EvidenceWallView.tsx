import { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, RotateCcw, Network, ShieldCheck, X, MapPin } from 'lucide-react';
import { EvidenceImage } from './EvidenceImage.tsx';
import { ITEM_CATEGORIES } from '../utils/investigation.ts';
import { persistBoardPosition } from '../lib/api.ts';
import type { CaseRecordDTO, MatchRecordDTO } from '../types/caseZero.ts';

interface EvidenceWallViewProps {
  cases: CaseRecordDTO[];
  matches: MatchRecordDTO[];
  isAuthenticated: boolean;
  onSelectCase: (dossier: CaseRecordDTO) => void;
  onOpenVerification: (match: MatchRecordDTO) => void;
}

const CARD_W = 248;
const CARD_H = 208;
const BOARD_W = 1080;
const BOARD_H = 820;

function computeDefaultPositions(cases: CaseRecordDTO[]): Record<string, { x: number; y: number }> {
  const lost = cases.filter((c) => c.reportType === 'lost');
  const found = cases.filter((c) => c.reportType === 'found');
  const map: Record<string, { x: number; y: number }> = {};

  lost.forEach((c, idx) => {
    map[c.caseCode] = {
      x: c.boardX ?? (idx % 2 === 0 ? 48 : 340),
      y: c.boardY ?? 44 + Math.floor(idx / 2) * 252,
    };
  });

  found.forEach((c, idx) => {
    map[c.caseCode] = {
      x: c.boardX ?? (idx % 2 === 0 ? 440 : 760),
      y: c.boardY ?? 44 + Math.floor(idx / 2) * 252,
    };
  });

  return map;
}

export function EvidenceWallView({
  cases,
  matches,
  isAuthenticated,
  onSelectCase,
  onOpenVerification,
}: EvidenceWallViewProps) {
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [minConfidence, setMinConfidence] = useState(0);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() =>
    computeDefaultPositions(cases),
  );
  const [selectedMatch, setSelectedMatch] = useState<MatchRecordDTO | null>(null);
  const draggingRef = useRef<{
    caseCode: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    setPositions((prev) => {
      const defaults = computeDefaultPositions(cases);
      const next: Record<string, { x: number; y: number }> = {};
      for (const c of cases) {
        next[c.caseCode] = prev[c.caseCode] ?? defaults[c.caseCode];
      }
      return next;
    });
  }, [cases]);

  const filteredCases = useMemo(() => {
    const locQ = locationFilter.trim().toLowerCase();
    return cases.filter((c) => {
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (dateFilter && c.eventDate !== dateFilter) return false;
      if (locQ && !c.generalLocation.toLowerCase().includes(locQ)) return false;
      return true;
    });
  }, [cases, categoryFilter, statusFilter, locationFilter, dateFilter]);

  const visibleCaseSet = useMemo(
    () => new Set(filteredCases.map((c) => c.caseCode)),
    [filteredCases],
  );

  const filteredMatches = useMemo(() => {
    return matches.filter(
      (m) =>
        m.overallScore >= minConfidence &&
        visibleCaseSet.has(m.lostCaseCode) &&
        visibleCaseSet.has(m.foundCaseCode),
    );
  }, [matches, minConfidence, visibleCaseSet]);

  const handlePointerDown = (e: React.PointerEvent, caseCode: string) => {
    const pos = positions[caseCode] ?? { x: 40, y: 40 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    draggingRef.current = {
      caseCode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pos.x,
      originY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const { caseCode, startClientX, startClientY, originX, originY } = draggingRef.current;
    const nextX = Math.max(16, Math.min(BOARD_W - CARD_W - 16, originX + (e.clientX - startClientX)));
    const nextY = Math.max(16, Math.min(BOARD_H - CARD_H - 16, originY + (e.clientY - startClientY)));
    setPositions((prev) => ({ ...prev, [caseCode]: { x: nextX, y: nextY } }));
  };

  const handlePointerUp = () => {
    if (!draggingRef.current) return;
    const { caseCode } = draggingRef.current;
    draggingRef.current = null;
    const finalPos = positions[caseCode];
    if (isAuthenticated && finalPos) {
      void persistBoardPosition(caseCode, finalPos.x, finalPos.y).catch(() => undefined);
    }
  };

  const handleResetLayout = () => {
    const reset: Record<string, { x: number; y: number }> = {};
    const lost = cases.filter((c) => c.reportType === 'lost');
    const found = cases.filter((c) => c.reportType === 'found');
    lost.forEach((c, idx) => {
      reset[c.caseCode] = { x: 48, y: 40 + idx * 240 };
    });
    found.forEach((c, idx) => {
      reset[c.caseCode] = { x: 460 + (idx % 2) * 320, y: 40 + Math.floor(idx / 2) * 250 };
    });
    setPositions(reset);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-[#FFB547] tracking-wider">THE EVIDENCE MULTIVERSE</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Interactive Evidence Wall
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Drag evidence photographs to organize leads. Click any animated amber thread to inspect NEXUS match reasoning.
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetLayout}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-white/15 rounded-md text-slate-200 hover:border-[#35D6F2]/50 hover:text-[#F4F5F7] transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Board Layout
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter evidence by category"
          className="lg:col-span-2 bg-[#101522] border border-white/10 rounded-md px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        >
          <option value="ALL">All Categories</option>
          {ITEM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter evidence by status"
          className="lg:col-span-2 bg-[#101522] border border-white/10 rounded-md px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        >
          <option value="ALL">All Statuses</option>
          <option value="UNDER_INVESTIGATION">Under Investigation</option>
          <option value="MATCH_FOUND">Match Found</option>
          <option value="VERIFICATION">Verification</option>
          <option value="RESOLVED">Resolved</option>
        </select>

        <input
          type="text"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
          placeholder="Filter campus zone..."
          aria-label="Filter evidence by campus location"
          className="lg:col-span-3 bg-[#101522] border border-white/10 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
        />

        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filter evidence by date"
          className="lg:col-span-2 bg-[#101522] border border-white/10 rounded-md px-2.5 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        />

        <label className="lg:col-span-3 flex items-center gap-2 bg-[#101522] border border-white/10 rounded-md px-3 py-2 text-xs text-slate-300 min-w-0">
          <span className="whitespace-nowrap shrink-0">Min</span>
          <input
            type="range"
            min={0}
            max={95}
            step={5}
            value={minConfidence}
            onChange={(e) => setMinConfidence(Number(e.target.value))}
            className="flex-1 min-w-0 accent-[#FFB547]"
          />
          <span className="font-mono text-[#FFB547] tabular-nums shrink-0 w-8 text-right">
            {minConfidence}%
          </span>
        </label>
      </div>

      {/* Match Explanation Panel (immediately visible above the board when a thread is clicked) */}
      {selectedMatch && (
        <div
          className="cz-surface p-5 rounded-md border border-[#FFB547]/45 space-y-4"
          role="region"
          aria-label="NEXUS match investigation explanation"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-mono text-xs text-[#FFB547]">
                NEXUS CONNECTION BRIEF · {selectedMatch.lostCaseCode} ↔ {selectedMatch.foundCaseCode}
              </p>
              <h2 className="font-display text-lg font-bold text-[#F4F5F7] mt-1">
                {selectedMatch.lostItemName} matched at {Math.round(selectedMatch.overallScore)}% confidence
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                Method: {selectedMatch.similarityMethod}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedMatch(null)}
              aria-label="Close match explanation"
              className="p-1.5 text-slate-400 hover:text-[#F4F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-slate-200 leading-relaxed">{selectedMatch.explanation}</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/8 text-xs font-mono">
            <div>
              <p className="text-slate-400">Visual Similarity</p>
              <p className="text-base text-[#35D6F2] font-semibold tabular-nums">
                {Math.round(selectedMatch.visualScore)}%
              </p>
            </div>
            <div>
              <p className="text-slate-400">Text Analysis</p>
              <p className="text-base text-[#F4F5F7] font-semibold tabular-nums">
                {Math.round(selectedMatch.textScore)}%
              </p>
            </div>
            <div>
              <p className="text-slate-400">Location Proximity</p>
              <p className="text-base text-[#FFB547] font-semibold tabular-nums">
                {Math.round(selectedMatch.locationScore)}%
              </p>
            </div>
            <div>
              <p className="text-slate-400">Time Correlation</p>
              <p className="text-base text-[#8B6CFF] font-semibold tabular-nums">
                {Math.round(selectedMatch.timeScore)}%
              </p>
            </div>
          </div>

          <ul className="space-y-1 text-xs text-slate-300 list-disc pl-5">
            {selectedMatch.matchingFactors.map((f, idx) => (
              <li key={idx}>{f}</li>
            ))}
          </ul>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            {selectedMatch.status !== 'CONFIRMED' && (
              <button
                type="button"
                onClick={() => onOpenVerification(selectedMatch)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Initiate Ownership Verification
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedMatch(null)}
              className="px-4 py-2 text-xs text-slate-400 hover:text-[#F4F5F7] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Interactive Corkboard / Glass Multiverse Canvas */}
      <div className="relative rounded-lg border border-white/12 bg-[#0B0F19] overflow-x-auto">
        <div
          className="relative cz-grid-backdrop select-none"
          style={{ width: BOARD_W, height: BOARD_H }}
          data-testid="evidence-wall-canvas"
        >
          {/* SVG Animated Relationship Threads */}
          <svg
            width={BOARD_W}
            height={BOARD_H}
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
          >
            {filteredMatches.map((m) => {
              const pA = positions[m.lostCaseCode];
              const pB = positions[m.foundCaseCode];
              if (!pA || !pB) return null;
              const x1 = pA.x + CARD_W / 2;
              const y1 = pA.y + CARD_H / 2;
              const x2 = pB.x + CARD_W / 2;
              const y2 = pB.y + CARD_H / 2;
              const strokeColor =
                m.status === 'CONFIRMED'
                  ? '#10B981'
                  : m.overallScore >= 85
                    ? '#FFB547'
                    : '#35D6F2';
              return (
                <g key={m.id}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeOpacity={0.28}
                    strokeWidth={4}
                  />
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeWidth={1.75}
                    className="animate-cz-thread"
                  />
                </g>
              );
            })}
          </svg>

          {/* Clickable Match Midpoint Nodes (Native Buttons for Accessibility!) */}
          {filteredMatches.map((m) => {
            const pA = positions[m.lostCaseCode];
            const pB = positions[m.foundCaseCode];
            if (!pA || !pB) return null;
            const midX = (pA.x + pB.x + CARD_W) / 2;
            const midY = (pA.y + pB.y + CARD_H) / 2;
            return (
              <button
                key={`node-${m.id}`}
                type="button"
                onClick={() => setSelectedMatch(m)}
                aria-label={`Inspect ${Math.round(m.overallScore)}% match between ${m.lostCaseCode} and ${m.foundCaseCode}`}
                style={{ left: midX - 46, top: midY - 16 }}
                className="absolute z-20 px-2.5 py-1 rounded bg-[#090B12] border border-[#FFB547]/70 text-[#FFB547] hover:bg-[#FFB547] hover:text-[#090B12] font-mono text-[11px] font-semibold shadow-lg transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
              >
                <Network className="w-3 h-3" />
                <span>{Math.round(m.overallScore)}% Match</span>
              </button>
            );
          })}

          {/* Draggable Evidence Cards */}
          {filteredCases.map((item) => {
            const pos = positions[item.caseCode] ?? { x: 40, y: 40 };
            const accentColor =
              item.status === 'RESOLVED'
                ? 'border-emerald-400/45'
                : item.reportType === 'lost'
                  ? 'border-[#FF5263]/45'
                  : 'border-[#35D6F2]/45';
            return (
              <article
                key={item.caseCode}
                style={{
                  width: CARD_W,
                  transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                }}
                className={`absolute top-0 left-0 z-10 rounded-md bg-[#111827] border ${accentColor} shadow-xl overflow-hidden`}
              >
                {/* Drag Handle */}
                <div
                  onPointerDown={(e) => handlePointerDown(e, item.caseCode)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="px-3 py-1.5 bg-[#0C101B] border-b border-white/8 flex items-center justify-between cursor-grab active:cursor-grabbing"
                >
                  <span className="font-mono text-[11px] text-slate-300 flex items-center gap-1.5">
                    <GripVertical className="w-3 h-3 text-slate-500" />
                    {item.caseCode}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold ${
                      item.reportType === 'lost' ? 'text-[#FF5263]' : 'text-[#35D6F2]'
                    }`}
                  >
                    {item.reportType.toUpperCase()}
                  </span>
                </div>

                {/* Photo */}
                <div className="h-24 w-full bg-[#090B12] relative">
                  <EvidenceImage
                    src={item.photoUrl}
                    alt={item.itemName}
                    label={item.caseCode}
                    className="w-full h-full"
                  />
                </div>

                {/* Metadata */}
                <div className="p-3 space-y-1.5">
                  <h2 className="text-xs font-semibold text-[#F4F5F7] truncate">{item.itemName}</h2>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    {item.generalLocation}
                  </p>
                  <div className="pt-1.5 border-t border-white/8 flex items-center justify-between text-[11px]">
                    <span className="font-mono text-slate-400">{item.eventDate}</span>
                    <button
                      type="button"
                      onClick={() => onSelectCase(item)}
                      className="text-[#35D6F2] hover:underline font-medium cursor-pointer"
                    >
                      Dossier
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* End Interactive Board */}
    </div>
  );
}
