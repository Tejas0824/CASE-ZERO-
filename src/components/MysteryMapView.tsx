import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Search, Shield, MapPin } from 'lucide-react';
import { ITEM_CATEGORIES } from '../utils/investigation.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

interface MysteryMapViewProps {
  cases: CaseRecordDTO[];
  onSelectCase: (dossier: CaseRecordDTO) => void;
}

export function MysteryMapView({ cases, onSelectCase }: MysteryMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found' | 'resolved'>('all');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (typeFilter === 'resolved' && c.status !== 'RESOLVED') return false;
      if (typeFilter === 'lost' && (c.reportType !== 'lost' || c.status === 'RESOLVED')) return false;
      if (typeFilter === 'found' && (c.reportType !== 'found' || c.status === 'RESOLVED')) return false;
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        c.generalLocation.toLowerCase().includes(q) ||
        c.itemName.toLowerCase().includes(q) ||
        c.caseCode.toLowerCase().includes(q)
      );
    });
  }, [cases, typeFilter, categoryFilter, searchQuery]);

  // Compute campus hotspots
  const hotspots = useMemo(() => {
    const counts = new Map<string, { name: string; count: number; lat: number; lng: number }>();
    for (const c of filteredCases) {
      const prev = counts.get(c.generalLocation);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(c.generalLocation, {
          name: c.generalLocation,
          count: 1,
          lat: c.publicLat,
          lng: c.publicLng,
        });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [filteredCases]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [1.2978, 103.7745],
      zoom: 16,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      className: 'cz-dark-tiles',
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Render investigation hotspot rings where >= 2 reports cluster
    for (const spot of hotspots) {
      if (spot.count >= 2) {
        L.circle([spot.lat, spot.lng], {
          radius: 150,
          color: '#FFB547',
          weight: 1,
          dashArray: '4 4',
          fillColor: '#FFB547',
          fillOpacity: 0.08,
        }).addTo(group);
      }
    }

    // Render privacy-obfuscated public markers
    for (const item of filteredCases) {
      const color =
        item.status === 'RESOLVED'
          ? '#10B981'
          : item.reportType === 'lost'
            ? '#FF5263'
            : '#35D6F2';

      // Privacy zone circle (~95m radius)
      L.circle([item.publicLat, item.publicLng], {
        radius: 85,
        color,
        weight: 1,
        opacity: 0.4,
        fillColor: color,
        fillOpacity: 0.1,
      }).addTo(group);

      const marker = L.circleMarker([item.publicLat, item.publicLng], {
        radius: 7,
        color: '#090B12',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      }).addTo(group);

      marker.on('click', () => {
        setSelectedCode(item.caseCode);
      });

      marker.bindTooltip(`${item.caseCode} · ${item.itemName}`, {
        direction: 'top',
        offset: [0, -8],
      });
    }
  }, [filteredCases, hotspots]);

  const activeCase = useMemo(
    () => cases.find((c) => c.caseCode === selectedCode) ?? null,
    [cases, selectedCode],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">SPATIAL INTELLIGENCE GRID</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            The Mystery Map
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Live OpenStreetMap campus view showing lost reports, found evidence, hotspots, and recovery zones.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Shield className="w-4 h-4 text-[#8B6CFF] shrink-0" />
          <span>Public pins are offset ~100m to protect sensitive belongings</span>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-4 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search campus building, zone, or case..."
            aria-label="Search mystery map locations"
            className="w-full bg-[#101522] border border-white/10 rounded-md pl-9 pr-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
          />
        </div>

        <div className="md:col-span-5 flex items-center bg-[#101522] border border-white/10 rounded-md p-1">
          {(['all', 'lost', 'found', 'resolved'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setTypeFilter(mode)}
              className={`flex-1 py-1.5 text-xs font-medium rounded capitalize transition-colors cursor-pointer ${
                typeFilter === mode
                  ? 'bg-[#1D273B] text-[#F4F5F7]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter map by category"
          className="md:col-span-3 bg-[#101522] border border-white/10 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-[#35D6F2]"
        >
          <option value="ALL">All Categories</option>
          {ITEM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Map + Zone Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 space-y-3">
          <div
            ref={mapContainerRef}
            data-testid="mystery-map-container"
            className="w-full h-[460px] rounded-lg border border-white/12 overflow-hidden z-0"
          />

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FF5263] inline-block" />
              Lost Report
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#35D6F2] inline-block" />
              Found Evidence
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FFB547] inline-block" />
              Hotspot Cluster
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
              Recovered
            </span>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          {activeCase && (
            <div className="cz-surface p-4 rounded-md border border-[#35D6F2]/40 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[#35D6F2]">{activeCase.caseCode}</span>
                <span className="text-slate-400">{activeCase.reportType.toUpperCase()}</span>
              </div>
              <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
                {activeCase.itemName}
              </h2>
              <p className="text-xs text-slate-300">{activeCase.generalLocation}</p>
              <p className="text-xs text-slate-400 line-clamp-2">{activeCase.description}</p>
              <button
                type="button"
                onClick={() => onSelectCase(activeCase)}
                className="w-full mt-1 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] cursor-pointer"
              >
                Inspect Full Case Dossier
              </button>
            </div>
          )}

          <div className="cz-surface p-4 rounded-md space-y-3">
            <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
              Campus Investigation Hotspots
            </h2>
            <div className="space-y-2">
              {hotspots.map((spot) => (
                <button
                  key={spot.name}
                  type="button"
                  onClick={() => {
                    mapRef.current?.flyTo([spot.lat, spot.lng], 17, { duration: 0.6 });
                  }}
                  className="w-full text-left p-2.5 rounded bg-[#0C101B] border border-white/8 hover:border-[#35D6F2]/40 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="text-xs text-slate-200 flex items-center gap-2 truncate">
                    <MapPin className="w-3.5 h-3.5 text-[#FFB547] shrink-0" />
                    <span className="truncate">{spot.name}</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                    {spot.count} {spot.count === 1 ? 'case' : 'cases'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
