require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ConfigService } = require('@nestjs/config');
const { validateEnvironment } = require('../dist/config/environment.validation');
const { MetricsService } = require('../dist/modules/metrics/metrics.service');
const { MetricsController } = require('../dist/modules/metrics/metrics.controller');
const { RedisClientService } = require('../dist/modules/redis/redis-client.service');
const { CacheService, hashCacheQuery } = require('../dist/modules/redis/cache.service');
const { RedisRateLimitStore } = require('../dist/modules/redis/redis-rate-limit.store');
const { HealthService } = require('../dist/modules/health/health.service');

function fakeRedisStore() {
  const map = new Map();
  const ttls = new Map();
  let calls = 0;
  let failNext = 0;
  let alwaysFail = false;

  function maybeFail() {
    calls++;
    if (alwaysFail || failNext > 0) {
      if (failNext > 0) failNext--;
      throw new Error('simulated redis connection failure with secret://password');
    }
  }

  return {
    map,
    ttls,
    get calls() { return calls; },
    setFailNext(n) { failNext = n; },
    setAlwaysFail(flag) { alwaysFail = flag; },
    async ping() { maybeFail(); return 'PONG'; },
    async get(key) { maybeFail(); return map.has(key) ? map.get(key) : null; },
    async set(key, value, ...args) {
      maybeFail();
      map.set(key, String(value));
      if (args[0] === 'EX') ttls.set(key, Number(args[1]));
      else ttls.delete(key);
      return 'OK';
    },
    async del(...keys) {
      maybeFail();
      let removed = 0;
      for (const k of keys) {
        if (map.delete(k)) removed++;
        ttls.delete(k);
      }
      return removed;
    },
    async eval(script, _numKeys, ...args) {
      maybeFail();
      if (script.includes("redis.call('INCR'")) {
        const key = String(args[0]);
        const windowMs = Number(args[1]);
        const next = Number(map.get(key) || '0') + 1;
        map.set(key, String(next));
        if (!ttls.has(key)) ttls.set(key, windowMs);
        return [next, ttls.get(key)];
      }
      if (script.includes("redis.call('DECR'")) {
        const key = String(args[0]);
        const cur = Number(map.get(key) || '0');
        if (cur > 0) map.set(key, String(cur - 1));
        return 1;
      }
      // GET_VERSIONED_LUA
      const versionKey = String(args[0]);
      const defaultVer = String(args[1]);
      const dataPrefix = String(args[2]);
      const suffix = String(args[3]);
      let ver = map.get(versionKey);
      if (!ver) {
        ver = defaultVer;
        map.set(versionKey, ver);
      }
      const val = map.get(dataPrefix + ver + ':' + suffix) ?? null;
      return [ver, val];
    },
    async quit() { return 'OK'; },
  };
}

test('environment validation enforces safe REDIS_URL, prefix, CACHE_ENABLED, and METRICS_TOKEN', () => {
  const base = { JWT_SECRET: 'a'.repeat(48) };
  const dev = validateEnvironment({ ...base, REDIS_URL: 'rediss://default:pw@example.redis.cloud:6380' });
  assert.equal(dev.REDIS_URL, 'rediss://default:pw@example.redis.cloud:6380');
  assert.equal(dev.REDIS_KEY_PREFIX, 'vcraft:dev:');
  assert.equal(dev.CACHE_ENABLED, true);

  const disabledCache = validateEnvironment({ ...base, REDIS_URL: 'redis://127.0.0.1:6379', CACHE_ENABLED: 'false' });
  assert.equal(disabledCache.CACHE_ENABLED, false);

  const testEnv = validateEnvironment({ ...base, NODE_ENV: 'test', REDIS_URL: 'rediss://default:pw@example.redis.cloud:6380' });
  assert.equal(testEnv.REDIS_URL, '');
  assert.equal(testEnv.CACHE_ENABLED, false);

  assert.throws(
    () => validateEnvironment({ ...base, REDIS_URL: 'http://secret-password@localhost:6379' }),
    (err) => err.message === 'Invalid REDIS_URL' && !err.message.includes('secret-password'),
  );
  assert.throws(() => validateEnvironment({ ...base, REDIS_KEY_PREFIX: 'bad prefix!' }));
});

