import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  FolderKanban,
  FilePlus2,
  PackageCheck,
  Network,
  MapPin,
  Cpu,
  ShieldCheck,
  Award,
  Bell,
  Mail,
  ShieldAlert,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import { fetchBootstrap, type BootstrapResponse } from './lib/api.ts';
import { CinematicIntro } from './components/CinematicIntro.tsx';
import { CommandDeckHome } from './components/CommandDeckHome.tsx';
import { OrionAssistantPanel } from './components/OrionAssistantPanel.tsx';
import { AudioControlButton } from './components/AudioControlButton.tsx';
import { GoogleSignInButton } from './components/GoogleSignInButton.tsx';
import { audioEngine } from './lib/audioEngine.ts';
import type { CaseRecordDTO, MatchRecordDTO, RecoveryRecordDTO } from './types/caseZero.ts';

const CaseArchiveView = lazy(() =>
  import('./components/CaseArchiveView.tsx').then((m) => ({ default: m.CaseArchiveView })),
);
const CaseDossierModal = lazy(() =>
  import('./components/CaseDossierModal.tsx').then((m) => ({ default: m.CaseDossierModal })),
);
const ReportFormView = lazy(() =>
  import('./components/ReportFormView.tsx').then((m) => ({ default: m.ReportFormView })),
);
const EvidenceWallView = lazy(() =>
  import('./components/EvidenceWallView.tsx').then((m) => ({ default: m.EvidenceWallView })),
);
const MysteryMapView = lazy(() =>
  import('./components/MysteryMapView.tsx').then((m) => ({ default: m.MysteryMapView })),
);
const VerificationChamberView = lazy(() =>
  import('./components/VerificationChamberView.tsx').then((m) => ({
    default: m.VerificationChamberView,
  })),
);
const DetectiveAcademyView = lazy(() =>
  import('./components/DetectiveAcademyView.tsx').then((m) => ({
    default: m.DetectiveAcademyView,
  })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView.tsx').then((m) => ({ default: m.NotificationsView })),
);
const AdminCentreView = lazy(() =>
  import('./components/AdminCentreView.tsx').then((m) => ({ default: m.AdminCentreView })),
);
const RecoveryMomentModal = lazy(() =>
  import('./components/RecoveryMomentModal.tsx').then((m) => ({
    default: m.RecoveryMomentModal,
  })),
);
const GmailDispatchView = lazy(() =>
  import('./components/GmailDispatchView.tsx').then((m) => ({
    default: m.GmailDispatchView,
  })),
);

function ViewLoadingFallback() {
  return (
    <div className="space-y-4 animate-pulse" aria-label="Loading module">
      <div className="h-8 w-56 bg-white/6 rounded" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-32 bg-white/5 rounded" />
        <div className="h-32 bg-white/5 rounded" />
        <div className="h-32 bg-white/5 rounded" />
      </div>
    </div>
  );
}

type WorkspaceTab =
  | 'home'
  | 'archive'
  | 'report-lost'
  | 'report-found'
  | 'evidence'
  | 'map'
  | 'orion'
  | 'verification'
  | 'academy'
  | 'gmail'
  | 'notifications'
  | 'admin';

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'home', label: 'Investigation Home', icon: LayoutDashboard },
  { id: 'archive', label: 'Open Cases', icon: FolderKanban },
  { id: 'report-lost', label: 'Report Lost', icon: FilePlus2 },
  { id: 'report-found', label: 'Report Found', icon: PackageCheck },
  { id: 'evidence', label: 'Evidence Wall', icon: Network },
  { id: 'map', label: 'Mystery Map', icon: MapPin },
  { id: 'orion', label: 'ORION AI', icon: Cpu },
  { id: 'verification', label: 'Verification Chamber', icon: ShieldCheck },
  { id: 'gmail', label: 'Gmail Dispatch', icon: Mail },
  { id: 'academy', label: 'Detective Academy', icon: Award },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'admin', label: 'Admin Centre', icon: ShieldAlert },
];

