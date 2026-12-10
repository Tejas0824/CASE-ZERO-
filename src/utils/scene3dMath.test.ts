import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  computeCameraScrollPose,
  computePointerParallax,
  computeTiltCardTransform,
  dampValue,
} from './scene3dMath';

test('dampValue approaches target smoothly and respects delta clamping', () => {
  const step1 = dampValue(0, 10, 5, 0.016);
  assert.ok(step1 > 0 && step1 < 10);
  const bigDelta = dampValue(0, 10, 5, 5.0);
  const clampedDelta = dampValue(0, 10, 5, 0.1);
  assert.equal(bigDelta, clampedDelta);
});

test('computePointerParallax clamps extreme input and zeroes under reduced motion', () => {
  const extreme = computePointerParallax(5, -5, false);
  const unit = computePointerParallax(1, -1, false);
  assert.deepEqual(extreme, unit);

  const reduced = computePointerParallax(0.8, 0.4, true);
  assert.deepEqual(reduced, { rotX: 0, rotY: 0, camOffsetX: 0, camOffsetY: 0 });
});

test('computeCameraScrollPose shifts camera depth and height smoothly from top to bottom', () => {
  const top = computeCameraScrollPose(0, false);
  const mid = computeCameraScrollPose(0.5, false);
  const bottom = computeCameraScrollPose(1, false);

  assert.ok(bottom.z > top.z);
  assert.ok(bottom.y < top.y);
  assert.ok(mid.x < top.x);

  const mobileTop = computeCameraScrollPose(0, true);
  assert.ok(mobileTop.z > top.z);
  assert.equal(mobileTop.x, 0);
});

test('computeTiltCardTransform computes bounded tilt angles and glare coordinates', () => {
  const center = computeTiltCardTransform(0.5, 0.5, 6, false);
  assert.deepEqual(center, { rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 });

  const topLeft = computeTiltCardTransform(0, 0, 6, false);
  assert.equal(topLeft.rotateX, 6);
  assert.equal(topLeft.rotateY, -6);
  assert.equal(topLeft.glareX, 0);
  assert.equal(topLeft.glareY, 0);

  const reduced = computeTiltCardTransform(0.9, 0.1, 6, true);
  assert.deepEqual(reduced, { rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 });
  assert.equal(clamp(NaN, 0, 1), 0);
});
