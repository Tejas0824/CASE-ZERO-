import { useEffect, useState } from 'react';
import {
  DEFAULT_AUDIO_PREFERENCES,
  computeTerminalKeyFrequency,
  normalizeAudioPreferences,
  shouldPlayAmbient,
  shouldPlaySfx,
  type AudioPreferences,
} from '../utils/audioParams.ts';

const STORAGE_KEY = 'casezero_audio_prefs_v1';

class CaseZeroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientStarted = false;
  private prefs: AudioPreferences = { ...DEFAULT_AUDIO_PREFERENCES };
  private listeners = new Set<(prefs: AudioPreferences) => void>();
  private lastClickMs = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          // Always initialize muted on fresh page load to honor autoplay & subtle UX,
          // while preserving the user's ambient & SFX preferences.
          const parsed = normalizeAudioPreferences(JSON.parse(raw));
          this.prefs = { ...parsed, muted: true };
        }
      } catch {
        this.prefs = { ...DEFAULT_AUDIO_PREFERENCES };
      }
    }
  }

  public getPreferences(): AudioPreferences {
    return { ...this.prefs };
  }

  public subscribe(listener: (prefs: AudioPreferences) => void): () => void {
    this.listeners.add(listener);
    listener(this.getPreferences());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snapshot = this.getPreferences();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      } catch {
        // Ignore private browsing storage restrictions
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.prefs.muted ? 0.0001 : this.prefs.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private ensureAmbientSoundscape() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.ambientStarted) return;

    const ambientBus = ctx.createGain();
    ambientBus.gain.value = 0.0001;
    ambientBus.connect(this.masterGain);
    this.ambientGain = ambientBus;

    // Layer 1: Low obsidian harmonic bed (A1 55Hz + E2 82.41Hz + soft fifth shimmer 110.2Hz)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 185;
    droneFilter.Q.value = 1.2;
    droneFilter.connect(ambientBus);

    // Slow LFO breathes the filter cutoff gently over 14 seconds
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 48;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);
    lfo.start();

    const oscConfigs: Array<{ type: OscillatorType; freq: number; gain: number }> = [
      { type: 'sine', freq: 55, gain: 0.045 },
      { type: 'triangle', freq: 82.41, gain: 0.022 },
      { type: 'sine', freq: 110.18, gain: 0.014 },
    ];

    for (const cfg of oscConfigs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = cfg.type;
      osc.frequency.value = cfg.freq;
      g.gain.value = cfg.gain;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start();
    }

    // Layer 2: Soft nocturnal facility air texture (filtered noise buffer)
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Gentle brown-ish smoothing for warm room tone
      channel[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = channel[i];
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 420;
    noiseFilter.Q.value = 0.9;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.018;

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ambientBus);
    noiseSource.start();

    this.ambientStarted = true;
  }

  private syncGains() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const targetMaster = this.prefs.muted ? 0.0001 : Math.max(0.0001, this.prefs.masterVolume);
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.08);

    if (shouldPlayAmbient(this.prefs)) {
      this.ensureAmbientSoundscape();
    }
    if (this.ambientGain) {
      const targetAmbient = shouldPlayAmbient(this.prefs) ? 0.9 : 0.0001;
      this.ambientGain.gain.setTargetAtTime(targetAmbient, now, 0.35);
    }
  }

  public toggleMute(): boolean {
    const nextMuted = !this.prefs.muted;
    this.prefs = { ...this.prefs, muted: nextMuted };
    if (!nextMuted) {
      this.ensureContext();
    }
    this.syncGains();
    this.emit();
    if (!nextMuted) {
      this.playUiClick('confirm');
    }
    return nextMuted;
  }

  public setMuted(muted: boolean) {
    this.prefs = { ...this.prefs, muted };
    if (!muted) {
      this.ensureContext();
    }
    this.syncGains();
    this.emit();
  }

  public toggleAmbient(): boolean {
    const nextAmbient = !this.prefs.ambientEnabled;
    // If user explicitly clicks Ambient while globally muted, unmute so they hear it immediately
    const nextMuted = nextAmbient && this.prefs.muted ? false : this.prefs.muted;
    this.prefs = { ...this.prefs, ambientEnabled: nextAmbient, muted: nextMuted };
    if (!nextMuted) {
      this.ensureContext();
    }
    this.syncGains();
    this.emit();
    if (!nextMuted) {
      this.playUiClick('nav');
    }
    return nextAmbient;
  }

  public toggleSfx(): boolean {
    const nextSfx = !this.prefs.sfxEnabled;
    this.prefs = { ...this.prefs, sfxEnabled: nextSfx };
    this.emit();
    if (nextSfx && !this.prefs.muted) {
      this.playUiClick('default');
    }
    return nextSfx;
  }

  public playUiClick(variant: 'default' | 'nav' | 'confirm' | 'alert' = 'default') {
    if (!shouldPlaySfx(this.prefs)) return;
    const nowMs = Date.now();
    if (variant === 'default' && nowMs - this.lastClickMs < 45) return;
    this.lastClickMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 320;

    if (variant === 'nav') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.032);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    } else if (variant === 'confirm') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.045);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    } else if (variant === 'alert') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.08);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.035, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    } else {
      // Crisp futuristic glass tap
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(860, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.026);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    }

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playTerminalKey(charIndex: number, charCode: number) {
    if (!shouldPlaySfx(this.prefs)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    const freq = computeTerminalKeyFrequency(charIndex, charCode);
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.68, now + 0.018);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 3.2;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.028);
  }

  public playTerminalLineComplete() {
    if (!shouldPlaySfx(this.prefs)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1110, now + 0.06);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playRecoveryChime() {
    if (!shouldPlaySfx(this.prefs)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880]; // Warm A-major resolution arpeggio
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.085;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }
}

export const audioEngine = new CaseZeroAudioEngine();

export function useAudioEngine() {
  const [prefs, setPrefs] = useState<AudioPreferences>(() => audioEngine.getPreferences());

  useEffect(() => {
    return audioEngine.subscribe(setPrefs);
  }, []);

  return {
    prefs,
    isMuted: prefs.muted,
    ambientActive: shouldPlayAmbient(prefs),
    sfxActive: shouldPlaySfx(prefs),
    toggleMute: () => audioEngine.toggleMute(),
    toggleAmbient: () => audioEngine.toggleAmbient(),
    toggleSfx: () => audioEngine.toggleSfx(),
  };
}
