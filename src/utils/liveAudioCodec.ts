/**
 * Manual 16-bit Little-Endian PCM audio utilities for Gemini Live API (`gemini-4-live`).
 * Input stream: 16kHz mono PCM (`audio/pcm;rate=16000`).
 * Output stream: 24kHz mono PCM played on a dedicated 24kHz AudioContext.
 */

export function float32ToInt16Pcm(float32: Float32Array): Int16Array {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    out[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return out;
}

export function int16PcmToFloat32(int16: Int16Array): Float32Array {
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    const v = int16[i];
    out[i] = v < 0 ? v / 32768 : v / 32767;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeFloat32PcmToBase64(float32: Float32Array): string {
  const int16 = float32ToInt16Pcm(float32);
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  return bytesToBase64(bytes);
}

export function decodeBase64PcmToFloat32(base64: string): Float32Array {
  const bytes = base64ToBytes(base64);
  const evenLength = bytes.byteLength - (bytes.byteLength % 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, evenLength);
  const int16 = new Int16Array(evenLength / 2);
  for (let i = 0; i < int16.length; i++) {
    int16[i] = view.getInt16(i * 2, true);
  }
  return int16PcmToFloat32(int16);
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Boost gently for human speech clarity on meter bars
  return Math.max(0, Math.min(1, rms * 3.4));
}

export function computeNextPlaybackSchedule(
  audioContextCurrentTime: number,
  previousNextStartTime: number,
  bufferDuration: number,
  safetyLeadSeconds = 0.015,
): { startAt: number; nextStartTime: number } {
  const safeDuration = Math.max(0, bufferDuration);
  const startAt = Math.max(audioContextCurrentTime + safetyLeadSeconds, previousNextStartTime);
  return {
    startAt,
    nextStartTime: startAt + safeDuration,
  };
}
