import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, Compass, FolderKanban, Shield, Eye, Network, Lock, Activity } from 'lucide-react';
import { OrionCore } from './OrionCore.tsx';
import { EvidenceImage } from './EvidenceImage.tsx';
import { AudioControlButton } from './AudioControlButton.tsx';
import { audioEngine } from '../lib/audioEngine.ts';

interface CinematicIntroProps {
  onEnterWorkspace: (initialTab?: string) => void;
  stats: {
    totalCases: number;
    activeMatches: number;
    resolvedCases: number;
  };
}

const BOOT_LINES = [
  'INITIALISING CASE ZERO SYSTEM...',
  'CONNECTING TO INVESTIGATION NETWORK...',
  'SCANNING UNRESOLVED CASES...',
];

const DIVISIONS = [
  {
    code: '01',
    name: 'SPECTRA',
    role: 'Visual Intelligence',
    desc: 'Extracts color profiles, geometry, visible wear marks, photo clarity, and multimodal embeddings from evidence uploads.',
    icon: Eye,
    accent: 'text-[#35D6F2]',
  },
  {
    code: '02',
    name: 'NEXUS',
    role: 'Case Connection Intelligence',
    desc: 'Cross-correlates lost and found dossiers across visual embeddings, semantic descriptions, campus proximity, and timestamps.',
    icon: Network,
    accent: 'text-[#FFB547]',
  },
  {
    code: '03',
    name: 'SENTINEL',
    role: 'Identity & Ownership Verification',
    desc: 'Generates private ownership challenges from sealed traits, evaluates claims, flags anomalies, and enforces admin release gates.',
    icon: Lock,
    accent: 'text-[#8B6CFF]',
  },
  {
    code: '04',
    name: 'PULSE',
    role: 'Recovery Operations',
    desc: 'Dispatches real-time match notifications, logs recovery timelines, awards Detective Academy XP, and seals solved cases.',
    icon: Activity,
    accent: 'text-[#35D6F2]',
  },
];

