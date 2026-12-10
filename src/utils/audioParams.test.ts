import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUDIO_PREFERENCES,
  clampVolume,
  computeTerminalKeyFrequency,
  normalizeAudioPreferences,
  shouldPlayAmbient,
  shouldPlaySfx,
} from './audioParams';

test('default audio preferences start muted with ambient and SFX armed', () => {
  assert.equal(DEFAULT_AUDIO_PREFERENCES.muted, true);
  assert.equal(shouldPlayAmbient(DEFAULT_AUDIO_PREFERENCES), false);
  assert.equal(shouldPlaySfx(DEFAULT_AUDIO_PREFERENCES), false);
});

test('unmuting enables SFX and optional ambient independently', () => {
  const unmuted = { ...DEFAULT_AUDIO_PREFERENCES, muted: false };
  assert.equal(shouldPlayAmbient(unmuted), true);
  assert.equal(shouldPlaySfx(unmuted), true);

  const sfxOnly = { ...unmuted, ambientEnabled: false };
  assert.equal(shouldPlayAmbient(sfxOnly), false);
  assert.equal(shouldPlaySfx(sfxOnly), true);

  const zeroVol = { ...unmuted, masterVolume: 0 };
  assert.equal(shouldPlayAmbient(zeroVol), false);
  assert.equal(shouldPlaySfx(zeroVol), false);
});

test('normalizeAudioPreferences safely handles corrupted or partial storage values', () => {
  assert.deepEqual(normalizeAudioPreferences(null), DEFAULT_AUDIO_PREFERENCES);
  assert.deepEqual(normalizeAudioPreferences({ muted: false, masterVolume: 2.5 }), {
    muted: false,
    ambientEnabled: true,
    sfxEnabled: true,
    masterVolume: 1,
  });
  assert.equal(clampVolume(-0.4), 0);
  assert.equal(clampVolume(Number.NaN), DEFAULT_AUDIO_PREFERENCES.masterVolume);
});

test('terminal key frequency varies cleanly within crisp digital range', () => {
  const f1 = computeTerminalKeyFrequency(0, 73);
  const f2 = computeTerminalKeyFrequency(1, 78);
  assert.ok(f1 >= 1380 && f1 <= 1900);
  assert.ok(f2 >= 1380 && f2 <= 1900);
  assert.notEqual(f1, f2);
});