test('CacheService caches 1-RTT versioned reads, coalesces single-flight misses, and never caches loader errors', async () => {
  const fake = fakeRedisStore();
  const config = new ConfigService({ NODE_ENV: 'test', REDIS_KEY_PREFIX: 'vcraft:test:', CACHE_ENABLED: true });
  const metrics = new MetricsService(config);
  const redis = new RedisClientService(config, metrics, fake);
  const cache = new CacheService(redis, metrics);

  let dbCalls = 0;
  const loader = async () => {
    dbCalls++;
    await new Promise((r) => setTimeout(r, 15));
    return { items: [{ name: 'Đám cưới chuột' }], total: 1 };
  };

  // 8 concurrent cache misses coalesce into 1 DB query (Single-Flight).
  const results = await Promise.all(
    Array.from({ length: 8 }, () => cache.getVersioned('catalog', 'products:p1', 300, loader)),
  );
  assert.equal(dbCalls, 1);
  assert.equal(results[0].total, 1);
  assert.equal(results[7].items[0].name, 'Đám cưới chuột');

  // Version key has NO TTL (immune to volatile-lru eviction), data key HAS TTL 300s.
  assert.equal(fake.ttls.has('vcraft:test:ver:catalog'), false);
  const dataKey = [...fake.map.keys()].find((k) => k.includes('catalog:v'));
  assert.ok(dataKey);
  assert.equal(fake.ttls.get(dataKey), 300);

  // Subsequent read hits Redis without calling DB.
  const hit = await cache.getVersioned('catalog', 'products:p1', 300, loader);
  assert.equal(dbCalls, 1);
  assert.equal(hit.total, 1);

  // Loader failures must not be cached.
  let errCalls = 0;
  await assert.rejects(
    cache.getVersioned('catalog', 'missing', 300, async () => {
      errCalls++;
      throw new Error('NotFound');
    }),
    /NotFound/,
  );
  await assert.rejects(
    cache.getVersioned('catalog', 'missing', 300, async () => {
      errCalls++;
      throw new Error('NotFound');
    }),
    /NotFound/,
  );
  assert.equal(errCalls, 2);

  // Metrics report hit/miss accurately.
  const text = await metrics.render();
  assert.match(text, /vcraft_cache_requests_total\{domain="catalog",outcome="hit"\} 1/);
  assert.match(text, /vcraft_cache_requests_total\{domain="catalog",outcome="miss"\} 3/);
});

test('CacheService version bump invalidates immediately and prevents read/write race condition', async () => {
  const fake = fakeRedisStore();
  const config = new ConfigService({ NODE_ENV: 'test', REDIS_KEY_PREFIX: 'vcraft:test:', CACHE_ENABLED: true });
  const redis = new RedisClientService(config, undefined, fake);
  const cache = new CacheService(redis);

  let dbVersion = 1;
  // Seed v1
  const first = await cache.getVersioned('catalog', 'item:1', 300, async () => ({ name: 'Old', v: dbVersion }));
  assert.equal(first.v, 1);

  // Bump version -> immediate invalidation without KEYS/SCAN.
  dbVersion = 2;
  await cache.bumpVersion('catalog');
  const second = await cache.getVersioned('catalog', 'item:1', 300, async () => ({ name: 'New', v: dbVersion }));
  assert.equal(second.v, 2);

  // Simulate concurrent read/write race: read begins at v2, write bumps to v3 before read resolves.
  await cache.bumpVersion('catalog');
  let releaseRead;
  const slowRead = cache.getVersioned('catalog', 'item:race', 300, () =>
    new Promise((resolve) => { releaseRead = () => resolve({ name: 'StaleFromV2' }); }),
  );
  await new Promise((r) => setTimeout(r, 10));
  await cache.bumpVersion('catalog'); // Write advances to v3 while slowRead is still in DB!
  releaseRead();
  assert.equal((await slowRead).name, 'StaleFromV2');

  // Next read under v3 MUST NOT receive StaleFromV2!
  const afterRace = await cache.getVersioned('catalog', 'item:race', 300, async () => ({ name: 'FreshV3' }));
  assert.equal(afterRace.name, 'FreshV3');
});