export function CinematicIntro({ onEnterWorkspace, stats }: CinematicIntroProps) {
  const [typedLines, setTypedLines] = useState<string[]>(['']);
  const [bootComplete, setBootComplete] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('cz_intro_seen') === '1';
    } catch {
      return false;
    }
  });
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  const finishBoot = () => {
    try {
      window.sessionStorage.setItem('cz_intro_seen', '1');
    } catch {
      // Ignore storage errors
    }
    setBootComplete(true);
  };

  useEffect(() => {
    if (bootComplete) return;

    let lineIdx = 0;
    let charIdx = 0;
    let timerId = 0;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const targetLine = BOOT_LINES[lineIdx];
      if (!targetLine) {
        timerId = window.setTimeout(() => {
          if (!cancelled) finishBoot();
        }, 160);
        return;
      }

      if (charIdx < targetLine.length) {
        const nextChar = targetLine.charCodeAt(charIdx);
        charIdx = Math.min(targetLine.length, charIdx + 3);
        setTypedLines((prev) => {
          const next = [...prev];
          next[lineIdx] = targetLine.slice(0, charIdx);
          return next;
        });
        audioEngine.playTerminalKey(charIdx, nextChar);
        timerId = window.setTimeout(tick, 14);
      } else {
        audioEngine.playTerminalLineComplete();
        lineIdx += 1;
        charIdx = 0;
        if (lineIdx < BOOT_LINES.length) {
          setTypedLines((prev) => [...prev, '']);
          timerId = window.setTimeout(tick, 75);
        } else {
          timerId = window.setTimeout(() => {
            if (!cancelled) finishBoot();
          }, 180);
        }
      }
    };

    timerId = window.setTimeout(tick, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [bootComplete]);

  const completedChars = typedLines.reduce((sum, l) => sum + l.length, 0);
  const totalChars = BOOT_LINES.reduce((sum, l) => sum + l.length, 0);
  const bootProgressPct = Math.min(100, Math.max(8, Math.round((completedChars / totalChars) * 100)));

  return (
    <div className="min-h-screen bg-[#090B12] text-[#F4F5F7] relative overflow-x-hidden cz-grid-backdrop">
      {/* Subtle Top Controls Bar (3-zone Top Bar Contract) */}
      <header className="relative z-30 max-w-[1360px] mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b border-white/8">
        <span className="font-display text-lg font-bold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0">
          CASE ZERO
        </span>

        <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300" aria-label="Primary landing navigation">
          <button
            type="button"
            onClick={() => setShowHowItWorks((v) => !v)}
            className="hover:text-[#F4F5F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => onEnterWorkspace('archive')}
            className="hover:text-[#F4F5F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Case Archive
          </button>
          <button
            type="button"
            onClick={() => onEnterWorkspace('evidence')}
            className="hover:text-[#F4F5F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Evidence Wall
          </button>
          <button
            type="button"
            onClick={() => onEnterWorkspace('map')}
            className="hover:text-[#F4F5F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Mystery Map
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <AudioControlButton />
          <button
            type="button"
            onClick={() => onEnterWorkspace('home')}
            className="px-4 py-2 text-xs font-semibold bg-[#35D6F2] text-[#090B12] rounded-md hover:bg-[#5ce0f6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Enter Command Deck
          </button>
        </div>
      </header>

      <AnimatePresence mode="wait">
        {!bootComplete ? (
          <motion.section
            key="boot-sequence"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35 } }}
            className="min-h-[calc(100vh-80px)] flex flex-col items-center justify-center px-6"
          >
            <div className="w-full max-w-lg border border-white/10 bg-[#0D111C] p-8 rounded-lg">
              <div className="flex items-center justify-between mb-6 pb-4 border-b border-white/8">
                <div className="flex items-center gap-3">
                  <OrionCore size="sm" active />
                  <div>
                    <p className="font-mono text-xs text-[#35D6F2] tracking-wider">CASE ZERO TERMINAL</p>
                    <p className="text-xs text-slate-400">The Lost World Network</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={finishBoot}
                  className="text-xs font-medium text-slate-300 hover:text-[#35D6F2] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  Skip Intro
                </button>
              </div>

              <div className="space-y-3 font-mono text-sm min-h-[104px]">
                {typedLines.map((line, i) => {
                  const isActiveLine = i === typedLines.length - 1;
                  return (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.2 }}
                      className={`flex items-center gap-2.5 ${
                        isActiveLine ? 'text-[#F4F5F7]' : 'text-slate-400'
                      }`}
                    >
                      <span className="text-[#35D6F2] text-xs">{String(i + 1).padStart(2, '0')}</span>
                      <span>
                        {line}
                        {isActiveLine && (
                          <span
                            aria-hidden="true"
                            className="inline-block w-2 h-3.5 bg-[#35D6F2] align-middle ml-1 animate-pulse"
                          />
                        )}
                      </span>
                    </motion.div>
                  );
                })}
              </div>

              <div className="mt-6 h-1 w-full bg-white/8 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: '8%' }}
                  animate={{ width: `${bootProgressPct}%` }}
                  transition={{ duration: 0.15 }}
                  className="h-full bg-[#35D6F2]"
                />
              </div>
            </div>
          </motion.section>
        ) : (
          <motion.main
            key="cinematic-hero"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="max-w-[1360px] mx-auto px-6 pt-10 pb-20"
          >
            {/* Main Hero Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              {/* Left Narrative & Primary Actions */}
              <div className="lg:col-span-6 flex flex-col justify-between py-2">
                <div>
                  <p className="text-xs font-mono tracking-[0.14em] text-[#35D6F2] mb-4">
                    THE WORLD FORGETS. WE INVESTIGATE.
                  </p>

                  <h1 className="font-display text-4xl sm:text-5xl xl:text-[3.6rem] font-bold leading-[1.06] tracking-tight text-[#F4F5F7] max-w-xl">
                    Nothing is lost.
                    <br />
                    Until we stop looking.
                  </h1>

                  <p className="mt-6 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                    Welcome to the world&apos;s first interactive AI-powered recovery investigation universe.
                    Every missing object opens a classified dossier; every found clue activates ORION across
                    four autonomous intelligence divisions.
                  </p>

                  <p className="mt-3 text-sm text-slate-400">
                    Every object has a past. Every clue leads somewhere.
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-3.5">
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('home')}
                      className="inline-flex items-center gap-2.5 px-6 py-3 bg-[#35D6F2] text-[#090B12] font-semibold text-sm rounded-md hover:bg-[#5ce0f6] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Enter the Investigation
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowHowItWorks((v) => !v)}
                      className="inline-flex items-center gap-2 px-5 py-3 border border-white/15 bg-white/[0.03] text-[#F4F5F7] font-medium text-sm rounded-md hover:border-[#35D6F2]/50 hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Compass className="w-4 h-4 text-[#FFB547]" />
                      Discover How It Works
                    </button>

                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('archive')}
                      className="inline-flex items-center gap-2 px-5 py-3 border border-white/10 text-slate-200 font-medium text-sm rounded-md hover:border-white/30 hover:text-[#F4F5F7] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FolderKanban className="w-4 h-4 text-slate-400" />
                      Explore Case Archive
                    </button>
                  </div>
                </div>

                {/* Grounded Live Network Figures (Unboxed Typographic Strip) */}
                <div className="mt-10 pt-6 border-t border-white/10 grid grid-cols-3 gap-6">
                  <div>
                    <p className="font-mono text-2xl font-semibold text-[#F4F5F7] tabular-nums">
                      {stats.totalCases}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">Logged Campus Dossiers</p>
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-semibold text-[#FFB547] tabular-nums">
                      {stats.activeMatches}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">NEXUS Cross-Matches</p>
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-semibold text-[#35D6F2] tabular-nums">
                      {stats.resolvedCases}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">Confirmed Recoveries</p>
                  </div>
                </div>
              </div>

              {/* Right Floating Investigation Desk Visual */}
              <div className="lg:col-span-6 relative">
                <div className="relative h-full min-h-[420px] rounded-lg overflow-hidden border border-white/12 bg-[#0E1320]">
                  <EvidenceImage
                    src="/src/assets/images/hero_investigation_desk_1796892378467.jpg"
                    alt="CASE ZERO floating investigation desk with holographic campus blueprint and evidence dossiers"
                    className="w-full h-full min-h-[420px]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#090B12] via-[#090B12]/35 to-transparent" />

                  {/* Top-left ORION Scanner Overlay */}
                  <div className="absolute top-4 left-4 cz-glass px-3.5 py-2.5 rounded-md flex items-center gap-3">
                    <OrionCore size="sm" active />
                    <div>
                      <p className="text-xs font-semibold text-[#F4F5F7]">ORION Visual Scanner</p>
                      <p className="text-[11px] font-mono text-slate-300">
                        4 Divisions Ready · Campus Grid Active
                      </p>
                    </div>
                  </div>

                  {/* Bottom Floating Classified Dossier Preview */}
                  <div className="absolute bottom-4 left-4 right-4 cz-glass p-4 rounded-md">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <EvidenceImage
                          src="/src/assets/images/evidence_silver_watch_1796892381738.jpg"
                          alt="Brushed steel wristwatch evidence preview"
                          className="w-16 h-12 rounded shrink-0 border border-white/15"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px] font-mono text-[#FFB547]">
                            <span>CZ-2026-0001</span>
                            <span aria-hidden="true">·</span>
                            <span>94% NEXUS MATCH</span>
                          </div>
                          <p className="text-sm font-semibold text-[#F4F5F7] truncate">
                            Brushed Steel Minimalist Watch
                          </p>
                          <p className="text-xs text-slate-300 truncate">
                            Main Auditorium &amp; Plaza · Linked with CZ-2026-0005
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEnterWorkspace('evidence')}
                        className="px-3.5 py-2 text-xs font-medium border border-[#35D6F2]/40 text-[#35D6F2] rounded hover:bg-[#35D6F2]/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Inspect on Wall
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Discover How It Works — 4 Intelligence Divisions Architecture */}
            {showHowItWorks && (
              <motion.section
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-14 pt-10 border-t border-white/10"
              >
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                  <div>
                    <p className="text-xs font-mono text-[#FFB547] tracking-wider mb-2">
                      MULTI-AGENT INVESTIGATION PIPELINE
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7]">
                      Four Specialized Intelligence Divisions
                    </h2>
                  </div>
                  <p className="text-sm text-slate-400 max-w-md">
                    Every filed report triggers real server-side Gemini analysis, embedding similarity
                    scoring, sealed ownership challenges, and custodian verification.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                  {DIVISIONS.map((div) => {
                    const Icon = div.icon;
                    return (
                      <div key={div.name} className="cz-surface p-5 rounded-md flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-4">
                            <span className="font-mono text-xs text-slate-400">
                              Division {div.code}
                            </span>
                            <Icon className={`w-4 h-4 ${div.accent}`} />
                          </div>
                          <h3 className="font-display text-lg font-semibold text-[#F4F5F7]">
                            {div.name}
                          </h3>
                          <p className="text-xs text-slate-400 mt-0.5">{div.role}</p>
                          <p className="text-sm text-slate-300 leading-relaxed mt-3">{div.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-8 flex items-center justify-between flex-wrap gap-4 border-t border-white/8 pt-6">
                  <div className="flex items-center gap-2.5 text-sm text-slate-300">
                    <Shield className="w-4 h-4 text-[#35D6F2]" />
                    <span>
                      Exact locations of sensitive items are obfuscated on public maps, and private owner traits are never disclosed to finders or claimants.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace('home')}
                    className="px-5 py-2.5 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Launch Command Deck
                  </button>
                </div>
              </motion.section>
            )}
          </motion.main>
        )}
      </AnimatePresence>
    </div>
  );
}
