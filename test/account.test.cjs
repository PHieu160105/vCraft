require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_account_' + Date.now();
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';

const { AppModule } = require('../dist/app.module');
const { createDatabase } = require('../scripts/database.cjs');

test('Account profile management & password change API', async t => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const conn = app.get(getConnectionToken());
  const db = createDatabase(conn);

  async function req(url, method = 'GET', body, token) {
    const r = await fetch(base + '/api/v1' + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  }

  try {
    await db.users.init();

    let buyerToken;
    const initialPassword = 'InitialPassword123!';
    const newPassword = 'NewSecretPassword456!';

    await t.test('register buyer and get initial profile', async () => {
      const reg = await req('/auth/register', 'POST', {
        name: 'Nguyễn Văn A',
        email: 'nguyenvana@test.local',
        password: initialPassword,
      });
      assert.equal(reg.status, 201);
      assert.ok(reg.data.token);
      buyerToken = reg.data.token;

      const profile = await req('/auth/me', 'GET', undefined, buyerToken);
      assert.equal(profile.status, 200);
      assert.equal(profile.data.name, 'Nguyễn Văn A');
      assert.equal(profile.data.email, 'nguyenvana@test.local');
      assert.equal(profile.data.role, 'buyer');
      assert.equal(profile.data.phone, '');
      assert.equal(profile.data.address, '');
      assert.ok(profile.data.createdAt);
    });

    await t.test('update profile name, phone and address', async () => {
      const updated = await req(
        '/auth/profile',
        'PATCH',
        {
          name: 'Nguyễn Văn An (Đã đổi)',
          phone: '0987654321',
          address: '123 Phố Tranh Đông Hồ, Bắc Ninh',
        },
        buyerToken
      );
      assert.equal(updated.status, 200);
      assert.equal(updated.data.name, 'Nguyễn Văn An (Đã đổi)');
      assert.equal(updated.data.phone, '0987654321');
      assert.equal(updated.data.address, '123 Phố Tranh Đông Hồ, Bắc Ninh');

      // Verify GET /auth/me reflects changes
      const me = await req('/auth/me', 'GET', undefined, buyerToken);
      assert.equal(me.status, 200);
      assert.equal(me.data.name, 'Nguyễn Văn An (Đã đổi)');
      assert.equal(me.data.phone, '0987654321');
      assert.equal(me.data.address, '123 Phố Tranh Đông Hồ, Bắc Ninh');
    });

    await t.test('change password with wrong current password is rejected', async () => {
      const res = await req(
        '/auth/change-password',
        'POST',
        {
          currentPassword: 'WrongPassword!',
          newPassword: newPassword,
        },
        buyerToken
      );
      assert.equal(res.status, 401);
    });

    await t.test('change password successfully and login with new password', async () => {
      const res = await req(
        '/auth/change-password',
        'POST',
        {
          currentPassword: initialPassword,
          newPassword: newPassword,
        },
        buyerToken
      );
      assert.equal(res.status, 201);
      assert.equal(res.data.message, 'Đổi mật khẩu thành công');

      // Old password fails
      const loginOld = await req('/auth/login', 'POST', {
        email: 'nguyenvana@test.local',
        password: initialPassword,
      });
      assert.equal(loginOld.status, 401);

      // New password succeeds
      const loginNew = await req('/auth/login', 'POST', {
        email: 'nguyenvana@test.local',
        password: newPassword,
      });
      assert.equal(loginNew.status, 201);
      assert.ok(loginNew.data.token);
    });
  } finally {
    await app.close();
    await conn.dropDatabase().catch(() => {});
  }
});
