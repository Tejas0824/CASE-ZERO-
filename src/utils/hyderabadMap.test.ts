import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLandmarkFocusCamera,
  clamp3DRange,
  clamp3DTilt,
  computeRangeStep,
  filterHyderabadCases,
  filterHyderabadLandmarks,
  formatCameraRange,
  formatDistanceKm,
  HYDERABAD_3D_MAX_RANGE,
  HYDERABAD_3D_MAX_TILT,
  HYDERABAD_3D_MIN_RANGE,
  HYDERABAD_3D_MIN_TILT,
  HYDERABAD_BUNDLED_HUBS,
  HYDERABAD_LANDMARKS,
  isMapsQuotaError,
  isWithinHyderabadBounds,
  mapCasesToHyderabadMarkers,
  normalizeHeading,
  sanitizeMapSearchQuery,
  type ResolvedHyderabadPlace,
} from './hyderabadMap.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

test('HYDERABAD_LANDMARKS and HYDERABAD_BUNDLED_HUBS provide all 11 hubs with stable IDs and valid coordinates', () => {
  const names = HYDERABAD_LANDMARKS.map((l) => l.name);
  const expected = [
    'HITEC City',
    'Gachibowli',
    'Madhapur',
    'Banjara Hills',
    'Jubilee Hills',
    'Charminar',
    'Secunderabad',
    'Kukatpally',
    'Ameerpet',
    'Hyderabad Railway Station',
    'Rajiv Gandhi International Airport',
  ];
  assert.equal(names.length, 11);
  assert.equal(HYDERABAD_BUNDLED_HUBS.length, 11);
  const ids = new Set(HYDERABAD_BUNDLED_HUBS.map((h) => h.id));
  assert.equal(ids.size, 11, 'All 11 hub IDs must be unique and stable');

  for (const name of expected) {
    assert.ok(names.includes(name), `Missing required Hyderabad landmark: ${name}`);
  }
  for (const hub of HYDERABAD_BUNDLED_HUBS) {
    assert.equal(hub.source, 'landmark');
    assert.ok(
      isWithinHyderabadBounds(hub.lat, hub.lng),
      `Bundled hub ${hub.name} coordinates (${hub.lat}, ${hub.lng}) should fall within Hyderabad bounds`,
    );
  }
});

test('isMapsQuotaError detects quota exhaustion without false positives on empty results', () => {
  assert.equal(isMapsQuotaError(new Error('RESOURCE_EXHAUSTED: 429')), true);
  assert.equal(isMapsQuotaError(new Error('OVER_QUERY_LIMIT')), true);
  assert.equal(isMapsQuotaError(new Error('OverQuotaMapError')), true);
  assert.equal(isMapsQuotaError(new Error('ZERO_RESULTS')), false);
  assert.equal(isMapsQuotaError(new Error('Network offline')), false);
});

