export type ArtifactId = 'watch' | 'lens' | 'scanner';
export type FinishId = 'titanium' | 'obsidian' | 'brass';
export type LightingPresetId = 'lab' | 'warm-key' | 'cyan-noir';
export type CameraPresetId = 'hero' | 'top' | 'detail' | 'profile';

export interface ArtifactSpec {
  id: ArtifactId;
  caseCode: string;
  name: string;
  subtitle: string;
  category: string;
  partCount: number;
  inspectionNote: string;
  dimensionsMm: string;
}

export interface FinishSpec {
  id: FinishId;
  label: string;
  swatchHex: string;
  primaryHex: number;
  primaryMetalness: number;
  primaryRoughness: number;
  accentHex: number;
  accentMetalness: number;
  accentRoughness: number;
  matteHex: number;
  matteRoughness: number;
}

export interface LightingPresetSpec {
  id: LightingPresetId;
  label: string;
  backgroundHex: number;
  fogDensity: number;
  keyHex: number;
  keyIntensity: number;
  keyPosition: [number, number, number];
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimIntensity: number;
  exposure: number;
}

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const ARTIFACT_CATALOG: readonly ArtifactSpec[] = [
  {
    id: 'watch',
    caseCode: 'CZ-2026-0001',
    name: 'Brushed Steel Minimalist Watch',
    subtitle: 'Machined 316L case · domed sapphire crystal · articulated links',
    category: 'Accessories',
    partCount: 11,
    inspectionNote:
      'Micro-chamfered lugs and engraved rear caseback geometry reconstructed for forensic comparison.',
    dimensionsMm: '40.5 × 40.5 × 9.8 mm',
  },
  {
    id: 'lens',
    caseCode: 'CZ-2026-0004',
    name: '35mm Prime Optical Lens',
    subtitle: 'Anodized lathe barrel · knurled focus ring · multi-coated glass',
    category: 'Photography',
    partCount: 10,
    inspectionNote:
      'Recessed front optic group, brass bayonet mount, and tactile knurling bands modeled at true proportions.',
    dimensionsMm: '66.0 × 66.0 × 74.2 mm',
  },
  {
    id: 'scanner',
    caseCode: 'ORION-MK4',
    name: 'ORION Forensic Telemetry Node',
    subtitle: 'Tri-axis spectral housing · gyro rings · optical sensor array',
    category: 'Forensics',
    partCount: 10,
    inspectionNote:
      'Modular field scanner unit used across campus evidence corridors for high-resolution artifact indexing.',
    dimensionsMm: '112.0 × 112.0 × 94.0 mm',
  },
] as const;

export const FINISH_PRESETS: readonly FinishSpec[] = [
  {
    id: 'titanium',
    label: 'Brushed Titanium',
    swatchHex: '#A9B6C7',
    primaryHex: 0x9aa8ba,
    primaryMetalness: 0.88,
    primaryRoughness: 0.28,
    accentHex: 0x35d6f2,
    accentMetalness: 0.72,
    accentRoughness: 0.22,
    matteHex: 0x1b2333,
    matteRoughness: 0.76,
  },
  {
    id: 'obsidian',
    label: 'Obsidian Anodized',
    swatchHex: '#252E3F',
    primaryHex: 0x263042,
    primaryMetalness: 0.78,
    primaryRoughness: 0.34,
    accentHex: 0x6ea8ff,
    accentMetalness: 0.65,
    accentRoughness: 0.24,
    matteHex: 0x141822,
    matteRoughness: 0.82,
  },
  {
    id: 'brass',
    label: 'Machined Brass',
    swatchHex: '#C59B5F',
    primaryHex: 0xc29858,
    primaryMetalness: 0.9,
    primaryRoughness: 0.26,
    accentHex: 0x38bdf8,
    accentMetalness: 0.62,
    accentRoughness: 0.28,
    matteHex: 0x1e222b,
    matteRoughness: 0.78,
  },
] as const;

export const LIGHTING_PRESETS: readonly LightingPresetSpec[] = [
  {
    id: 'lab',
    label: 'Forensic Lab',
    backgroundHex: 0x0b101b,
    fogDensity: 0.032,
    keyHex: 0xfff3e0,
    keyIntensity: 2.5,
    keyPosition: [4.2, 6.5, 4.6],
    hemiSkyHex: 0x8fb8ff,
    hemiGroundHex: 0x1a1e2a,
    hemiIntensity: 0.72,
    rimHex: 0x35d6f2,
    rimIntensity: 1.15,
    exposure: 1.05,
  },
  {
    id: 'warm-key',
    label: 'Studio Tungsten',
    backgroundHex: 0x120f13,
    fogDensity: 0.03,
    keyHex: 0xffd7a8,
    keyIntensity: 2.8,
    keyPosition: [5.0, 5.4, 3.8],
    hemiSkyHex: 0xaabbe0,
    hemiGroundHex: 0x29201c,
    hemiIntensity: 0.68,
    rimHex: 0x7cb8ff,
    rimIntensity: 0.9,
    exposure: 1.04,
  },
  {
    id: 'cyan-noir',
    label: 'Cyan Noir',
    backgroundHex: 0x060a13,
    fogDensity: 0.038,
    keyHex: 0xd8f1ff,
    keyIntensity: 2.2,
    keyPosition: [-3.8, 6.2, 4.4],
    hemiSkyHex: 0x4ca8e0,
    hemiGroundHex: 0x121826,
    hemiIntensity: 0.62,
    rimHex: 0x8b6cff,
    rimIntensity: 1.35,
    exposure: 1.02,
  },
] as const;

export const CAMERA_PRESETS: readonly CameraPresetSpec[] = [
  { id: 'hero', label: 'Hero 3/4', position: [3.2, 2.35, 3.85], target: [0, 0.72, 0] },
  { id: 'detail', label: 'Macro Detail', position: [1.55, 1.42, 2.05], target: [0, 0.78, 0] },
  { id: 'top', label: 'Overhead', position: [0.05, 4.65, 1.05], target: [0, 0.55, 0] },
  { id: 'profile', label: 'Side Profile', position: [4.35, 1.15, 0.2], target: [0, 0.68, 0] },
] as const;

export function getFinishPreset(id: FinishId): FinishSpec {
  return FINISH_PRESETS.find((p) => p.id === id) ?? FINISH_PRESETS[0];
}

export function getLightingPreset(id: LightingPresetId): LightingPresetSpec {
  return LIGHTING_PRESETS.find((p) => p.id === id) ?? LIGHTING_PRESETS[0];
}

export function getCameraPreset(id: CameraPresetId): CameraPresetSpec {
  return CAMERA_PRESETS.find((p) => p.id === id) ?? CAMERA_PRESETS[0];
}

export function clampExplodeAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function computeExplodePosition(
  base: readonly [number, number, number],
  explodeVector: readonly [number, number, number],
  amount: number,
): [number, number, number] {
  const t = clampExplodeAmount(amount);
  return [
    base[0] + explodeVector[0] * t,
    base[1] + explodeVector[1] * t,
    base[2] + explodeVector[2] * t,
  ];
}

export function dampScalar(current: number, target: number, lambda: number, dtSeconds: number): number {
  const safeDt = Math.max(0, Math.min(0.1, dtSeconds));
  const factor = 1 - Math.exp(-lambda * safeDt);
  return current + (target - current) * factor;
}
