import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import {
  createImageAnalysisCache,
  createRateLimiter,
  type RateLimitResult,
  type RateLimiterOptions,
} from './security.ts';

export type StoreBackendName = 'memory' | 'redis';

export interface DistributedCacheStore<T> {
  computeKey(namespace: string, material: string): string;
  get(key: string): Promise<T | null>;
  set(key: string, value: T, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  getBackendName(): StoreBackendName;
  healthCheck(): Promise<{ ok: boolean; backend: StoreBackendName; fallbackActive: boolean }>;
}

export interface DistributedRateLimiter {
  consume(key: string, now?: number): Promise<RateLimitResult>;
  reset(): Promise<void>;
  getBackendName(): StoreBackendName;
}

export interface RedisConnectionConfig {
  url: string;
  password?: string;
  keyPrefix: string;
  connectTimeoutMs: number;
}

export function readRedisConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): RedisConnectionConfig | null {
  const url = env['REDIS_URL']?.trim();
  if (!url) return null;
  const connectTimeoutMs = Math.max(
    250,
    Math.min(10_000, Number(env['REDIS_CONNECT_TIMEOUT_MS'] || 1500) || 1500),
  );
  return {
    url,
    password: env['REDIS_PASSWORD']?.trim() || undefined,
    keyPrefix: (env['REDIS_KEY_PREFIX']?.trim() || 'casezero').replace(/[^a-zA-Z0-9:_-]/g, ''),
    connectTimeoutMs,
  };
}

/**
 * Encodes a Redis command array using RESP2 wire format.
 */
export function encodeRespCommand(args: string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const byteLen = Buffer.byteLength(arg, 'utf8');
    parts.push(`$${byteLen}\r\n${arg}\r\n`);
  }
  return Buffer.from(parts.join(''), 'utf8');
}

export type RespValue = string | number | null | RespValue[];

/**
 * Parses a single complete RESP2 response frame from a Buffer.
 * Returns { value, bytesConsumed } or null if more bytes are needed.
 */
export function parseRespFrame(buf: Buffer): { value: RespValue; bytesConsumed: number } | null {
  if (buf.length < 3) return null;
  const prefix = String.fromCharCode(buf[0]);
  const lineEnd = buf.indexOf('\r\n');
  if (lineEnd === -1) return null;

  const line = buf.subarray(1, lineEnd).toString('utf8');
  if (prefix === '+') {
    return { value: line, bytesConsumed: lineEnd + 2 };
  }
  if (prefix === '-') {
    throw new Error(`Redis error: ${line}`);
  }
  if (prefix === ':') {
    return { value: Number(line), bytesConsumed: lineEnd + 2 };
  }
  if (prefix === '$') {
    const length = Number(line);
    if (length === -1) {
      return { value: null, bytesConsumed: lineEnd + 2 };
    }
    const bodyStart = lineEnd + 2;
    const bodyEnd = bodyStart + length;
    if (buf.length < bodyEnd + 2) return null;
    return {
      value: buf.subarray(bodyStart, bodyEnd).toString('utf8'),
      bytesConsumed: bodyEnd + 2,
    };
  }
  if (prefix === '*') {
    const count = Number(line);
    if (count === -1) {
      return { value: null, bytesConsumed: lineEnd + 2 };
    }
    const items: RespValue[] = [];
    let offset = lineEnd + 2;
    for (let i = 0; i < count; i += 1) {
      const child = parseRespFrame(buf.subarray(offset));
      if (!child) return null;
      items.push(child.value);
      offset += child.bytesConsumed;
    }
    return { value: items, bytesConsumed: offset };
  }
  throw new Error(`Unsupported RESP2 prefix: ${prefix}`);
}

export interface RedisCommandExecutor {
  executePipeline(commands: string[][]): Promise<RespValue[]>;
}

/**
 * Lightweight zero-dependency RESP2 client supporting standard Redis and
 * Google Cloud Memorystore (both redis:// and TLS rediss://) with strict timeouts.
 */