test('filterHyderabadLandmarks and filterHyderabadCases support local zero-Places search', () => {
  assert.equal(filterHyderabadLandmarks(HYDERABAD_BUNDLED_HUBS, 'tech', '').length, 3);
  assert.equal(
    filterHyderabadLandmarks(HYDERABAD_BUNDLED_HUBS, 'all', 'charminar')[0]?.name,
    'Charminar',
  );
  assert.equal(filterHyderabadLandmarks(HYDERABAD_BUNDLED_HUBS, 'transit', '').length, 2);

  const sampleCases: CaseRecordDTO[] = [
    {
      id: 1,
      caseCode: 'CZ-2026-0001',
      reportType: 'lost',
      itemName: 'Brushed Steel Wristwatch',
      category: 'Watches & Jewellery',
      description: 'Silver watch with navy dial',
      color: 'Silver',
      eventDate: '2026-12-08',
      approximateTime: '14:00',
      generalLocation: 'HITEC City',
      publicLat: 17.4435,
      publicLng: 78.3772,
      photoUrl: null,
      status: 'UNDER_INVESTIGATION',
      estimatedValue: 'HIGH_VALUE',
      custodySummary: undefined,
      boardX: 100,
      boardY: 100,
      reporterName: 'Elena',
      isOwner: false,
      isDemo: true,
      createdAt: '2026-12-08T10:00:00.000Z',
      analysis: null,
      notes: [],
    },
    {
      id: 2,
      caseCode: 'CZ-2026-0002',
      reportType: 'found',
      itemName: 'Wireless Earbuds Case',
      category: 'Electronics & Audio',
      description: 'Matte white flip charging case',
      color: 'White',
      eventDate: '2026-12-09',
      approximateTime: undefined,
      generalLocation: 'Central Campus Library',
      publicLat: 1.2966,
      publicLng: 103.7764,
      photoUrl: null,
      status: 'MATCH_FOUND',
      estimatedValue: 'STANDARD',
      custodySummary: 'Library Desk',
      boardX: 200,
      boardY: 120,
      reporterName: 'Marcus',
      isOwner: false,
      isDemo: true,
      createdAt: '2026-12-09T10:00:00.000Z',
      analysis: null,
      notes: [],
    },
  ];

  const markers: ResolvedHyderabadPlace[] = mapCasesToHyderabadMarkers(sampleCases);
  assert.equal(markers.length, 2);
  assert.ok(isWithinHyderabadBounds(markers[1].lat, markers[1].lng));

  assert.equal(filterHyderabadCases(markers, 'CZ-2026-0001').length, 1);
  assert.equal(filterHyderabadCases(markers, 'earbuds')[0]?.caseCode, 'CZ-2026-0002');
  assert.equal(filterHyderabadCases(markers, 'nonexistent-xyz').length, 0);
});

test('sanitizeMapSearchQuery strips control characters, collapses whitespace, and caps length', () => {
  assert.equal(sanitizeMapSearchQuery('   Charminar\t\n  Bazaar  '), 'Charminar Bazaar');
  assert.equal(sanitizeMapSearchQuery('a'.repeat(200)).length, 120);
  assert.equal(sanitizeMapSearchQuery('\u0000\u0007HITEC\u001F City'), 'HITEC City');
});

test('formatDistanceKm renders meters and kilometers cleanly', () => {
  assert.equal(formatDistanceKm(420), '420 m');
  assert.equal(formatDistanceKm(2450), '2.5 km');
  assert.equal(formatDistanceKm(-5), '—');
});

test('3D camera helpers clamp range, tilt, normalize heading, and compute smooth zoom steps', () => {
  assert.equal(clamp3DRange(100), HYDERABAD_3D_MIN_RANGE);
  assert.equal(clamp3DRange(999999), HYDERABAD_3D_MAX_RANGE);
  assert.equal(clamp3DTilt(-12), HYDERABAD_3D_MIN_TILT);
  assert.equal(clamp3DTilt(95), HYDERABAD_3D_MAX_TILT);
  assert.equal(normalizeHeading(-45), 315);
  assert.equal(normalizeHeading(405), 45);
  assert.ok(computeRangeStep(10000, 'in') < 10000);
  assert.ok(computeRangeStep(10000, 'out') > 10000);
  assert.equal(formatCameraRange(850), '850 m');
  assert.equal(formatCameraRange(2600), '2.6 km');
  const cam = buildLandmarkFocusCamera(17.3616, 78.4747);
  assert.equal(cam.lat, 17.3616);
  assert.equal(cam.lng, 78.4747);
  assert.ok(cam.tilt >= 50 && cam.range <= 3500);
});

test('isMapsQuotaError inspects Error metadata (code, status, cause) and handles circular objects safely', () => {
  const errWithCode = Object.assign(new Error('MapsRequestError'), { code: 'RESOURCE_EXHAUSTED' });
  assert.equal(isMapsQuotaError(errWithCode), true);

  const errWithStatus = Object.assign(new Error('Upstream blocked'), { status: 429 });
  assert.equal(isMapsQuotaError(errWithStatus), true);

  const errTooMany = new Error('Too Many Requests from client');
  assert.equal(isMapsQuotaError(errTooMany), true);

  const circular: Record<string, unknown> = { detail: 'safe failure' };
  circular.self = circular;
  assert.doesNotThrow(() => isMapsQuotaError(circular));
  assert.equal(isMapsQuotaError(circular), false);
});

