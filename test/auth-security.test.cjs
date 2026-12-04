require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const cookieParser = require('cookie-parser');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

const TEST_DB_NAME = 'vcraft_test_suite';
process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';
process.env.PUBLIC_URL = 'http://localhost:5173';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5173/api/v1/auth/google/callback';

const { AppModule } = require('../dist/app.module');
const { AuthService } = require('../dist/modules/auth/auth.service');
const { createDatabase } = require('../scripts/database.cjs');

function extractCookie(setCookieHeaders, name) {
  for (const header of setCookieHeaders || []) {
    const match = header.match(new RegExp(`^${name}=([^;]*)`));
    if (match) return { value: match[1], raw: header };
  }
  return null;
}

test('Spec 006: Auth Security (Dual-Token Rotation, Reuse Detection, Google OAuth2 PKCE) & Authorization', async (t) => {
  let app;
  let conn;

  try {
    app = await NestFactory.create(AppModule, { logger: false });
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    conn = app.get(getConnectionToken());
    const db = createDatabase(conn);
    const authService = app.get(AuthService);

    async function req(url, method = 'GET', body, token, cookie) {
      const r = await fetch(base + '/api/v1' + url, {
        method,
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0.0.0',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const setCookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      return {
        status: r.status,
        location: r.headers.get('location'),
        setCookies,
        data: await r.json().catch(() => null),
      };
    }

    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.quotes.init();
    await db.batches.init();
    await conn.models.RefreshSession.init();

    let buyerToken;
    let buyerId;
    let rt1;
    let rt2;

    await t.test('AC1: Register sets HttpOnly Refresh Cookie & stores only SHA-256 hash in MongoDB', async () => {
      const res = await req('/auth/register', 'POST', {
        name: 'Người Dùng Bảo Mật',
        email: 'sec_buyer@test.local',
        password: 'StrongPassword123!',
      });
      assert.equal(res.status, 201);
      assert.ok(res.data.token, 'Must return short-lived access token');
      assert.equal(res.data.refreshToken, undefined, 'Refresh token must NEVER be leaked in JSON body');
      buyerToken = res.data.token;
      buyerId = res.data.user.id;

      const rtCookie = extractCookie(res.setCookies, 'vcraft_rt');
      assert.ok(rtCookie && rtCookie.value.length >= 32, 'Must set vcraft_rt cookie');
      assert.match(rtCookie.raw, /HttpOnly/i);
      assert.match(rtCookie.raw, /SameSite=Lax/i);
      assert.match(rtCookie.raw, /Path=\/api\/v1\/auth/i);
      rt1 = rtCookie.value;

      // Verify DB stores SHA-256 hash, not plaintext
      const expectedHash = createHash('sha256').update(rt1).digest('hex');
      const storedByHash = await conn.models.RefreshSession.findOne({ tokenHash: expectedHash }).lean();
      const storedByRaw = await conn.models.RefreshSession.findOne({ tokenHash: rt1 }).lean();
      assert.ok(storedByHash, 'Session must be stored by SHA-256 hash');
      assert.equal(storedByRaw, null, 'Plaintext refresh token must NEVER exist in DB');
    });

    await t.test('AC2: Refresh Token Rotation & Automatic Reuse Detection revokes entire token family', async () => {
      // Valid rotation: rt1 -> rt2
      const r1 = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${rt1}`);
      assert.equal(r1.status, 200);
      assert.ok(r1.data.token);
      const rtCookie2 = extractCookie(r1.setCookies, 'vcraft_rt');
      assert.ok(rtCookie2 && rtCookie2.value !== rt1, 'Must issue a fresh rotated refresh token');
      rt2 = rtCookie2.value;

      // Simulate Theft / Reuse Attack: replay already-used rt1!
      const replayRes = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${rt1}`);
      assert.equal(replayRes.status, 401, 'Replaying revoked token must return 401');

      // Entire family must now be revoked — even the newer rt2 must be rejected!
      const victimRes = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${rt2}`);
      assert.equal(victimRes.status, 401, 'Entire token family must be revoked after reuse detection');
    });

    await t.test('AC3: Multi-device sessions, Change Password revocation, Logout & Admin Lock revocation', async () => {
      // Login from 2 devices
      const dev1 = await req('/auth/login', 'POST', {
        email: 'sec_buyer@test.local',
        password: 'StrongPassword123!',
      });
      const dev2 = await req('/auth/login', 'POST', {
        email: 'sec_buyer@test.local',
        password: 'StrongPassword123!',
      });
      assert.equal(dev1.status, 201);
      assert.equal(dev2.status, 201);
      const dev1Cookie = extractCookie(dev1.setCookies, 'vcraft_rt').value;
      const dev2Cookie = extractCookie(dev2.setCookies, 'vcraft_rt').value;

      const listRes = await req('/auth/sessions', 'GET', null, dev1.data.token);
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.length, 2);
      assert.equal(listRes.data.filter((s) => s.current).length, 1);

      // Change password from device 1 -> device 2's refresh token must be revoked!
      const cpRes = await req('/auth/change-password', 'POST', {
        currentPassword: 'StrongPassword123!',
        newPassword: 'NewStrongPassword456!',
      }, dev1.data.token);
      assert.equal(cpRes.status, 201);

      const dev2Refresh = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${dev2Cookie}`);
      assert.equal(dev2Refresh.status, 401, 'Other device sessions must be revoked on password change');

      // Device 1 still works, then logout revokes it
      const dev1Logout = await req('/auth/logout', 'POST', null, null, `vcraft_rt=${dev1Cookie}`);
      assert.equal(dev1Logout.status, 200);
      const dev1AfterLogout = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${dev1Cookie}`);
      assert.equal(dev1AfterLogout.status, 401, 'Logged out session must be rejected');

      // Login again, then Admin locks account -> refresh token immediately revoked
      const dev3 = await req('/auth/login', 'POST', {
        email: 'sec_buyer@test.local',
        password: 'NewStrongPassword456!',
      });
      const dev3Cookie = extractCookie(dev3.setCookies, 'vcraft_rt').value;

      const adminReg = await req('/auth/register', 'POST', {
        name: 'Admin Bảo Mật',
        email: 'sec_admin@test.local',
        password: 'AdminPassword123!',
      });
      await db.users.updateOne({ _id: adminReg.data.user.id }, { role: 'admin' });
      const adminLogin = await req('/auth/login', 'POST', {
        email: 'sec_admin@test.local',
        password: 'AdminPassword123!',
      });

      const lockRes = await req(`/admin/users/${buyerId}`, 'PATCH', { active: false }, adminLogin.data.token);
      assert.equal(lockRes.status, 200);

      const activeSessionsLeft = await conn.models.RefreshSession.countDocuments({
        userId: buyerId,
        revokedAt: null,
      });
      assert.equal(activeSessionsLeft, 0, 'Admin locking user must revoke all active refresh sessions');
      const dev3AfterLock = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${dev3Cookie}`);
      assert.equal(dev3AfterLock.status, 401);

      // Unlock buyer for subsequent tests
      await req(`/admin/users/${buyerId}`, 'PATCH', { active: true }, adminLogin.data.token);
    });

    await t.test('AC4: Google OAuth 2.0 PKCE (S256), State CSRF, JWT Confusion Guard & Account Linking', async () => {
      const providersRes = await req('/auth/providers');
      assert.equal(providersRes.status, 200);
      assert.equal(providersRes.data.google, true);

      // Step 1: Initiate Google OAuth
      const initRes = await req('/auth/google');
      assert.equal(initRes.status, 302);
      assert.ok(initRes.location.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));

      const authUrl = new URL(initRes.location);
      assert.equal(authUrl.searchParams.get('response_type'), 'code');
      assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
      assert.ok(authUrl.searchParams.get('code_challenge').length >= 40);
      const state = authUrl.searchParams.get('state');
      assert.ok(state && state.length >= 32);

      const oauthCookie = extractCookie(initRes.setCookies, 'vcraft_oauth');
      assert.ok(oauthCookie && oauthCookie.value);
      assert.match(oauthCookie.raw, /HttpOnly/i);

      // Security Check: JWT confusion attack — oauthCookie JWT must NOT work as Bearer token!
      const confusionRes = await req('/auth/me', 'GET', null, oauthCookie.value);
      assert.equal(confusionRes.status, 401, 'OAuth state JWT must NEVER be accepted as Bearer access token');

      // Security Check: CSRF state mismatch must be rejected
      const csrfRes = await req(
        `/auth/google/callback?code=fake_code&state=tampered_state`,
        'GET',
        null,
        null,
        `vcraft_oauth=${oauthCookie.value}`,
      );
      assert.equal(csrfRes.status, 302);
      assert.match(csrfRes.location, /oauthError=oauth_invalid_state/);
      assert.equal(extractCookie(csrfRes.setCookies, 'vcraft_rt'), null);

      // Mock Google token exchange to verify callback, new Google user creation & set-password
      const origExchange = authService.exchangeGoogleCodeForProfile.bind(authService);
      authService.exchangeGoogleCodeForProfile = async (code, codeVerifier) => {
        assert.equal(code, 'valid_google_code');
        assert.ok(codeVerifier && codeVerifier.length >= 32, 'PKCE code_verifier must be forwarded');
        return {
          sub: 'google-sub-12345',
          email: 'google_buyer@gmail.com',
          emailVerified: true,
          name: 'Nguyễn Google',
          picture: 'https://lh3.googleusercontent.com/a/demo',
        };
      };

      try {
        const cbRes = await req(
          `/auth/google/callback?code=valid_google_code&state=${encodeURIComponent(state)}`,
          'GET',
          null,
          null,
          `vcraft_oauth=${oauthCookie.value}`,
        );
        assert.equal(cbRes.status, 302);
        assert.equal(cbRes.location, 'http://localhost:5173/#/auth/callback', 'No token allowed in redirect URL');

        const rtGoogle = extractCookie(cbRes.setCookies, 'vcraft_rt');
        assert.ok(rtGoogle && rtGoogle.value, 'Callback must set HttpOnly refresh cookie');

        // Frontend exchanges cookie via silent /auth/refresh
        const refreshRes = await req('/auth/refresh', 'POST', null, null, `vcraft_rt=${rtGoogle.value}`);
        assert.equal(refreshRes.status, 200);
        assert.equal(refreshRes.data.user.email, 'google_buyer@gmail.com');
        assert.equal(refreshRes.data.user.role, 'buyer');
        assert.equal(refreshRes.data.user.hasPassword, false);
        assert.deepEqual(refreshRes.data.user.authProviders, ['google']);

        // Password login on Google-only account returns clean 401 (no bcrypt crash)
        const pwLogin = await req('/auth/login', 'POST', {
          email: 'google_buyer@gmail.com',
          password: 'SomePassword123!',
        });
        assert.equal(pwLogin.status, 401);

        // User sets initial local password
        const setPw = await req('/auth/set-password', 'POST', {
          newPassword: 'GoogleSetPassword123!',
        }, refreshRes.data.token);
        assert.equal(setPw.status, 201);

        // Now local login works too!
        const localLogin = await req('/auth/login', 'POST', {
          email: 'google_buyer@gmail.com',
          password: 'GoogleSetPassword123!',
        });
        assert.equal(localLogin.status, 201);
        assert.equal(localLogin.data.user.hasPassword, true);
        assert.ok(localLogin.data.user.authProviders.includes('google'));
        assert.ok(localLogin.data.user.authProviders.includes('local'));
      } finally {
        authService.exchangeGoogleCodeForProfile = origExchange;
      }
    });

    await t.test('AC6: Declarative @Roles Guard & Quotes Data-level Authorization (Open Auction + Losing Workshop Isolation)', async () => {
      // Login buyer
      const bLogin = await req('/auth/login', 'POST', {
        email: 'sec_buyer@test.local',
        password: 'NewStrongPassword456!',
      });
      const bToken = bLogin.data.token;

      // RBAC RolesGuard checks: buyer blocked from admin, studio, media
      assert.equal((await req('/admin/users', 'GET', null, bToken)).status, 403);
      assert.equal((await req('/studio', 'GET', null, bToken)).status, 403);
      assert.equal((await req('/studio/batches', 'GET', null, bToken)).status, 403);
      assert.equal((await req('/news/manage', 'GET', null, bToken)).status, 403);

      // Seed 2 artisans & approved workshops
      const a1 = await req('/auth/register', 'POST', {
        name: 'Xưởng Thắng',
        email: 'art_win@test.local',
        password: 'Password123!',
      });
      const a2 = await req('/auth/register', 'POST', {
        name: 'Xưởng Thua',
        email: 'art_lose@test.local',
        password: 'Password123!',
      });
      await db.users.updateOne({ _id: a1.data.user.id }, { role: 'artisan' });
      await db.users.updateOne({ _id: a2.data.user.id }, { role: 'artisan' });
      const a1Token = (await req('/auth/login', 'POST', { email: 'art_win@test.local', password: 'Password123!' })).data.token;
      const a2Token = (await req('/auth/login', 'POST', { email: 'art_lose@test.local', password: 'Password123!' })).data.token;

      // Artisan blocked from buyer cart & admin endpoints via RolesGuard
      assert.equal((await req('/cart', 'GET', null, a1Token)).status, 403);
      assert.equal((await req('/admin/workshops', 'GET', null, a1Token)).status, 403);

      const ws1 = await db.workshops.create({
        ownerId: a1.data.user.id,
        name: 'Xưởng Thắng Thầu',
        story: 'Câu chuyện 1',
        address: 'Đông Hồ',
        latitude: 21.06,
        longitude: 106.08,
        openForVisits: true,
        visitingHours: '08:00-17:00',
        categories: ['Chúc tụng'],
        images: ['/art/in-tranh.jpg'],
        certificates: [],
        approved: true,
      });
      await db.workshops.create({
        ownerId: a2.data.user.id,
        name: 'Xưởng Thua Thầu',
        story: 'Câu chuyện 2',
        address: 'Đông Hồ',
        latitude: 21.061,
        longitude: 106.081,
        openForVisits: true,
        visitingHours: '08:00-17:00',
        categories: ['Chúc tụng'],
        images: ['/art/in-tranh.jpg'],
        certificates: [],
        approved: true,
      });

      const prod = await db.products.create({
        name: 'Tranh Đấu Giá',
        category: 'Chúc tụng',
        type: 'general',
        dimensions: '26 × 37 cm',
        material: 'Giấy điệp',
        images: ['/art/dam-cuoi-chuot.jpg'],
        published: true,
        approvalStatus: 'approved',
      });
      const ownedPhoto = '/uploads/sec-test-photo.webp';
      await conn.models.MediaAsset.create({
        ownerId: a1.data.user.id,
        url: ownedPhoto,
        mime: 'image/webp',
        size: 1024,
      });

      const deadline = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
      const qCreate = await req('/quotes', 'POST', {
        title: 'Lô Tranh Kiểm Thử Phân Quyền',
        category: 'Chúc tụng',
        quantity: 10,
        deadline,
        description: 'Quy cách chuẩn',
        customerInfo: {
          fullName: 'Khách Bí Mật',
          phoneNumber: '0988777666',
          shippingAddress: '123 Đường Bảo Mật, Hà Nội',
        },
        items: [{ productId: String(prod._id), quantity: 10 }],
      }, bToken);
      const qid = qCreate.data._id;
      const qSent = await req(`/quotes/${qid}/send`, 'POST', { version: qCreate.data.version }, bToken);

      // Workshop 1 bids
      const b1 = await req(`/quotes/${qid}/bids`, 'POST', {
        version: qSent.data.version,
        quantity: 10,
        unitPrice: 120000,
        totalPrice: 1200000,
        days: 6,
      }, a1Token);

      // Open Auction check: during bidding, Workshop 2 CAN see Workshop 1's bid to compete!
      const duringBidView = await req(`/quotes/${qid}`, 'GET', null, a2Token);
      assert.equal(duringBidView.status, 200);
      assert.equal(duringBidView.data.bids.length, 1, 'Open auction: workshops can see competing bids while bidding');

      // Workshop 2 also bids
      const b2 = await req(`/quotes/${qid}/bids`, 'POST', {
        version: b1.data.version,
        quantity: 10,
        unitPrice: 130000,
        totalPrice: 1300000,
        days: 7,
      }, a2Token);

      // Buyer accepts Workshop 1, Workshop 1 starts & completes production
      const acc = await req(`/quotes/${qid}/accept`, 'POST', {
        version: b2.data.version,
        workshopId: String(ws1._id),
      }, bToken);
      const started = await req(`/quotes/${qid}/production`, 'POST', {
        version: acc.data.version,
        action: 'start',
      }, a1Token);
      const today = new Date().toISOString().slice(0, 10);
      const ready = await req(`/quotes/${qid}/production`, 'POST', {
        version: started.data.version,
        action: 'ready',
        landingPage: {
          productId: String(prod._id),
          story: 'Hoàn thiện lô tranh.',
          workshopStory: 'Xưởng Thắng Thầu.',
          coverImages: [ownedPhoto],
          events: [
            { title: 'In nét', date: today, note: 'Xong nét', images: [ownedPhoto] },
            { title: 'Hoàn thiện', date: today, note: 'Đủ 10 bản', images: [ownedPhoto] },
          ],
        },
      }, a1Token);
      assert.equal(ready.status, 201);

      // Data-level Authorization check for Losing Workshop (Workshop 2):
      const loserDetail = await req(`/quotes/${qid}`, 'GET', null, a2Token);
      assert.equal(loserDetail.status, 200);
      assert.equal(loserDetail.data.status, 'accepted', 'Losing workshop must not see in_production/delivered status');
      assert.equal(loserDetail.data.customerInfo, undefined, 'Losing workshop must NEVER receive customerInfo');
      assert.equal(loserDetail.data.buyerEmail, undefined, 'Losing workshop must NEVER receive buyerEmail');
      assert.equal(
        loserDetail.data.history.some((h) =>
          ['in_production', 'delivered'].includes(h.status) ||
          ['production_started', 'batch_completed', 'log_only', 'order_delivered'].includes(h.eventType),
        ),
        false,
        'Losing workshop must NEVER see any post-acceptance production history',
      );
      assert.deepEqual(
        loserDetail.data.allocations,
        [{ workshopId: String(ws1._id) }],
        'Losing workshop allocations must only expose winning workshopId (no batchId/unitPrice/status)',
      );

      // Also verify Winning Workshop STILL sees full production history & batchId
      const winnerDetail = await req(`/quotes/${qid}`, 'GET', null, a1Token);
      assert.equal(winnerDetail.status, 200);
      assert.equal(winnerDetail.data.status, 'in_production');
      assert.ok(winnerDetail.data.customerInfo?.fullName === 'Khách Bí Mật');
      assert.ok(winnerDetail.data.allocations[0].batchId);
      assert.ok(winnerDetail.data.history.some((h) => h.eventType === 'batch_completed'));
    });
  } finally {
    if (conn) {
      try {
        await conn.db.dropDatabase();
        console.log(`Test database "${TEST_DB_NAME}" dropped cleanly.`);
      } catch (e) {
        console.error('Error dropping test db:', e.message);
      }
      await conn.close();
    }
    if (app) {
      await app.close();
    }
  }
});
