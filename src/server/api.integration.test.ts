import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  claims,
  foundItems,
  handoverPlans,
  lostItems,
  matches,
  notifications,
  profiles,
  recoveryRecords,
  safeRelayMessages,
  verificationQuestions,
} from '../db/schema.ts';
import { getClaimsForViewer } from '../db/repository.ts';
import { canAccessClaimDetails } from './security.ts';
import { sanitizeRelayMessage } from '../utils/safeRelay.ts';
import { computeHaversineMeters } from '../utils/investigation.ts';

dotenv.config();

const BASE_URL = process.env['TEST_BASE_URL'] || 'http://127.0.0.1:3000';

async function fetchJson(pathname: string, init?: RequestInit) {
  const res = await fetch(`${BASE_URL}${pathname}`, init);
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  return { res, json, text };
}

test('HTTP Security Headers: X-Content-Type-Options present and X-Powered-By disabled', async () => {
  const { res } = await fetchJson('/api/bootstrap');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('GET /api/health confirms Cloud SQL connectivity, active store backend, and zero secret leakage', async () => {
  const { res, json, text } = await fetchJson('/api/health');
  assert.equal(res.status, 200);
  assert.equal(json?.['status'], 'ok');
  assert.equal(json?.['database'], 'connected');
  assert.ok(
    json?.['cacheBackend'] === 'memory' || json?.['cacheBackend'] === 'redis',
    'cacheBackend should report active store backend',
  );
  assert.equal(json?.['rateLimiterBackend'], json?.['cacheBackend']);
  assert.equal(text.includes('SQL_PASSWORD'), false);
  assert.equal(text.includes('GEMINI_API_KEY'), false);
  if (process.env['SQL_PASSWORD']) {
    assert.equal(text.includes(process.env['SQL_PASSWORD']), false);
  }
});

test('GET /api/bootstrap returns seeded dossiers and never leaks privateCharacteristics', async () => {
  const { res, json } = await fetchJson('/api/bootstrap');
  assert.equal(res.status, 200);
  assert.ok(json && Array.isArray(json['cases']), 'cases array should be returned');
  const cases = json['cases'] as Array<Record<string, unknown>>;
  assert.ok(cases.length > 0, 'seeded demo dossiers should exist');

  for (const item of cases) {
    assert.equal('privateCharacteristics' in item, false, 'privateCharacteristics must never leak');
    assert.equal('expectedCriterion' in item, false, 'verification answers must never leak');
    assert.equal(typeof item['publicLat'], 'number');
    assert.equal(typeof item['publicLng'], 'number');
  }
});

test('Protected API routes strictly return 401 when unauthenticated', async () => {
  const protectedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
    { method: 'GET', path: '/api/me' },
    { method: 'POST', path: '/api/uploads', body: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' } },
    { method: 'POST', path: '/api/reports/lost', body: { itemName: 'Test' } },
    { method: 'POST', path: '/api/reports/found', body: { itemName: 'Test' } },
    { method: 'POST', path: '/api/cases/CZ-2026-0001/notes', body: { noteText: 'Test clue' } },
    { method: 'PATCH', path: '/api/cases/CZ-2026-0001/position', body: { boardX: 100, boardY: 100 } },
    { method: 'GET', path: '/api/claims' },
    { method: 'GET', path: '/api/claims/1' },
    { method: 'POST', path: '/api/claims', body: { matchId: 1 } },
    { method: 'GET', path: '/api/notifications' },
    { method: 'GET', path: '/api/admin/overview' },
    { method: 'PATCH', path: '/api/admin/users/1/role', body: { role: 'admin' } },
    { method: 'POST', path: '/api/relay/1/messages', body: { body: 'Hello' } },
    {
      method: 'POST',
      path: '/api/relay/1/handover',
      body: { safeSpot: 'Central Library Front Security Desk', scheduledWindow: 'Today 17:00' },
    },
    { method: 'POST', path: '/api/relay/1/ai-suggest', body: {} },
  ];

  for (const ep of protectedEndpoints) {
    const { res } = await fetchJson(ep.path, {
      method: ep.method,
      headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
      body: ep.body ? JSON.stringify(ep.body) : undefined,
    });
    assert.equal(
      res.status,
      401,
      `Expected 401 on unauthenticated ${ep.method} ${ep.path}, got ${res.status}`,
    );
  }
});

test('Input validation rejects invalid payloads, SVG image injection, and missing assets cleanly', async () => {
  // 1. Empty ORION chat prompt -> 400
  const emptyChat = await fetchJson('/api/orion/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: ' ' }),
  });
  assert.equal(emptyChat.res.status, 400);

  // 2. Unsafe SVG data URL in ORION chat -> 400
  const svgChat = await fetchJson('/api/orion/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'Check this image',
      imageDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
    }),
  });
  assert.equal(svgChat.res.status, 400);

  // 3. Unsupported image format in AI prefill -> 400
  const badPrefill = await fetchJson('/api/reports/ai-prefill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSkvPg==',
      mode: 'lost',
    }),
  });
  assert.equal(badPrefill.res.status, 400);

  // 4. Invalid relay match ID -> 400
  const badRelay = await fetchJson('/api/relay/not-a-valid-id');
  assert.equal(badRelay.res.status, 400);

  // 5. Missing asset ID -> 404
  const missingAsset = await fetchJson('/api/assets/nonexistent_asset_id_9999');
  assert.equal(missingAsset.res.status, 404);
});

