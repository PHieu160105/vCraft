require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');
const { hash } = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_notifications_' + randomUUID().replaceAll('-', '');
process.env.JWT_SECRET = 'notification-test-secret-'.repeat(3);
const { AppModule } = require('../dist/app.module');

test('legacy and current production events share visibility, pagination and read receipts', async t => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const conn = app.get(getConnectionToken());
  const base = await app.getUrl();
  const { Account, Studio, Quotation, Batch } = conn.models;
  const password = 'NotificationTest123!';
  const request = async (path, token, method = 'GET') => {
    const res = await fetch(base + '/api/v1' + path, { method, headers: { Authorization: 'Bearer ' + token } });
    return { status: res.status, body: await res.json() };
  };
  const list = async (token, query = '') => {
    const res = await request('/notifications' + query, token);
    assert.equal(res.status, 200);
    return res.body;
  };
  try {
    const passwordHash = await hash(password, 4);
    const accounts = await Account.create([
      { name: 'Buyer', email: 'buyer@notifications.test', role: 'buyer', passwordHash },
      { name: 'A', email: 'a@notifications.test', role: 'artisan', passwordHash },
      { name: 'B', email: 'b@notifications.test', role: 'artisan', passwordHash },
      { name: 'Invited only', email: 'invited@notifications.test', role: 'artisan', passwordHash },
      { name: 'Unrelated buyer', email: 'other@notifications.test', role: 'buyer', passwordHash },
    ]);
    const [buyer, a, b, invited] = accounts;
    const studios = await Studio.create(accounts.slice(1, 4).map(owner => ({ ownerId: String(owner._id), name: owner.name, approved: true })));
    const [sa, sb, sc] = studios.map(studio => String(studio._id));
    const tokens = await Promise.all(accounts.map(async account => {
      const res = await fetch(base + '/api/v1/auth/login', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password }) });
      assert.equal(res.status, 201);
      return (await res.json()).token;
    }));
    const [buyerToken, aToken, bToken, invitedToken, otherBuyerToken] = tokens;
    const event = (actor, note, metadata = {}) => ({ status: 'in_production', actor: String(actor._id), note, ...metadata });
    const quote = await Quotation.create({ buyerId: String(buyer._id), title: 'Mixed history', status: 'in_production',
      recipients: [sa, sb, sc], allocations: [{ workshopId: sa, status: 'ready' }, { workshopId: sb, status: 'ready' }] });
    const [batchA, batchB] = await Batch.create([
      { code: 'NOTIFICATIONS-A', quoteId: String(quote._id), workshopId: sa, published: true },
      { code: 'NOTIFICATIONS-B', quoteId: String(quote._id), workshopId: sb, published: true },
    ]);
    const history = [
      event(a, 'Xưởng bắt đầu sản xuất'),
      event(a, 'Xưởng hoàn thành phần việc và tạo trang truy xuất lô tranh'),
      event(a, 'A structured start without a historical message', { eventType: 'production_started', workshopId: sa }),
      event(a, 'A structured completion without a historical message', { eventType: 'batch_completed', workshopId: sa, batchId: String(batchA._id) }),
      event(a, 'Xưởng cập nhật tiến độ tác phẩm "hoàn thành": Đã in xong'),
      event(a, 'Xưởng bắt đầu sản xuất', { eventType: 'log_only' }),
      event(a, 'Xưởng bắt đầu sản xuất', { eventType: 'unknown_event' }),
      event(b, 'Xưởng đã bắt đầu sản xuất', { eventType: null }),
      event(b, 'Xưởng đã hoàn thành phần việc', { eventType: '' }),
      event(a, 'Cập nhật nhật ký sản xuất'),
      event(a, 'Khách hàng hỏi khi nào xưởng hoàn thành phần việc'),
      event(invited, ''),
    ].map((entry, index) => ({ ...entry, at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)) }));
    await Quotation.updateOne({ _id: quote._id }, { $set: { history,
      'allocations.0.batchId': String(batchA._id), 'allocations.1.batchId': String(batchB._id) } });
    const before = await Quotation.findById(quote._id).lean();
    const key = index => 'order:' + quote._id + ':' + index;
    const expectedKeys = [8, 7, 3, 2, 1, 0].map(key);

    await t.test('recognizes only public lifecycle events and preserves source history', async () => {
      const feed = await list(buyerToken, '?limit=50');
      assert.deepEqual(feed.items.map(item => item.key), expectedKeys);
      assert.equal(feed.unreadCount, 6);
      const completion = feed.items.find(item => item.key === key(1));
      assert.equal(completion.eventType, 'batch_completed');
      assert.equal(completion.batchId, String(batchA._id));
      assert.equal(completion.traceAvailable, true);
      assert.equal(completion.path, '/quotes/' + quote._id);
      assert.equal(feed.items.find(item => item.key === key(8)).batchId, String(batchB._id));
      assert.deepEqual((await Quotation.findById(quote._id).lean()).history, before.history);
    });

    await t.test('keeps other workshops and unrelated buyers out of production events', async () => {
      assert.deepEqual((await list(aToken, '?limit=50')).items.map(item => item.key), [3, 2, 1, 0].map(key));
      assert.deepEqual((await list(bToken, '?limit=50')).items.map(item => item.key), [8, 7].map(key));
      assert.deepEqual((await list(invitedToken)).items, []);
      assert.deepEqual((await list(otherBuyerToken)).items, []);
      for (const token of [bToken, invitedToken, otherBuyerToken]) {
        assert.equal((await request('/notifications/' + encodeURIComponent(key(1)) + '/read', token, 'PATCH')).status, 404);
      }
      assert.equal((await request('/notifications/' + encodeURIComponent(key(4)) + '/read', buyerToken, 'PATCH')).status, 404);
    });

    await t.test('paginates and counts the same legacy/current event set', async () => {
      const pages = await Promise.all([1, 2, 3].map(page => list(buyerToken, '?limit=2&page=' + page)));
      assert.deepEqual(pages.flatMap(page => page.items.map(item => item.key)), expectedKeys);
      assert.deepEqual(pages.map(page => page.unreadCount), [6, 6, 6]);
      assert.deepEqual(pages.map(page => page.hasMore), [true, true, false]);
    });

    await t.test('marks legacy notifications read with recipient isolation and stable keys', async () => {
      const url = '/notifications/' + encodeURIComponent(key(1)) + '/read';
      assert.equal((await request(url, buyerToken, 'PATCH')).status, 200);
      assert.equal((await request(url, buyerToken, 'PATCH')).status, 200);
      const unread = await list(buyerToken, '?unreadOnly=true&limit=50');
      assert.equal(unread.unreadCount, 5);
      assert.ok(!unread.items.some(item => item.key === key(1)));
      assert.equal((await list(aToken)).items.find(item => item.key === key(1)).readAt, null);
      await Quotation.updateOne({ _id: quote._id }, { $set: { 'history.1.eventType': 'batch_completed',
        'history.1.workshopId': sa, 'history.1.batchId': String(batchA._id) } });
      const enriched = await list(buyerToken, '?limit=50');
      assert.deepEqual(enriched.items.map(item => item.key), expectedKeys);
      assert.ok(enriched.items.find(item => item.key === key(1)).readAt);
      assert.equal(enriched.unreadCount, 5);
      assert.equal((await request('/notifications/read-all', buyerToken, 'PATCH')).body.marked, 5);
      assert.deepEqual((await list(buyerToken, '?unreadOnly=true')).items, []);
      assert.equal((await list(aToken)).unreadCount, 4);
    });

    await t.test('legacy links still require a public batch and an approved workshop', async () => {
      await Batch.updateOne({ _id: batchB._id }, { $set: { published: false } });
      assert.equal((await list(buyerToken)).items.find(item => item.key === key(8)).traceAvailable, false);
      await Batch.updateOne({ _id: batchB._id }, { $set: { published: true } });
      await Studio.updateOne({ _id: studios[1]._id }, { $set: { approved: false } });
      assert.equal((await list(buyerToken)).items.find(item => item.key === key(8)).traceAvailable, false);
    });
  } finally {
    try { await conn.dropDatabase(); } finally { await app.close(); }
  }
});
