export interface RankTier {
  level: number;
  title: string;
  minXp: number;
}

export const RANK_TIERS: RankTier[] = [
  { level: 1, title: 'ROOKIE', minXp: 0 },
  { level: 2, title: 'OBSERVER', minXp: 150 },
  { level: 3, title: 'INVESTIGATOR', minXp: 400 },
  { level: 4, title: 'SPECIAL DETECTIVE', minXp: 800 },
  { level: 5, title: 'MASTER DETECTIVE', minXp: 1400 },
  { level: 6, title: 'ELITE INVESTIGATOR', minXp: 2200 },
];

export const ITEM_CATEGORIES = [
  'Electronics & Audio',
  'Watches & Jewellery',
  'Notebooks & Academic',
  'Bags & Accessories',
  'Keys & Campus IDs',
  'Photography & Optics',
  'Personal Belongings',
] as const;

export const CAMPUS_ZONES: {
  name: string;
  lat: number;
  lng: number;
}[] = [
  { name: 'Central Campus Library', lat: 1.2966, lng: 103.7764 },
  { name: 'Main Auditorium & Plaza', lat: 1.2984, lng: 103.7731 },
  { name: 'Engineering Innovation Wing', lat: 1.2995, lng: 103.7712 },
  { name: 'Student Union Atrium', lat: 1.2953, lng: 103.7749 },
  { name: 'Science & Optics Pavilion', lat: 1.2969, lng: 103.7801 },
  { name: 'Sports & Aquatic Complex', lat: 1.3008, lng: 103.7758 },
  { name: 'Design Studio Courtyard', lat: 1.2974, lng: 103.7704 },
  { name: 'North Transit Hub', lat: 1.3016, lng: 103.7722 },
];

export function calculateRankFromXp(xp: number): {
  level: number;
  title: string;
  nextRankXp: number | null;
  progressPercent: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  let current = RANK_TIERS[0];
  let next: RankTier | null = RANK_TIERS[1] ?? null;

  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (safeXp >= RANK_TIERS[i].minXp) {
      current = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] ?? null;
    }
  }

  if (!next) {
    return {
      level: current.level,
      title: current.title,
      nextRankXp: null,
      progressPercent: 100,
    };
  }

  const span = next.minXp - current.minXp;
  const gained = safeXp - current.minXp;
  const progressPercent = Math.min(100, Math.max(0, Math.round((gained / span) * 100)));

  return {
    level: current.level,
    title: current.title,
    nextRankXp: next.minXp,
    progressPercent,
  };
}

export function formatCaseCode(sequenceNumber: number, year = 2026): string {
  const safeSeq = Math.max(1, Math.floor(sequenceNumber));
  return `CZ-${year}-${String(safeSeq).padStart(4, '0')}`;
}

/**
 * Deterministic privacy offset (~75m to ~125m) so public map markers protect
 * exact locations of sensitive belongings while remaining visually stable.
 */
export function obfuscateCoordinates(
  lat: number,
  lng: number,
  seedKey: string,
): { publicLat: number; publicLng: number } {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalizedA = ((hash >>> 0) % 1000) / 1000;
  const normalizedB = (((hash >>> 0) / 1000) % 1000) / 1000;
  const angle = normalizedA * Math.PI * 2;
  const radiusDeg = 0.0007 + normalizedB * 0.00045; // ~75m - 125m
  const publicLat = Number((lat + Math.cos(angle) * radiusDeg).toFixed(5));
  const publicLng = Number((lng + Math.sin(angle) * radiusDeg).toFixed(5));
  return { publicLat, publicLng };
}

export function computeCosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  const raw = dot / denom;
  return Math.max(0, Math.min(1, raw));
}

export function computeHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeLocationProximityScore(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  locationNameA: string,
  locationNameB: string,
): number {
  const meters = computeHaversineMeters(lat1, lng1, lat2, lng2);
  let score = 0;
  if (meters <= 150) score = 95;
  else if (meters <= 400) score = 82;
  else if (meters <= 900) score = 65;
  else if (meters <= 2000) score = 45;
  else score = 20;

  const normA = locationNameA.toLowerCase();
  const normB = locationNameB.toLowerCase();
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    score = Math.max(score, 94);
  }
  return score;
}

