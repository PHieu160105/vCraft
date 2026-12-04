require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateEnvironment } = require('../dist/config/environment.validation');
const { ConfigService } = require('@nestjs/config');
const { NestFactory } = require('@nestjs/core');
const { Module, Controller, Get, Post, Req, Res } = require('@nestjs/common');
const { configureHttp } = require('../dist/common/http/configure-http');
const { requestLogging } = require('../dist/common/http/request-logging');
const { AuthController } = require('../dist/modules/auth/auth.controller');
const { HealthService } = require('../dist/modules/health/health.service');

const production = () => ({
  NODE_ENV: 'production', JWT_SECRET: 'jwt-random-looking-test-value-1234567890',
  ORIGIN_SECRET: 'origin-random-looking-test-value-1234567890',
  MONGODB_URI: 'mongodb+srv://fake:fake@cluster.mongodb.net/vcraft',
  PUBLIC_URL: 'https://frontend.example', CORS_ORIGIN: 'https://frontend.example',
  MEDIA_STORAGE: 'r2', R2_ENDPOINT: 'https://test-account.r2.cloudflarestorage.com',
  R2_BUCKET: 'test-bucket', R2_ACCESS_KEY_ID: 'fake-id', R2_SECRET_ACCESS_KEY: 'fake-key',
  MAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'fake-brevo',
  MAIL_FROM_EMAIL: 'sender@example.com', MAIL_FROM_NAME: 'vCraft',
  GOOGLE_CLIENT_ID: 'fake-google', GOOGLE_CLIENT_SECRET: 'fake-secret',
  GOOGLE_CALLBACK_URL: 'https://frontend.example/api/v1/auth/google/callback',
});

test('production configuration fails early without leaking credentials; tests force fake providers', () => {
  const valid = validateEnvironment(production());
  assert.equal(valid.HOST, '0.0.0.0');
  assert.equal(valid.MEDIA_STORAGE, 'r2');
  for (const changes of [
    { MEDIA_STORAGE: 'local' }, { MAIL_PROVIDER: 'mock' }, { R2_SECRET_ACCESS_KEY: '' },
    { BREVO_API_KEY: '' }, { PUBLIC_URL: 'http://frontend.example' },
    { MONGODB_URI: 'mongodb+srv://fake:private-password@cluster.mongodb.net/' },
    { MONGODB_URI: 'mongodb://127.0.0.1:27017/vcraft' }, { CORS_ORIGIN: '*' },
    { ORIGIN_SECRET: production().JWT_SECRET }, { GOOGLE_CALLBACK_URL: 'https://backend.example/callback' },
  ]) assert.throws(() => validateEnvironment({ ...production(), ...changes }),
    error => !error.message.includes('private-password'));
  const isolated = validateEnvironment({ ...production(), NODE_ENV: 'test' });
  assert.equal(isolated.MEDIA_STORAGE, 'local'); assert.equal(isolated.MAIL_PROVIDER, 'mock');
});

