import { useRef, useState } from 'react';
import { ImagePlus, Send, X, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { OrionCore } from './OrionCore.tsx';
import { askOrion, resizeImageFileToDataUrl } from '../lib/api.ts';
import { audioEngine } from '../lib/audioEngine.ts';
import type { OrionChatResponse } from '../types/caseZero.ts';

interface OrionAssistantPanelProps {
  expanded?: boolean;
  onSelectCaseCode: (caseCode: string) => void;
  onNavigate: (tab: string) => void;
  onRefreshData: () => void;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'orion';
  text: string;
  imagePreview?: string | null;
  structured?: OrionChatResponse;
  error?: string;
}

const STARTER_PROMPTS = [
  'I lost my silver watch near the auditorium yesterday.',
  'Are there any wireless earbuds found near the campus library?',
  'Check open dossiers for a dark water flask or leather notebook.',
];

export function OrionAssistantPanel({
  expanded = false,
  onSelectCaseCode,
  onNavigate,
  onRefreshData,
}: OrionAssistantPanelProps) {
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'orion',
      text: 'ORION online. Describe a missing or recovered belonging, or attach an evidence photograph. I will coordinate SPECTRA, NEXUS, and SENTINEL across all live dossiers.',
    },
  ]);
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAttach = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 800);
      setAttachedImage(dataUrl);
    } catch (err) {
      audioEngine.playUiClick('alert');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'orion',
          text: '',
          error: err instanceof Error ? err.message : 'Unable to attach image.',
        },
      ]);
    }
  };

  const handleSubmit = async (overrideText?: string) => {
    const query = (overrideText ?? input).trim();
    if (!query || loading) return;

    const currentImg = attachedImage;
    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: 'user',
        text: query,
        imagePreview: currentImg,
      },
    ]);
    setInput('');
    setAttachedImage(null);
    setLoading(true);
    audioEngine.playTerminalKey(query.length, query.charCodeAt(0));

    try {
      const res = await askOrion(query, currentImg);
      audioEngine.playTerminalLineComplete();
      setMessages((prev) => [
        ...prev,
        {
          id: `o-${Date.now()}`,
          role: 'orion',
          text: res.reply,
          structured: res,
        },
      ]);
      onRefreshData();
    } catch (err) {
      audioEngine.playUiClick('alert');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'orion',
          text: '',
          error:
            err instanceof Error
              ? err.message
              : 'ORION could not reach the Gemini investigation engine.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`flex flex-col h-full bg-[#0C101B] ${
        expanded ? 'rounded-lg border border-white/10 min-h-[640px]' : ''
      }`}
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-white/8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <OrionCore size="sm" active={loading} />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[#F4F5F7] truncate">
              ORION Intelligence Partner
            </h2>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              {loading ? 'Coordinating divisions...' : 'SPECTRA · NEXUS · SENTINEL · PULSE'}
            </p>
          </div>
        </div>
        {!expanded && (
          <button
            type="button"
            onClick={() => onNavigate('orion')}
            className="text-xs text-[#35D6F2] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Expand
          </button>
        )}
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            {msg.role === 'user' ? (
              <div className="max-w-[88%] bg-[#182238] border border-white/10 rounded-md px-3.5 py-2.5 text-sm text-[#F4F5F7]">
                {msg.imagePreview && (
                  <img
                    src={msg.imagePreview}
                    alt="Attached evidence preview"
                    className="w-36 h-24 object-cover rounded mb-2 border border-white/10"
                  />
                )}
                <p className="leading-relaxed">{msg.text}</p>
              </div>
            ) : msg.error ? (
              <div className="w-full bg-[#FF5263]/10 border border-[#FF5263]/35 rounded-md p-3 text-xs text-[#FF8C97] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF5263]" />
                <div>
                  <p className="font-semibold text-[#F4F5F7]">ORION Request Failed</p>
                  <p className="mt-1 leading-relaxed">{msg.error}</p>
                </div>
              </div>
            ) : (
              <div className="w-full bg-[#111827] border border-white/8 rounded-md p-3.5 space-y-3 text-sm text-slate-200">
                <p className="leading-relaxed">{msg.text}</p>

                {msg.structured && (
                  <>
                    {/* Divisions & Extracted Traits */}
                    <div className="pt-2.5 border-t border-white/8 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8B6CFF]">
                        <span>Divisions:</span>
                        <span>{msg.structured.divisionsEngaged.join(' · ')}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-400">
                        <span>
                          Object:{' '}
                          <strong className="text-slate-200 font-medium">
                            {msg.structured.extractedCharacteristics.objectType || 'Unspecified'}
                          </strong>
                        </span>
                        <span>
                          Color:{' '}
                          <strong className="text-slate-200 font-medium">
                            {msg.structured.extractedCharacteristics.color || 'Unspecified'}
                          </strong>
                        </span>
                        <span>
                          Location:{' '}
                          <strong className="text-slate-200 font-medium">
                            {msg.structured.extractedCharacteristics.locationHint || 'Campus-wide'}
                          </strong>
                        </span>
                        <span>
                          Timeframe:{' '}
                          <strong className="text-slate-200 font-medium">
                            {msg.structured.extractedCharacteristics.timeframeHint || 'Recent'}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Matched Real Cases */}
                    {msg.structured.matchedCases.length > 0 && (
                      <div className="pt-2.5 border-t border-white/8 space-y-2">
                        <p className="text-[11px] font-mono text-[#FFB547]">
                          MATCHING DOSSIERS ({msg.structured.matchedCases.length})
                        </p>
                        {msg.structured.matchedCases.map((mc) => (
                          <button
                            key={mc.caseCode}
                            type="button"
                            onClick={() => onSelectCaseCode(mc.caseCode)}
                            className="w-full text-left p-2.5 rounded bg-[#0B0F1A] border border-white/8 hover:border-[#35D6F2]/50 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono text-[#35D6F2]">{mc.caseCode}</span>
                              <span className="font-mono text-[#FFB547] tabular-nums">
                                {Math.round(mc.confidence)}% match
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-[#F4F5F7] mt-0.5 flex items-center justify-between">
                              <span className="truncate">{mc.itemName}</span>
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                              {mc.matchReason}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Recommended Actions */}
                    {msg.structured.recommendedActions.length > 0 && (
                      <div className="pt-2.5 border-t border-white/8">
                        <p className="text-[11px] font-mono text-slate-400 mb-1.5">
                          RECOMMENDED NEXT ACTIONS
                        </p>
                        <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                          {msg.structured.recommendedActions.map((act, idx) => (
                            <li key={idx}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Verification Suggestions */}
                    {msg.structured.verificationSuggestions.length > 0 && (
                      <div className="pt-2.5 border-t border-white/8">
                        <p className="text-[11px] font-mono text-[#8B6CFF] mb-1.5">
                          SENTINEL VERIFICATION PROMPTS
                        </p>
                        <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                          {msg.structured.verificationSuggestions.map((q, idx) => (
                            <li key={idx}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="bg-[#111827] border border-[#35D6F2]/25 rounded-md p-3 text-xs font-mono text-[#35D6F2]">
            Investigation initiated. Analysing item characteristics and nearby dossiers...
          </div>
        )}
      </div>

      {/* Starter Prompts */}
      {messages.length <= 2 && (
        <div className="px-4 pb-2 flex flex-col gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => void handleSubmit(prompt)}
              className="text-left text-xs text-slate-300 hover:text-[#F4F5F7] bg-white/[0.03] hover:bg-white/[0.06] border border-white/8 rounded px-2.5 py-1.5 transition-colors cursor-pointer truncate"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="p-3 border-t border-white/8 bg-[#090C15]"
      >
        {attachedImage && (
          <div className="mb-2 flex items-center gap-2 bg-[#111827] p-1.5 rounded border border-white/10">
            <img
              src={attachedImage}
              alt="Pending attachment"
              className="w-10 h-10 object-cover rounded"
            />
            <span className="text-xs text-slate-300 flex-1 truncate">
              Evidence photo queued for SPECTRA
            </span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached photo"
              className="p-1 text-slate-400 hover:text-[#F4F5F7] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleAttach(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach evidence photograph to ORION query"
            className="p-2.5 text-slate-300 hover:text-[#35D6F2] border border-white/10 rounded-md hover:border-[#35D6F2]/40 transition-colors cursor-pointer shrink-0"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask ORION about a missing or found item..."
            aria-label="Message ORION AI"
            className="flex-1 min-w-0 bg-[#111827] border border-white/10 rounded-md px-3 py-2 text-sm text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2]"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send inquiry to ORION"
            className="px-3.5 py-2 bg-[#35D6F2] text-[#090B12] rounded-md font-semibold text-xs hover:bg-[#5ce0f6] disabled:opacity-40 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
}