test('End-to-End Cloud SQL PostgreSQL Backpack Recovery Workflow (Lost -> Found -> Match -> Notify -> Safe Relay -> Claim -> Recovery -> Cleanup)', async () => {
  const uniqueSuffix = Date.now().toString().slice(-4);
  const lostCode = `CZ-2099-${uniqueSuffix}`;
  const foundCode = `CZ-2098-${uniqueSuffix}`;

  const [owner] = await db
    .insert(profiles)
    .values({
      uid: `test-owner-${Date.now()}`,
      email: `test.owner.${Date.now()}@casezero.local`,
      displayName: 'Test Owner (Integration)',
      role: 'investigator',
    })
    .returning();

  const [finder] = await db
    .insert(profiles)
    .values({
      uid: `test-finder-${Date.now()}`,
      email: `test.finder.${Date.now()}@casezero.local`,
      displayName: 'Test Finder (Integration)',
      role: 'investigator',
    })
    .returning();

  let lostId: number | null = null;
  let foundId: number | null = null;
  let matchId: number | null = null;
  let claimId: number | null = null;
  let recoveryId: number | null = null;

  try {
    // 1. User reports a lost backpack near HITEC City
    const [lost] = await db
      .insert(lostItems)
      .values({
        caseCode: lostCode,
        reporterId: owner.id,
        itemName: 'Matte Black 15-inch Laptop Backpack',
        category: 'Bags & Accessories',
        description: 'Black waterproof commuter backpack with silver zipper pull left near HITEC City metro exit.',
        color: 'Matte Black',
        lastSeenDate: '2026-12-10',
        approximateTime: '18:15',
        generalLocation: 'HITEC City',
        latitude: 17.4435,
        longitude: 78.3772,
        privateCharacteristics: 'Contains blue spiral notebook with initials K.R. and spare USB-C hub inside front pocket.',
        estimatedValue: 'HIGH_VALUE',
        status: 'UNDER_INVESTIGATION',
        isDemo: false,
      })
      .returning();
    lostId = lost.id;

    // 2. Another user reports a found backpack in the same corridor
    const [found] = await db
      .insert(foundItems)
      .values({
        caseCode: foundCode,
        reporterId: finder.id,
        itemName: 'Black Laptop Commuter Backpack',
        category: 'Bags & Accessories',
        description: 'Water-resistant matte black backpack with silver zipper found at HITEC City station bench.',
        color: 'Black',
        foundDate: '2026-12-10',
        foundLocation: 'HITEC City',
        latitude: 17.444,
        longitude: 78.3776,
        custodyInfo: 'HITEC City Metro Security Booth',
        status: 'UNDER_INVESTIGATION',
        isDemo: false,
      })
      .returning();
    foundId = found.id;

    // 3. System computes proximity and creates potential match
    const distanceMeters = computeHaversineMeters(
      lost.latitude,
      lost.longitude,
      found.latitude,
      found.longitude,
    );
    assert.ok(distanceMeters < 200, 'Expected lost and found backpack within 200m in HITEC City');
    const overallScore = 91;

    const [createdMatch] = await db
      .insert(matches)
      .values({
        lostItemId: lost.id,
        foundItemId: found.id,
        visualScore: 86,
        textScore: 91,
        locationScore: 95,
        timeScore: 96,
        overallScore,
        similarityMethod: 'gemini-embedding-2 + spatial-temporal',
        explanation: 'Strong visual, category, color, HITEC City location, and same-day match.',
        matchingFactors: ['Same category (Bags & Accessories)', 'HITEC City proximity (<200m)'],
        status: 'POTENTIAL',
      })
      .returning();
    matchId = createdMatch.id;

    // 4. Notification sent to owner
    const [notif] = await db
      .insert(notifications)
      .values({
        userId: owner.id,
        type: 'MATCH_FOUND',
        title: `Potential Match Detected for ${lost.caseCode}`,
        message: `Found dossier ${found.caseCode} matched at ${Math.round(overallScore)}% confidence.`,
        relatedCaseCode: lost.caseCode,
      })
      .returning();
    assert.equal(notif.isRead, false);

    // 5. Privacy-shielded Safe Relay message auto-redacts PII + schedules handover
    const sanitized = sanitizeRelayMessage(
      'Meet at HITEC City Metro Security Booth, call me at 9876543210 or email owner@example.com',
    );
    assert.equal(sanitized.piiRedacted, true);
    assert.equal(sanitized.sanitizedText.includes('9876543210'), false);
    assert.equal(sanitized.sanitizedText.includes('owner@example.com'), false);

    await db.insert(safeRelayMessages).values({
      matchId: createdMatch.id,
      senderProfileId: owner.id,
      senderRole: 'OWNER',
      callsign: `OWNER · ${lost.caseCode}`,
      body: sanitized.sanitizedText,
      piiRedacted: sanitized.piiRedacted,
    });

    await db.insert(handoverPlans).values({
      matchId: createdMatch.id,
      safeSpot: 'HITEC City Metro Security Booth',
      scheduledWindow: 'Today 18:30',
      handoverPin: 'CZ-TEST',
      status: 'PROPOSED',
      createdById: owner.id,
    });

    // 6. Verify public Safe Relay endpoint masks handover PIN AND withholds private non-demo messages for unauthenticated viewers
    const relayCheck = await fetchJson(`/api/relay/${createdMatch.id}`);
    assert.equal(relayCheck.res.status, 200);
    const planObj = relayCheck.json?.['handoverPlan'] as Record<string, unknown> | null;
    assert.ok(planObj, 'Handover plan should be visible in relay status');
    assert.equal(
      planObj['handoverPin'],
      'SEALED (SIGN IN AS PARTICIPANT)',
      'Unauthenticated viewers must never see the private handover PIN',
    );
    const relayMessages = relayCheck.json?.['messages'] as unknown[];
    assert.equal(
      relayMessages.length,
      0,
      'Unauthorized viewers must not read private non-demo Safe Relay participant messages',
    );

    // 7. Claim opened with private SENTINEL verification answers; verify cross-user isolation
    const [otherUser] = await db
      .insert(profiles)
      .values({
        uid: `test-intruder-${Date.now()}`,
        email: `test.intruder.${Date.now()}@casezero.local`,
        displayName: 'Unauthorized Investigator (Test)',
        role: 'investigator',
      })
      .returning();

    const [claim] = await db
      .insert(claims)
      .values({
        matchId: createdMatch.id,
        lostItemId: lost.id,
        foundItemId: found.id,
        claimantId: owner.id,
        status: 'RECOVERED',
        sentinelConfidence: 94,
        sentinelSummary: 'Verified blue spiral notebook initials K.R. and spare USB-C hub.',
        requiresAdminApproval: true,
      })
      .returning();
    claimId = claim.id;

    await db.insert(verificationQuestions).values({
      claimId: claim.id,
      questionText: 'What initials appear on the spiral notebook inside the front pocket?',
      expectedCriterion: 'Initials K.R. on blue spiral notebook.',
      claimantAnswer: 'Blue spiral notebook with K.R. on the cover.',
      aiMatchAssessment: 'CONSISTENT — Exact private notebook detail confirmed.',
    });

    // Owner can view their own claim and answer; other non-admin user CANNOT access it
    const ownerClaims = await getClaimsForViewer(owner);
    const intruderClaims = await getClaimsForViewer(otherUser);
    assert.ok(
      ownerClaims.some(
        (c) =>
          c.id === claim.id &&
          c.questions.some((q) => q.claimantAnswer?.includes('K.R.')),
      ),
      'Claimant should see their own private claim details',
    );
    assert.equal(
      intruderClaims.some((c) => c.id === claim.id),
      false,
      'Another non-admin user must NEVER access another user private claim details',
    );
    assert.equal(canAccessClaimDetails(otherUser, claim.claimantId), false);
    assert.equal(canAccessClaimDetails(owner, claim.claimantId), true);

    const [rec] = await db
      .insert(recoveryRecords)
      .values({
        claimId: claim.id,
        lostCaseCode: lost.caseCode,
        foundCaseCode: found.caseCode,
        handoverMethod: 'HITEC City Metro Security Booth',
        thankYouMessage: 'Thank you for returning my backpack safely!',
        timeline: [{ label: 'Recovered', timestamp: '2026-12-10 19:00', division: 'PULSE' }],
      })
      .returning();
    recoveryId = rec.id;
    assert.equal(rec.lostCaseCode, lostCode);

    // Cleanup temporary intruder profile
    await db.delete(profiles).where(eq(profiles.id, otherUser.id));
  } finally {
    // Clean up all synthetic test records so production demo DB remains spotless
    if (recoveryId) await db.delete(recoveryRecords).where(eq(recoveryRecords.id, recoveryId));
    if (claimId) {
      await db.delete(verificationQuestions).where(eq(verificationQuestions.claimId, claimId));
      await db.delete(claims).where(eq(claims.id, claimId));
    }
    if (matchId) {
      await db.delete(safeRelayMessages).where(eq(safeRelayMessages.matchId, matchId));
      await db.delete(handoverPlans).where(eq(handoverPlans.matchId, matchId));
      await db.delete(matches).where(eq(matches.id, matchId));
    }
    await db.delete(notifications).where(eq(notifications.userId, owner.id));
    if (lostId) await db.delete(lostItems).where(eq(lostItems.id, lostId));
    if (foundId) await db.delete(foundItems).where(eq(foundItems.id, foundId));
    await db.delete(profiles).where(eq(profiles.id, owner.id));
    await db.delete(profiles).where(eq(profiles.id, finder.id));
  }
});
