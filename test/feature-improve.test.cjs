require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

// Use a single fixed test database and clean it up on finish
const TEST_DB_NAME = 'vcraft_test_suite';
process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';

const { AppModule } = require('../dist/app.module');
const { createDatabase } = require('../scripts/database.cjs');

test('Feature Improve Test Suite: Bid Update, Notification Scoping, Losing Workshop Visibility & Lot Completion', async t => {
  let app;
  let conn;

  try {
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    conn = app.get(getConnectionToken());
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

    // Clean init
    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.quotes.init();
    await db.batches.init();

    // 1. Create accounts: 1 Buyer, 2 Artisans (2 Workshops)
    const bRes = await req('/auth/register', 'POST', {
      name: 'Nguyễn Văn Doanh Nghiệp',
      email: 'buyer_fi@test.local',
      password: 'Password123!',
    });
    assert.equal(bRes.status, 201);
    const buyerToken = bRes.data.token;
    const buyerId = bRes.data.user.id;

    const a1Res = await req('/auth/register', 'POST', {
      name: 'Nghệ Nhân 1',
      email: 'artisan1_fi@test.local',
      password: 'Password123!',
    });
    await db.users.updateOne({ email: 'artisan1_fi@test.local' }, { role: 'artisan' });
    const artisan1Token = a1Res.data.token;
    const ws1 = await db.workshops.create({
      ownerId: a1Res.data.user.id,
      name: 'Xưởng Tranh Nét Mộc',
      categories: ['Sinh hoạt'],
      approved: true,
    });
    const ws1Id = String(ws1._id);

    await conn.collection('mediaassets').insertOne({
      ownerId: a1Res.data.user.id,
      url: '/uploads/test_photo.webp',
      createdAt: new Date(),
    });

    const a2Res = await req('/auth/register', 'POST', {
      name: 'Nghệ Nhân 2',
      email: 'artisan2_fi@test.local',
      password: 'Password123!',
    });
    await db.users.updateOne({ email: 'artisan2_fi@test.local' }, { role: 'artisan' });
    const artisan2Token = a2Res.data.token;
    const ws2 = await db.workshops.create({
      ownerId: a2Res.data.user.id,
      name: 'Xưởng Tranh Đông Hồ Cổ',
      categories: ['Sinh hoạt'],
      approved: true,
    });
    const ws2Id = String(ws2._id);

    // Create 2 products
    const p1 = await db.products.create({
      name: 'Đám Cưới Chuột',
      category: 'Sinh hoạt',
      price: 150000,
      dimensions: '30 × 40 cm',
      published: true,
    });
    const p2 = await db.products.create({
      name: 'Mục Đồng Thổi Tiêu',
      category: 'Sinh hoạt',
      price: 180000,
      dimensions: '30 × 40 cm',
      published: true,
    });

    let quoteId;
    let quoteVersion = 0;

    await t.test('Item 1: Create Quote, Initial Bid & Successful Deal Update', async () => {
      // Create quote
      const qRes = await req('/quotes', 'POST', {
        title: 'Lô tranh quà tặng cuối năm',
        category: 'Sinh hoạt',
        deadline: '2026-12-31',
        description: 'Bồi giấy điệp 3 lớp mộc bản',
        targetType: 'bidding',
        customerInfo: {
          fullName: 'Nguyễn Văn Doanh Nghiệp',
          phoneNumber: '0912345678',
          shippingAddress: 'Số 88 Lý Thái Tổ, Hoàn Kiếm, Hà Nội',
          packagingNote: 'Đóng hộp quà gỗ',
        },
        items: [
          { productId: String(p1._id), quantity: 20 },
          { productId: String(p2._id), quantity: 30 },
        ],
      }, buyerToken);
      assert.equal(qRes.status, 201);
      assert.equal(qRes.data.quantity, 50);
      quoteId = qRes.data._id;
      quoteVersion = qRes.data.version;

      // Send to workshops
      const sendRes = await req(`/quotes/${quoteId}/send`, 'POST', { version: quoteVersion }, buyerToken);
      assert.equal(sendRes.status, 201);
      quoteVersion = sendRes.data.version;

      // Workshop 1 submits initial bid
      const bid1Res = await req(`/quotes/${quoteId}/bids`, 'POST', {
        version: quoteVersion,
        quantity: 50,
        days: 10,
        note: 'Chào giá lần 1',
        unitPrice: 120000,
        totalPrice: 6000000,
      }, artisan1Token);
      assert.equal(bid1Res.status, 201);
      assert.equal(bid1Res.data.status, 'bidding');
      quoteVersion = bid1Res.data.version;

      // Workshop 1 updates their deal/bid before buyer confirms (Item 1 requirement)
      const bidUpdateRes = await req(`/quotes/${quoteId}/bids`, 'POST', {
        version: quoteVersion,
        quantity: 50,
        days: 12,
        note: 'Chào giá cập nhật giảm 5000/bản',
        unitPrice: 115000,
        totalPrice: 5750000,
      }, artisan1Token);
      assert.equal(bidUpdateRes.status, 201);
      quoteVersion = bidUpdateRes.data.version;

      // Verify history recorded "Xưởng cập nhật chào giá"
      const lastHistory = bidUpdateRes.data.history[bidUpdateRes.data.history.length - 1];
      assert.equal(lastHistory.note, 'Xưởng cập nhật chào giá');

      // Verify updated values in bids array
      const ws1Bid = bidUpdateRes.data.bids.find(b => b.workshopId === ws1Id);
      assert.ok(ws1Bid);
      assert.equal(ws1Bid.unitPrice, 115000);
      assert.equal(ws1Bid.days, 12);
      assert.equal(ws1Bid.note, 'Chào giá cập nhật giảm 5000/bản');

      // Workshop 2 also submits a bid
      const bid2Res = await req(`/quotes/${quoteId}/bids`, 'POST', {
        version: quoteVersion,
        quantity: 50,
        days: 14,
        note: 'Chào giá xưởng 2',
        unitPrice: 130000,
        totalPrice: 6500000,
      }, artisan2Token);
      assert.equal(bid2Res.status, 201);
      quoteVersion = bid2Res.data.version;
    });

    await t.test('Item 2: Acceptance, Losing Bidder Notification & Detail Visibility', async () => {
      // Buyer accepts Workshop 1 as single winning workshop
      const acceptRes = await req(`/quotes/${quoteId}/accept`, 'POST', {
        workshopId: ws1Id,
        version: quoteVersion,
      }, buyerToken);
      assert.equal(acceptRes.status, 201);
      assert.equal(acceptRes.data.status, 'accepted');
      assert.equal(acceptRes.data.acceptedWorkshopId, ws1Id);
      quoteVersion = acceptRes.data.version;

      // Check Notification for Workshop 2 (Losing workshop):
      // Must receive notification that the order was awarded to Workshop 1
      const notifsRes = await req('/notifications', 'GET', null, artisan2Token);
      assert.equal(notifsRes.status, 200);
      const losingNotif = notifsRes.data.items.find(n => n.quoteId === quoteId && n.eventType === 'quote_accepted');
      assert.ok(losingNotif, 'Losing workshop must receive quote_accepted notification');
      assert.equal(losingNotif.title, 'Đơn hàng đã có xưởng đảm nhận');
      assert.match(losingNotif.message, /Xưởng Tranh Nét Mộc/);

      // Check Detail view for Workshop 2:
      // Can access basic quote info
      const detailRes = await req(`/quotes/${quoteId}`, 'GET', null, artisan2Token);
      assert.equal(detailRes.status, 200);
      assert.equal(detailRes.data.title, 'Lô tranh quà tặng cuối năm');
      assert.equal(detailRes.data.quantity, 50);
      assert.equal(detailRes.data.items.length, 2);
    });

    await t.test('Item 3: Production Start & No Duplicate Notifications', async () => {
      // Workshop 1 starts production
      const startRes = await req(`/quotes/${quoteId}/production`, 'POST', {
        version: quoteVersion,
        action: 'start',
      }, artisan1Token);
      assert.equal(startRes.status, 201);
      assert.equal(startRes.data.status, 'in_production');
      quoteVersion = startRes.data.version;

      // Workshop 1 logs intermediate progress
      const progRes = await req(`/quotes/${quoteId}/item-progress`, 'POST', {
        version: quoteVersion,
        productId: String(p1._id),
        status: 'in_progress',
      }, artisan1Token);
      assert.equal(progRes.status, 201);
      quoteVersion = progRes.data.version;

      // Workshop 1 saves production journal draft
      const journalRes = await req(`/quotes/${quoteId}/production-journal`, 'PATCH', {
        version: quoteVersion,
        journal: {
          productId: String(p1._id),
          story: 'Chuẩn bị phôi điệp thủ công',
          workshopStory: 'Nét Mộc - Gìn giữ nghề truyền thống',
          coverImages: ['/uploads/test_photo.webp'],
          events: [
            { title: 'Chuẩn bị giấy', date: '2026-11-01', note: 'Quét điệp 3 lớp', images: ['/uploads/test_photo.webp'] },
            { title: 'In mộc bản', date: '2026-11-05', note: 'In các lớp màu', images: ['/uploads/test_photo.webp'] },
          ],
        },
      }, artisan1Token);
      assert.equal(journalRes.status, 200);
      quoteVersion = journalRes.data.version;

      // Buyer checks notifications:
      // Must have EXACTLY ONE "production_started" notification!
      const buyerNotifs = await req('/notifications', 'GET', null, buyerToken);
      assert.equal(buyerNotifs.status, 200);
      const prodNotifs = buyerNotifs.data.items.filter(
        n => n.quoteId === quoteId && n.eventType === 'production_started',
      );
      assert.equal(prodNotifs.length, 1, 'There must be strictly ONE production_started notification without duplicates');
    });

    await t.test('Item 4: Lot Completion without individual per-item gating', async () => {
      // Notice: item p2 has NOT been updated to completed!
      // In old logic, this would fail with "Còn 1 tác phẩm chưa hoàn thành".
      // In new logic, lot completion succeeds based on journal!
      const completeRes = await req(`/quotes/${quoteId}/production`, 'POST', {
        version: quoteVersion,
        action: 'ready',
        landingPage: {
          productId: String(p1._id),
          story: 'Hoàn tất toàn bộ 50 bản in đạt chuẩn xuất xưởng',
          workshopStory: 'Xưởng Tranh Nét Mộc hoàn thành lô tranh',
          coverImages: ['/uploads/test_photo.webp'],
          events: [
            { title: 'In nét mộc', date: '2026-11-01', note: 'Đã hoàn thành in 5 màu', images: ['/uploads/test_photo.webp'] },
            { title: 'Phơi và hoàn thiện', date: '2026-11-05', note: 'Đóng gói phôi', images: ['/uploads/test_photo.webp'] },
          ],
        },
      }, artisan1Token);

      assert.equal(completeRes.status, 201);
      assert.ok(completeRes.data.allocations[0].batchId, 'Batch must be created upon completion');
      assert.equal(completeRes.data.allocations[0].status, 'ready');
    });

    await t.test('Item 5 & Item 6: Admin creates artisan and edits workshop information', async () => {
      // Create an admin account
      const adminReg = await req('/auth/register', 'POST', {
        name: 'Quản Trị Viên',
        email: 'admin_mgmt@test.local',
        password: 'Password123!',
      });
      assert.equal(adminReg.status, 201);
      await db.users.updateOne({ _id: adminReg.data.user.id }, { role: 'admin' });
      const adminLogin = await req('/auth/login', 'POST', {
        email: 'admin_mgmt@test.local',
        password: 'Password123!',
      });
      const adminToken = adminLogin.data.token;

      // Item 5: Admin creates artisan account
      const createArtisanRes = await req('/admin/artisans', 'POST', {
        name: 'Nghệ Nhân Mới Cấp',
        email: 'artisan_new_grant@test.local',
        password: 'Password123!',
        workshop: {
          name: 'Xưởng Mộc Mạc',
          story: 'Lịch sử xưởng mộc mạc gia truyền',
          address: 'Làng Đông Hồ, Bắc Ninh',
          latitude: 21.0606,
          longitude: 106.0813,
          openForVisits: true,
          visitingHours: '08:00–17:00',
          categories: ['Chúc tụng'],
          images: [],
          certificates: [],
        },
      }, adminToken);
      assert.equal(createArtisanRes.status, 201);
      const newWorkshopId = createArtisanRes.data._id;
      assert.equal(createArtisanRes.data.name, 'Xưởng Mộc Mạc');
      assert.equal(createArtisanRes.data.approved, true);

      // Item 6: Authorization check - Buyer cannot edit workshop
      const buyerEditRes = await req(`/admin/workshops/${newWorkshopId}`, 'PATCH', {
        name: 'Hacked Workshop Name',
      }, buyerToken);
      assert.equal(buyerEditRes.status, 403);

      // Item 6: Admin 404 on invalid/unknown id
      const fakeId = '666666666666666666666666';
      const notFoundRes = await req(`/admin/workshops/${fakeId}`, 'PATCH', {
        name: 'New Name',
      }, adminToken);
      assert.equal(notFoundRes.status, 404);

      // Item 6: Admin successfully edits workshop info
      const updateRes = await req(`/admin/workshops/${newWorkshopId}`, 'PATCH', {
        name: 'Xưởng Mộc Mạc Đông Hồ (Đã sửa)',
        story: 'Câu chuyện mới được BQL cập nhật chính xác.',
        address: 'Số 12 Đường Tranh, Xã Song Hồ, Bắc Ninh',
        visitingHours: '07:30–18:00',
        categories: ['Chúc tụng', 'Lịch sử & dân gian'],
      }, adminToken);
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.name, 'Xưởng Mộc Mạc Đông Hồ (Đã sửa)');
      assert.equal(updateRes.data.story, 'Câu chuyện mới được BQL cập nhật chính xác.');
      assert.equal(updateRes.data.address, 'Số 12 Đường Tranh, Xã Song Hồ, Bắc Ninh');
      assert.equal(updateRes.data.visitingHours, '07:30–18:00');
      assert.deepEqual(updateRes.data.categories, ['Chúc tụng', 'Lịch sử & dân gian']);

      // Public workshop endpoint returns updated data
      const publicRes = await req(`/workshops/${newWorkshopId}`);
      assert.equal(publicRes.status, 200);
      assert.equal(publicRes.data.name, 'Xưởng Mộc Mạc Đông Hồ (Đã sửa)');
      assert.equal(publicRes.data.story, 'Câu chuyện mới được BQL cập nhật chính xác.');
    });

  } finally {
    // Clean up: drop database so no test db remains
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
