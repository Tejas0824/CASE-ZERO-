import { isMapsQuotaError } from './hyderabadMap.ts';

export interface BoundedTtlCache<T> {
  get: (key: string, now?: number) => T | null;
  set: (key: string, value: T, ttlMs?: number, now?: number) => void;
  delete: (key: string) => void;
  clear: () => void;
  size: () => number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded LRU + TTL cache for Google Places API results so repeated searches
 * and tab switches avoid redundant quota-consuming RPCs.
 */
export function createBoundedTtlCache<T>(
  maxEntries = 60,
  defaultTtlMs = 10 * 60_000,
): BoundedTtlCache<T> {
  const store = new Map<string, CacheEntry<T>>();

  return {
    get(key: string, now = Date.now()): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (now >= entry.expiresAt) {
        store.delete(key);
        return null;
      }
      store.delete(key);
      store.set(key, entry);
      return entry.value;
    },
    set(key: string, value: T, ttlMs = defaultTtlMs, now = Date.now()): void {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) store.delete(oldestKey);
      }
      store.set(key, { value, expiresAt: now + ttlMs });
    },
    delete(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    },
  };
}

/**
 * Deduplicates identical in-flight async calls so double clicks or concurrent renders
 * share a single Google Places API request instead of firing duplicates.
 */
export function createInFlightDeduper() {
  const pending = new Map<string, Promise<unknown>>();

  return {
    run<T>(key: string, factory: () => Promise<T>): Promise<T> {
      const existing = pending.get(key) as Promise<T> | undefined;
      if (existing) return existing;

      const promise = factory().finally(() => {
        if (pending.get(key) === promise) {
          pending.delete(key);
        }
      });
      pending.set(key, promise);
      return promise;
    },
    size(): number {
      return pending.size;
    },
  };
}

export interface BackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  randomFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  shouldRetry?: (err: unknown) => boolean;
}

export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs = 450,
  maxDelayMs = 4500,
  randomFn: () => number = Math.random,
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
  // Full jitter in [0.5 * exp, exp] to spread burst retries
  const jitterFactor = 0.5 + Math.max(0, Math.min(1, randomFn())) * 0.5;
  return Math.round(exp * jitterFactor);
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Executes a Places API call with bounded exponential backoff + jitter.
 * Never retries indefinitely; stops immediately on non-retryable errors.
 */
export async function executeWithBackoff<T>(
  operation: () => Promise<T>,
  options: BackoffOptions = {},
): Promise<T> {
  const {
    maxRetries = 2,
    baseDelayMs = 450,
    maxDelayMs = 4500,
    randomFn = Math.random,
    sleepFn = defaultSleep,
    shouldRetry = isMapsQuotaError,
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxRetries || !shouldRetry(error)) {
        throw error;
      }
      const delayMs = computeBackoffDelayMs(attempt, baseDelayMs, maxDelayMs, randomFn);
      await sleepFn(delayMs);
    }
  }
  throw lastError;
}

/**
 * Quota circuit breaker that opens after persistent HTTP 429 / OVER_QUERY_LIMIT
 * failures so the client stops hammering Google Places API during cooldown.
 */
export function createQuotaCircuitBreaker(cooldownMs = 90_000) {
  let openUntil = 0;

  return {
    isOpen(now = Date.now()): boolean {
      return now < openUntil;
    },
    remainingSeconds(now = Date.now()): number {
      return now < openUntil ? Math.max(1, Math.ceil((openUntil - now) / 1000)) : 0;
    },
    trip(now = Date.now(), customCooldownMs = cooldownMs): void {
      openUntil = Math.max(openUntil, now + customCooldownMs);
    },
    reset(): void {
      openUntil = 0;
    },
  };
}

/**
 * Limits concurrent Places API calls and spaces dispatches so hydrating multiple
 * landmarks never triggers a simultaneous QPS burst.
 */
