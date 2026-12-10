import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInMemoryCacheStore,
  createInMemoryRateLimiter,
  createRedisCacheStore,
  createRedisRateLimiter,
  encodeRespCommand,
  parseRespFrame,
  readRedisConfigFromEnv,
  type RedisCommandExecutor,
  type RespValue,
} from './distributedStore.ts';
import { parseSqlPoolConfig, validateServerEnvironment } from './envConfig.ts';

test('RESP2 encoder and frame parser handle strings, integers, bulk strings, nulls, arrays, and errors', () => {
  const encoded = encodeRespCommand(['SET', 'casezero:cache:abc', 'ok', 'PX', '60000']);
  assert.equal(
    encoded.toString('utf8'),
    '*5\r\n$3\r\nSET\r\n$18\r\ncasezero:cache:abc\r\n$2\r\nok\r\n$2\r\nPX\r\n$5\r\n60000\r\n',
  );

  assert.deepEqual(parseRespFrame(Buffer.from('+PONG\r\n')), { value: 'PONG', bytesConsumed: 7 });
  assert.deepEqual(parseRespFrame(Buffer.from(':42\r\n')), { value: 42, bytesConsumed: 5 });
  assert.deepEqual(parseRespFrame(Buffer.from('$-1\r\n')), { value: null, bytesConsumed: 5 });
  assert.deepEqual(parseRespFrame(Buffer.from('$5\r\nhello\r\n')), {
    value: 'hello',
    bytesConsumed: 11,
  });
  assert.deepEqual(parseRespFrame(Buffer.from('*2\r\n$3\r\nfoo\r\n$3\r\nbar\r\n')), {
    value: ['foo', 'bar'],
    bytesConsumed: 22,
  });
  assert.equal(parseRespFrame(Buffer.from('$10\r\nshort')), null, 'Incomplete frame returns null');
  assert.throws(() => parseRespFrame(Buffer.from('-ERR invalid\r\n')), /Redis error: ERR invalid/);
});