test('Circuit breaker opens after 3 consecutive Redis failures and falls back cleanly to MongoDB', async () => {
  const fake = fakeRedisStore();
  fake.setAlwaysFail(true);
  const config = new ConfigService({ NODE_ENV: 'test', REDIS_KEY_PREFIX: 'vcraft:test:', CACHE_ENABLED: true });
  const metrics = new MetricsService(config);
  const redis = new RedisClientService(config, metrics, fake);
  const cache = new CacheService(redis, metrics);

  for (let i = 0; i < 3; i++) {
    const res = await cache.getDirect('news', 'news:list', 600, async () => [{ title: 'Fallback ' + i }]);
    assert.equal(res[0].title, 'Fallback ' + i);
  }
  assert.equal(redis.getState(), 'degraded');
  const callsWhenOpened = fake.calls;

  // While circuit is open, Redis is bypassed immediately without adding latency.
  const bypassed = await cache.getDirect('news', 'news:list', 600, async () => [{ title: 'Bypassed' }]);
  assert.equal(bypassed[0].title, 'Bypassed');
  assert.equal(fake.calls, callsWhenOpened);
});

test('RedisRateLimitStore increments atomically with window TTL and supports reset', async () => {
  const fake = fakeRedisStore();
  const config = new ConfigService({ NODE_ENV: 'test', REDIS_KEY_PREFIX: 'vcraft:test:', CACHE_ENABLED: true });
  const redis = new RedisClientService(config, undefined, fake);
  const store = new RedisRateLimitStore(redis, 'auth-strict');
  store.init({ windowMs: 60_000 });

  const r1 = await store.increment('198.51.100.1');
  const r2 = await store.increment('198.51.100.1');
  assert.equal(r1.totalHits, 1);
  assert.equal(r2.totalHits, 2);
  assert.ok(r2.resetTime instanceof Date);

  await store.decrement('198.51.100.1');
  assert.equal(fake.map.get('vcraft:test:rl:auth-strict:198.51.100.1'), '1');
  await store.resetKey('198.51.100.1');
  assert.equal(fake.map.has('vcraft:test:rl:auth-strict:198.51.100.1'), false);
});

test('MetricsController enforces METRICS_TOKEN in production and HealthService reports Redis state', async () => {
  const prodNoTokenCfg = new ConfigService({ NODE_ENV: 'production', METRICS_TOKEN: '' });
  const metrics = new MetricsService(new ConfigService({ NODE_ENV: 'test' }));
  const disabledCtrl = new MetricsController(metrics, prodNoTokenCfg);
  await assert.rejects(
    disabledCtrl.scrape({ headers: {} }, { setHeader() {}, send() {} }),
    (err) => err.status === 404,
  );

  const token = 'm'.repeat(40);
  const prodTokenCfg = new ConfigService({ NODE_ENV: 'production', METRICS_TOKEN: token });
  const tokenCtrl = new MetricsController(metrics, prodTokenCfg);
  await assert.rejects(
    tokenCtrl.scrape({ headers: { authorization: 'Bearer wrong' } }, { setHeader() {}, send() {} }),
    (err) => err.status === 403,
  );

  let body = '';
  const headers = {};
  await tokenCtrl.scrape(
    { headers: { authorization: 'Bearer ' + token } },
    { setHeader(k, v) { headers[k] = v; }, send(v) { body = v; } },
  );
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.match(body, /vcraft_redis_state/);

  // HealthService reports disabled / connected without failing when Redis is disabled.
  const conn = { db: { admin: () => ({ ping: async () => ({ ok: 1 }) }) } };
  const hDisabled = new HealthService(conn, new ConfigService({ RELEASE_SHA: 'abc' }));
  assert.equal((await hDisabled.check()).redis, 'disabled');

  const fake = fakeRedisStore();
  const redis = new RedisClientService(new ConfigService({ NODE_ENV: 'test', CACHE_ENABLED: true }), metrics, fake);
  const hConnected = new HealthService(conn, new ConfigService({ RELEASE_SHA: 'abc' }), redis);
  const status = await hConnected.check();
  assert.equal(status.status, 'ok');
  assert.equal(status.redis, 'connected');
  assert.equal(status.cacheEnabled, true);
});

test('hashCacheQuery produces deterministic canonical hashes regardless of key order', () => {
  assert.equal(
    hashCacheQuery({ page: 1, category: 'Chúc tụng', limit: 12, search: '' }),
    hashCacheQuery({ limit: 12, page: 1, category: 'Chúc tụng', type: undefined }),
  );
  assert.notEqual(
    hashCacheQuery({ page: 1, limit: 12 }),
    hashCacheQuery({ page: 2, limit: 12 }),
  );
});