test('production HTTP proxy, real auth cookies, IP limits, logging and health commit', async () => {
  const values = { ...production(), RELEASE_SHA: 'a'.repeat(40) };
  const config = new ConfigService(values), logs = [], metadata = [];
  let connected = true;
  const health = new HealthService({ db: { admin: () => ({ ping: async () => {
    if (!connected) throw new Error('private connection detail');
  } }) } }, config);
  const result = { user: { id: 'test-user' }, token: 'test-access', refreshToken: 'test-refresh' };
  const auth = new AuthController({
    refreshTtlMs: 60000,
    login: async (_body, meta) => { metadata.push(meta); return result; },
    createGoogleAuthRequest: async () => ({ authUrl: 'https://accounts.google.com/test', oauthCookieToken: 'test-state' }),
    verifyGoogleCallback: async () => result,
    getPublicUrl: () => values.PUBLIC_URL,
  }, config);
  class Probe {
    health() { return health.check(); }
    login(req, res) { return auth.login({}, req, res); }
    google(res) { return auth.googleLogin(res); }
    callback(req, res) { return auth.googleCallback('test-code', 'test-state', undefined, req, res); }
  }
  Controller()(Probe);
  for (const [name, route, decorator] of [
    ['health', 'health', Get], ['login', 'auth/login', Post],
    ['google', 'auth/google', Get], ['callback', 'auth/google/callback', Get],
  ]) decorator(route)(Probe.prototype, name, Object.getOwnPropertyDescriptor(Probe.prototype, name));
  Req()(Probe.prototype, 'login', 0); Res({ passthrough: true })(Probe.prototype, 'login', 1);
  Res()(Probe.prototype, 'google', 0);
  Req()(Probe.prototype, 'callback', 0); Res()(Probe.prototype, 'callback', 1);
  class TestModule {}
  Module({ controllers: [Probe] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.use(requestLogging(entry => logs.push(JSON.parse(entry))));
  configureHttp(app, config);
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const headers = ip => ({ 'x-origin-secret': values.ORIGIN_SECRET, 'x-vercel-forwarded-for': ip });
  try {
    const healthy = await fetch(base + '/api/v1/health');
    assert.equal((await healthy.json()).commit, values.RELEASE_SHA);
    assert.equal(healthy.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(base + '/api/v1/auth/login', { method: 'POST' })).status, 403);
    assert.equal((await fetch(base + '/API/v1/auth/login', { method: 'POST' })).status, 403);
    assert.equal((await fetch(base + '/api/v1/auth/login', {
      method: 'POST', headers: { ...headers('1.2.3.4, 5.6.7.8') },
    })).status, 400);
    const login = await fetch(base + '/api/v1/auth/login', {
      method: 'POST', headers: { ...headers('198.51.100.1'), 'x-forwarded-for': 'untrusted-value' },
    });
    assert.equal(login.status, 201);
    const cookie = login.headers.get('set-cookie');
    for (const expected of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api/v1/auth']) assert.ok(cookie.includes(expected));
    assert.ok(!cookie.includes('Domain='));
    assert.equal(metadata[0].ip, '198.51.100.1');
    assert.equal(login.headers.get('x-origin-secret'), null);
    const google = await fetch(base + '/api/v1/auth/google', { headers: headers('198.51.100.1'), redirect: 'manual' });
    assert.equal(google.status, 302);
    assert.ok(google.headers.get('set-cookie').includes('Path=/api/v1/auth/google/callback'));
    const callback = await fetch(base + '/api/v1/auth/google/callback?code=private-code', {
      headers: headers('198.51.100.1'), redirect: 'manual',
    });
    assert.equal(callback.headers.get('location'), values.PUBLIC_URL + '/#/auth/callback');
    assert.ok(!JSON.stringify(logs).includes('private-code'));
    for (let i = 0; i < 20; i++)
      assert.equal((await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: headers('203.0.113.77') })).status, 201);
    assert.equal((await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: headers('203.0.113.77') })).status, 429);
    assert.equal((await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: headers('203.0.113.78') })).status, 201);
    for (let i = 0; i < 20; i++) await fetch(base + '/api/v1/auth/login', {
      method: 'POST', headers: headers('2001:db8:0:1::1'),
    });
    assert.equal((await fetch(base + '/api/v1/auth/login', {
      method: 'POST', headers: headers('2001:db8:0:2::2'),
    })).status, 429, 'IPv6 addresses in the same subnet share a limit');
    connected = false;
    const unhealthy = await fetch(base + '/api/v1/health');
    assert.equal(unhealthy.status, 503);
    assert.ok(!(await unhealthy.text()).includes('private connection detail'));
  } finally { await app.close(); }
});

test('browser retries only safe reads; writes/refresh and user cancellation are never replayed', async () => {
  const { fetchApi } = await import('../frontend/src/lib/http.mjs');
  let calls = 0;
  const read = await fetchApi('/api/v1/products', {}, { retryDelayMs: 0, fetcher: async () => {
    calls++; return new Response('{}', { status: calls < 3 ? 503 : 200 });
  } });
  assert.equal(calls, 3); assert.equal(read.status, 200);
  calls = 0;
  const write = await fetchApi('/api/v1/auth/refresh', { method: 'POST' }, { fetcher: async () => {
    calls++; return new Response('{}', { status: 503 });
  } });
  assert.equal(write.status, 503); assert.equal(calls, 1);
  await assert.rejects(fetchApi('/api/v1/quotes', { method: 'POST' }, { fetcher: async () => {
    calls++; throw new TypeError('network');
  } }), /máy chủ/);
  assert.equal(calls, 2);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(fetchApi('/api/v1/products', { signal: controller.signal }, {
    fetcher: async () => { throw new Error('must not fetch'); },
  }), { name: 'AbortError' });
});
