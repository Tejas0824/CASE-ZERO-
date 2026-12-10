import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VIDEO_MOTION_PRESETS,
  computeCameraFrameTransform,
  easeInOutCubic,
  getAspectRatioDimensions,
} from './videoMotionMath.ts';

test('getAspectRatioDimensions resolves exact 16:9 and 9:16 HD frames', () => {
  assert.deepEqual(getAspectRatioDimensions('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(getAspectRatioDimensions('9:16'), { width: 720, height: 1280 });
});

test('easeInOutCubic stays monotonic across [0, 1]', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.ok(easeInOutCubic(0.25) < 0.25);
  assert.ok(easeInOutCubic(0.75) > 0.75);
});

test('computeCameraFrameTransform always covers full canvas with zero blank margins', () => {
  const ratios = ['16:9', '9:16'] as const;
  for (const ratio of ratios) {
    const { width, height } = getAspectRatioDimensions(ratio);
    for (const preset of VIDEO_MOTION_PRESETS) {
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const frame = computeCameraFrameTransform({
          sourceWidth: 1600,
          sourceHeight: 1200,
          canvasWidth: width,
          canvasHeight: height,
          progress,
          preset: preset.id,
        });
        assert.ok(frame.drawWidth >= width, `${preset.id} ${ratio} width must cover canvas`);
        assert.ok(frame.drawHeight >= height, `${preset.id} ${ratio} height must cover canvas`);
        const maxShiftX = (frame.drawWidth - width) * 0.5 + 1e-6;
        const maxShiftY = (frame.drawHeight - height) * 0.5 + 1e-6;
        assert.ok(Math.abs(frame.offsetX) <= maxShiftX);
        assert.ok(Math.abs(frame.offsetY) <= maxShiftY);
      }
    }
  }
});
