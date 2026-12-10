import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARTIFACT_CATALOG,
  FINISH_PRESETS,
  clampExplodeAmount,
  computeExplodePosition,
  dampScalar,
} from './studio3dPresets.ts';

test('ARTIFACT_CATALOG exposes 3 composite multi-part forensic models', () => {
  assert.equal(ARTIFACT_CATALOG.length, 3);
  for (const artifact of ARTIFACT_CATALOG) {
    assert.ok(artifact.partCount >= 6, `${artifact.id} should be a composite model`);
  }
});

test('FINISH_PRESETS maintain >= 0.25 roughness contrast between metal and matte parts', () => {
  for (const finish of FINISH_PRESETS) {
    assert.ok(
      finish.matteRoughness - finish.primaryRoughness >= 0.25,
      `${finish.id} needs >= 0.25 roughness separation`,
    );
  }
});

test('computeExplodePosition clamps explode amount and shifts linearly', () => {
  assert.deepEqual(computeExplodePosition([1, 2, 3], [0, 2, 0], 0), [1, 2, 3]);
  assert.deepEqual(computeExplodePosition([1, 2, 3], [0, 2, 0], 0.5), [1, 3, 3]);
  assert.deepEqual(computeExplodePosition([1, 2, 3], [0, 2, 0], 4), [1, 4, 3]);
  assert.equal(clampExplodeAmount(Number.NaN), 0);
});

test('dampScalar approaches target monotonically without overshooting', () => {
  const v1 = dampScalar(0, 1, 8, 0.016);
  const v2 = dampScalar(v1, 1, 8, 0.016);
  assert.ok(v1 > 0 && v1 < 1);
  assert.ok(v2 > v1 && v2 < 1);
});
