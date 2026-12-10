import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRecoveryJourneyStages,
  rankDetectiveSearchCases,
  sanitizeRelayMessage,
} from './safeRelay.ts';

test('sanitizeRelayMessage redacts emails, phone numbers, and external links while keeping safe text', () => {
  const clean = sanitizeRelayMessage('Meet at Central Library desk at 4:30 PM with case CZ-2026-0001.');
  assert.equal(clean.piiRedacted, false);
  assert.equal(clean.sanitizedText, 'Meet at Central Library desk at 4:30 PM with case CZ-2026-0001.');

  const leaky = sanitizeRelayMessage(
    'Call me at +91 98765-43210 or email detective@example.com or open https://evil.test/x',
  );
  assert.equal(leaky.piiRedacted, true);
  assert.ok(leaky.sanitizedText.includes('[PHONE SHIELDED]'));
  assert.ok(leaky.sanitizedText.includes('[EMAIL SHIELDED]'));
  assert.ok(leaky.sanitizedText.includes('[LINK SHIELDED]'));
  assert.ok(!leaky.sanitizedText.includes('98765'));
  assert.ok(!leaky.sanitizedText.includes('detective@example.com'));
});

test('computeRecoveryJourneyStages transitions cleanly from match to recovered', () => {
  const initial = computeRecoveryJourneyStages({
    matchStatus: 'POTENTIAL',
    claimStatus: null,
    hasHandoverPlan: false,
    handoverStatus: null,
    isRecovered: false,
  });
  assert.equal(initial.length, 5);
  assert.equal(initial[0].state, 'completed');
  assert.equal(initial[2].state, 'active');
  assert.equal(initial[4].state, 'pending');

  const solved = computeRecoveryJourneyStages({
    matchStatus: 'CONFIRMED',
    claimStatus: 'RECOVERED',
    hasHandoverPlan: true,
    handoverStatus: 'COMPLETED',
    isRecovered: true,
  });
  assert.ok(solved.every((s) => s.state === 'completed'));
});

test('rankDetectiveSearchCases ranks item title and location matches first', () => {
  const sample = [
    {
      caseCode: 'CZ-2026-0001',
      itemName: 'Stainless Steel Wristwatch',
      category: 'Accessories',
      color: 'Silver',
      generalLocation: 'Auditorium',
      description: 'Blue face silver watch',
      reportType: 'lost',
    },
    {
      caseCode: 'CZ-2026-0004',
      itemName: '35mm Prime Camera Lens',
      category: 'Photography',
      color: 'Black',
      generalLocation: 'HITEC City Studio',
      description: 'Manual prime optical lens',
      reportType: 'found',
    },
  ];
  const watchResults = rankDetectiveSearchCases(sample, 'silver watch');
  assert.equal(watchResults.length, 1);
  assert.equal(watchResults[0].caseCode, 'CZ-2026-0001');
});