export function computeTemporalScore(lostDateStr: string, foundDateStr: string): number {
  const lostMs = Date.parse(lostDateStr);
  const foundMs = Date.parse(foundDateStr);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 50;

  const diffDays = (foundMs - lostMs) / (1000 * 60 * 60 * 24);
  // Found slightly before reported lost date is unlikely unless timezone/date typo
  if (diffDays < -2) return 15;
  if (diffDays < 0) return 60;
  if (diffDays <= 1) return 96;
  if (diffDays <= 3) return 85;
  if (diffDays <= 7) return 70;
  if (diffDays <= 14) return 52;
  return 30;
}

export function computeTokenOverlapScore(textA: string, textB: string): number {
  const tokenize = (input: string) =>
    new Set(
      input
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2),
    );
  const setA = tokenize(textA);
  const setB = tokenize(textB);
  if (!setA.size || !setB.size) return 0;

  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) overlap++;
  }
  const union = setA.size + setB.size - overlap;
  const jaccard = union === 0 ? 0 : overlap / union;
  return Math.round(Math.min(100, jaccard * 145));
}

export interface NexusScoreInput {
  hasEmbeddings: boolean;
  embeddingCosine: number; // 0..1
  textScore: number; // 0..100
  locationScore: number; // 0..100
  timeScore: number; // 0..100
  sameCategory: boolean;
  colorMatch: boolean;
}

export interface NexusScoreResult {
  overallScore: number;
  visualScore: number;
  similarityMethod: string;
}

/**
 * Weighted NEXUS match score calculation.
 * Clearly distinguishes genuine multimodal embedding similarity from
 * structured visual-attribute + text fallback when embeddings are unavailable.
 */
export function computeWeightedNexusScore(input: NexusScoreInput): NexusScoreResult {
  const visualScore = input.hasEmbeddings
    ? Math.round(Math.max(0, Math.min(100, input.embeddingCosine * 100)))
    : Math.round(
        Math.min(
          100,
          (input.sameCategory ? 48 : 12) +
            (input.colorMatch ? 30 : 8) +
            input.textScore * 0.22,
        ),
      );

  const weights = input.hasEmbeddings
    ? { visual: 0.4, text: 0.3, location: 0.18, time: 0.12 }
    : { visual: 0.25, text: 0.4, location: 0.2, time: 0.15 };

  let weighted =
    visualScore * weights.visual +
    input.textScore * weights.text +
    input.locationScore * weights.location +
    input.timeScore * weights.time;

  if (input.sameCategory) weighted += 6;
  if (input.colorMatch) weighted += 4;

  const overallScore = Math.round(Math.max(0, Math.min(99, weighted)));
  const similarityMethod = input.hasEmbeddings
    ? 'Gemini Multimodal Embedding (gemini-embedding-2 cosine similarity) + Spatial-Temporal Scoring'
    : 'Structured Visual Attribute & Textual Cross-Analysis + Spatial-Temporal Scoring';

  return { overallScore, visualScore, similarityMethod };
}

export function validateSafeImageDataUrl(dataUrl: string): {
  valid: boolean;
  mimeType?: string;
  base64Data?: string;
  sizeBytes?: number;
  error?: string;
} {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim(),
  );
  if (!match) {
    return {
      valid: false,
      error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP photograph.',
    };
  }
  const mimeType = match[1];
  const base64Data = match[2];
  const sizeBytes = Math.floor((base64Data.length * 3) / 4);
  const maxBytes = 5 * 1024 * 1024;
  if (sizeBytes > maxBytes) {
    return {
      valid: false,
      error: 'Photograph exceeds the 5 MB upload limit.',
    };
  }
  return { valid: true, mimeType, base64Data, sizeBytes };
}

export function resolveCampusCoordinates(locationName: string): { lat: number; lng: number } {
  const lower = locationName.toLowerCase();
  const matched = CAMPUS_ZONES.find((z) => {
    const words = z.name.toLowerCase().split(/\s+/);
    return words.some((w) => w.length > 3 && lower.includes(w));
  });
  if (matched) return { lat: matched.lat, lng: matched.lng };
  return { lat: CAMPUS_ZONES[0].lat, lng: CAMPUS_ZONES[0].lng };
}