export function createRequestThrottler(minIntervalMs = 220, maxConcurrency = 2) {
  let activeCount = 0;
  let lastDispatchAt = 0;
  const queue: Array<() => void> = [];

  function scheduleNext() {
    if (activeCount >= maxConcurrency || queue.length === 0) return;
    const now = Date.now();
    const waitMs = Math.max(0, minIntervalMs - (now - lastDispatchAt));
    if (waitMs > 0) {
      setTimeout(scheduleNext, waitMs);
      return;
    }
    const next = queue.shift();
    if (!next) return;
    activeCount += 1;
    lastDispatchAt = Date.now();
    next();
  }

  return {
    enqueue<T>(task: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        queue.push(() => {
          task()
            .then(resolve, reject)
            .finally(() => {
              activeCount = Math.max(0, activeCount - 1);
              scheduleNext();
            });
        });
        scheduleNext();
      });
    },
  };
}

export type ExternalPlacesOutcome<T> =
  | { status: 'ok'; results: T; fromCache: boolean }
  | { status: 'duplicate_pending' }
  | { status: 'stale_discarded' }
  | { status: 'quota_cooldown'; cooldownSec: number }
  | { status: 'quota_tripped'; cooldownSec: number }
  | { status: 'error'; message: string };

export interface QuotaCircuitBreaker {
  isOpen: (now?: number) => boolean;
  remainingSeconds: (now?: number) => number;
  trip: (now?: number, customCooldownMs?: number) => void;
  reset: () => void;
}

/**
 * Coordinates explicit user-triggered Google Places searches with strict guarantees:
 * 1. At most one upstream Places request per user submission (no automatic retries on 429).
 * 2. Prevents duplicate submissions while a request is pending.
 * 3. Discards stale external responses if the user changed the local query while in flight.
 * 4. Trips the shared quota cooldown immediately on HTTP 429 / OVER_QUERY_LIMIT and never
 *    auto-fires when cooldown expires — always waits for a new user action.
 */
export function createExternalPlacesSearchController<T>(deps: {
  cache: BoundedTtlCache<T>;
  circuit: QuotaCircuitBreaker;
  nowFn?: () => number;
}) {
  const nowFn = deps.nowFn ?? Date.now;
  let pending = false;
  let queryVersion = 0;

  return {
    isPending(): boolean {
      return pending;
    },
    getQueryVersion(): number {
      return queryVersion;
    },
    invalidateForLocalQuery(): number {
      queryVersion += 1;
      return queryVersion;
    },
    async submit(cacheKey: string, fetcher: () => Promise<T>): Promise<ExternalPlacesOutcome<T>> {
      const cached = deps.cache.get(cacheKey, nowFn());
      if (cached !== null) {
        return { status: 'ok', results: cached, fromCache: true };
      }

      if (pending) {
        return { status: 'duplicate_pending' };
      }

      if (deps.circuit.isOpen(nowFn())) {
        return {
          status: 'quota_cooldown',
          cooldownSec: deps.circuit.remainingSeconds(nowFn()),
        };
      }

      pending = true;
      const versionAtSubmit = queryVersion;

      try {
        const results = await fetcher();
        deps.cache.set(cacheKey, results, undefined, nowFn());
        if (versionAtSubmit !== queryVersion) {
          return { status: 'stale_discarded' };
        }
        return { status: 'ok', results, fromCache: false };
      } catch (err) {
        if (isMapsQuotaError(err)) {
          deps.circuit.trip(nowFn());
          return {
            status: 'quota_tripped',
            cooldownSec: deps.circuit.remainingSeconds(nowFn()),
          };
        }
        if (versionAtSubmit !== queryVersion) {
          return { status: 'stale_discarded' };
        }
        return {
          status: 'error',
          message: err instanceof Error ? err.message : 'Google Places lookup could not be completed.',
        };
      } finally {
        pending = false;
      }
    },
  };
}

// Shared browser-session resilience singletons for Google Maps Places API
export const placesQuotaCircuit = createQuotaCircuitBreaker(90_000);
export const placesInFlight = createInFlightDeduper();
export const placesThrottler = createRequestThrottler(240, 2);
export const placesTextSearchCache = createBoundedTtlCache<unknown>(50, 10 * 60_000);
export const placesAutocompleteCache = createBoundedTtlCache<unknown>(60, 5 * 60_000);

