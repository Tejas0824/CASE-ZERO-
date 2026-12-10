import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackoffDelayMs,
  createBoundedTtlCache,
  createExternalPlacesSearchController,
  createInFlightDeduper,
  createQuotaCircuitBreaker,
  createRequestThrottler,
  executeWithBackoff,
} from './placesResilience.ts';

test('createBoundedTtlCache enforces TTL expiration and LRU eviction', () => {
  const cache = createBoundedTtlCache<string>(2, 1_000);
  const t0 = 10_000;

  cache.set('k1', 'HITEC City', 1_000, t0);
  cache.set('k2', 'Charminar', 1_000, t0 + 10);
  // Touch k1 so k2 becomes least-recently used
  assert.equal(cache.get('k1', t0 + 20), 'HITEC City');

  cache.set('k3', 'Gachibowli', 1_000, t0 + 30);
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('k2', t0 + 40), null, 'LRU entry k2 should be evicted');
  assert.equal(cache.get('k1', t0 + 40), 'HITEC City');
  assert.equal(cache.get('k3', t0 + 40), 'Gachibowli');

  // After TTL expires, entry returns null
  assert.equal(cache.get('k1', t0 + 1_500), null);
});

test('createInFlightDeduper collapses concurrent identical requests into one RPC', async () => {
  const deduper = createInFlightDeduper();
  let calls = 0;

  const factory = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return `result-${calls}`;
  };

  const [r1, r2, r3] = await Promise.all([
    deduper.run('search:charminar', factory),
    deduper.run('search:charminar', factory),
    deduper.run('search:charminar', factory),
  ]);

  assert.equal(calls, 1, 'Only one upstream call should execute for identical concurrent keys');
  assert.equal(r1, 'result-1');
  assert.equal(r2, 'result-1');
  assert.equal(r3, 'result-1');
  assert.equal(deduper.size(), 0, 'Pending map should clean up after settlement');
});

test('executeWithBackoff uses bounded exponential backoff with jitter and stops after maxRetries', async () => {
  const delays: number[] = [];
  let attempts = 0;

  // Verify jitter stays within [0.5 * exp, exp]
  const d0 = computeBackoffDelayMs(0, 400, 4000, () => 0);
  const d0Max = computeBackoffDelayMs(0, 400, 4000, () => 1);
  assert.equal(d0, 200);
  assert.equal(d0Max, 400);

  // Recover on 3rd attempt (attempt index 2)
  const recovered = await executeWithBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new Error('HTTP 429 OVER_QUERY_LIMIT');
      }
      return 'OK';
    },
    {
      maxRetries: 2,
      baseDelayMs: 100,
      maxDelayMs: 1000,
      randomFn: () => 0.5,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.equal(recovered, 'OK');
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [75, 150]);

  // Never retries indefinitely on persistent 429
  let failAttempts = 0;
  await assert.rejects(
    executeWithBackoff(
      async () => {
        failAttempts += 1;
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
      {
        maxRetries: 2,
        sleepFn: async () => {},
      },
    ),
    /RESOURCE_EXHAUSTED/,
  );
  assert.equal(failAttempts, 3, 'Should execute 1 initial attempt + maxRetries=2 only');

  // Non-quota errors fail immediately with 0 retries
  let nonQuotaAttempts = 0;
  await assert.rejects(
    executeWithBackoff(
      async () => {
        nonQuotaAttempts += 1;
        throw new Error('INVALID_REQUEST');
      },
      {
        maxRetries: 3,
        sleepFn: async () => {},
      },
    ),
    /INVALID_REQUEST/,
  );
  assert.equal(nonQuotaAttempts, 1, 'Non-quota errors must not trigger backoff retries');
});

test('createQuotaCircuitBreaker opens on trip, tracks remaining cooldown, and resets cleanly', () => {
  const breaker = createQuotaCircuitBreaker(60_000);
  const t0 = 1_000_000;

  assert.equal(breaker.isOpen(t0), false);
  assert.equal(breaker.remainingSeconds(t0), 0);

  breaker.trip(t0);
  assert.equal(breaker.isOpen(t0 + 1_000), true);
  assert.equal(breaker.remainingSeconds(t0 + 15_000), 45);
  assert.equal(breaker.isOpen(t0 + 60_001), false);

  breaker.trip(t0 + 70_000);
  assert.equal(breaker.isOpen(t0 + 70_500), true);
  breaker.reset();
  assert.equal(breaker.isOpen(t0 + 70_500), false);
});

