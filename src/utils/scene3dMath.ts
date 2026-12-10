export interface PointerParallaxTarget {
  rotX: number;
  rotY: number;
  camOffsetX: number;
  camOffsetY: number;
}

export interface CameraScrollPose {
  x: number;
  y: number;
  z: number;
  lookY: number;
}

export interface TiltCardTransform {
  rotateX: number;
  rotateY: number;
  glareX: number;
  glareY: number;
}

/**
 * Clamps a numeric value to [min, max].
 */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Frame-rate-independent exponential damping (matches THREE.MathUtils.damp).
 */
export function dampValue(current: number, target: number, lambda: number, dt: number): number {
  const safeDt = clamp(dt, 0, 0.1);
  return current + (target - current) * (1 - Math.exp(-lambda * safeDt));
}

/**
 * Maps normalized pointer coordinates (-1..1) into subtle 3D scene tilt & camera parallax offsets.
 */
export function computePointerParallax(
  normX: number,
  normY: number,
  reducedMotion = false,
): PointerParallaxTarget {
  if (reducedMotion) {
    return { rotX: 0, rotY: 0, camOffsetX: 0, camOffsetY: 0 };
  }
  const x = clamp(normX, -1, 1);
  const y = clamp(normY, -1, 1);
  return {
    rotX: y * 0.22,
    rotY: x * 0.34,
    camOffsetX: x * 0.85,
    camOffsetY: -y * 0.42,
  };
}

/**
 * Computes smooth scroll-driven 3D camera choreography across the landing experience.
 * scrollProgress is normalized 0 (top of hero) to 1 (bottom of page).
 */
export function computeCameraScrollPose(
  scrollProgress: number,
  compactViewport = false,
): CameraScrollPose {
  const t = clamp(scrollProgress, 0, 1);
  const baseZ = compactViewport ? 9.6 : 7.6;
  const baseX = compactViewport ? 0 : 1.35;
  return {
    x: baseX - Math.sin(t * Math.PI) * (compactViewport ? 0.45 : 1.1),
    y: 1.05 - t * 1.45,
    z: baseZ + t * 2.1,
    lookY: 0.15 - t * 0.75,
  };
}

/**
 * Computes subtle, ergonomic 3D tilt rotation and specular glare percentages for interactive cards.
 */
export function computeTiltCardTransform(
  relX: number,
  relY: number,
  maxTiltDeg = 6,
  reducedMotion = false,
): TiltCardTransform {
  const cx = clamp(relX, 0, 1);
  const cy = clamp(relY, 0, 1);
  if (reducedMotion) {
    return { rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 };
  }
  const maxTilt = clamp(maxTiltDeg, 0, 12);
  const rotateY = (cx - 0.5) * 2 * maxTilt;
  const rotateX = (0.5 - cy) * 2 * maxTilt;
  return {
    rotateX: Number(rotateX.toFixed(2)),
    rotateY: Number(rotateY.toFixed(2)),
    glareX: Math.round(cx * 100),
    glareY: Math.round(cy * 100),
  };
}
