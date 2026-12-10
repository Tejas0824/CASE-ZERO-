import { useEffect, useMemo, useState } from 'react';
import { Search, FolderOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { EvidenceImage } from './EvidenceImage.tsx';
import { TiltCard3D } from './TiltCard3D.tsx';
import { useDebouncedValue } from '../hooks/useDebouncedValue.ts';
import { ITEM_CATEGORIES } from '../utils/investigation.ts';
import type { CaseRecordDTO, MatchRecordDTO } from '../types/caseZero.ts';

const PAGE_SIZE = 6;

interface CaseArchiveViewProps {
  cases: CaseRecordDTO[];
  matches: MatchRecordDTO[];
  onSelectCase: (dossier: CaseRecordDTO) => void;
  onNavigate: (tab: string) => void;
}

export function CaseArchiveView({
  cases,
  matches,
  onSelectCase,
  onNavigate,
}: CaseArchiveViewProps) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const matchScoreByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of matches) {
      map.set(m.lostCaseCode, Math.max(map.get(m.lostCaseCode) ?? 0, m.overallScore));
      map.set(m.foundCaseCode, Math.max(map.get(m.foundCaseCode) ?? 0, m.overallScore));
    }
    return map;
  }, [matches]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return cases.filter((c) => {
      if (typeFilter !== 'all' && c.reportType !== typeFilter) return false;
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.caseCode.toLowerCase().includes(q) ||
        c.itemName.toLowerCase().includes(q) ||
        c.generalLocation.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.color.toLowerCase().includes(q)
      );
    });
  }, [cases, debouncedSearch, typeFilter, categoryFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, typeFilter, categoryFilter, statusFilter]);

  const paginatedCases = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">CLASSIFIED CASE ARCHIVE</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Open &amp; Archived Dossiers
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Every submitted lost or found report becomes an indexed forensic dossier. Confidential traits remain sealed.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="cz-btn-primary px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
          >
            Report Lost Item
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="px-4 py-2 text-xs font-medium border border-white/15 bg-white/[0.02] text-[#F4F5F7] rounded-md hover:border-[#FFB547]/60 transition-colors cursor-pointer whitespace-nowrap"
          >
            Report Found Item
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-5 relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Case ID, object, color, or campus zone..."
            aria-label="Search case archive"
            className="w-full bg-[#101522] border border-white/10 rounded-md pl-9 pr-3 py-2 text-sm text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
          />
        </div>

        <div
          className="md:col-span-3 flex items-center bg-[#101522] border border-white/10 rounded-md p-1"
          role="group"
          aria-label="Filter by report type"
        >
          {(['all', 'lost', 'found'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={typeFilter === t}
              onClick={() => setTypeFilter(t)}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer capitalize ${
                typeFilter === t
                  ? 'bg-[#1D273B] text-[#F4F5F7]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="md:col-span-2 bg-[#101522] border border-white/10 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        >
          <option value="ALL">All Categories</option>
          {ITEM_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by case status"
          className="md:col-span-2 bg-[#101522] border border-white/10 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        >
          <option value="ALL">All Statuses</option>
          <option value="UNDER_INVESTIGATION">Under Investigation</option>
          <option value="MATCH_FOUND">Match Found</option>
          <option value="VERIFICATION">Verification</option>
          <option value="RESOLVED">Resolved</option>
        </select>
      </div>

      {/* Live Result Count */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono"
        aria-live="polite"
      >
        <span className="tabular-nums">
          Showing {paginatedCases.length} of {filtered.length} matching dossier
          {filtered.length === 1 ? '' : 's'}
        </span>
        {totalPages > 1 && (
          <span className="tabular-nums">
            Page {safePage} of {totalPages}
          </span>
        )}
      </div>

      {/* Case Grid */}
      {filtered.length === 0 ? (
        <div className="cz-surface p-12 rounded-md text-center space-y-3">
          <FolderOpen className="w-8 h-8 text-slate-500 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
            No matching dossiers found
          </h2>
          <p className="text-sm text-slate-400">
            Adjust your archive filters or file a new investigation report.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {paginatedCases.map((item) => {
              const topScore = matchScoreByCode.get(item.caseCode);
              return (
                <TiltCard3D
                  key={item.caseCode}
                  maxTilt={5}
                  glowColor="rgba(53, 214, 242, 0.14)"
                  className="cz-surface cz-surface-interactive rounded-lg overflow-hidden"
                >
                  <article className="flex flex-col h-full">
                    <div className="relative aspect-[16/10] bg-[#0B0F1A] overflow-hidden">
                      <EvidenceImage
                        src={item.photoUrl}
                        alt={item.itemName}
                        label={item.caseCode}
                        className="w-full h-full transition-transform duration-500 hover:scale-105"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0D1322] to-transparent" />
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="text-[#35D6F2] font-medium">{item.caseCode}</span>
                          <span
                            className={
                              item.status === 'RESOLVED'
                                ? 'text-emerald-400'
                                : item.status === 'MATCH_FOUND' || item.status === 'VERIFICATION'
                                  ? 'text-[#FFB547]'
                                  : 'text-slate-400'
                            }
                          >
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>

                        <h2 className="font-display text-base font-semibold text-[#F4F5F7] mt-1.5 leading-snug">
                          {item.itemName}
                        </h2>

                        <p className="text-xs text-slate-400 mt-1">
                          {item.reportType === 'lost' ? 'Lost' : 'Found'} · {item.category} ·{' '}
                          {item.generalLocation}
                        </p>

                        <p className="text-xs text-slate-300 mt-2.5 line-clamp-2 leading-relaxed">
                          {item.description}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {item.eventDate}
                          {topScore ? ` · ${Math.round(topScore)}% match` : ''}
                          {item.isDemo ? ' · Demo' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectCase(item)}
                          className="text-xs font-medium text-[#35D6F2] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Open Dossier
                        </button>
                      </div>
                    </div>
                  </article>
                </TiltCard3D>
              );
            })}
          </div>

          {totalPages > 1 && (
            <nav
              aria-label="Case archive pagination"
              className="flex items-center justify-between gap-3 pt-4 border-t border-white/8"
            >
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-white/12 bg-[#0E1422] text-xs font-medium text-slate-200 hover:border-[#35D6F2]/50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>

              <div className="flex items-center gap-1.5">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    aria-current={pageNum === safePage ? 'page' : undefined}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`w-8 h-8 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                      pageNum === safePage
                        ? 'bg-[#35D6F2] text-[#060911] font-bold'
                        : 'bg-[#0E1422] border border-white/10 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-white/12 bg-[#0E1422] text-xs font-medium text-slate-200 hover:border-[#35D6F2]/50 disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