export function createMinimalRedisClient(config: RedisConnectionConfig): RedisCommandExecutor {
  const parsed = new URL(config.url);
  const useTls = parsed.protocol === 'rediss:';
  const host = parsed.hostname || '127.0.0.1';
  const port = Number(parsed.port || (useTls ? 6380 : 6379));
  const username = parsed.username ? decodeURIComponent(parsed.username) : undefined;
  const password = config.password || (parsed.password ? decodeURIComponent(parsed.password) : undefined);
  const dbIndex = parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0;

  return {
    executePipeline(commands: string[][]): Promise<RespValue[]> {
      return new Promise<RespValue[]>((resolve, reject) => {
        const preamble: string[][] = [];
        if (password) {
          preamble.push(username ? ['AUTH', username, password] : ['AUTH', password]);
        }
        if (Number.isInteger(dbIndex) && dbIndex > 0) {
          preamble.push(['SELECT', String(dbIndex)]);
        }
        const allCommands = [...preamble, ...commands];
        const expectedFrames = allCommands.length;

        const socket = useTls
          ? tls.connect({ host, port, servername: host, timeout: config.connectTimeoutMs })
          : net.connect({ host, port, timeout: config.connectTimeoutMs });

        let settled = false;
        let buffer = Buffer.alloc(0);
        const results: RespValue[] = [];

        const finish = (err: Error | null, values?: RespValue[]) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          if (err) reject(err);
          else resolve(values ?? []);
        };

        const timer = setTimeout(() => {
          finish(new Error(`Redis command timed out after ${config.connectTimeoutMs}ms`));
        }, config.connectTimeoutMs);

        socket.on('connect', () => {
          const payload = Buffer.concat(allCommands.map((cmd) => encodeRespCommand(cmd)));
          socket.write(payload);
        });

        socket.on('data', (chunk: Buffer) => {
          buffer = Buffer.concat([buffer, chunk]);
          try {
            while (results.length < expectedFrames) {
              const parsedFrame = parseRespFrame(buffer);
              if (!parsedFrame) break;
              results.push(parsedFrame.value);
              buffer = buffer.subarray(parsedFrame.bytesConsumed);
            }
            if (results.length === expectedFrames) {
              // Strip preamble AUTH/SELECT replies so caller only receives its command replies
              finish(null, results.slice(preamble.length));
            }
          } catch (err) {
            finish(err instanceof Error ? err : new Error(String(err)));
          }
        });

        socket.on('timeout', () => {
          finish(new Error(`Redis socket timed out after ${config.connectTimeoutMs}ms`));
        });

        socket.on('error', (err) => {
          finish(err instanceof Error ? err : new Error(String(err)));
        });

        socket.on('end', () => {
          if (!settled) {
            finish(new Error('Redis connection closed before completing pipeline'));
          }
        });
      });
    },
  };
}

/**
 * Single-instance in-memory LRU + TTL cache implementation.
 */
export function createInMemoryCacheStore<T>(
  maxEntries = 40,
  defaultTtlMs = 15 * 60_000,
): DistributedCacheStore<T> {
  const inner = createImageAnalysisCache<T>(maxEntries, defaultTtlMs);

  return {
    computeKey(namespace: string, material: string): string {
      return inner.computeKey(namespace, material);
    },
    async get(key: string): Promise<T | null> {
      return inner.get(key);
    },
    async set(key: string, value: T): Promise<void> {
      inner.set(key, value);
    },
    async delete(key: string): Promise<void> {
      // Clear single entry by resetting expired slot if needed
      if (inner.get(key) !== null) {
        inner.set(key, undefined as unknown as T, 0);
      }
    },
    getBackendName(): StoreBackendName {
      return 'memory';
    },
    async healthCheck() {
      return { ok: true, backend: 'memory' as const, fallbackActive: false };
    },
  };
}

/**
 * Shared Redis / Cloud Memorystore cache store with graceful local fallback on failure.
 * Never caches raw image bytes or PII; keys are SHA-256 digests under a strict namespace prefix.
 */
export function createRedisCacheStore<T>(
  client: RedisCommandExecutor,
  keyPrefix: string,
  defaultTtlMs = 15 * 60_000,
  fallbackStore: DistributedCacheStore<T> = createInMemoryCacheStore<T>(40, defaultTtlMs),
): DistributedCacheStore<T> {
  let fallbackActive = false;

  const namespaced = (key: string) => `${keyPrefix}:cache:${key}`;

  return {
    computeKey(namespace: string, material: string): string {
      return crypto.createHash('sha256').update(`${namespace}:${material}`).digest('hex');
    },
    async get(key: string): Promise<T | null> {
      try {
        const [raw] = await client.executePipeline([['GET', namespaced(key)]]);
        fallbackActive = false;
        if (typeof raw !== 'string') return null;
        return JSON.parse(raw) as T;
      } catch (err) {
        if (!fallbackActive) {
          console.warn(
            '[RedisCacheStore] Falling back to in-memory cache:',
            err instanceof Error ? err.message : String(err),
          );
        }
        fallbackActive = true;
        return fallbackStore.get(key);
      }
    },
    async set(key: string, value: T, ttlMs = defaultTtlMs): Promise<void> {
      const safeTtl = Math.max(1000, Math.round(ttlMs));
      const serialized = JSON.stringify(value);
      try {
        await client.executePipeline([['SET', namespaced(key), serialized, 'PX', String(safeTtl)]]);
        fallbackActive = false;
      } catch (err) {
        if (!fallbackActive) {
          console.warn(
            '[RedisCacheStore] Write failed; storing in local fallback cache:',
            err instanceof Error ? err.message : String(err),
          );
        }
        fallbackActive = true;
        await fallbackStore.set(key, value, safeTtl);
      }
    },
    async delete(key: string): Promise<void> {
      try {
        await client.executePipeline([['DEL', namespaced(key)]]);
      } catch {
        // Best-effort cleanup
      }
      await fallbackStore.delete(key);
    },
    getBackendName(): StoreBackendName {
      return 'redis';
    },
    async healthCheck() {
      try {
        const [pong] = await client.executePipeline([['PING']]);
        const ok = pong === 'PONG';
        fallbackActive = !ok;
        return { ok, backend: 'redis' as const, fallbackActive };
      } catch {
        fallbackActive = true;
        return { ok: false, backend: 'redis' as const, fallbackActive: true };
      }
    },
  };
}

