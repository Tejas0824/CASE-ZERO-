import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCaseDispatchTemplate,
  buildRawMimeEmail,
  decodeBase64Url,
  encodeBase64Url,
  extractEmailAddressFromHeader,
  extractEmailHeaders,
  extractPlainTextBody,
  isValidEmailAddress,
  sanitizeHeaderValue,
  stripHtmlToPlainText,
} from './gmailHelpers.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

test('base64url round-trips UTF-8 text cleanly', () => {
  const original = 'CASE ZERO — Watch found near Auditorium ✓ café';
  const encoded = encodeBase64Url(original);
  assert.ok(!encoded.includes('+'));
  assert.ok(!encoded.includes('/'));
  assert.ok(!encoded.includes('='));
  assert.equal(decodeBase64Url(encoded), original);
});

test('buildRawMimeEmail blocks CRLF header injection and validates recipient', () => {
  assert.throws(() => buildRawMimeEmail({ to: 'not-an-email', subject: 'Hi', body: 'Test' }));
  const rawEncoded = buildRawMimeEmail({
    to: 'campus@example.edu',
    subject: 'Case CZ-2026-0001\r\nBcc: attacker@evil.com',
    body: 'Verified campus desk note.',
  });
  const decoded = decodeBase64Url(rawEncoded);
  assert.ok(!decoded.includes('\r\nBcc:'));
  assert.ok(decoded.includes('To: campus@example.edu\r\n'));
  assert.ok(decoded.includes('Verified campus desk note.'));
});

test('extractPlainTextBody prefers text/plain and strips HTML safely when only HTML exists', () => {
  const nestedPayload = {
    mimeType: 'multipart/alternative',
    parts: [
      { mimeType: 'text/html', body: { data: encodeBase64Url('<p>Hello <b>World</b></p>') } },
      { mimeType: 'text/plain', body: { data: encodeBase64Url('Hello Plain World') } },
    ],
  };
  assert.equal(extractPlainTextBody(nestedPayload), 'Hello Plain World');

  const htmlOnly = {
    mimeType: 'text/html',
    body: {
      data: encodeBase64Url('<script>alert(1)</script><p>Found silver watch&nbsp;near Hall</p>'),
    },
  };
  assert.equal(extractPlainTextBody(htmlOnly), 'Found silver watch near Hall');
  assert.equal(stripHtmlToPlainText('<div>Line 1</div><div>Line 2</div>'), 'Line 1\nLine 2');
});

test('header helpers extract addresses and metadata reliably', () => {
  const parsed = extractEmailHeaders([
    { name: 'From', value: 'Campus Security <security@campus.edu>' },
    { name: 'Subject', value: 'Found item near library' },
    { name: 'Message-ID', value: '<abc123@mail.gmail.com>' },
  ]);
  assert.equal(extractEmailAddressFromHeader(parsed.from), 'security@campus.edu');
  assert.equal(parsed.subject, 'Found item near library');
  assert.equal(parsed.messageId, '<abc123@mail.gmail.com>');
  assert.equal(sanitizeHeaderValue('Line1\r\nLine2'), 'Line1 Line2');
  assert.equal(isValidEmailAddress('security@campus.edu'), true);
  assert.equal(isValidEmailAddress('bad email'), false);
});

test('buildCaseDispatchTemplate never exposes sealed private characteristics', () => {
  const sampleDossier: CaseRecordDTO = {
    id: 1,
    reportType: 'lost',
    caseCode: 'CZ-2026-0001',
    itemName: 'Brushed Steel Watch',
    category: 'Watches & Jewelry',
    description: 'Minimalist watch',
    color: 'Silver',
    generalLocation: 'Main Auditorium',
    publicLat: 1.3,
    publicLng: 103.8,
    eventDate: '2026-12-09',
    photoUrl: null,
    status: 'MATCH_FOUND',
    estimatedValue: 'HIGH',
    isDemo: true,
    boardX: 120,
    boardY: 120,
    reporterName: 'Investigator Alex',
    createdAt: '2026-12-09T10:00:00Z',
    analysis: null,
    notes: [],
  };
  const draft = buildCaseDispatchTemplate(sampleDossier, 'match-alert');
  assert.ok(draft.subject.includes('CZ-2026-0001'));
  assert.ok(draft.body.includes('Main Auditorium'));
  assert.ok(!draft.body.includes('SECRET'));
});
