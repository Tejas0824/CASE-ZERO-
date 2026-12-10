import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import {
  computeNextPlaybackSchedule,
  computeRmsLevel,
  decodeBase64PcmToFloat32,
  encodeFloat32PcmToBase64,
} from '../utils/liveAudioCodec.ts';

interface VoiceTranscriptEntry {
  id: string;
  role: 'investigator' | 'orion';
  text: string;
  timestamp: string;
}

type VoiceSessionStatus = 'idle' | 'connecting' | 'live' | 'error';

const VOICE_PROFILES = [
  { id: 'Zephyr', label: 'Zephyr', tone: 'Calm & analytical' },
  { id: 'Kore', label: 'Kore', tone: 'Crisp & clear' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Deep & composed' },
  { id: 'Puck', label: 'Puck', tone: 'Energetic & agile' },
  { id: 'Charon', label: 'Charon', tone: 'Measured & formal' },
] as const;

const QUICK_PROMPTS = [
  'Brief me on the highest-priority open lost items right now.',
  'Are there any open matches involving a watch or camera lens?',
  'How should I verify ownership without leaking private case details?',
];

export function OrionVoiceLiveView() {
  const [status, setStatus] = useState<VoiceSessionStatus>('idle');
  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');
  const [muted, setMuted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [orionLevel, setOrionLevel] = useState<number>(0);
  const [orionSpeaking, setOrionSpeaking] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<VoiceTranscriptEntry[]>([]);
  const [textFollowUp, setTextFollowUp] = useState<string>('');

  // Refs for audio graph, WebSocket, and stale-closure-safe callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const mutedRef = useRef<boolean>(muted);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  const stopOutputPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already ended
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setOrionSpeaking(false);
    setOrionLevel(0);
  }, []);

  const appendTranscript = useCallback((role: 'investigator' | 'orion', deltaText: string) => {
    const clean = deltaText;
    if (!clean) return;
    const nowLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text}${clean}`,
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role,
          text: clean.trimStart(),
          timestamp: nowLabel,
        },
      ];
    });
  }, []);

  const disconnectSession = useCallback(
    (keepError = false) => {
      stopOutputPlayback();

      if (processorRef.current) {
        processorRef.current.onaudioprocess = null;
        try {
          processorRef.current.disconnect();
        } catch {
          // ignore
        }
        processorRef.current = null;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      if (inputCtxRef.current) {
        void inputCtxRef.current.close().catch(() => {});
        inputCtxRef.current = null;
      }

      if (outputCtxRef.current) {
        void outputCtxRef.current.close().catch(() => {});
        outputCtxRef.current = null;
      }

      if (wsRef.current) {
        const sock = wsRef.current;
        wsRef.current = null;
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
          sock.close();
        }
      }

      setMicLevel(0);
      setOrionLevel(0);
      setOrionSpeaking(false);
      if (!keepError) {
        setStatus('idle');
      }
    },
    [stopOutputPlayback],
  );

  useEffect(() => {
    return () => {
      disconnectSession();
    };
  }, [disconnectSession]);

  const scheduleModelAudioChunk = useCallback((base64Pcm: string) => {
    const outputCtx = outputCtxRef.current;
    if (!outputCtx) return;

    const float32 = decodeBase64PcmToFloat32(base64Pcm);
    if (float32.length === 0) return;

    setOrionLevel(computeRmsLevel(float32));
    setOrionSpeaking(true);

    const buffer = outputCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32 as unknown as Float32Array<ArrayBuffer>, 0);

    const source = outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outputCtx.destination);

    const { startAt, nextStartTime } = computeNextPlaybackSchedule(
      outputCtx.currentTime,
      nextStartTimeRef.current,
      buffer.duration,
    );
    nextStartTimeRef.current = nextStartTime;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setOrionSpeaking(false);
        setOrionLevel(0);
      }
    };

    source.start(startAt);
  }, []);

  const startVoiceSession = async () => {
    disconnectSession();
    setErrorMessage(null);
    setStatus('connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone capture is not supported in this browser context.');
      }

      // 1. Request Microphone & create dedicated 16kHz input + 24kHz output AudioContexts
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      await Promise.all([inputCtx.resume(), outputCtx.resume()]);
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      // 2. Open WebSocket to server-side Gemini Live bridge
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/orion/live?voice=${encodeURIComponent(
        selectedVoice,
      )}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            audio?: string;
            text?: string;
            interrupted?: boolean;
            message?: string;
          };

          if (msg.type === 'ready') {
            setStatus('live');
            return;
          }
          if (msg.type === 'audio' && msg.audio) {
            scheduleModelAudioChunk(msg.audio);
            return;
          }
          if (msg.type === 'inputTranscript' && msg.text) {
            appendTranscript('investigator', msg.text);
            return;
          }
          if (msg.type === 'outputTranscript' && msg.text) {
            appendTranscript('orion', msg.text);
            return;
          }
          if (msg.type === 'interrupted' || msg.interrupted) {
            stopOutputPlayback();
            return;
          }
          if (msg.type === 'error') {
            setErrorMessage(msg.message || 'ORION Live voice session failed.');
            setStatus('error');
            disconnectSession(true);
            return;
          }
          if (msg.type === 'closed') {
            disconnectSession();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setErrorMessage('WebSocket connection to ORION Live Voice was interrupted.');
        setStatus('error');
        disconnectSession(true);
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          disconnectSession();
        }
      };

      // 3. Stream raw 16kHz 16-bit PCM frames to server once WebSocket opens
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      // Route through a zero-gain node so mic never echoes locally
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      processorRef.current = processor;

      processor.onaudioprocess = (audioEvent) => {
        const sock = wsRef.current;
        if (!sock || sock.readyState !== WebSocket.OPEN) return;
        if (mutedRef.current) {
          setMicLevel(0);
          return;
        }
        const channel = audioEvent.inputBuffer.getChannelData(0);
        setMicLevel(computeRmsLevel(channel));
        const base64 = encodeFloat32PcmToBase64(channel);
        sock.send(JSON.stringify({ audio: base64 }));
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to start ORION voice session. Check microphone permissions.';
      setErrorMessage(msg);
      setStatus('error');
      disconnectSession(true);
    }
  };

  const sendLiveTextPrompt = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const sock = wsRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    sock.send(JSON.stringify({ text: trimmed }));
    appendTranscript('investigator', trimmed);
    setTextFollowUp('');
  };

  const levelBars = Array.from({ length: 18 }, (_, i) => {
    const centerBias = 1 - Math.abs(i - 8.5) / 9.5;
    const activeEnergy = orionSpeaking ? orionLevel : micLevel;
    const heightPct =
      status === 'live'
        ? Math.max(12, Math.min(100, Math.round((0.15 + activeEnergy * centerBias * 1.35) * 100)))
        : 14;
    return { idx: i, heightPct };
  });

  return (
    <section className="max-w-5xl space-y-6" aria-label="ORION Real-Time Voice Interface">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            GEMINI LIVE API · REAL-TIME VOICE CHANNEL
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            ORION Live Voice Briefing
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Speak naturally with ORION over a full-duplex 16kHz/24kHz PCM channel grounded in your live open cases. Interrupt anytime to steer the investigation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-mono ${
              status === 'live'
                ? 'bg-[#0E2832] border-[#35D6F2]/50 text-[#35D6F2]'
                : status === 'connecting'
                  ? 'bg-[#231B45] border-[#8B6CFF]/50 text-[#C8B8FF]'
                  : status === 'error'
                    ? 'bg-[#2D1118] border-[#FF5263]/50 text-[#FF8C97]'
                    : 'bg-white/[0.03] border-white/12 text-slate-400'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>
              {status === 'live'
                ? orionSpeaking
                  ? 'ORION SPEAKING'
                  : muted
                    ? 'MIC MUTED'
                    : 'LISTENING LIVE'
                : status === 'connecting'
                  ? 'CONNECTING…'
                  : status === 'error'
                    ? 'CHANNEL ERROR'
                    : 'STANDBY'}
            </span>
          </span>
        </div>
      </div>

      {errorMessage && (
        <div className="bg-[#FF5263]/12 border border-[#FF5263]/35 rounded-lg p-4 flex items-start gap-3 text-xs text-[#FFB3BB]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF5263]" />
          <div className="space-y-1">
            <p className="font-semibold text-[#FFD5DA]">Voice Channel Notice</p>
            <p>{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Main Voice Console Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Acoustic Visualizer & Controls */}
        <div className="lg:col-span-5 cz-surface rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-slate-400">ACOUSTIC TELEMETRY</span>
              <span className="font-mono text-[11px] text-slate-500">
                16kHz IN · 24kHz OUT
              </span>
            </div>

            {/* Waveform Meter */}
            <div className="h-36 rounded-lg bg-[#050811] border border-white/10 px-5 flex items-center justify-center gap-1.5">
              {levelBars.map((bar) => (
                <div
                  key={bar.idx}
                  className={`w-2 rounded-full transition-all duration-75 ${
                    status !== 'live'
                      ? 'bg-slate-700/60'
                      : orionSpeaking
                        ? 'bg-[#35D6F2]'
                        : 'bg-[#8B6CFF]'
                  }`}
                  style={{ height: `${bar.heightPct}%` }}
                />
              ))}
            </div>

            {/* Voice Profile Selector */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">
                ORION Voice Profile
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5">
                {VOICE_PROFILES.map((voice) => {
                  const active = selectedVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      disabled={status === 'live' || status === 'connecting'}
                      onClick={() => setSelectedVoice(voice.id)}
                      className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[#122645] border-[#35D6F2]/55 text-[#F4F5F7]'
                          : 'bg-white/[0.02] border-white/10 text-slate-400 hover:border-white/25 hover:text-slate-200'
                      }`}
                    >
                      <p className="text-xs font-semibold leading-none">{voice.label}</p>
                      <p className="text-[10px] text-slate-400 mt-1">{voice.tone}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Primary Call Controls */}
          <div className="flex items-center gap-2.5 pt-2 border-t border-white/8">
            {status === 'live' || status === 'connecting' ? (
              <>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                    muted
                      ? 'bg-[#FFB547]/15 border-[#FFB547]/50 text-[#FFD08A]'
                      : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                  }`}
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => disconnectSession()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#FF5263] hover:bg-[#ff6675] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Session</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void startVoiceSession()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-[#35D6F2] hover:bg-[#5ce0f7] text-[#070B14] text-xs font-bold tracking-wide transition-colors cursor-pointer"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Start Real-Time Voice Session</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Live Transcript & Quick Spoken Prompts */}
        <div className="lg:col-span-7 cz-surface rounded-xl p-5 flex flex-col justify-between gap-4 min-h-[420px]">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#35D6F2]" />
              <span className="text-xs font-semibold text-[#F4F5F7]">Live Transcript</span>
            </div>
            {transcript.length > 0 && (
              <button
                type="button"
                onClick={() => setTranscript([])}
                className="text-[11px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[300px]">
            {transcript.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-3">
                <p className="text-xs text-slate-400 max-w-sm">
                  Start a voice session and speak naturally. Live transcriptions from both your microphone and ORION appear here automatically.
                </p>
                <div className="w-full max-w-md space-y-1.5 pt-2">
                  <p className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">
                    Try asking once connected
                  </p>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={status !== 'live'}
                      onClick={() => sendLiveTextPrompt(q)}
                      className="w-full text-left px-3 py-2 rounded-md bg-white/[0.03] border border-white/10 text-xs text-slate-300 hover:border-[#35D6F2]/40 hover:text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                    >
                      “{q}”
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              transcript.map((entry) => (
                <div
                  key={entry.id}
                  className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                    entry.role === 'orion'
                      ? 'bg-[#0C192E] border-[#35D6F2]/25 text-slate-100'
                      : 'bg-white/[0.04] border-white/10 text-slate-200 ml-8'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                    <span
                      className={
                        entry.role === 'orion' ? 'text-[#35D6F2]' : 'text-[#A894FF]'
                      }
                    >
                      {entry.role === 'orion' ? 'ORION' : 'INVESTIGATOR'}
                    </span>
                    <span className="text-slate-500">{entry.timestamp}</span>
                  </div>
                  <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Optional Text-to-Speech Turn Input during Live Call */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendLiveTextPrompt(textFollowUp);
            }}
            className="flex items-center gap-2 pt-3 border-t border-white/8"
          >
            <input
              type="text"
              value={textFollowUp}
              onChange={(e) => setTextFollowUp(e.target.value)}
              disabled={status !== 'live'}
              placeholder={
                status === 'live'
                  ? 'Or send a silent prompt to ORION during the live call…'
                  : 'Connect voice session to enable live conversation'
              }
              className="flex-1 bg-[#060911] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-slate-500 focus:outline-none focus:border-[#35D6F2] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={status !== 'live' || !textFollowUp.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#122645] border border-[#35D6F2]/40 text-[#35D6F2] text-xs font-medium hover:bg-[#19355e] disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