/**
 * Single-instance in-memory sliding-window rate limiter implementation.
 */
export function createInMemoryRateLimiter(options: RateLimiterOptions): DistributedRateLimiter {
  const inner = createRateLimiter(options);
  return {
    async consume(key: string, now = Date.now()): Promise<RateLimitResult> {
      return inner.check(key, now);
    },
    async reset(): Promise<void> {
      inner.reset();
    },
    getBackendName(): StoreBackendName {
      return 'memory';
    },
  };
}

/**
 * Multi-instance Redis / Cloud Memorystore sliding-window rate limiter using
 * sorted-set timestamps (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, `PEXPIRE`).
 *
 * CRITICAL SECURITY INVARIANT: If Redis is unavailable, rate limiting NEVER fails open.
 * It fails over immediately to the local in-memory rate limiter so abuse protection stays active.
 */
export function createRedisRateLimiter(
  client: RedisCommandExecutor,
  keyPrefix: string,
  options: RateLimiterOptions,
  fallbackLimiter: DistributedRateLimiter = createInMemoryRateLimiter(options),
): DistributedRateLimiter {
  const { maxRequests, windowMs } = options;
  let lastWarningAt = 0;

  return {
    async consume(key: string, now = Date.now()): Promise<RateLimitResult> {
      const redisKey = `${keyPrefix}:rl:${key}`;
      const windowStart = now - windowMs;
      const member = `${now}-${crypto.randomBytes(4).toString('hex')}`;

      try {
        const [, countReply] = await client.executePipeline([
          ['ZREMRANGEBYSCORE', redisKey, '-inf', String(windowStart)],
          ['ZCARD', redisKey],
        ]);
        const currentCount = Number(countReply ?? 0);

        if (currentCount >= maxRequests) {
          const [oldestReply] = await client.executePipeline([
            ['ZRANGE', redisKey, '0', '0', 'WITHSCORES'],
          ]);
          const oldestScore =
            Array.isArray(oldestReply) && oldestReply.length >= 2
              ? Number(oldestReply[1])
              : now;
          const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldestScore)) / 1000));
          return { allowed: false, remaining: 0, retryAfterSec };
        }

        await client.executePipeline([
          ['ZADD', redisKey, String(now), member],
          ['PEXPIRE', redisKey, String(windowMs)],
        ]);

        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - (currentCount + 1)),
          retryAfterSec: 0,
        };
      } catch (err) {
        // Fail-safe: enforce local rate limiting instead of bypassing protection
        if (now - lastWarningAt > 30_000) {
          lastWarningAt = now;
          console.warn(
            '[RedisRateLimiter] Redis unavailable; enforcing fail-safe local rate limit:',
            err instanceof Error ? err.message : String(err),
          );
        }
        return fallbackLimiter.consume(key, now);
      }
    },
    async reset(): Promise<void> {
      await fallbackLimiter.reset();
    },
    getBackendName(): StoreBackendName {
      return 'redis';
    },
  };
}

let sharedRedisClient: RedisCommandExecutor | null | undefined;
let sharedRedisConfig: RedisConnectionConfig | null | undefined;

function getSharedRedisClient(): {
  client: RedisCommandExecutor;
  config: RedisConnectionConfig;
} | null {
  if (sharedRedisClient === undefined) {
    sharedRedisConfig = readRedisConfigFromEnv();
    sharedRedisClient = sharedRedisConfig ? createMinimalRedisClient(sharedRedisConfig) : null;
  }
  if (!sharedRedisClient || !sharedRedisConfig) return null;
  return { client: sharedRedisClient, config: sharedRedisConfig };
}

export function createCacheStoreFromEnv<T>(
  maxEntries = 40,
  defaultTtlMs = 15 * 60_000,
): DistributedCacheStore<T> {
  const redis = getSharedRedisClient();
  const local = createInMemoryCacheStore<T>(maxEntries, defaultTtlMs);
  if (!redis) return local;
  return createRedisCacheStore<T>(redis.client, redis.config.keyPrefix, defaultTtlMs, local);
}

export function createRateLimiterFromEnv(options: RateLimiterOptions): DistributedRateLimiter {
  const redis = getSharedRedisClient();
  const local = createInMemoryRateLimiter(options);
  if (!redis) return local;
  return createRedisRateLimiter(redis.client, redis.config.keyPrefix, options, local);
}

export function getActiveStoreBackend(): StoreBackendName {
  return readRedisConfigFromEnv() ? 'redis' : 'memory';
}