export default function App() {
  const [enteredWorkspace, setEnteredWorkspace] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedDossier, setSelectedDossier] = useState<CaseRecordDTO | null>(null);
  const [focusedMatch, setFocusedMatch] = useState<MatchRecordDTO | null>(null);
  const [activeRecoveryModal, setActiveRecoveryModal] = useState<RecoveryRecordDTO | null>(null);
  const [draftCaseForGmail, setDraftCaseForGmail] = useState<CaseRecordDTO | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    try {
      setLoadError(null);
      const data = await fetchBootstrap();
      setBootstrap(data);
      setSelectedDossier((prev) =>
        prev ? data.cases.find((c) => c.caseCode === prev.caseCode) ?? null : null,
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach CASE ZERO server.');
    } finally {
      setLoading(false);
    }
  }, []);

  const lastLoadedUidRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    void loadWorkspaceData();
    lastLoadedUidRef.current = null;
  }, [loadWorkspaceData]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      const nextUid = user?.uid ?? null;
      if (lastLoadedUidRef.current !== nextUid) {
        lastLoadedUidRef.current = nextUid;
        void loadWorkspaceData();
      }
    });
    return () => unsub();
  }, [loadWorkspaceData]);

  useEffect(() => {
    const onGlobalClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const interactive = target?.closest('button, [role="button"]') as HTMLElement | null;
      if (!interactive) return;
      if (interactive.getAttribute('data-audio-silent') === 'true') return;
      if ((interactive as HTMLButtonElement).disabled) return;
      const variantAttr = interactive.getAttribute('data-audio-variant');
      const variant =
        variantAttr === 'nav' || variantAttr === 'confirm' || variantAttr === 'alert'
          ? variantAttr
          : 'default';
      audioEngine.playUiClick(variant);
    };
    document.addEventListener('click', onGlobalClick, true);
    return () => document.removeEventListener('click', onGlobalClick, true);
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In popup was closed or blocked.',
      );
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setSelectedDossier(null);
  };

  const handleNavigate = (tab: string) => {
    setActiveTab(tab as WorkspaceTab);
    setMobileMenuOpen(false);
  };

  const handleSelectCaseCode = (caseCode: string) => {
    const match = bootstrap?.cases.find((c) => c.caseCode === caseCode);
    if (match) {
      setSelectedDossier(match);
    }
  };

  const handleOpenVerification = (match: MatchRecordDTO) => {
    setFocusedMatch(match);
    setSelectedDossier(null);
    setActiveTab('verification');
  };

  const openRecoveryModal = (rec: RecoveryRecordDTO) => {
    audioEngine.playRecoveryChime();
    setActiveRecoveryModal(rec);
  };

  if (!enteredWorkspace) {
    return (
      <CinematicIntro
        stats={{
          totalCases: bootstrap?.stats.totalCases ?? 8,
          activeMatches: bootstrap?.stats.activeMatches ?? 3,
          resolvedCases: bootstrap?.stats.resolvedCases ?? 1,
        }}
        onEnterWorkspace={(tab) => {
          if (tab) setActiveTab(tab as WorkspaceTab);
          setEnteredWorkspace(true);
        }}
      />
    );
  }

  const profile = bootstrap?.profile ?? null;
  const unreadNotifs = (bootstrap?.notifications ?? []).filter((n) => !n.isRead).length;
  const cases = bootstrap?.cases ?? [];
  const matches = bootstrap?.matches ?? [];
  const recoveries = bootstrap?.recoveries ?? [];

  const dossierRecovery = selectedDossier
    ? recoveries.find(
        (r) =>
          r.lostCaseCode === selectedDossier.caseCode ||
          r.foundCaseCode === selectedDossier.caseCode,
      ) ?? null
    : null;

  return (
    <div className="min-h-screen bg-[#090B12] text-[#F4F5F7] flex flex-col">
      {/* Top Command Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#0B0E17]/95 backdrop-blur-md border-b border-white/10 px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden p-2 text-slate-300 hover:text-[#F4F5F7] border border-white/10 rounded-md cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setEnteredWorkspace(false)}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0 cursor-pointer"
          >
            CASE ZERO
          </button>
          <span className="hidden sm:inline text-xs font-mono text-slate-500 whitespace-nowrap">
            / {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
          </span>
        </div>

        {/* Right Investigator Profile, Rank, XP, Notifications & Auth */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          {profile && (
            <div className="hidden md:flex items-center gap-3 text-xs border-r border-white/10 pr-4">
              <div className="text-right">
                <p className="font-medium text-[#F4F5F7] leading-none">{profile.displayName}</p>
                <p className="font-mono text-[11px] text-slate-400 mt-1 tabular-nums">
                  L0{profile.rankLevel} {profile.rankTitle} ·{' '}
                  <span className="text-[#FFB547]">{profile.xp} XP</span>
                </p>
              </div>
            </div>
          )}

          <AudioControlButton />

          <button
            type="button"
            onClick={() => handleNavigate('notifications')}
            aria-label={`Notifications (${unreadNotifs} unread)`}
            data-audio-variant="nav"
            className="relative p-2 text-slate-300 hover:text-[#F4F5F7] border border-white/10 rounded-md hover:border-white/25 transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifs > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5263] text-[10px] font-mono font-bold text-white flex items-center justify-center">
                {unreadNotifs}
              </span>
            )}
          </button>

          {firebaseUser ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/12 text-slate-200 hover:border-white/30 rounded-md cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : (
            <GoogleSignInButton
              compact
              label="Sign in with Google"
              onClick={() => void handleSignIn()}
            />
          )}
        </div>
      </header>

      {authError && (
        <div className="bg-[#FF5263]/15 border-b border-[#FF5263]/30 px-6 py-2 text-xs text-[#FF9AA4] flex items-center justify-between">
          <span>{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Three-Pane Command Deck Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Left Navigation Panel */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-16 left-0 z-30 block' : 'hidden'
          } lg:block w-60 shrink-0 bg-[#0B0F19] border-r border-white/10 overflow-y-auto`}
          aria-label="Investigation workspace navigation"
        >
          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  data-audio-variant="nav"
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#152036] text-[#35D6F2]'
                      : 'text-slate-300 hover:bg-white/[0.04] hover:text-[#F4F5F7]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadNotifs > 0 && (
                    <span className="font-mono text-[10px] text-[#FF5263] tabular-nums">
                      {unreadNotifs}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="px-4 py-4 mt-4 border-t border-white/8 text-[11px] text-slate-500 space-y-1">
            <p className="font-mono text-slate-400">THE LOST WORLD</p>
            <p>The world forgets. We investigate.</p>
          </div>
        </aside>

        {/* Central Investigation Viewport */}
        <main className="flex-1 min-w-0 overflow-y-auto px-5 py-6 lg:px-8 cz-grid-backdrop">
          {loadError ? (
            <div className="cz-surface p-6 rounded-md max-w-xl space-y-3">
              <p className="text-sm font-semibold text-[#FF5263]">Connection Interrupted</p>
              <p className="text-xs text-slate-300">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : loading && !bootstrap ? (
            <div className="space-y-4">
              <div className="h-9 w-72 bg-white/5 rounded" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="h-24 bg-white/5 rounded" />
                <div className="h-24 bg-white/5 rounded" />
                <div className="h-24 bg-white/5 rounded" />
                <div className="h-24 bg-white/5 rounded" />
              </div>
            </div>
          ) : (
            <Suspense fallback={<ViewLoadingFallback />}>
              {activeTab === 'home' && bootstrap && (
                <CommandDeckHome
                  cases={cases}
                  matches={matches}
                  agentActivity={bootstrap.agentActivity}
                  recoveries={recoveries}
                  stats={bootstrap.stats}
                  onNavigate={handleNavigate}
                  onSelectCase={setSelectedDossier}
                  onOpenVerification={handleOpenVerification}
                  onShowRecoveryMoment={openRecoveryModal}
                />
              )}

              {activeTab === 'archive' && (
                <CaseArchiveView
                  cases={cases}
                  matches={matches}
                  onSelectCase={setSelectedDossier}
                  onNavigate={handleNavigate}
                />
              )}

              {activeTab === 'report-lost' && (
                <ReportFormView
                  mode="lost"
                  isAuthenticated={Boolean(firebaseUser)}
                  onSignIn={() => void handleSignIn()}
                  onSubmitted={() => void loadWorkspaceData()}
                  onNavigate={handleNavigate}
                />
              )}

              {activeTab === 'report-found' && (
                <ReportFormView
                  mode="found"
                  isAuthenticated={Boolean(firebaseUser)}
                  onSignIn={() => void handleSignIn()}
                  onSubmitted={() => void loadWorkspaceData()}
                  onNavigate={handleNavigate}
                />
              )}

              {activeTab === 'evidence' && (
                <EvidenceWallView
                  cases={cases}
                  matches={matches}
                  isAuthenticated={Boolean(firebaseUser)}
                  onSelectCase={setSelectedDossier}
                  onOpenVerification={handleOpenVerification}
                />
              )}

              {activeTab === 'map' && (
                <MysteryMapView cases={cases} onSelectCase={setSelectedDossier} />
              )}

              {activeTab === 'orion' && (
                <div className="max-w-4xl">
                  <div className="mb-5">
                    <p className="text-xs font-mono text-[#8B6CFF] tracking-wider">
                      CENTRAL AI ORCHESTRATOR
                    </p>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
                      ORION Investigation Hub
                    </h1>
                    <p className="text-sm text-slate-400 mt-1">
                      Describe missing belongings or upload photographs to search all live cases across SPECTRA, NEXUS, and SENTINEL.
                    </p>
                  </div>
                  <OrionAssistantPanel
                    expanded
                    onSelectCaseCode={handleSelectCaseCode}
                    onNavigate={handleNavigate}
                    onRefreshData={() => void loadWorkspaceData()}
                  />
                </div>
              )}

              {activeTab === 'verification' && (
                <VerificationChamberView
                  matches={matches}
                  focusedMatch={focusedMatch}
                  isAuthenticated={Boolean(firebaseUser)}
                  onSignIn={() => void handleSignIn()}
                  onRefreshGlobal={() => void loadWorkspaceData()}
                />
              )}

              {activeTab === 'academy' && (
                <DetectiveAcademyView
                  isAuthenticated={Boolean(firebaseUser)}
                  onSignIn={() => void handleSignIn()}
                />
              )}

              {activeTab === 'gmail' && (
                <GmailDispatchView
                  cases={cases}
                  initialDraftCase={draftCaseForGmail}
                  onClearInitialDraftCase={() => setDraftCaseForGmail(null)}
                  onConnectGoogle={handleSignIn}
                  onSelectCaseCode={handleSelectCaseCode}
                />
              )}

              {activeTab === 'notifications' && (
                <NotificationsView
                  notifications={bootstrap?.notifications ?? []}
                  isAuthenticated={Boolean(firebaseUser)}
                  onSignIn={() => void handleSignIn()}
                  onSelectCaseCode={handleSelectCaseCode}
                  onRefresh={() => void loadWorkspaceData()}
                />
              )}

              {activeTab === 'admin' && (
                <AdminCentreView
                  profile={profile}
                  onSignIn={() => void handleSignIn()}
                  onRecoveryConfirmed={openRecoveryModal}
                  onRefreshGlobal={() => void loadWorkspaceData()}
                />
              )}
            </Suspense>
          )}
        </main>

        {/* Right Panel: Persistent ORION AI Partner (Desktop xl+) */}
        {activeTab !== 'orion' && (
          <aside
            className="hidden xl:flex xl:w-[340px] shrink-0 border-l border-white/10 h-[calc(100vh-4rem)] sticky top-16 flex-col"
            aria-label="ORION AI Assistant Panel"
          >
            <OrionAssistantPanel
              onSelectCaseCode={handleSelectCaseCode}
              onNavigate={handleNavigate}
              onRefreshData={() => void loadWorkspaceData()}
            />
          </aside>
        )}
      </div>

      {/* Case Dossier Drawer */}
      {selectedDossier && (
        <Suspense fallback={null}>
          <CaseDossierModal
            dossier={selectedDossier}
            matches={matches}
            recovery={dossierRecovery}
            isAuthenticated={Boolean(firebaseUser)}
            onClose={() => setSelectedDossier(null)}
            onOpenVerification={handleOpenVerification}
            onShowRecoveryMoment={(rec) => {
              setSelectedDossier(null);
              openRecoveryModal(rec);
            }}
            onDraftCaseEmail={(dossier) => {
              setSelectedDossier(null);
              setDraftCaseForGmail(dossier);
              setActiveTab('gmail');
            }}
            onSignIn={() => void handleSignIn()}
            onRefreshData={() => void loadWorkspaceData()}
          />
        </Suspense>
      )}

      {/* Cinematic Recovery Moment Overlay */}
      {activeRecoveryModal && (
        <Suspense fallback={null}>
          <RecoveryMomentModal
            recovery={activeRecoveryModal}
            onClose={() => setActiveRecoveryModal(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
