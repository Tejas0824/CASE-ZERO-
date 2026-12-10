import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessClaimDetails,
  canAccessSafeRelayMutation,
  createImageAnalysisCache,
  createRateLimiter,
  isValidCaseCode,
} from './security.ts';
import {
  HYDERABAD_DEFAULT_CENTER,
  isWithinHyderabadBounds,
  mapCasesToHyderabadMarkers,
  type ResolvedHyderabadPlace,
} from '../utils/hyderabadMap.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

test('createRateLimiter enforces sliding window limit and resets after window expires', () => {
  const limiter = createRateLimiter({ maxRequests: 2, windowMs: 1000 });
  const t0 = 10_000;

  const r1 = limiter.check('user:1', t0);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  const r2 = limiter.check('user:1', t0 + 200);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = limiter.check('user:1', t0 + 300);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.ok(r3.retryAfterSec >= 1);

  // Separate user bucket remains unaffected
  const other = limiter.check('user:2', t0 + 300);
  assert.equal(other.allowed, true);

  // After sliding window passes, requests are allowed again
  const r4 = limiter.check('user:1', t0 + 1250);
  assert.equal(r4.allowed, true);
});

test('createImageAnalysisCache caches by SHA-256 + mode, enforces TTL and LRU eviction', () => {
  const cache = createImageAnalysisCache<{ label: string }>(2, 5000);
  const k1 = cache.computeKey('lost', 'AAAA');
  const k2 = cache.computeKey('found', 'AAAA');
  const k3 = cache.computeKey('lost', 'BBBB');

  assert.notEqual(k1, k2, 'Different report modes must produce distinct cache keys');

  cache.set(k1, { label: 'lost-backpack' }, 1000);
  cache.set(k2, { label: 'found-backpack' }, 1000);
  assert.deepEqual(cache.get(k1, 2000), { label: 'lost-backpack' });

  // Inserting k3 should evict least-recently used (k2, since k1 was just touched)
  cache.set(k3, { label: 'lost-watch' }, 2100);
  assert.equal(cache.get(k2, 2200), null);
  assert.deepEqual(cache.get(k1, 2200), { label: 'lost-backpack' });
  assert.deepEqual(cache.get(k3, 2200), { label: 'lost-watch' });

  // Expired after TTL
  assert.equal(cache.get(k1, 7000), null);
});

test('isValidCaseCode accepts valid CZ-YYYY-NNNN codes and rejects malformed or traversal inputs', () => {
  assert.equal(isValidCaseCode('CZ-2026-0001'), true);
  assert.equal(isValidCaseCode('CZ-2026-9999'), true);
  assert.equal(isValidCaseCode('cz-2026-0001'), false);
  assert.equal(isValidCaseCode('../etc/passwd'), false);
  assert.equal(isValidCaseCode("CZ-2026-0001' OR '1'='1"), false);
  assert.equal(isValidCaseCode(''), false);
});

test('canAccessSafeRelayMutation restricts Safe Relay writes to participants and admins only', () => {
  assert.equal(
    canAccessSafeRelayMutation({
      viewer: { id: 10, role: 'investigator' },
      lostReporterId: 10,
      foundReporterId: 20,
    }),
    true,
  );
  assert.equal(
    canAccessSafeRelayMutation({
      viewer: { id: 20, role: 'investigator' },
      lostReporterId: 10,
      foundReporterId: 20,
    }),
    true,
  );
  assert.equal(
    canAccessSafeRelayMutation({
      viewer: { id: 30, role: 'investigator' },
      lostReporterId: 10,
      foundReporterId: 20,
      claimantIds: [30],
    }),
    true,
  );
  assert.equal(
    canAccessSafeRelayMutation({
      viewer: { id: 99, role: 'admin' },
      lostReporterId: 10,
      foundReporterId: 20,
    }),
    true,
  );
  assert.equal(
    canAccessSafeRelayMutation({
      viewer: { id: 42, role: 'investigator' },
      lostReporterId: 10,
      foundReporterId: 20,
      claimantIds: [30],
    }),
    false,
  );
});

test('canAccessClaimDetails strictly blocks non-admin users from reading another user claim', () => {
  assert.equal(canAccessClaimDetails({ id: 10, role: 'investigator' }, 10), true);
  assert.equal(canAccessClaimDetails({ id: 99, role: 'admin' }, 10), true);
  assert.equal(canAccessClaimDetails({ id: 25, role: 'investigator' }, 10), false);
});

test('mapCasesToHyderabadMarkers maps both Hyderabad and campus cases onto Hyderabad bounds', () => {
  const sampleLandmarks: ResolvedHyderabadPlace[] = [
    {
      id: 'hitec-city',
      specId: 'hitec-city',
      placeId: 'p1',
      name: 'HITEC City',
      formattedAddress: 'HITEC City, Hyderabad',
      lat: 17.4435,
      lng: 78.3772,
      primaryType: 'Tech Corridor',
      rating: 4.5,
      userRatingCount: 1000,
      googleMapsURI: null,
      source: 'landmark',
      zoneCategory: 'tech',
      zoneLabel: 'Tech Corridor',
      accentHex: '#35D6F2',
    },
  ];

  const baseCase: CaseRecordDTO = {
    id: 1,
    caseCode: 'CZ-2026-0042',
    reportType: 'lost',
    itemName: 'Navy Laptop Backpack',
    category: 'Bags & Accessories',
    description: 'Water-resistant backpack lost near library.',
    color: 'Navy Blue',
    eventDate: '2026-12-10',
    approximateTime: '14:00',
    generalLocation: 'Central Campus Library',
    publicLat: 1.2966,
    publicLng: 103.7764,
    photoUrl: null,
    status: 'UNDER_INVESTIGATION',
    boardX: 120,
    boardY: 140,
    isDemo: false,
    reporterName: 'Test Investigator',
    isOwner: false,
    custodySummary: undefined,
    createdAt: '2026-12-10T00:00:00.000Z',
    analysis: null,
    notes: [],
  };

  const hydCase: CaseRecordDTO = {
    ...baseCase,
    id: 2,
    caseCode: 'CZ-2026-0043',
    reportType: 'found',
    generalLocation: 'HITEC City Metro',
    publicLat: HYDERABAD_DEFAULT_CENTER.lat + 0.01,
    publicLng: HYDERABAD_DEFAULT_CENTER.lng - 0.01,
    status: 'MATCH_FOUND',
  };

  const pins = mapCasesToHyderabadMarkers([baseCase, hydCase], sampleLandmarks);
  assert.equal(pins.length, 2);
  assert.equal(isWithinHyderabadBounds(pins[0].lat, pins[0].lng), true);
  assert.equal(pins[0].accentHex, '#FF5263');
  assert.equal(pins[1].lat, hydCase.publicLat);
  assert.equal(pins[1].lng, hydCase.publicLng);
  assert.equal(pins[1].accentHex, '#10B981');
});

test('createImageAnalysisCache.delete removes targeted entry and updates cache size accurately', () => {
  const cache = createImageAnalysisCache<{ tag: string }>(5, 60_000);
  const k1 = cache.computeKey('lost', 'payload-1');
  const k2 = cache.computeKey('lost', 'payload-2');
  cache.set(k1, { tag: 'watch' }, 1_000);
  cache.set(k2, { tag: 'earbuds' }, 1_000);
  assert.equal(cache.size(), 2);

  assert.equal(cache.delete(k1), true);
  assert.equal(cache.delete(k1), false);
  assert.equal(cache.size(), 1);
  assert.equal(cache.get(k1, 2_000), null);
  assert.deepEqual(cache.get(k2, 2_000), { tag: 'earbuds' });
});
