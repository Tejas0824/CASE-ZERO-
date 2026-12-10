import { obfuscateCoordinates } from './investigation.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

export type HyderabadZoneCategory = 'tech' | 'heritage' | 'district' | 'transit';

export interface HyderabadLandmarkSpec {
  id: string;
  name: string;
  formattedAddress: string;
  query: string;
  lat: number;
  lng: number;
  zoneCategory: HyderabadZoneCategory;
  zoneLabel: string;
  accentHex: string;
}

export interface ResolvedHyderabadPlace {
  id: string;
  specId?: string;
  placeId: string;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  primaryType: string;
  rating: number | null;
  userRatingCount: number | null;
  googleMapsURI: string | null;
  source: 'landmark' | 'search' | 'nearby' | 'case';
  zoneCategory: HyderabadZoneCategory;
  zoneLabel: string;
  accentHex: string;
  caseCode?: string;
  reportType?: 'lost' | 'found';
  caseStatus?: string;
}

// Default camera center for Hyderabad, Telangana, India
export const HYDERABAD_DEFAULT_CENTER = { lat: 17.385, lng: 78.4867 } as const;
export const HYDERABAD_DEFAULT_ZOOM = 11;

export interface Hyderabad3DCameraState {
  lat: number;
  lng: number;
  altitude: number;
  range: number;
  tilt: number;
  heading: number;
  roll: number;
}

export const HYDERABAD_3D_MIN_RANGE = 400;
export const HYDERABAD_3D_MAX_RANGE = 65000;
export const HYDERABAD_3D_MIN_TILT = 0;
export const HYDERABAD_3D_MAX_TILT = 82;

export const HYDERABAD_3D_DEFAULT_CAMERA: Hyderabad3DCameraState = {
  lat: HYDERABAD_DEFAULT_CENTER.lat,
  lng: HYDERABAD_DEFAULT_CENTER.lng,
  altitude: 0,
  range: 22000,
  tilt: 58,
  heading: 22,
  roll: 0,
};

export const HYDERABAD_SEARCH_BOUNDS = {
  north: 17.6,
  south: 17.18,
  east: 78.68,
  west: 78.22,
} as const;

/**
 * Single source of truth for the 11 Hyderabad hubs used across the 3D map,
 * local search, and case-to-sector pinning. Bundled with stable IDs and verified
 * coordinates so first load, refresh, tab switching, and local search require
 * zero Google Places API calls.
 */
