import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Waves, SlidersHorizontal } from 'lucide-react';
import { useAudioEngine } from '../lib/audioEngine.ts';

export function AudioControlButton() {
  const { prefs, isMuted, ambientActive, toggleMute, toggleAmbient, toggleSfx } = useAudioEngine();
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={() => toggleMute()}
        aria-pressed={!isMuted}
        aria-label={isMuted ? 'Unmute global audio' : 'Mute global audio'}
        title={isMuted ? 'Enable CASE ZERO Audio' : 'Mute CASE ZERO Audio'}
        data-audio-silent="true"
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          isMuted
            ? 'border-white/10 text-slate-400 hover:text-[#F4F5F7] hover:border-white/25'
            : 'border-[#35D6F2]/45 bg-[#35D6F2]/10 text-[#35D6F2] hover:bg-[#35D6F2]/15'
        }`}
      >
        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        <span className="hidden sm:inline font-mono text-[11px]">
          {isMuted ? 'Muted' : ambientActive ? 'Audio On' : 'SFX Only'}
        </span>
      </button>

      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
        aria-label="Audio soundscape settings"
        title="Soundscape & SFX Options"
        data-audio-silent="true"
        className="p-2 text-slate-400 hover:text-[#F4F5F7] border border-white/10 hover:border-white/25 rounded-md transition-colors cursor-pointer"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>

      {menuOpen && (
        <div
          className="absolute right-0 top-full mt-2 w-64 rounded-md bg-[#0E1422] border border-white/15 shadow-2xl p-3.5 z-50 space-y-3"
          role="dialog"
          aria-label="Atmospheric audio controls"
        >
          <div className="flex items-center justify-between pb-2 border-b border-white/8">
            <span className="font-mono text-[11px] text-[#35D6F2]">ATMOSPHERIC AUDIO</span>
            <span className="font-mono text-[10px] text-slate-400">WEB AUDIO API</span>
          </div>

          <button
            type="button"
            onClick={() => toggleMute()}
            data-audio-silent="true"
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#141B2D] hover:bg-[#1B253D] text-xs transition-colors cursor-pointer"
          >
            <span className="text-[#F4F5F7] font-medium">Global Audio</span>
            <span className={`font-mono text-[11px] ${isMuted ? 'text-slate-400' : 'text-[#35D6F2]'}`}>
              {isMuted ? 'MUTED' : 'ACTIVE'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleAmbient()}
            data-audio-silent="true"
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#0B0F1A] hover:bg-[#141B2D] border border-white/8 text-xs transition-colors cursor-pointer"
          >
            <span className="text-slate-200 flex items-center gap-2">
              <Waves className="w-3.5 h-3.5 text-[#8B6CFF]" />
              Ambient Soundscape
            </span>
            <span
              className={`font-mono text-[11px] ${
                prefs.ambientEnabled && !isMuted ? 'text-emerald-400' : 'text-slate-500'
              }`}
            >
              {prefs.ambientEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleSfx()}
            data-audio-silent="true"
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#0B0F1A] hover:bg-[#141B2D] border border-white/8 text-xs transition-colors cursor-pointer"
          >
            <span className="text-slate-200">UI Click &amp; Terminal Typing</span>
            <span
              className={`font-mono text-[11px] ${
                prefs.sfxEnabled && !isMuted ? 'text-[#35D6F2]' : 'text-slate-500'
              }`}
            >
              {prefs.sfxEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
