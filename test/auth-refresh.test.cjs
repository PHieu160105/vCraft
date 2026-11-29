require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const cookieParser = require('cookie-parser');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_refresh_' + randomUUID().replaceAll('-', '');
process.env.JWT_SECRET = 'refresh-test-secret-'.repeat(4);
process.env.PUBLIC_URL = 'http://localhost:5173';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5173/api/v1/auth/google/callback';
const { AppModule } = require('../dist/app.module');
const { AuthService } = require('../dist/modules/auth/auth.service');

const cookie = (response, name) => response.headers.getSetCookie()
  .map(value => value.match(new RegExp('^' + name + '=([^;]*)'))?.[1]).find(Boolean);
const freshClient = () => import(pathToFileURL(path.resolve(__dirname, '../frontend/src/lib/auth-session.mjs')).href + '?tab=' + randomUUID());

// Model the origin-wide exclusive lock provided by browsers. Each imported
// client has separate module state, just like separate tabs sharing cookies.
function originLocks() {
  let tail = Promise.resolve();
  return { request(name, callback) {
    assert.equal(name, 'vcraft:refresh-session');
    const result = tail.then(callback);
    tail = result.catch(() => {});
    return result;
  } };
}

test('Google session refresh is coordinated across tabs without weakening replay detection', async t => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const conn = app.get(getConnectionToken());
  const base = await app.getUrl();
  const originalFetch = globalThis.fetch;
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let refreshCookie, originalCookie, requests = 0, active = 0, maxActive = 0;
  const auth = app.get(AuthService);
  const exchange = auth.exchangeGoogleCodeForProfile;
  auth.exchangeGoogleCodeForProfile = async (code, verifier) => {
    assert.equal(code, 'test-google-code');
    assert.ok(verifier.length >= 32);
    return { sub: 'refresh-google-sub', email: 'google@refresh.test', emailVerified: true, name: 'Google User', picture: '' };
  };
  try {
    await t.test('Google callback sets a cookie without exposing tokens in the redirect', async () => {
      const begin = await originalFetch(base + '/api/v1/auth/google', { redirect: 'manual' });
      assert.equal(begin.status, 302);
      const state = new URL(begin.headers.get('location')).searchParams.get('state');
      const response = await originalFetch(base + '/api/v1/auth/google/callback?code=test-google-code&state=' + encodeURIComponent(state), {
        redirect: 'manual', headers: { Cookie: 'vcraft_oauth=' + cookie(begin, 'vcraft_oauth') },
      });
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), 'http://localhost:5173/#/auth/callback');
      originalCookie = refreshCookie = cookie(response, 'vcraft_rt');
      assert.ok(refreshCookie);
    });

    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: originLocks() } });
    globalThis.fetch = async (url, options) => {
      assert.equal(url, '/api/v1/auth/refresh');
      assert.equal(options.credentials, 'include');
      requests++; active++; maxActive = Math.max(maxActive, active);
      try {
        const response = await originalFetch(base + url, { ...options, headers: { Cookie: 'vcraft_rt=' + refreshCookie } });
        const nextCookie = cookie(response, 'vcraft_rt');
        if (nextCookie) refreshCookie = nextCookie;
        return response;
      } finally { active--; }
    };
    const [tabA, tabB] = await Promise.all([freshClient(), freshClient()]);
    let userId;
    await t.test('same-tab duplicates share one request and separate tabs rotate sequentially', async () => {
      const first = tabA.silentRefresh();
      assert.equal(first, tabA.silentRefresh());
      const second = tabB.silentRefresh();
      assert.equal(second, tabB.silentRefresh());
      const results = await Promise.all([first, second]);
      assert.equal(requests, 2);
      assert.equal(maxActive, 1);
      assert.ok(results.every(result => result?.user.email === 'google@refresh.test'));
      assert.notEqual(results[0].token, results[1].token);
      assert.equal(tabA.getAccessToken(), results[0].token);
      assert.equal(tabB.getAccessToken(), results[1].token);
      userId = results[0].user.id;
      assert.equal(await conn.models.RefreshSession.countDocuments({ userId, revokedAt: null }), 1);
      assert.equal(await conn.models.RefreshSession.countDocuments({ userId }), 3);
      for (const result of results) {
        const profile = await originalFetch(base + '/api/v1/auth/me', { headers: { Authorization: 'Bearer ' + result.token } });
        assert.equal(profile.status, 200);
      }
    });

    await t.test('a later refresh from either tab still succeeds', async () => {
      const result = await tabA.silentRefresh();
      assert.equal(result?.user.id, userId);
      assert.equal(requests, 3);
      assert.equal(await conn.models.RefreshSession.countDocuments({ userId, revokedAt: null }), 1);
    });

    await t.test('a genuine replay still revokes the token family', async () => {
      const replay = await originalFetch(base + '/api/v1/auth/refresh', {
        method: 'POST', headers: { Cookie: 'vcraft_rt=' + originalCookie },
      });
      assert.equal(replay.status, 401);
      assert.equal(await conn.models.RefreshSession.countDocuments({ userId, revokedAt: null }), 0);
      assert.equal(await tabB.silentRefresh(), null);
      assert.equal(tabB.getAccessToken(), null);
    });

    await t.test('a rejected refresh releases the lock and allows a fresh login', async () => {
      const login = await originalFetch(base + '/api/v1/auth/register', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Fresh Login', email: 'fresh@refresh.test', password: 'RefreshTest123!' }) });
      assert.equal(login.status, 201);
      refreshCookie = cookie(login, 'vcraft_rt');
      assert.equal((await tabB.silentRefresh())?.user.email, 'fresh@refresh.test');
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else delete globalThis.navigator;
    auth.exchangeGoogleCodeForProfile = exchange;
    try { await conn.dropDatabase(); } finally { await app.close(); }
  }
});

test('single-tab refresh still works without Web Locks and recovers after network errors', async () => {
  const originalFetch = globalThis.fetch;
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  try {
    const client = await freshClient();
    globalThis.fetch = async () => { throw new Error('Network failure'); };
    client.setAccessToken('expired');
    assert.equal(await client.silentRefresh(), null);
    assert.equal(client.getAccessToken(), null);
    globalThis.fetch = async () => new Response(JSON.stringify({ token: 'new-token', user: { id: 'user' } }));
    assert.equal((await client.silentRefresh()).token, 'new-token');
    assert.equal(client.getAccessToken(), 'new-token');
  } finally {
    globalThis.fetch = originalFetch;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else delete globalThis.navigator;
  }
});