export const HYDERABAD_LANDMARKS: readonly HyderabadLandmarkSpec[] = [
  {
    id: 'hitec-city',
    name: 'HITEC City',
    formattedAddress: 'HITEC City, Hyderabad, Telangana 500081, India',
    query: 'HITEC City, Hyderabad, Telangana, India',
    lat: 17.4435,
    lng: 78.3772,
    zoneCategory: 'tech',
    zoneLabel: 'Tech Corridor',
    accentHex: '#35D6F2',
  },
  {
    id: 'gachibowli',
    name: 'Gachibowli',
    formattedAddress: 'Gachibowli, Hyderabad, Telangana 500032, India',
    query: 'Gachibowli, Hyderabad, Telangana, India',
    lat: 17.4401,
    lng: 78.3489,
    zoneCategory: 'tech',
    zoneLabel: 'Tech Corridor',
    accentHex: '#35D6F2',
  },
  {
    id: 'madhapur',
    name: 'Madhapur',
    formattedAddress: 'Madhapur, Hyderabad, Telangana 500081, India',
    query: 'Madhapur, Hyderabad, Telangana, India',
    lat: 17.4483,
    lng: 78.3915,
    zoneCategory: 'tech',
    zoneLabel: 'Tech Corridor',
    accentHex: '#35D6F2',
  },
  {
    id: 'banjara-hills',
    name: 'Banjara Hills',
    formattedAddress: 'Banjara Hills, Hyderabad, Telangana 500034, India',
    query: 'Banjara Hills, Hyderabad, Telangana, India',
    lat: 17.4156,
    lng: 78.4347,
    zoneCategory: 'district',
    zoneLabel: 'Urban District',
    accentHex: '#8B6CFF',
  },
  {
    id: 'jubilee-hills',
    name: 'Jubilee Hills',
    formattedAddress: 'Jubilee Hills, Hyderabad, Telangana 500033, India',
    query: 'Jubilee Hills, Hyderabad, Telangana, India',
    lat: 17.4319,
    lng: 78.4071,
    zoneCategory: 'district',
    zoneLabel: 'Urban District',
    accentHex: '#8B6CFF',
  },
  {
    id: 'charminar',
    name: 'Charminar',
    formattedAddress: 'Charminar Rd, Char Kaman, Ghansi Bazaar, Hyderabad, Telangana 500002, India',
    query: 'Charminar, Hyderabad, Telangana, India',
    lat: 17.3616,
    lng: 78.4747,
    zoneCategory: 'heritage',
    zoneLabel: 'Historic Landmark',
    accentHex: '#FFB547',
  },
  {
    id: 'secunderabad',
    name: 'Secunderabad',
    formattedAddress: 'Secunderabad, Hyderabad, Telangana 500003, India',
    query: 'Secunderabad, Telangana, India',
    lat: 17.4399,
    lng: 78.4983,
    zoneCategory: 'heritage',
    zoneLabel: 'Twin City Hub',
    accentHex: '#FFB547',
  },
  {
    id: 'kukatpally',
    name: 'Kukatpally',
    formattedAddress: 'Kukatpally, Hyderabad, Telangana 500072, India',
    query: 'Kukatpally, Hyderabad, Telangana, India',
    lat: 17.4948,
    lng: 78.3996,
    zoneCategory: 'district',
    zoneLabel: 'Urban District',
    accentHex: '#8B6CFF',
  },
  {
    id: 'ameerpet',
    name: 'Ameerpet',
    formattedAddress: 'Ameerpet, Hyderabad, Telangana 500016, India',
    query: 'Ameerpet, Hyderabad, Telangana, India',
    lat: 17.4375,
    lng: 78.4483,
    zoneCategory: 'district',
    zoneLabel: 'Urban District',
    accentHex: '#8B6CFF',
  },
  {
    id: 'hyderabad-railway-station',
    name: 'Hyderabad Railway Station',
    formattedAddress: 'Hyderabad Deccan (Nampally) Station Rd, Nampally, Hyderabad, Telangana 500001, India',
    query: 'Hyderabad Deccan Nampally Railway Station, Hyderabad, Telangana, India',
    lat: 17.392,
    lng: 78.4677,
    zoneCategory: 'transit',
    zoneLabel: 'Major Transit Hub',
    accentHex: '#10B981',
  },
  {
    id: 'rgia-airport',
    name: 'Rajiv Gandhi International Airport',
    formattedAddress: 'Shamshabad, Hyderabad, Telangana 500409, India',
    query: 'Rajiv Gandhi International Airport, Shamshabad, Hyderabad, Telangana, India',
    lat: 17.2403,
    lng: 78.4294,
    zoneCategory: 'transit',
    zoneLabel: 'International Airport',
    accentHex: '#10B981',
  },
];

export const HYDERABAD_BUNDLED_HUBS: readonly ResolvedHyderabadPlace[] = HYDERABAD_LANDMARKS.map(
  (spec) => ({
    id: spec.id,
    specId: spec.id,
    placeId: `hub-${spec.id}`,
    name: spec.name,
    formattedAddress: spec.formattedAddress,
    lat: spec.lat,
    lng: spec.lng,
    primaryType: spec.zoneLabel,
    rating: null,
    userRatingCount: null,
    googleMapsURI: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${spec.lat},${spec.lng}`,
    )}`,
    source: 'landmark',
    zoneCategory: spec.zoneCategory,
    zoneLabel: spec.zoneLabel,
    accentHex: spec.accentHex,
  }),
);

