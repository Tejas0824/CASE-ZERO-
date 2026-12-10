import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Cpu,
  FileEdit,
  Inbox,
  Mail,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  subscribeWorkspaceToken,
} from '../lib/firebase.ts';
import {
  createGmailDraft,
  ensureCaseZeroLabel,
  getGmailMessageDetail,
  getGmailProfile,
  GmailAuthError,
  listGmailMessages,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageDetail,
  type GmailMessageSummary,
  type GmailProfileDTO,
} from '../lib/gmailApi.ts';
import { askOrion } from '../lib/api.ts';
import {
  buildCaseDispatchTemplate,
  extractEmailAddressFromHeader,
  isValidEmailAddress,
  type CaseDispatchTemplateType,
} from '../utils/gmailHelpers.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';
import type { CaseRecordDTO, OrionChatResponse } from '../types/caseZero.ts';

type MailFilter = 'inbox' | 'leads' | 'case-zero' | 'unread' | 'sent';

interface PendingMutation {
  kind: 'send' | 'draft' | 'trash' | 'archive' | 'tag';
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  details: string[];
  onConfirm: () => Promise<void>;
}

interface GmailDispatchViewProps {
  cases: CaseRecordDTO[];
  initialDraftCase: CaseRecordDTO | null;
  onClearInitialDraftCase: () => void;
  onConnectGoogle: () => Promise<void>;
  onSelectCaseCode: (caseCode: string) => void;
}

const FILTER_CONFIG: Record<MailFilter, { label: string; query?: string; labelIds?: string[] }> = {
  inbox: { label: 'Inbox', labelIds: ['INBOX'] },
  leads: { label: 'Lost & Found Leads', query: '(lost OR found OR missing OR campus OR security)' },
  'case-zero': { label: 'CASE ZERO', query: 'label:"CASE ZERO" OR "CASE ZERO"' },
  unread: { label: 'Unread', labelIds: ['UNREAD'] },
  sent: { label: 'Sent', labelIds: ['SENT'] },
};

