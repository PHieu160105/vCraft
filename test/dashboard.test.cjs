require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');
const { hash } = require('bcryptjs');

const databaseName = 'vcraft_test_dashboard_' + randomUUID().replaceAll('-', '');
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/' + databaseName;
process.env.JWT_SECRET = 'dashboard-test-secret-'.repeat(3);
const { AppModule } = require('../dist/app.module');

test('management overview: complete counts, workshop isolation and committed activity', async t => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const conn = app.get(getConnectionToken());
  const base = await app.getUrl();
  const { Account, Studio, Artwork, Quotation, Batch } = conn.models;
  const password = 'DashboardTest123!';
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const tomorrow = new Date(new Date(today + 'T12:00:00+07:00').getTime() + 86400000).toISOString().slice(0, 10);
  const yesterday = new Date(new Date(today + 'T12:00:00+07:00').getTime() - 86400000).toISOString().slice(0, 10);
  const request = async (path, token) => {
    const res = await fetch(base + '/api/v1' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
    return { status: res.status, body: await res.json() };
  };
  const login = async email => {
    const res = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    assert.equal(res.status, 201);
    return (await res.json()).token;
  };
  try {
    const passwordHash = await hash(password, 4);
    const accounts = await Account.create([
      { name: 'Board', email: 'board@dashboard.test', role: 'admin', passwordHash },
      { name: 'Artisan A', email: 'a@dashboard.test', role: 'artisan', passwordHash },
      { name: 'Artisan B', email: 'b@dashboard.test', role: 'artisan', passwordHash },
      { name: 'Buyer', email: 'buyer@dashboard.test', role: 'buyer', passwordHash },
      { name: 'No studio', email: 'empty@dashboard.test', role: 'artisan', passwordHash },
    ]);
    const [a, b] = await Studio.create([
      { ownerId: String(accounts[1]._id), name: 'A', approved: true },
      { ownerId: String(accounts[2]._id), name: 'B', approved: false },
    ]);
    const aid = String(a._id), bid = String(b._id);
    const [adminToken, artisanToken, otherToken, buyerToken, emptyToken] = await Promise.all(accounts.map(u => login(u.email)));
    const baseQuote = { buyerId: String(accounts[3]._id), title: 'Operational order', quantity: 100, deadline: tomorrow,
      recipients: [aid, bid], status: 'sent', history: [{ status: 'sent', at: now }],
      customerInfo: { fullName: 'PRIVATE BUYER', phoneNumber: 'SECRET PHONE' } };
    await t.test('empty operations return zero-filled series and empty work lists', async () => {
      const admin = await request('/dashboard/overview', adminToken);
      assert.equal(admin.status, 200);
      assert.equal(admin.body.metrics.find(m => m.key === 'active').value, 0);
      assert.deepEqual(admin.body.attention, []);
      assert.deepEqual(admin.body.recentOrders, []);
      const own = await request('/dashboard/overview', artisanToken);
      assert.deepEqual(own.body.metrics.map(m => m.value), [0, 0, 0, 0]);
      assert.equal(own.body.trend.length, 30);
      assert.ok(own.body.trend.every(d => d.received === 0 && d.completed === 0));
    });
    await Quotation.insertMany(Array.from({ length: 230 }, () => ({ ...baseQuote })));
    await Artwork.create([
      { name: 'Pending', category: 'Chúc tụng', type: 'custom', workshopId: aid, approvalStatus: 'pending' },
      { name: 'Approved', category: 'Chúc tụng', type: 'custom', workshopId: bid, approvalStatus: 'approved' },
    ]);
    const mixed = await Quotation.create({ ...baseQuote, title: 'Split allocation', status: 'in_production', deadline: yesterday,
      allocations: [
        { workshopId: aid, quantity: 40, status: 'ready', journalDraft: { story: 'PRIVATE JOURNAL' } },
        { workshopId: bid, quantity: 60, status: 'in_production' },
      ] });
    const completed = await Batch.create({ code: 'DH-TEST-COMPLETED', workshopId: aid, quoteId: String(mixed._id), quantity: 40, published: false });
    await Quotation.updateOne({ _id: mixed._id }, { $set: { 'allocations.0.batchId': String(completed._id) } });
    await Batch.create({ code: 'DH-TEST-ORPHAN', workshopId: aid, quoteId: String(mixed._id), quantity: 40, published: true });
    await Quotation.create({ ...baseQuote, title: 'Other workshop won', status: 'delivered',
      acceptedWorkshopId: bid, allocations: [{ workshopId: bid, quantity: 100, status: 'ready' }],
      history: [{ status: 'sent', at: now }, { status: 'delivered', at: now }, { status: 'delivered', at: now }] });
    await Quotation.create({ ...baseQuote, title: 'Only B', recipients: [bid] });
    await Quotation.create({ ...baseQuote, title: 'Do not count draft', status: 'draft' });
    await Quotation.create({ ...baseQuote, title: 'Already bid', status: 'bidding', bids: [{ workshopId: aid, unitPrice: 10, quantity: 100 }],
      history: [{ status: 'sent', at: now }, { status: 'bidding', at: now }, { status: 'bidding', at: now }] });
    await Quotation.create({ ...baseQuote, title: 'My production', status: 'in_production',
      allocations: [{ workshopId: aid, quantity: 100, status: 'in_production', journalDraft: { story: 'PRIVATE JOURNAL' } }] });
    await Quotation.create({ ...baseQuote, title: 'My accepted', status: 'accepted',
      allocations: [{ workshopId: aid, quantity: 100, status: 'accepted' }] });
    await Quotation.create({ ...baseQuote, title: 'Expired unanswered', deadline: yesterday });

    await t.test('guests, buyers, invalid ranges and arbitrary workshop parameters are rejected', async () => {
      assert.equal((await request('/dashboard/overview')).status, 401);
      assert.equal((await request('/dashboard/overview', buyerToken)).status, 403);
      assert.equal((await request('/dashboard/overview?days=14', adminToken)).status, 400);
      assert.equal((await request('/dashboard/overview?workshopId=' + bid, artisanToken)).status, 400);
      assert.equal((await request('/dashboard/overview', emptyToken)).status, 403);
    });
    await t.test('admin counts all matching records rather than the first 200', async () => {
      const { status, body } = await request('/dashboard/overview', adminToken);
      assert.equal(status, 200);
      assert.equal(body.metrics.find(m => m.key === 'active').value, 236);
      assert.equal(body.metrics.find(m => m.key === 'pending').value, 1);
      assert.equal(body.metrics.find(m => m.key === 'studios').value, 1);
      assert.equal(body.pending.find(p => p.tab === 'artisans').count, 1);
      assert.equal(body.trend.reduce((n, d) => n + d.completed, 0), 1);
      assert.equal(body.trend.length, 30);
      assert.equal(body.recentOrders.length, 6);
      assert.ok(body.attention.some(q => q.id === String(mixed._id) && q.priority === 0));
    });
    await t.test('workshop counts its allocations, excludes losing production and orphan batches', async () => {
      const { status, body } = await request('/dashboard/overview?days=7', artisanToken);
      assert.equal(status, 200);
      assert.deepEqual(body.metrics.map(m => m.value), [230, 1, 1, 1]);
      assert.equal(body.trend.reduce((n, d) => n + d.received, 0), 236);
      assert.equal(body.trend.reduce((n, d) => n + d.completed, 0), 1);
      assert.equal(body.statusBreakdown.find(s => s.key === 'delivered').value, 0);
      assert.equal(body.statusBreakdown.find(s => s.key === 'bidding').value, 1);
      assert.ok(!body.attention.some(q => q.id === String(mixed._id)));
      assert.ok(body.recentOrders.find(q => q.id === String(mixed._id) && q.quantity === 40 && q.status === 'ready'));
      assert.ok(!JSON.stringify(body).includes('PRIVATE'));
      assert.ok(!JSON.stringify(body).includes('SECRET'));
      const other = (await request('/dashboard/overview', otherToken)).body;
      assert.ok(other.attention.some(q => q.id === String(mixed._id) && q.quantity === 60));
    });
    await t.test('daily chart uses Vietnam boundaries, zero fills and deduplicates transitions', async () => {
      const edge = new Date(new Date(today + 'T00:00:00+07:00').getTime() - 1000);
      await Quotation.create({ ...baseQuote, recipients: [aid], title: 'Day boundary', history: [{ status: 'sent', at: edge }, { status: 'sent', at: now }] });
      const body = (await request('/dashboard/overview?days=90', artisanToken)).body;
      assert.equal(body.trend.length, 90);
      assert.equal(body.trend.at(-1).date, today);
      assert.equal(body.trend.at(-2).received, 1);
      assert.equal(body.trend.at(-1).received, 236);
      assert.ok(body.trend.slice(0, -2).every(d => d.received === 0 && d.completed === 0));
    });
    await t.test('locked artisan cannot read the dashboard', async () => {
      await Account.updateOne({ _id: accounts[1]._id }, { $set: { active: false } });
      assert.equal((await request('/dashboard/overview', artisanToken)).status, 401);
    });
  } finally {
    assert.equal(conn.name, databaseName);
    await conn.dropDatabase();
    await app.close();
  }
});
