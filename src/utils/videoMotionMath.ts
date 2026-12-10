export type VideoAspectRatio = '16:9' | '9:16';
export type VideoMotionPresetId =
  | 'push-in'
  | 'forensic-pan'
  | 'dolly-pull'
  | 'orbital-drift'
  | 'focus-sweep';

export interface VideoMotionPreset {
  id: VideoMotionPresetId;
  label: string;
  description: string;
}

export const VIDEO_MOTION_PRESETS: readonly VideoMotionPreset[] = [
  {
    id: 'push-in',
    label: 'Cinematic Push-In',
    description: 'Smooth dolly zoom into the central subject with subtle vertical lift.',
  },
  {
    id: 'forensic-pan',
    label: 'Forensic Pan',
    description: 'Steady horizontal evidence sweep across surface details and marks.',
  },
  {
    id: 'dolly-pull',
    label: 'Reveal Pull-Back',
    description: 'Starts tight on subject textures and pulls out to reveal full framing.',
  },
  {
    id: 'orbital-drift',
    label: 'Subtle Parallax Drift',
    description: 'Slow diagonal camera glide with gentle micro-rotation and light sweep.',
  },
  {
    id: 'focus-sweep',
    label: 'Inspection Sweep',
    description: 'Diagonal scan across key quadrants with subtle cyan forensic light beam.',
  },
] as const;

export function getAspectRatioDimensions(aspectRatio: VideoAspectRatio): {
  width: number;
  height: number;
} {
  if (aspectRatio === '9:16') {
    return { width: 720, height: 1280 };
  }
  return { width: 1280, height: 720 };
}

export function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

export interface CameraFrameTransform {
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
  rotationRad: number;
  scanBeamX: number;
}

/**
 * Computes cover-fitted draw bounds + camera motion offsets guaranteed to cover
 * the entire target canvas without exposing blank edges for any progress t in [0, 1].
 */
export function computeCameraFrameTransform(params: {
  sourceWidth: number;
  sourceHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  progress: number;
  preset: VideoMotionPresetId;
}): CameraFrameTransform {
  const { sourceWidth, sourceHeight, canvasWidth, canvasHeight, preset } = params;
  const t = easeInOutCubic(params.progress);
  const safeSrcW = Math.max(1, sourceWidth);
  const safeSrcH = Math.max(1, sourceHeight);

  const coverScale = Math.max(canvasWidth / safeSrcW, canvasHeight / safeSrcH);

  let zoom = 1.12;
  let panNormX = 0; // [-1, 1] fraction of available slack
  let panNormY = 0;
  let rotationRad = 0;

  switch (preset) {
    case 'push-in':
      zoom = 1.06 + 0.18 * t;
      panNormY = (0.35 - 0.7 * t) * 0.5;
      break;
    case 'forensic-pan':
      zoom = 1.2;
      panNormX = -0.85 + 1.7 * t;
      panNormY = Math.sin(t * Math.PI) * 0.15;
      break;
    case 'dolly-pull':
      zoom = 1.26 - 0.18 * t;
      panNormY = (-0.25 + 0.5 * t) * 0.4;
      break;
    case 'orbital-drift':
      zoom = 1.14 + 0.08 * Math.sin(t * Math.PI);
      panNormX = -0.55 + 1.1 * t;
      panNormY = 0.45 - 0.9 * t;
      rotationRad = (-0.018 + 0.036 * t);
      break;
    case 'focus-sweep':
      zoom = 1.16 + 0.08 * t;
      panNormX = 0.6 - 1.2 * t;
      panNormY = -0.35 + 0.7 * t;
      break;
  }

  // Extra safety margin when rotating so corners stay completely covered
  const rotMargin = Math.abs(rotationRad) > 0.0001 ? 1.06 : 1.0;
  const finalScale = coverScale * zoom * rotMargin;
  const drawWidth = safeSrcW * finalScale;
  const drawHeight = safeSrcH * finalScale;

  const maxShiftX = Math.max(0, (drawWidth - canvasWidth) * 0.5);
  const maxShiftY = Math.max(0, (drawHeight - canvasHeight) * 0.5);

  const offsetX = Math.max(-maxShiftX, Math.min(maxShiftX, panNormX * maxShiftX));
  const offsetY = Math.max(-maxShiftY, Math.min(maxShiftY, panNormY * maxShiftY));

  return {
    drawWidth,
    drawHeight,
    offsetX,
    offsetY,
    rotationRad,
    scanBeamX: -0.2 + 1.4 * t,
  };
}