export const NEARBY_PLACE_PRESETS: readonly {
  id: string;
  label: string;
  includedPrimaryTypes: string[];
}[] = [
  { id: 'cafe', label: 'Cafes & Dining', includedPrimaryTypes: ['cafe', 'restaurant'] },
  {
    id: 'transit',
    label: 'Metro & Transit',
    includedPrimaryTypes: ['subway_station', 'train_station', 'transit_station'],
  },
  { id: 'hospital', label: 'Hospitals', includedPrimaryTypes: ['hospital'] },
  { id: 'park', label: 'Parks & Attractions', includedPrimaryTypes: ['park', 'tourist_attraction'] },
  { id: 'mall', label: 'Shopping Malls', includedPrimaryTypes: ['shopping_mall'] },
];

export function sanitizeMapSearchQuery(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function isMapsQuotaError(error: unknown): boolean {
  const parts: string[] = [];
  if (error instanceof Error) {
    parts.push(error.name, error.message);
    const meta = error as Error & { code?: unknown; status?: unknown; cause?: unknown };
    if (meta.code !== undefined) parts.push(String(meta.code));
    if (meta.status !== undefined) parts.push(String(meta.status));
    if (meta.cause !== undefined) parts.push(String(meta.cause));
  } else if (typeof error === 'string') {
    parts.push(error);
  } else {
    try {
      parts.push(JSON.stringify(error ?? ''));
    } catch {
      parts.push(String(error ?? ''));
    }
  }
  const combined = parts.join(' ');
  return /OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|OverQuotaMapError|QuotaExceededError|Too Many Requests|\b429\b/i.test(
    combined,
  );
}

export function filterHyderabadLandmarks(
  places: readonly ResolvedHyderabadPlace[],
  category: 'all' | HyderabadZoneCategory,
  searchTerm: string,
): ResolvedHyderabadPlace[] {
  const q = sanitizeMapSearchQuery(searchTerm).toLowerCase();
  return places.filter((p) => {
    if (category !== 'all' && p.zoneCategory !== category) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.formattedAddress.toLowerCase().includes(q) ||
      p.zoneLabel.toLowerCase().includes(q) ||
      p.primaryType.toLowerCase().includes(q)
    );
  });
}

export function filterHyderabadCases(
  caseMarkers: readonly ResolvedHyderabadPlace[],
  searchTerm: string,
): ResolvedHyderabadPlace[] {
  const q = sanitizeMapSearchQuery(searchTerm).toLowerCase();
  if (!q) return [...caseMarkers];
  return caseMarkers.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.formattedAddress.toLowerCase().includes(q) ||
      c.primaryType.toLowerCase().includes(q) ||
      c.zoneLabel.toLowerCase().includes(q) ||
      (c.caseCode ? c.caseCode.toLowerCase().includes(q) : false) ||
      (c.caseStatus ? c.caseStatus.toLowerCase().replace(/_/g, ' ').includes(q) : false),
  );
}

