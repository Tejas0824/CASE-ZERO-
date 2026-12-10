import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRankFromXp,
  computeCosineSimilarity,
  computeHaversineMeters,
  computeLocationProximityScore,
  computeTemporalScore,
  computeWeightedNexusScore,
  formatCaseCode,
  obfuscateCoordinates,
  validateSafeImageDataUrl,
} from './investigation';

test('rank progression calculates all 6 Detective Academy levels accurately', () => {
  const rookie = calculateRankFromXp(0);
  assert.equal(rookie.level, 1);
  assert.equal(rookie.title, 'ROOKIE');
  assert.equal(rookie.nextRankXp, 150);

  const investigator = calculateRankFromXp(450);
  assert.equal(investigator.level, 3);
  assert.equal(investigator.title, 'INVESTIGATOR');
  assert.equal(investigator.nextRankXp, 800);

  const elite = calculateRankFromXp(3000);
  assert.equal(elite.level, 6);
  assert.equal(elite.title, 'ELITE INVESTIGATOR');
  assert.equal(elite.nextRankXp, null);
  assert.equal(elite.progressPercent, 100);
});

test('case code formatting pads 4 digits consistently', () => {
  assert.equal(formatCaseCode(1), 'CZ-2026-0001');
  assert.equal(formatCaseCode(42), 'CZ-2026-0042');
  assert.equal(formatCaseCode(1234, 2027), 'CZ-2027-1234');
});

test('coordinate obfuscation offsets exact location deterministically within privacy band', () => {
  const originLat = 1.2966;
  const originLng = 103.7764;
  const first = obfuscateCoordinates(originLat, originLng, 'CZ-2026-0001');
  const second = obfuscateCoordinates(originLat, originLng, 'CZ-2026-0001');

  assert.deepEqual(first, second);
  const meters = computeHaversineMeters(originLat, originLng, first.publicLat, first.publicLng);
  assert.ok(meters >= 60 && meters <= 150, `Expected 60-150m offset, got ${meters}m`);
});

test('cosine similarity computes exact unit vector alignment', () => {
  assert.equal(computeCosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(computeCosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  const partial = computeCosineSimilarity([1, 1], [1, 0]);
  assert.ok(partial > 0.7 && partial < 0.72);
});

test('NEXUS weighted scoring distinguishes embedding similarity from structured fallback', () => {
  const withEmbedding = computeWeightedNexusScore({
    hasEmbeddings: true,
    embeddingCosine: 0.91,
    textScore: 84,
    locationScore: 95,
    timeScore: 90,
    sameCategory: true,
    colorMatch: true,
  });
  assert.ok(withEmbedding.overallScore >= 90);
  assert.ok(withEmbedding.similarityMethod.includes('gemini-embedding-2'));

  const withoutEmbedding = computeWeightedNexusScore({
    hasEmbeddings: false,
    embeddingCosine: 0,
    textScore: 70,
    locationScore: 80,
    timeScore: 85,
    sameCategory: true,
    colorMatch: false,
  });
  assert.ok(withoutEmbedding.overallScore >= 65 && withoutEmbedding.overallScore <= 85);
  assert.ok(!withoutEmbedding.similarityMethod.includes('gemini-embedding-2'));
});

test('temporal and location scoring reward close matches and penalize distant ones', () => {
  assert.ok(computeTemporalScore('2026-12-08', '2026-12-09') > 90);
  assert.ok(computeTemporalScore('2026-12-09', '2026-12-01') < 30);
  assert.ok(
    computeLocationProximityScore(1.2966, 103.7764, 1.2967, 103.7765, 'Library', 'Library') > 90,
  );
});

test('image upload validation accepts valid data URLs and blocks unsafe schemes', () => {
  const ok = validateSafeImageDataUrl('data:image/png;base64,iVBORw0KGgo=');
  assert.equal(ok.valid, true);
  assert.equal(ok.mimeType, 'image/png');

  const svgBlocked = validateSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=');
  assert.equal(svgBlocked.valid, false);

  const jsBlocked = validateSafeImageDataUrl('javascript:alert(1)');
  assert.equal(jsBlocked.valid, false);
});