export function GmailDispatchView({
  cases,
  initialDraftCase,
  onClearInitialDraftCase,
  onConnectGoogle,
  onSelectCaseCode,
}: GmailDispatchViewProps) {
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [connecting, setConnecting] = useState(false);

  const [profile, setProfile] = useState<GmailProfileDTO | null>(null);
  const [filter, setFilter] = useState<MailFilter>('inbox');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Composer state
  const [selectedCaseCode, setSelectedCaseCode] = useState<string>('');
  const [templateType, setTemplateType] = useState<CaseDispatchTemplateType>('match-alert');
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [replyContext, setReplyContext] = useState<{
    threadId: string;
    inReplyTo: string;
  } | null>(null);

  // ORION email lead triage state
  const [orionBusy, setOrionBusy] = useState(false);
  const [orionAnalysis, setOrionAnalysis] = useState<OrionChatResponse | null>(null);

  // Mandatory explicit confirmation dialog for all Gmail mutations
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [mutationRunning, setMutationRunning] = useState(false);

  useEffect(() => {
    const unsub = subscribeWorkspaceToken((tok) => setAccessToken(tok));
    return unsub;
  }, []);

  // Pre-fill composer if user launched Gmail Dispatch from a Case Dossier
  useEffect(() => {
    if (!initialDraftCase) return;
    setSelectedCaseCode(initialDraftCase.caseCode);
    const tpl = buildCaseDispatchTemplate(initialDraftCase, 'match-alert');
    setTemplateType('match-alert');
    setSubject(tpl.subject);
    setBody(tpl.body);
    setReplyContext(null);
    onClearInitialDraftCase();
  }, [initialDraftCase, onClearInitialDraftCase]);

  const handleAuthFailure = useCallback((err: unknown) => {
    if (err instanceof GmailAuthError) {
      clearWorkspaceAccessToken();
      setAccessToken(null);
      setStatusNotice({ type: 'err', text: err.message });
      return true;
    }
    return false;
  }, []);

  const loadMailbox = useCallback(async () => {
    if (!accessToken) return;
    setLoadingList(true);
    setStatusNotice(null);
    try {
      const cfg = FILTER_CONFIG[filter];
      const mergedQuery = [cfg.query, activeQuery.trim()].filter(Boolean).join(' ').trim();
      const [prof, list] = await Promise.all([
        profile ? Promise.resolve(profile) : getGmailProfile(accessToken),
        listGmailMessages(accessToken, {
          query: mergedQuery || undefined,
          labelIds: activeQuery.trim() ? undefined : cfg.labelIds,
          maxResults: 15,
        }),
      ]);
      setProfile(prof);
      setMessages(list);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        setStatusNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to load Gmail messages.',
        });
      }
    } finally {
      setLoadingList(false);
    }
  }, [accessToken, activeQuery, filter, handleAuthFailure, profile]);

  useEffect(() => {
    if (accessToken) {
      void loadMailbox();
    } else {
      setProfile(null);
      setMessages([]);
      setSelectedDetail(null);
    }
  }, [accessToken, loadMailbox]);

  const handleConnectClick = async () => {
    setConnecting(true);
    setStatusNotice(null);
    try {
      await onConnectGoogle();
      const freshToken = getWorkspaceAccessToken();
      setAccessToken(freshToken);
      if (!freshToken) {
        setStatusNotice({
          type: 'err',
          text: 'Google sign-in completed without a Gmail access token. Please try again and allow Gmail access.',
        });
      }
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Sign-In was cancelled.',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    if (!accessToken) return;
    setLoadingDetail(true);
    setOrionAnalysis(null);
    try {
      const detail = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedDetail(detail);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        setStatusNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to read email content.',
        });
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleApplyCaseTemplate = (caseCode: string, nextTemplate: CaseDispatchTemplateType) => {
    setSelectedCaseCode(caseCode);
    setTemplateType(nextTemplate);
    const target = cases.find((c) => c.caseCode === caseCode);
    if (!target) return;
    const tpl = buildCaseDispatchTemplate(target, nextTemplate);
    setSubject(tpl.subject);
    setBody(tpl.body);
    setReplyContext(null);
  };

  const handleReplySelected = () => {
    if (!selectedDetail) return;
    const replyAddr = extractEmailAddressFromHeader(selectedDetail.from);
    setToEmail(replyAddr);
    setSubject(
      /^re:/i.test(selectedDetail.subject)
        ? selectedDetail.subject
        : `Re: ${selectedDetail.subject}`,
    );
    setBody(`\n\n--- Original Dispatch from ${selectedDetail.from} ---\n${selectedDetail.bodyText.slice(0, 600)}`);
    setReplyContext({
      threadId: selectedDetail.threadId,
      inReplyTo: selectedDetail.messageId,
    });
  };

  const handleAnalyzeWithOrion = async () => {
    if (!selectedDetail) return;
    setOrionBusy(true);
    setStatusNotice(null);
    try {
      const excerpt = selectedDetail.bodyText.slice(0, 1200);
      const res = await askOrion(
        `Analyze this campus lost-and-found email lead and check for matching active dossiers.\nSubject: ${selectedDetail.subject}\nFrom: ${selectedDetail.from}\nContent: ${excerpt}`,
      );
      setOrionAnalysis(res);
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'ORION could not analyze this email.',
      });
    } finally {
      setOrionBusy(false);
    }
  };

  const requestSendEmail = () => {
    if (!accessToken) return;
    if (!isValidEmailAddress(toEmail)) {
      setStatusNotice({ type: 'err', text: 'Please enter a valid recipient email address.' });
      return;
    }
    if (!subject.trim() || !body.trim()) {
      setStatusNotice({ type: 'err', text: 'Subject and message body are required.' });
      return;
    }

    setPendingMutation({
      kind: 'send',
      title: 'Send email via Gmail?',
      description: 'This will send a live email from your connected Gmail account.',
      confirmLabel: 'Confirm & Send Email',
      details: [
        `To: ${toEmail.trim()}`,
        `Subject: ${subject.trim()}`,
        `Preview: ${body.trim().slice(0, 140)}${body.trim().length > 140 ? '…' : ''}`,
      ],
      onConfirm: async () => {
        await sendGmailMessage(accessToken, {
          to: toEmail.trim(),
          subject: subject.trim(),
          body: body.trim(),
          threadId: replyContext?.threadId ?? null,
          inReplyTo: replyContext?.inReplyTo ?? null,
        });
        setToEmail('');
        setSubject('');
        setBody('');
        setReplyContext(null);
        setStatusNotice({ type: 'ok', text: `Email dispatched to ${toEmail.trim()}.` });
        await loadMailbox();
      },
    });
  };

  const requestSaveDraft = () => {
    if (!accessToken) return;
    if (!isValidEmailAddress(toEmail)) {
      setStatusNotice({ type: 'err', text: 'Enter a valid recipient email to save a draft.' });
      return;
    }
    if (!subject.trim()) {
      setStatusNotice({ type: 'err', text: 'Enter a subject before saving a draft.' });
      return;
    }

    setPendingMutation({
      kind: 'draft',
      title: 'Save draft to Gmail?',
      description: 'This will create a new draft inside your Gmail Drafts folder.',
      confirmLabel: 'Save Draft',
      details: [`To: ${toEmail.trim()}`, `Subject: ${subject.trim()}`],
      onConfirm: async () => {
        await createGmailDraft(accessToken, {
          to: toEmail.trim(),
          subject: subject.trim(),
          body: body.trim(),
          threadId: replyContext?.threadId ?? null,
        });
        setStatusNotice({ type: 'ok', text: 'Draft saved in your Gmail account.' });
      },
    });
  };

  const requestArchiveSelected = () => {
    if (!accessToken || !selectedDetail) return;
    const target = selectedDetail;
    setPendingMutation({
      kind: 'archive',
      title: 'Archive this email in Gmail?',
      description: 'This removes the message from your Gmail Inbox (it remains in All Mail).',
      confirmLabel: 'Confirm Archive',
      details: [`From: ${target.from}`, `Subject: ${target.subject}`],
      onConfirm: async () => {
        await modifyGmailMessageLabels(accessToken, target.id, { removeLabelIds: ['INBOX'] });
        setSelectedDetail(null);
        setStatusNotice({ type: 'ok', text: 'Email archived in Gmail.' });
        await loadMailbox();
      },
    });
  };

  const requestTagSelected = () => {
    if (!accessToken || !selectedDetail) return;
    const target = selectedDetail;
    setPendingMutation({
      kind: 'tag',
      title: 'Apply "CASE ZERO" label in Gmail?',
      description:
        'Creates the "CASE ZERO" label if it does not exist yet and applies it to this email.',
      confirmLabel: 'Apply Label',
      details: [`From: ${target.from}`, `Subject: ${target.subject}`],
      onConfirm: async () => {
        const labelId = await ensureCaseZeroLabel(accessToken);
        await modifyGmailMessageLabels(accessToken, target.id, { addLabelIds: [labelId] });
        setStatusNotice({ type: 'ok', text: 'Tagged email with the "CASE ZERO" Gmail label.' });
        await loadMailbox();
      },
    });
  };

  const requestTrashSelected = () => {
    if (!accessToken || !selectedDetail) return;
    const target = selectedDetail;
    setPendingMutation({
      kind: 'trash',
      title: 'Move email to Gmail Trash?',
      description: 'This moves the selected email out of your inbox and into Gmail Trash.',
      confirmLabel: 'Move to Trash',
      destructive: true,
      details: [`From: ${target.from}`, `Subject: ${target.subject}`],
      onConfirm: async () => {
        await trashGmailMessage(accessToken, target.id);
        setSelectedDetail(null);
        setStatusNotice({ type: 'ok', text: 'Email moved to Gmail Trash.' });
        await loadMailbox();
      },
    });
  };

  const executePendingMutation = async () => {
    if (!pendingMutation) return;
    setMutationRunning(true);
    try {
      await pendingMutation.onConfirm();
      setPendingMutation(null);
    } catch (err) {
      setPendingMutation(null);
      if (!handleAuthFailure(err)) {
        setStatusNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Gmail action failed.',
        });
      }
    } finally {
      setMutationRunning(false);
    }
  };

  if (!accessToken) {
    return (
      <section className="max-w-3xl space-y-6">
        <div>
          <p className="text-xs font-mono tracking-wider text-[#35D6F2]">
            GOOGLE WORKSPACE COMMUNICATIONS
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Gmail Investigation Dispatch
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Connect your Gmail mailbox to search campus lost-and-found tips, triage incoming emails with ORION, and send case recovery dispatches directly from CASE ZERO.
          </p>
        </div>

        {statusNotice && (
          <div
            className={`px-4 py-3 rounded-md border text-xs ${
              statusNotice.type === 'err'
                ? 'bg-[#FF5263]/10 border-[#FF5263]/35 text-[#FF9AA4]'
                : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        <div className="cz-surface rounded-lg p-6 sm:p-8 space-y-6 border border-white/10">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-md bg-[#35D6F2]/10 border border-[#35D6F2]/25 text-[#35D6F2] shrink-0">
              <Mail className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                Connect Gmail to CASE ZERO
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Sign in with your Google account to grant permission for reading, labeling, drafting, and sending campus recovery emails. Every send, draft, archive, or delete action requires explicit confirmation.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/8 text-xs">
            <div className="space-y-1">
              <p className="font-mono text-[#35D6F2]">01 · INBOX TRIAGE</p>
              <p className="text-slate-400">
                Search incoming campus lost-and-found emails and feed leads directly to ORION AI.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-mono text-[#FFB547]">02 · CASE DISPATCH</p>
              <p className="text-slate-400">
                Generate privacy-safe match alerts and security desk handover emails from any dossier.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-mono text-[#8B6CFF]">03 · MEMORY-ONLY TOKEN</p>
              <p className="text-slate-400">
                OAuth access tokens remain strictly in active memory and clear automatically on sign-out.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <GoogleSignInButton
              onClick={() => void handleConnectClick()}
              disabled={connecting}
              label={connecting ? 'Connecting Gmail…' : 'Sign in with Google'}
            />
            {subject && (
              <span className="text-xs text-slate-400">
                Queued draft ready: <span className="text-[#F4F5F7] font-mono">{selectedCaseCode}</span>
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono tracking-wider text-[#35D6F2]">
            GMAIL CONNECTED · {profile?.emailAddress ?? 'ACTIVE SESSION'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Gmail Investigation Dispatch
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Search live mailbox leads, cross-reference messages with ORION, and dispatch confirmed recovery notices.
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          {profile && (
            <span className="font-mono text-slate-400 tabular-nums border-r border-white/10 pr-3">
              {profile.messagesTotal.toLocaleString()} messages
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadMailbox()}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/12 text-slate-200 hover:border-white/30 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex items-center justify-between gap-3 ${
            statusNotice.type === 'err'
              ? 'bg-[#FF5263]/10 border-[#FF5263]/35 text-[#FF9AA4]'
              : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-current opacity-80 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss status message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setActiveQuery(searchInput);
          }}
          className="flex-1 min-w-[240px] flex items-center gap-2 bg-[#0D111C] border border-white/12 rounded-md px-3 py-2"
        >
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search Gmail (e.g. watch, auditorium, lost, security desk)..."
            className="w-full bg-transparent text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none"
          />
          {activeQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setActiveQuery('');
              }}
              className="text-[11px] text-slate-400 hover:text-[#F4F5F7] cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="submit"
            className="px-2.5 py-1 bg-[#35D6F2]/15 text-[#35D6F2] hover:bg-[#35D6F2]/25 rounded text-[11px] font-medium cursor-pointer"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Mailbox filters">
          {(Object.keys(FILTER_CONFIG) as MailFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              onClick={() => {
                setFilter(key);
                setActiveQuery('');
                setSearchInput('');
              }}
              className={`px-3 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                filter === key
                  ? 'bg-[#152036] text-[#35D6F2] border-[#35D6F2]/40'
                  : 'bg-[#0D111C] text-slate-300 border-white/10 hover:border-white/25'
              }`}
            >
              {FILTER_CONFIG[key].label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Inbox/Reader + Case Dispatch Composer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Inbox & Message Reader (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          <div className="cz-surface rounded-lg border border-white/10 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between text-xs">
              <span className="font-mono text-slate-300 flex items-center gap-2">
                <Inbox className="w-3.5 h-3.5 text-[#35D6F2]" />
                {FILTER_CONFIG[filter].label.toUpperCase()} ({messages.length})
              </span>
              {activeQuery && (
                <span className="font-mono text-[#FFB547] truncate max-w-[220px]">
                  Query: {activeQuery}
                </span>
              )}
            </div>

            {loadingList ? (
              <div className="p-6 space-y-3 animate-pulse">
                <div className="h-12 bg-white/5 rounded" />
                <div className="h-12 bg-white/5 rounded" />
                <div className="h-12 bg-white/5 rounded" />
              </div>
            ) : messages.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No Gmail messages matched this filter. Try searching for a keyword or switching mailbox views.
              </div>
            ) : (
              <div className="divide-y divide-white/8 max-h-[340px] overflow-y-auto">
                {messages.map((msg) => {
                  const isSelected = selectedDetail?.id === msg.id;
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => void handleOpenMessage(msg)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer block ${
                        isSelected
                          ? 'bg-[#152036]/90 border-l-2 border-l-[#35D6F2]'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span
                          className={`truncate ${
                            msg.isUnread ? 'font-semibold text-[#F4F5F7]' : 'text-slate-300'
                          }`}
                        >
                          {msg.from}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {msg.date ? msg.date.slice(0, 16) : ''}
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-1 truncate ${
                          msg.isUnread ? 'font-semibold text-[#35D6F2]' : 'text-[#F4F5F7]'
                        }`}
                      >
                        {msg.subject}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                        {msg.snippet}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Message Detail Reader */}
          {loadingDetail ? (
            <div className="cz-surface rounded-lg border border-white/10 p-6 animate-pulse space-y-3">
              <div className="h-5 w-2/3 bg-white/6 rounded" />
              <div className="h-24 bg-white/5 rounded" />
            </div>
          ) : selectedDetail ? (
            <div className="cz-surface rounded-lg border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/8">
                <div className="min-w-0 space-y-1">
                  <h2 className="font-display text-base font-semibold text-[#F4F5F7] break-words">
                    {selectedDetail.subject}
                  </h2>
                  <p className="text-xs text-slate-400 break-all">
                    From: <span className="text-slate-200">{selectedDetail.from}</span>
                  </p>
                  {selectedDetail.date && (
                    <p className="font-mono text-[11px] text-slate-500">{selectedDetail.date}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleReplySelected}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/12 text-xs text-slate-200 hover:border-[#35D6F2]/50 hover:text-[#35D6F2] cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeWithOrion()}
                    disabled={orionBusy}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#8B6CFF]/40 bg-[#8B6CFF]/15 text-xs text-[#C7B8FF] hover:bg-[#8B6CFF]/25 cursor-pointer disabled:opacity-50"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    {orionBusy ? 'Scanning…' : 'Analyze Lead'}
                  </button>
                  <button
                    type="button"
                    onClick={requestTagSelected}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/12 text-xs text-slate-200 hover:border-[#FFB547]/50 hover:text-[#FFB547] cursor-pointer"
                    title='Apply "CASE ZERO" label in Gmail'
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Tag
                  </button>
                  <button
                    type="button"
                    onClick={requestArchiveSelected}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/12 text-xs text-slate-200 hover:border-white/30 cursor-pointer"
                    title="Archive email"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Archive
                  </button>
                  <button
                    type="button"
                    onClick={requestTrashSelected}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#FF5263]/30 text-xs text-[#FF8C97] hover:bg-[#FF5263]/15 cursor-pointer"
                    title="Move to Gmail Trash"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Trash
                  </button>
                </div>
              </div>

              <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm text-slate-200 leading-relaxed max-h-[260px] overflow-y-auto bg-[#090B12]/70 border border-white/6 rounded-md p-4">
                {selectedDetail.bodyText || '(No plain-text content available)'}
              </pre>

              {orionAnalysis && (
                <div className="rounded-md border border-[#8B6CFF]/35 bg-[#8B6CFF]/10 p-4 space-y-2.5 text-xs">
                  <p className="font-mono text-[11px] text-[#C7B8FF] tracking-wider">
                    ORION EMAIL LEAD TRIAGE
                  </p>
                  <p className="text-slate-200 leading-relaxed">{orionAnalysis.reply}</p>
                  {orionAnalysis.matchedCases.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {orionAnalysis.matchedCases.map((m) => (
                        <button
                          key={m.caseCode}
                          type="button"
                          onClick={() => onSelectCaseCode(m.caseCode)}
                          className="w-full text-left flex items-center justify-between gap-3 px-3 py-2 rounded bg-[#090B12]/80 border border-white/10 hover:border-[#35D6F2]/50 cursor-pointer"
                        >
                          <span className="truncate">
                            <span className="font-mono text-[#35D6F2] mr-2">{m.caseCode}</span>
                            <span className="text-[#F4F5F7]">{m.itemName}</span>
                          </span>
                          <span className="font-mono text-[#FFB547] shrink-0 tabular-nums">
                            {Math.round(m.confidence)}%
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Right: Case Dispatch Composer (5 cols) */}
        <div className="xl:col-span-5 cz-surface rounded-lg border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <div>
              <p className="font-mono text-[11px] text-[#FFB547] tracking-wider">
                RECOVERY CORRESPONDENCE
              </p>
              <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
                Compose Case Dispatch
              </h2>
            </div>
            {replyContext && (
              <button
                type="button"
                onClick={() => setReplyContext(null)}
                className="text-[11px] text-slate-400 hover:text-[#F4F5F7] underline cursor-pointer"
              >
                New Thread
              </button>
            )}
          </div>

          {/* Case Template Prefill */}
          <div className="space-y-2">
            <label className="block text-[11px] font-mono text-slate-400">
              PRE-FILL FROM CASE DOSSIER (SEALED TRAITS EXCLUDED)
            </label>
            <select
              value={selectedCaseCode}
              onChange={(e) => handleApplyCaseTemplate(e.target.value, templateType)}
              className="w-full bg-[#090B12] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            >
              <option value="">Select a dossier to auto-draft…</option>
              {cases.map((c) => (
                <option key={c.caseCode} value={c.caseCode}>
                  {c.caseCode} — {c.itemName} ({c.reportType.toUpperCase()})
                </option>
              ))}
            </select>

            {selectedCaseCode && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(
                  [
                    ['match-alert', 'Match Alert'],
                    ['handover-coordination', 'Handover Desk'],
                    ['inquiry', 'Campus Inquiry'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleApplyCaseTemplate(selectedCaseCode, key)}
                    className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      templateType === key
                        ? 'bg-[#35D6F2]/15 text-[#35D6F2] border-[#35D6F2]/40'
                        : 'bg-[#090B12] text-slate-400 border-white/10 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="gmail-to" className="block text-[11px] font-mono text-slate-400 mb-1">
                RECIPIENT EMAIL
              </label>
              <input
                id="gmail-to"
                type="email"
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="security-desk@campus.edu"
                className="w-full bg-[#090B12] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
              />
            </div>

            <div>
              <label
                htmlFor="gmail-subject"
                className="block text-[11px] font-mono text-slate-400 mb-1"
              >
                SUBJECT
              </label>
              <input
                id="gmail-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="[CASE ZERO] Recovery coordination"
                className="w-full bg-[#090B12] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
              />
            </div>

            <div>
              <label
                htmlFor="gmail-body"
                className="block text-[11px] font-mono text-slate-400 mb-1"
              >
                MESSAGE BODY
              </label>
              <textarea
                id="gmail-body"
                rows={8}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a clear recovery update without sharing sealed verification traits..."
                className="w-full bg-[#090B12] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2] resize-y"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
            <button
              type="button"
              onClick={requestSaveDraft}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-white/15 text-xs font-medium text-slate-200 hover:border-white/35 cursor-pointer"
            >
              <FileEdit className="w-3.5 h-3.5" />
              Save Draft
            </button>
            <button
              type="button"
              onClick={requestSendEmail}
              data-audio-variant="confirm"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#35D6F2] text-[#090B12] hover:bg-[#5ce0f6] text-xs font-semibold cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Send via Gmail
            </button>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal (Mandatory for all Gmail write/delete operations) */}
      {pendingMutation && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
        >
          <div className="w-full max-w-md bg-[#0E1320] border border-white/15 rounded-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-md shrink-0 ${
                  pendingMutation.destructive
                    ? 'bg-[#FF5263]/15 text-[#FF5263]'
                    : 'bg-[#35D6F2]/15 text-[#35D6F2]'
                }`}
              >
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="gmail-confirm-title" className="font-display text-base font-semibold text-[#F4F5F7]">
                  {pendingMutation.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {pendingMutation.description}
                </p>
              </div>
            </div>

            <div className="bg-[#090B12] border border-white/10 rounded-md p-3 space-y-1 text-xs text-slate-300 font-mono">
              {pendingMutation.details.map((line, i) => (
                <p key={i} className="break-words">
                  {line}
                </p>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={mutationRunning}
                onClick={() => setPendingMutation(null)}
                className="px-3.5 py-2 rounded-md border border-white/15 text-xs font-medium text-slate-300 hover:text-[#F4F5F7] cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutationRunning}
                data-audio-variant={pendingMutation.destructive ? 'alert' : 'confirm'}
                onClick={() => void executePendingMutation()}
                className={`px-4 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  pendingMutation.destructive
                    ? 'bg-[#FF5263] text-white hover:bg-[#ff6b7a]'
                    : 'bg-[#35D6F2] text-[#090B12] hover:bg-[#5ce0f6]'
                }`}
              >
                {mutationRunning ? 'Processing…' : pendingMutation.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