test('createRequestThrottler caps concurrency and spaces dispatches', async () => {
  const throttler = createRequestThrottler(15, 1);
  let active = 0;
  let maxObserved = 0;
  const order: number[] = [];

  await Promise.all(
    [1, 2, 3].map((id) =>
      throttler.enqueue(async () => {
        active += 1;
        maxObserved = Math.max(maxObserved, active);
        order.push(id);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
      }),
    ),
  );

  assert.equal(maxObserved, 1, 'Concurrency must never exceed configured maxConcurrency=1');
  assert.deepEqual(order, [1, 2, 3]);
});

test('createExternalPlacesSearchController prevents duplicate pending submissions and discards stale external responses', async () => {
  const cache = createBoundedTtlCache<string[]>(10, 60_000);
  const circuit = createQuotaCircuitBreaker(90_000);
  const controller = createExternalPlacesSearchController<string[]>({ cache, circuit });

  let calls = 0;
  let releaseFirst!: (val: string[]) => void;

  const firstPromise = controller.submit('text:tank bund', () => {
    calls += 1;
    return new Promise<string[]>((resolve) => {
      releaseFirst = resolve;
    });
  });

  // Duplicate submission while pending is blocked immediately with 0 extra upstream calls
  const duplicateOutcome = await controller.submit('text:tank bund', async () => {
    calls += 1;
    return ['Should not run'];
  });
  assert.equal(duplicateOutcome.status, 'duplicate_pending');
  assert.equal(calls, 1);

  // User types a newer local query while external Places request is still pending
  controller.invalidateForLocalQuery();
  releaseFirst(['Tank Bund Road']);

  const firstOutcome = await firstPromise;
  assert.equal(
    firstOutcome.status,
    'stale_discarded',
    'Stale external Places response must not overwrite a newer local query',
  );
  assert.equal(controller.isPending(), false);
});

test('createExternalPlacesSearchController trips shared cooldown on simulated HTTP 429 with zero automatic retries and waits for new user action after expiry', async () => {
  let fakeNow = 100_000;
  const cache = createBoundedTtlCache<string[]>(10, 60_000);
  const circuit = createQuotaCircuitBreaker(30_000);
  const controller = createExternalPlacesSearchController<string[]>({
    cache,
    circuit,
    nowFn: () => fakeNow,
  });

  let upstreamCalls = 0;

  // Simulated HTTP 429 / OVER_QUERY_LIMIT test double
  const first = await controller.submit('text:begumpet', async () => {
    upstreamCalls += 1;
    throw new Error('HTTP 429 OVER_QUERY_LIMIT');
  });
  assert.equal(first.status, 'quota_tripped');
  assert.equal(upstreamCalls, 1, 'Must issue at most 1 Places request with ZERO automatic retries on 429');
  assert.equal(circuit.isOpen(fakeNow), true);

  // During shared cooldown, another explicit submission is blocked with 0 upstream calls
  fakeNow += 5_000;
  const duringCooldown = await controller.submit('text:jubilee', async () => {
    upstreamCalls += 1;
    return ['Jubilee Hills'];
  });
  assert.equal(duringCooldown.status, 'quota_cooldown');
  assert.equal(upstreamCalls, 1);

  // Cooldown expires: nothing fires automatically until the user explicitly submits again
  fakeNow += 30_000;
  assert.equal(circuit.isOpen(fakeNow), false);
  assert.equal(upstreamCalls, 1, 'Expiring cooldown must not auto-trigger Places requests');

  // New explicit user action succeeds after cooldown and caches result
  const afterCooldown = await controller.submit('text:jubilee', async () => {
    upstreamCalls += 1;
    return ['Jubilee Hills Checkpost'];
  });
  assert.equal(afterCooldown.status, 'ok');
  if (afterCooldown.status === 'ok') {
    assert.deepEqual(afterCooldown.results, ['Jubilee Hills Checkpost']);
    assert.equal(afterCooldown.fromCache, false);
  }
  assert.equal(upstreamCalls, 2);

  // Repeat identical query serves from cache with 0 extra Places calls
  const cachedHit = await controller.submit('text:jubilee', async () => {
    upstreamCalls += 1;
    return ['Should not fetch'];
  });
  assert.equal(cachedHit.status, 'ok');
  if (cachedHit.status === 'ok') {
    assert.equal(cachedHit.fromCache, true);
  }
  assert.equal(upstreamCalls, 2);
});