test('InMemoryCacheStore and InMemoryRateLimiter work cleanly for single-instance deployment', async () => {
  const cache = createInMemoryCacheStore<{ itemName: string }>(10, 60_000);
  assert.equal(cache.getBackendName(), 'memory');
  const key = cache.computeKey('prefill:lost', 'base64-sample-payload');
  assert.equal(key.length, 64, 'Cache key should be SHA-256 hex digest');
  assert.equal(key.includes('base64-sample'), false, 'Raw image payload must never appear in key');

  await cache.set(key, { itemName: 'Black Backpack' });
  assert.deepEqual(await cache.get(key), { itemName: 'Black Backpack' });

  const limiter = createInMemoryRateLimiter({ maxRequests: 2, windowMs: 10_000 });
  assert.equal(limiter.getBackendName(), 'memory');
  assert.equal((await limiter.consume('ip:1.2.3.4', 1000)).allowed, true);
  assert.equal((await limiter.consume('ip:1.2.3.4', 2000)).allowed, true);
  const blocked = await limiter.consume('ip:1.2.3.4', 3000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
});

test('createRedisCacheStore namespaces keys and gracefully falls back on Redis failure', async () => {
  const backing = new Map<string, string>();
  let shouldFail = false;

  const mockRedis: RedisCommandExecutor = {
    async executePipeline(commands: string[][]): Promise<RespValue[]> {
      if (shouldFail) throw new Error('ECONNREFUSED Redis unreachable');
      return commands.map(([cmd, key, val]) => {
        if (cmd === 'PING') return 'PONG';
        if (cmd === 'SET') {
          backing.set(key, val);
          return 'OK';
        }
        if (cmd === 'GET') return backing.get(key) ?? null;
        if (cmd === 'DEL') {
          backing.delete(key);
          return 1;
        }
        return null;
      });
    },
  };

  const store = createRedisCacheStore<{ category: string }>(mockRedis, 'casezero', 30_000);
  const digest = store.computeKey('prefill:found', 'image-bytes-hash-source');

  await store.set(digest, { category: 'Electronics' }, 30_000);
  assert.ok(backing.has(`casezero:cache:${digest}`), 'Redis key must use prefix:cache namespace');
  assert.deepEqual(await store.get(digest), { category: 'Electronics' });
  assert.deepEqual(await store.healthCheck(), {
    ok: true,
    backend: 'redis',
    fallbackActive: false,
  });

  // Simulate Redis outage -> writes and reads degrade safely to local fallback
  shouldFail = true;
  await store.set('fallback-key', { category: 'Keys' }, 30_000);
  assert.deepEqual(await store.get('fallback-key'), { category: 'Keys' });
  assert.deepEqual(await store.healthCheck(), {
    ok: false,
    backend: 'redis',
    fallbackActive: true,
  });
});

test('createRedisRateLimiter enforces shared sliding window and NEVER bypasses limits on Redis outage', async () => {
  const zsets = new Map<string, Array<{ member: string; score: number }>>();
  let redisDown = false;

  const mockRedis: RedisCommandExecutor = {
    async executePipeline(commands: string[][]): Promise<RespValue[]> {
      if (redisDown) throw new Error('Redis socket timed out after 1500ms');
      return commands.map((cmd) => {
        const [op, key] = cmd;
        const list = zsets.get(key) ?? [];
        if (op === 'ZREMRANGEBYSCORE') {
          const maxScore = Number(cmd[3]);
          const kept = list.filter((entry) => entry.score > maxScore);
          zsets.set(key, kept);
          return list.length - kept.length;
        }
        if (op === 'ZCARD') return (zsets.get(key) ?? []).length;
        if (op === 'ZADD') {
          const score = Number(cmd[2]);
          const member = cmd[3];
          list.push({ member, score });
          list.sort((a, b) => a.score - b.score);
          zsets.set(key, list);
          return 1;
        }
        if (op === 'ZRANGE') {
          const first = (zsets.get(key) ?? [])[0];
          return first ? [first.member, String(first.score)] : [];
        }
        if (op === 'PEXPIRE') return 1;
        return null;
      });
    },
  };

  // Two simulated app instances sharing the same mock Redis store
  const instanceA = createRedisRateLimiter(mockRedis, 'casezero', {
    maxRequests: 2,
    windowMs: 60_000,
  });
  const instanceB = createRedisRateLimiter(mockRedis, 'casezero', {
    maxRequests: 2,
    windowMs: 60_000,
  });

  const t0 = 500_000;
  assert.equal((await instanceA.consume('user:42', t0)).allowed, true);
  assert.equal((await instanceB.consume('user:42', t0 + 1000)).allowed, true);
  const thirdAcrossInstances = await instanceA.consume('user:42', t0 + 2000);
  assert.equal(
    thirdAcrossInstances.allowed,
    false,
    'Shared Redis limiter must block the 3rd request across different app instances',
  );

  // CRITICAL SECURITY TEST: Simulate Redis failure -> limiter MUST fail safe to local enforcement, never allow unlimited traffic
  redisDown = true;
  const fallbackLimiter = createRedisRateLimiter(mockRedis, 'casezero', {
    maxRequests: 2,
    windowMs: 60_000,
  });
  assert.equal((await fallbackLimiter.consume('attacker:1', t0)).allowed, true);
  assert.equal((await fallbackLimiter.consume('attacker:1', t0 + 500)).allowed, true);
  const blockedDuringOutage = await fallbackLimiter.consume('attacker:1', t0 + 1000);
  assert.equal(
    blockedDuringOutage.allowed,
    false,
    'Rate limiter must still block excess traffic via local fallback when Redis is unavailable',
  );
});

test('readRedisConfigFromEnv, parseSqlPoolConfig, and validateServerEnvironment validate safely without leaking secrets', () => {
  assert.equal(readRedisConfigFromEnv({}), null);
  const redisCfg = readRedisConfigFromEnv({
    REDIS_URL: 'rediss://10.0.0.5:6378',
    REDIS_KEY_PREFIX: 'prod_casezero!',
    REDIS_CONNECT_TIMEOUT_MS: '2000',
  });
  assert.deepEqual(redisCfg, {
    url: 'rediss://10.0.0.5:6378',
    password: undefined,
    keyPrefix: 'prod_casezero',
    connectTimeoutMs: 2000,
  });

  const sqlCfg = parseSqlPoolConfig({
    NODE_ENV: 'production',
    SQL_HOST: '10.1.2.3',
    SQL_PORT: '5432',
    SQL_POOL_MAX: '25',
    SQL_SSL: 'true',
  });
  assert.equal(sqlCfg.max, 25);
  assert.equal(sqlCfg.port, 5432);
  assert.deepEqual(sqlCfg.ssl, { rejectUnauthorized: true });

  const prodReport = validateServerEnvironment({
    NODE_ENV: 'production',
    REDIS_URL: 'http://invalid-protocol',
  });
  assert.equal(prodReport.ok, false);
  assert.ok(prodReport.errors.some((e) => e.includes('Missing PostgreSQL / Cloud SQL env vars')));
  assert.ok(prodReport.errors.some((e) => e.includes('REDIS_URL must begin with redis://')));

  const healthyProd = validateServerEnvironment({
    NODE_ENV: 'production',
    SQL_HOST: '10.0.0.1',
    SQL_USER: 'app',
    SQL_PASSWORD: 'super-secret-value-never-echo',
    SQL_DB_NAME: 'casezero',
    GEMINI_API_KEY: 'secret-gemini-value',
    VITE_GOOGLE_MAPS_API_KEY: 'restricted-maps-key',
    REDIS_URL: 'rediss://10.0.0.8:6378',
    ADMIN_EMAIL: 'admin@example.com',
    APP_URL: 'https://casezero.example.com',
  });
  assert.equal(healthyProd.ok, true);
  assert.equal(healthyProd.warnings.length, 0);
  const serialized = JSON.stringify(healthyProd);
  assert.equal(serialized.includes('super-secret-value'), false);
  assert.equal(serialized.includes('secret-gemini-value'), false);

  // Verify SQL pool boundary clamping & SSL flag
  const clampedSql = parseSqlPoolConfig({
    SQL_PORT: '99999',
    SQL_POOL_MAX: '500',
    SQL_IDLE_TIMEOUT_MS: 'invalid',
    SQL_CONNECT_TIMEOUT_MS: '500',
    SQL_SSL: 'true',
    SQL_SSL_REJECT_UNAUTHORIZED: 'false',
  });
  assert.equal(clampedSql.port, 65535);
  assert.equal(clampedSql.max, 50);
  assert.equal(clampedSql.idleTimeoutMillis, 30_000);
  assert.equal(clampedSql.connectionTimeoutMillis, 2_000);
  assert.deepEqual(clampedSql.ssl, { rejectUnauthorized: false });

  // Verify dev fallback warning references local directory fallback mode
  const devReport = validateServerEnvironment({
    NODE_ENV: 'development',
    VITE_GOOGLE_MAPS_API_KEY: 'MY_GOOGLE_MAPS_API_KEY',
  });
  assert.equal(devReport.mapsConfigured, false);
  assert.ok(
    devReport.warnings.some((w) => w.includes('local directory fallback mode')),
    'Dev report should indicate local directory fallback mode when Maps key is placeholder',
  );
});

test('createInMemoryCacheStore.delete removes only targeted entries cleanly', async () => {
  const cache = createInMemoryCacheStore<string>(10, 60_000);
  const k1 = cache.computeKey('test', 'a');
  const k2 = cache.computeKey('test', 'b');
  await cache.set(k1, 'first');
  await cache.set(k2, 'second');

  await cache.delete(k1);
  assert.equal(await cache.get(k1), null);
  assert.equal(await cache.get(k2), 'second');
});
