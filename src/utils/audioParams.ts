export interface AudioPreferences {
  muted: boolean;
  ambientEnabled: boolean;
  sfxEnabled: boolean;
  masterVolume: number; // 0.0 to 1.0
}

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = {
  muted: true, // Muted by default per cinematic opening specification
  ambientEnabled: true, // Optional ambient soundscape ready once unmuted
  sfxEnabled: true,
  masterVolume: 0.7,
};

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AUDIO_PREFERENCES.masterVolume;
  return Math.max(0, Math.min(1, Number(value.toFixed(2))));
}

export function normalizeAudioPreferences(raw: unknown): AudioPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUDIO_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_AUDIO_PREFERENCES.muted,
    ambientEnabled:
      typeof obj.ambientEnabled === 'boolean'
        ? obj.ambientEnabled
        : DEFAULT_AUDIO_PREFERENCES.ambientEnabled,
    sfxEnabled:
      typeof obj.sfxEnabled === 'boolean' ? obj.sfxEnabled : DEFAULT_AUDIO_PREFERENCES.sfxEnabled,
    masterVolume:
      typeof obj.masterVolume === 'number'
        ? clampVolume(obj.masterVolume)
        : DEFAULT_AUDIO_PREFERENCES.masterVolume,
  };
}

export function shouldPlayAmbient(prefs: AudioPreferences): boolean {
  return !prefs.muted && prefs.ambientEnabled && prefs.masterVolume > 0;
}

export function shouldPlaySfx(prefs: AudioPreferences): boolean {
  return !prefs.muted && prefs.sfxEnabled && prefs.masterVolume > 0;
}

/**
 * Deterministic per-character terminal key frequency (Hz) so rapid typing
 * sounds organic without harsh repetition.
 */
export function computeTerminalKeyFrequency(charIndex: number, charCode: number): number {
  const base = 1380;
  const jitter = ((charIndex * 37 + charCode * 13) % 11) * 42;
  return base + jitter;
}
