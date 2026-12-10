import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNextPlaybackSchedule,
  computeRmsLevel,
  decodeBase64PcmToFloat32,
  encodeFloat32PcmToBase64,
  float32ToInt16Pcm,
} from './liveAudioCodec.ts';

test('float32ToInt16Pcm clamps out-of-range samples cleanly', () => {
  const input = new Float32Array([-2.5, -1, 0, 1, 3.2]);
  const pcm = float32ToInt16Pcm(input);
  assert.equal(pcm[0], -32768);
  assert.equal(pcm[1], -32768);
  assert.equal(pcm[2], 0);
  assert.equal(pcm[3], 32767);
  assert.equal(pcm[4], 32767);
});

test('encodeFloat32PcmToBase64 and decodeBase64PcmToFloat32 round-trip accurately', () => {
  const original = new Float32Array([0, 0.25, -0.5, 0.75, -0.95]);
  const b64 = encodeFloat32PcmToBase64(original);
  const decoded = decodeBase64PcmToFloat32(b64);
  assert.equal(decoded.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.ok(Math.abs(decoded[i] - original[i]) < 0.001);
  }
});

test('computeNextPlaybackSchedule prevents overlap and eliminates jitter gaps', () => {
  const first = computeNextPlaybackSchedule(1.0, 0, 0.2, 0.015);
  assert.ok(Math.abs(first.startAt - 1.015) < 1e-6);
  assert.ok(Math.abs(first.nextStartTime - 1.215) < 1e-6);

  const second = computeNextPlaybackSchedule(1.05, first.nextStartTime, 0.2, 0.015);
  assert.ok(Math.abs(second.startAt - 1.215) < 1e-6);
  assert.ok(Math.abs(second.nextStartTime - 1.415) < 1e-6);
});

test('computeRmsLevel returns bounded 0..1 level', () => {
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0])), 0);
  const loud = computeRmsLevel(new Float32Array([0.9, -0.9, 0.9]));
  assert.equal(loud, 1);
});
