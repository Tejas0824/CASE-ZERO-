import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Compass,
  Cpu,
  Eye,
  FolderKanban,
  Lock,
  MapPin,
  Network,
  Activity,
  Radar,
  Shield,
  Sparkles,
} from 'lucide-react';
import { OrionCore } from './OrionCore.tsx';
import { EvidenceImage } from './EvidenceImage.tsx';
import { AudioControlButton } from './AudioControlButton.tsx';
import { CinematicScene3D, type Scene3DMode } from './CinematicScene3D.tsx';
import { TiltCard3D } from './TiltCard3D.tsx';
import { audioEngine } from '../lib/audioEngine.ts';

gsap.registerPlugin(ScrollTrigger);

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
    desc: 'Extracts color profiles, surface geometry, visible wear marks, and multimodal embeddings directly from evidence photographs.',
    icon: Eye,
    accent: 'text-[#35D6F2]',
    glow: 'rgba(53, 214, 242, 0.16)',
  },
  {
    code: '02',
    name: 'NEXUS',
    role: 'Case Connection Intelligence',
    desc: 'Cross-correlates lost and found dossiers across visual embeddings, semantic traits, spatial proximity, and recovery timestamps.',
    icon: Network,
    accent: 'text-[#FFB547]',
    glow: 'rgba(255, 181, 71, 0.15)',
  },
  {
    code: '03',
    name: 'SENTINEL',
    role: 'Identity & Ownership Verification',
    desc: 'Generates private ownership challenges from sealed traits, scores verification responses, and enforces custodian release gates.',
    icon: Lock,
    accent: 'text-[#8B6CFF]',
    glow: 'rgba(139, 108, 255, 0.16)',
  },
  {
    code: '04',
    name: 'PULSE',
    role: 'Recovery Operations',
    desc: 'Dispatches real-time match alerts, coordinates Gmail handovers, logs recovery milestones, and awards Detective Academy XP.',
    icon: Activity,
    accent: 'text-emerald-400',
    glow: 'rgba(52, 211, 153, 0.15)',
  },
];

const SPATIAL_MODULES = [
  {
    tab: 'evidence',
    kicker: 'Interactive Investigation Board',
    title: 'Evidence Wall & NEXUS Threads',
    desc: 'Inspect cross-linked evidence photographs, confidence percentages, and visual correlation threads across every open case.',
    image: '/src/assets/images/hero_investigation_desk_1796892378467.jpg',
    actionLabel: 'Open Evidence Wall',
    icon: Network,
  },
  {
    tab: 'hyderabad-map',
    kicker: 'Photorealistic 3D Google Maps Grid',
    title: 'Hyderabad 3D City Map',
    desc: 'Fly over HITEC City, Gachibowli, Charminar, Banjara Hills, and major transit hubs in interactive 3D with aerial orbit controls and live place discovery.',
    image: '/src/assets/images/evidence_silver_watch_1796892381738.jpg',
    actionLabel: 'Explore 3D City Map',
    icon: MapPin,
  },
  {
    tab: 'orion',
    kicker: 'Central Multimodal Orchestrator',
    title: 'ORION AI Investigation Hub',
    desc: 'Describe missing belongings in natural language or attach a photograph to search every dossier with real-time Gemini intelligence.',
    image: '/src/assets/images/evidence_camera_lens_1796892385087.jpg',
    actionLabel: 'Launch ORION Hub',
    icon: Cpu,
  },
];