export function formatDistanceKm(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function clamp3DRange(range: number): number {
  if (!Number.isFinite(range)) return HYDERABAD_3D_DEFAULT_CAMERA.range;
  return Math.round(Math.min(HYDERABAD_3D_MAX_RANGE, Math.max(HYDERABAD_3D_MIN_RANGE, range)));
}

export function clamp3DTilt(tilt: number): number {
  if (!Number.isFinite(tilt)) return HYDERABAD_3D_DEFAULT_CAMERA.tilt;
  return Math.round(Math.min(HYDERABAD_3D_MAX_TILT, Math.max(HYDERABAD_3D_MIN_TILT, tilt)));
}

export function normalizeHeading(heading: number): number {
  if (!Number.isFinite(heading)) return 0;
  const wrapped = ((heading % 360) + 360) % 360;
  return Math.round(wrapped === 360 ? 0 : wrapped);
}

export function computeRangeStep(currentRange: number, direction: 'in' | 'out'): number {
  const factor = direction === 'in' ? 0.68 : 1.45;
  return clamp3DRange(currentRange * factor);
}

export function formatCameraRange(rangeMeters: number): string {
  return formatDistanceKm(rangeMeters);
}

export function buildLandmarkFocusCamera(
  lat: number,
  lng: number,
  range = 2400,
  tilt = 64,
  heading = 28,
): Hyderabad3DCameraState {
  return {
    lat,
    lng,
    altitude: 0,
    range: clamp3DRange(range),
    tilt: clamp3DTilt(tilt),
    heading: normalizeHeading(heading),
    roll: 0,
  };
}

export function isWithinHyderabadBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= HYDERABAD_SEARCH_BOUNDS.south - 0.1 &&
    lat <= HYDERABAD_SEARCH_BOUNDS.north + 0.1 &&
    lng >= HYDERABAD_SEARCH_BOUNDS.west - 0.1 &&
    lng <= HYDERABAD_SEARCH_BOUNDS.east + 0.1
  );
}

function stableHashIndex(text: string, modulo: number): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % Math.max(1, modulo);
}

/**
 * Projects live authorized lost & found dossiers onto the Hyderabad 3D Map with
 * privacy-obfuscated coordinates (~75m-125m). Cases already geolocated in Hyderabad
 * keep their obfuscated coordinates; campus/district labels anchor deterministically
 * to the bundled Hyderabad hubs without requiring any external geocoding calls.
 */
export function mapCasesToHyderabadMarkers(
  cases: readonly CaseRecordDTO[],
  resolvedLandmarks: readonly ResolvedHyderabadPlace[] = HYDERABAD_BUNDLED_HUBS,
): ResolvedHyderabadPlace[] {
  const anchorPool = resolvedLandmarks.length > 0 ? resolvedLandmarks : HYDERABAD_BUNDLED_HUBS;

  return cases.map((c) => {
    let lat = c.publicLat;
    let lng = c.publicLng;

    if (!isWithinHyderabadBounds(lat, lng)) {
      const lowerLoc = c.generalLocation.toLowerCase();
      const matchedLandmark =
        anchorPool.find(
          (lm) =>
            lowerLoc.includes(lm.name.toLowerCase()) ||
            lm.name.toLowerCase().includes(lowerLoc),
        ) ?? anchorPool[stableHashIndex(c.generalLocation, anchorPool.length)];

      const baseLat = matchedLandmark?.lat ?? HYDERABAD_DEFAULT_CENTER.lat;
      const baseLng = matchedLandmark?.lng ?? HYDERABAD_DEFAULT_CENTER.lng;
      const offset = obfuscateCoordinates(baseLat, baseLng, `${c.caseCode}:${c.generalLocation}`);
      lat = offset.publicLat;
      lng = offset.publicLng;
    }

    const accentHex =
      c.status === 'RESOLVED'
        ? '#8B6CFF'
        : c.reportType === 'lost'
          ? '#FF5263'
          : '#10B981';

    return {
      id: `case-${c.caseCode}`,
      placeId: `case-${c.caseCode}`,
      name: `${c.reportType === 'lost' ? 'LOST' : 'FOUND'} · ${c.itemName}`,
      formattedAddress: `${c.generalLocation} · ${c.caseCode} · ${c.eventDate} (Privacy-obfuscated sector)`,
      lat,
      lng,
      primaryType: `${c.reportType === 'lost' ? 'Lost Item' : 'Found Item'} · ${c.category}`,
      rating: null,
      userRatingCount: null,
      googleMapsURI: null,
      source: 'case',
      zoneCategory: 'district',
      zoneLabel: `${c.reportType === 'lost' ? 'Reported Lost' : 'Reported Found'} · ${c.caseCode}`,
      accentHex,
      caseCode: c.caseCode,
      reportType: c.reportType,
      caseStatus: c.status,
    };
  });
}