function GsapScrollController({ scopeRef }: { scopeRef: React.RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    if (!scopeRef.current) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = gsap.context(() => {
      const heroItems = scopeRef.current?.querySelectorAll('.gsap-hero-stagger');
      if (heroItems && heroItems.length > 0) {
        gsap.from(heroItems, {
          y: 20,
          opacity: 0,
          duration: 0.68,
          stagger: 0.075,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        });
      }

      gsap.utils.toArray<HTMLElement>('.gsap-reveal-section').forEach((section) => {
        const targets = section.querySelectorAll('.gsap-reveal-item');
        if (targets.length === 0) return;
        gsap.from(targets, {
          y: 26,
          opacity: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: section,
            start: 'top 88%',
            once: true,
          },
        });
      });
    }, scopeRef);

    return () => ctx.revert();
  }, [scopeRef]);

  return null;
}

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

  const [sceneMode, setSceneMode] = useState<Scene3DMode>('orbit');
  const [scanPulseCount, setScanPulseCount] = useState(0);
  const [scrolledHeader, setScrolledHeader] = useState(false);

  const pageScopeRef = useRef<HTMLDivElement | null>(null);

  const finishBoot = () => {
    try {
      window.sessionStorage.setItem('cz_intro_seen', '1');
    } catch {
      // Ignore storage errors
    }
    setBootComplete(true);
  };

  // Cinematic terminal typing sequence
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
        }, 140);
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
          timerId = window.setTimeout(tick, 70);
        } else {
          timerId = window.setTimeout(() => {
            if (!cancelled) finishBoot();
          }, 160);
        }
      }
    };

    timerId = window.setTimeout(tick, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [bootComplete]);

  // Track scroll depth for header elevation
  useEffect(() => {
    const onScroll = () => {
      setScrolledHeader(window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const completedChars = typedLines.reduce((sum, l) => sum + l.length, 0);
  const totalChars = BOOT_LINES.reduce((sum, l) => sum + l.length, 0);
  const bootProgressPct = Math.min(100, Math.max(8, Math.round((completedChars / totalChars) * 100)));

  const handleTriggerPulse = () => {
    setScanPulseCount((c) => c + 1);
    audioEngine.playUiClick('confirm');
  };

  const scrollToSection = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      ref={pageScopeRef}
      className="min-h-screen bg-[#060911] text-[#F4F5F7] relative overflow-x-hidden"
    >
      {/* Persistent Full-Viewport Interactive Three.js 3D Stage */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <CinematicScene3D
          mode={sceneMode}
          scanPulseCount={scanPulseCount}
          className="w-full h-full"
        />
        {/* Measured contrast scrim so left hero narrative & mobile text always exceed WCAG AA */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[#060911]/45 lg:bg-transparent"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#060911]/92 via-[#060911]/55 to-[#060911]/25"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#060911]/60 via-transparent to-[#060911]"
        />
      </div>

      {/* Top Navigation Bar (Strict 3-Zone Contract, WebGL-safe surface) */}
      <header
        className={`sticky top-0 z-40 transition-colors duration-200 border-b ${
          scrolledHeader
            ? 'bg-[#060911]/95 border-white/12 shadow-[0_12px_36px_rgba(0,0,0,0.65)]'
            : 'bg-[#060911]/72 border-white/8'
        }`}
      >
        <div className="max-w-[1360px] mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="font-display text-lg font-bold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0 cursor-pointer"
          >
            CASE ZERO
          </button>

          <nav
            className="hidden md:flex items-center gap-7 text-sm text-slate-300"
            aria-label="Primary landing navigation"
          >
            <button
              type="button"
              onClick={() => scrollToSection('intelligence-divisions')}
              className="hover:text-[#35D6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('archive')}
              className="hover:text-[#35D6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Case Archive
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('evidence')}
              className="hover:text-[#35D6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Evidence Wall
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('hyderabad-map')}
              className="hover:text-[#35D6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Hyderabad 3D Map
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('safe-relay')}
              className="hover:text-[#35D6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Safe Relay
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <AudioControlButton />
            <button
              type="button"
              onClick={() => onEnterWorkspace('home')}
              className="cz-btn-primary px-4 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enter Command Deck
            </button>
          </div>
        </div>
      </header>

      <div className="relative z-10">
        <AnimatePresence mode="wait">
          {!bootComplete ? (
            <motion.section
              key="boot-sequence"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.3 } }}
              className="min-h-[calc(100vh-4rem)] flex flex-col items-center justify-center px-6"
            >
              <div className="w-full max-w-lg cz-glass-stage p-8 rounded-lg">
                <div className="flex items-center justify-between mb-6 pb-4 border-b border-white/10">
                  <div className="flex items-center gap-3">
                    <OrionCore size="sm" active />
                    <div>
                      <p className="font-mono text-xs text-[#35D6F2] tracking-wider">
                        CASE ZERO TERMINAL
                      </p>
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
                        transition={{ duration: 0.18 }}
                        className={`flex items-center gap-2.5 ${
                          isActiveLine ? 'text-[#F4F5F7]' : 'text-slate-400'
                        }`}
                      >
                        <span className="text-[#35D6F2] text-xs">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span>
                          {line}
                          {isActiveLine && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-2 h-3.5 bg-[#35D6F2] align-middle ml-1"
                            />
                          )}
                        </span>
                      </motion.div>
                    );
                  })}
                </div>

                <div className="mt-6 h-1 w-full bg-white/10 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: '8%' }}
                    animate={{ width: `${bootProgressPct}%` }}
                    transition={{ duration: 0.15 }}
                    className="h-full bg-gradient-to-r from-[#2563EB] to-[#35D6F2]"
                  />
                </div>
              </div>
            </motion.section>
          ) : (
            <motion.main
              key="cinematic-hero"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4 }}
            >
              <GsapScrollController scopeRef={pageScopeRef} />
              {/* ===============================================================
                  SECTION 1: FULL-VIEWPORT 3D CINEMATIC HERO STAGE
                 =============================================================== */}
              <section className="min-h-[calc(100vh-4rem)] max-w-[1360px] mx-auto px-5 sm:px-6 pt-10 pb-12 flex flex-col justify-between">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center my-auto py-4">
                  {/* Left Narrative & Primary Actions */}
                  <div className="lg:col-span-7 space-y-6">
                    <p className="gsap-hero-stagger text-xs font-mono tracking-[0.16em] text-[#35D6F2]">
                      THE WORLD FORGETS. WE INVESTIGATE.
                    </p>

                    <h1 className="gsap-hero-stagger font-display text-4xl sm:text-5xl xl:text-[3.9rem] font-bold leading-[1.04] tracking-tight text-[#F4F5F7] max-w-2xl">
                      Nothing is lost.
                      <br />
                      <span className="bg-gradient-to-r from-[#F4F5F7] via-[#CFEFFD] to-[#35D6F2] bg-clip-text text-transparent">
                        Until we stop looking.
                      </span>
                    </h1>

                    <p className="gsap-hero-stagger text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                      Welcome to an interactive AI-powered recovery investigation universe. Every
                      missing belonging opens a forensic dossier; every found clue activates ORION
                      across four autonomous intelligence divisions.
                    </p>

                    <p className="gsap-hero-stagger text-sm text-slate-400">
                      Every object has a past. Every clue leads somewhere.
                    </p>

                    {/* Primary & Secondary Actions */}
                    <div className="gsap-hero-stagger pt-2 flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={() => onEnterWorkspace('home')}
                        data-audio-variant="confirm"
                        className="cz-btn-primary inline-flex items-center gap-2.5 px-6 py-3 font-semibold text-sm rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Enter the Investigation
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => scrollToSection('intelligence-divisions')}
                        className="inline-flex items-center gap-2 px-5 py-3 border border-white/15 bg-[#0C1220]/85 text-[#F4F5F7] font-medium text-sm rounded-md hover:border-[#35D6F2]/55 hover:bg-[#111A2E] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Compass className="w-4 h-4 text-[#FFB547]" />
                        Discover How It Works
                      </button>

                      <button
                        type="button"
                        onClick={() => onEnterWorkspace('archive')}
                        className="inline-flex items-center gap-2 px-5 py-3 border border-white/12 bg-[#090D18]/80 text-slate-200 font-medium text-sm rounded-md hover:border-white/30 hover:text-[#F4F5F7] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FolderKanban className="w-4 h-4 text-slate-400" />
                        Explore Case Archive
                      </button>
                    </div>

                    {/* Grounded Live PostgreSQL Network Figures */}
                    <div className="gsap-hero-stagger pt-7 mt-4 border-t border-white/10 grid grid-cols-3 gap-6 max-w-xl">
                      <div>
                        <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#F4F5F7] tabular-nums">
                          {stats.totalCases}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">Logged Dossiers</p>
                      </div>
                      <div>
                        <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#FFB547] tabular-nums">
                          {stats.activeMatches}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">NEXUS Cross-Matches</p>
                      </div>
                      <div>
                        <p className="font-mono text-2xl sm:text-3xl font-semibold text-[#35D6F2] tabular-nums">
                          {stats.resolvedCases}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">Confirmed Recoveries</p>
                      </div>
                    </div>
                  </div>

                  {/* Right Side: Unobstructed 3D ORION Stage + Compact Bottom Case Spotlight */}
                  <div className="lg:col-span-5 flex flex-col justify-end min-h-[260px] lg:min-h-[480px]">
                    <div className="gsap-hero-stagger mt-auto">
                      <TiltCard3D
                        maxTilt={5}
                        glowColor="rgba(53, 214, 242, 0.16)"
                        className="cz-glass-stage rounded-lg p-4"
                      >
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
                                <span>94% NEXUS Match</span>
                              </div>
                              <p className="text-sm font-semibold text-[#F4F5F7] truncate mt-0.5">
                                Brushed Steel Minimalist Watch
                              </p>
                              <p className="text-xs text-slate-400 truncate">
                                Main Auditorium Plaza · Linked with CZ-2026-0005
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => onEnterWorkspace('evidence')}
                            className="px-3.5 py-2 text-xs font-medium border border-[#35D6F2]/40 text-[#35D6F2] rounded-md hover:bg-[#35D6F2]/12 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Inspect Wall
                          </button>
                        </div>
                      </TiltCard3D>
                    </div>
                  </div>
                </div>

                {/* Unified Compact Bottom 3D Stage Dock & Scroll Affordance */}
                <div className="gsap-hero-stagger pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-white/8">
                  <div
                    className="inline-flex flex-wrap items-center gap-1.5 cz-glass-stage px-2.5 py-1.5 rounded-lg"
                    aria-label="3D spatial scene controls"
                  >
                    <span className="px-2 text-[11px] font-mono text-slate-400 whitespace-nowrap">
                      ORION 3D Core
                    </span>
                    <span className="h-3.5 w-px bg-white/12" aria-hidden="true" />
                    {(
                      [
                        ['orbit', 'Orbit'],
                        ['scan', 'Active Scan'],
                        ['deep', 'Close-Up'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSceneMode(id)}
                        className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          sceneMode === id
                            ? 'bg-[#35D6F2]/18 text-[#35D6F2]'
                            : 'text-slate-300 hover:text-[#F4F5F7]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="h-3.5 w-px bg-white/12" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={handleTriggerPulse}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-[#FFB547] hover:bg-[#FFB547]/12 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Radar className="w-3.5 h-3.5" />
                      Pulse Scan
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => scrollToSection('intelligence-divisions')}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Scroll to Explore Architecture</span>
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              </section>

              {/* ===============================================================
                  SECTION 2: GSAP SCROLL-TRIGGERED INTELLIGENCE DIVISIONS
                 =============================================================== */}
              <section
                id="intelligence-divisions"
                className="gsap-reveal-section relative bg-gradient-to-b from-[#060911]/82 via-[#070B14]/94 to-[#060911]/95 border-t border-white/8 py-20"
              >
                <div className="max-w-[1360px] mx-auto px-5 sm:px-6 space-y-12">
                  <div className="gsap-reveal-item flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                    <div className="max-w-2xl">
                      <p className="text-xs font-mono text-[#FFB547] tracking-[0.14em] mb-2">
                        MULTI-AGENT INVESTIGATION PIPELINE
                      </p>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F5F7] leading-tight">
                        Four Specialized Intelligence Divisions
                      </h2>
                    </div>
                    <p className="text-sm sm:text-base text-slate-400 max-w-md leading-relaxed">
                      Every filed report triggers real server-side Gemini analysis, embedding
                      similarity scoring, sealed ownership challenges, and custodian verification.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                    {DIVISIONS.map((div) => {
                      const Icon = div.icon;
                      return (
                        <div key={div.name} className="gsap-reveal-item h-full">
                          <TiltCard3D
                            maxTilt={6}
                            glowColor={div.glow}
                            className="cz-surface cz-surface-interactive rounded-lg p-6 h-full flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-5">
                                <span className="font-mono text-xs text-slate-400">
                                  Division {div.code}
                                </span>
                                <Icon className={`w-4 h-4 ${div.accent}`} />
                              </div>
                              <h3 className="font-display text-xl font-semibold text-[#F4F5F7]">
                                {div.name}
                              </h3>
                              <p className="text-xs text-slate-400 mt-1">{div.role}</p>
                              <p className="text-sm text-slate-300 leading-relaxed mt-4">
                                {div.desc}
                              </p>
                            </div>
                          </TiltCard3D>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* ===============================================================
                  SECTION 3: INTERACTIVE SPATIAL MODULES & GALLERY SHOWCASE
                 =============================================================== */}
              <section
                id="spatial-capabilities"
                className="gsap-reveal-section relative bg-[#060911]/95 border-t border-white/8 py-20"
              >
                <div className="max-w-[1360px] mx-auto px-5 sm:px-6 space-y-12">
                  <div className="gsap-reveal-item flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                    <div className="max-w-2xl">
                      <p className="text-xs font-mono text-[#35D6F2] tracking-[0.14em] mb-2">
                        CONNECTED RECOVERY WORKSPACE
                      </p>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F5F7] leading-tight">
                        Geospatial Intelligence &amp; Forensic Tools
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('home')}
                      className="inline-flex items-center gap-2 text-sm font-medium text-[#35D6F2] hover:text-[#6de4f8] transition-colors cursor-pointer whitespace-nowrap self-start lg:self-auto"
                    >
                      <span>Open Full Command Deck</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {SPATIAL_MODULES.map((mod) => {
                      const Icon = mod.icon;
                      return (
                        <div key={mod.tab} className="gsap-reveal-item h-full">
                          <TiltCard3D
                            maxTilt={5}
                            glowColor="rgba(53, 214, 242, 0.14)"
                            className="cz-surface cz-surface-interactive rounded-lg overflow-hidden h-full flex flex-col"
                          >
                            <div className="relative aspect-[16/10] overflow-hidden bg-[#0A0E18]">
                              <EvidenceImage
                                src={mod.image}
                                alt={mod.title}
                                className="w-full h-full transition-transform duration-500 hover:scale-105"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-[#0B101C] via-[#0B101C]/25 to-transparent" />
                            </div>

                            <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
                              <div>
                                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                                  <span>{mod.kicker}</span>
                                  <Icon className="w-4 h-4 text-[#35D6F2] shrink-0" />
                                </div>
                                <h3 className="font-display text-xl font-semibold text-[#F4F5F7] mt-2">
                                  {mod.title}
                                </h3>
                                <p className="text-sm text-slate-300 leading-relaxed mt-2.5">
                                  {mod.desc}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => onEnterWorkspace(mod.tab)}
                                className="inline-flex items-center justify-between w-full px-4 py-2.5 rounded-md border border-white/12 bg-white/[0.02] text-xs font-medium text-[#F4F5F7] hover:border-[#35D6F2]/50 hover:text-[#35D6F2] transition-colors cursor-pointer"
                              >
                                <span>{mod.actionLabel}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </TiltCard3D>
                        </div>
                      );
                    })}
                  </div>

                  {/* Privacy & Final Launch Banner */}
                  <div className="gsap-reveal-item cz-surface rounded-lg p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex items-start gap-4 max-w-2xl">
                      <Shield className="w-5 h-5 text-[#35D6F2] shrink-0 mt-1" />
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#F4F5F7]">
                          Sealed Ownership Privacy Architecture
                        </h3>
                        <p className="text-sm text-slate-300 leading-relaxed mt-1">
                          Exact coordinates of sensitive items are obfuscated on public maps, and
                          private owner-only traits remain sealed inside PostgreSQL until SENTINEL
                          verification completes.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEnterWorkspace('report-lost')}
                        className="px-4 py-2.5 border border-white/15 rounded-md text-xs font-medium text-[#F4F5F7] hover:border-[#35D6F2]/50 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        File Lost Report
                      </button>
                      <button
                        type="button"
                        onClick={() => onEnterWorkspace('home')}
                        data-audio-variant="confirm"
                        className="cz-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Launch Command Deck
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* ===============================================================
                  SECTION 4: ARCHITECTURAL FOOTER
                 =============================================================== */}
              <footer className="relative bg-[#05070E] border-t border-white/8 py-12">
                <div className="max-w-[1360px] mx-auto px-5 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
                  <div className="space-y-1.5">
                    <p className="font-display text-base font-bold tracking-tight text-[#F4F5F7]">
                      CASE ZERO · The Lost World
                    </p>
                    <p className="text-xs text-slate-400">
                      The world forgets. We investigate. Every object has a past.
                    </p>
                  </div>

                  <nav
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400"
                    aria-label="Footer workspace navigation"
                  >
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('home')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Command Deck
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('archive')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Open Cases
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('report-lost')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Report Lost
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('report-found')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Report Found
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('hyderabad-map')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Hyderabad 3D Map
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace('orion')}
                      className="hover:text-[#35D6F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      ORION AI
                    </button>
                  </nav>

                  <p className="text-xs text-slate-500 whitespace-nowrap">
                    © {new Date().getFullYear()} CASE ZERO
                  </p>
                </div>
              </footer>
            </motion.main>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
