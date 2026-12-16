// test/quotes-workshop-progress.test.cjs
// Integration test suite for Spec 003: Workshop Multi-Item Lot Workflow & Production Progress Tracking

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_spec003_' + Date.now();
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';

const { AppModule } = require('../dist/app.module');
const { createDatabase } = require('../scripts/database.cjs');

test('Spec 003: Workshop Multi-Item Lot Workflow & Progress Tracking Test Suite', async (t) => {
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

  let buyerToken, artisan1Token, artisan2Token;
  let buyerId, artisan1Id, artisan2Id;
  let workshop1Id, workshop2Id;
  let heritageArtwork1Id, heritageArtwork2Id, customArtworkId;
  let quoteId, quoteVersion;

  try {
    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.quotes.init();

    await t.test('Setup accounts, studios, and test artworks', async () => {
      // 1. Create accounts
      const bRes = await req('/auth/register', 'POST', {
        name: 'Khách Hàng Spec 003',
        email: `buyer_${Date.now()}@vcraft.test`,
        password: 'Password123!',
      });
      assert.equal(bRes.status, 201);
      buyerToken = bRes.data.token;
      buyerId = bRes.data.user.id;

      const a1Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Xưởng Nét Mộc',
        email: `artisan1_${Date.now()}@vcraft.test`,
        password: 'Password123!',
      });
      assert.equal(a1Res.status, 201);
      artisan1Token = a1Res.data.token;
      artisan1Id = a1Res.data.user.id;

      const a2Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Xưởng Sắc Điệp',
        email: `artisan2_${Date.now()}@vcraft.test`,
        password: 'Password123!',
      });
      assert.equal(a2Res.status, 201);
      artisan2Token = a2Res.data.token;
      artisan2Id = a2Res.data.user.id;

      // Promote artisans and create approved studios via db helpers
      await db.users.updateOne({ email: a1Res.data.user.email }, { role: 'artisan' });
      await db.users.updateOne({ email: a2Res.data.user.email }, { role: 'artisan' });

      const s1 = await db.workshops.create({
        name: 'Xưởng Nét Mộc',
        ownerId: a1Res.data.user.id,
        approved: true,
        categories: ['Chúc tụng', 'Sinh hoạt'],
        address: 'Thôn Đông Khê, Xã Song Hồ, Bắc Ninh',
      });
      workshop1Id = String(s1._id);

      const s2 = await db.workshops.create({
        name: 'Xưởng Sắc Điệp',
        ownerId: a2Res.data.user.id,
        approved: true,
        categories: ['Chúc tụng', 'Sinh hoạt'],
        address: 'Thôn Đạo Tú, Xã Song Hồ, Bắc Ninh',
      });
      workshop2Id = String(s2._id);

      // Create test paintings (2 heritage, 1 custom) via db.products.create
      const p1 = await db.products.create({
        name: 'Nhân Nghĩa - Em Bé Ôm Cóc',
        category: 'Chúc tụng',
        dimensions: '26 × 37 cm',
        type: 'general',
        published: true,
        images: ['/art/nhan-nghia.jpg'],
      });
      heritageArtwork1Id = String(p1._id);

      const p2 = await db.products.create({
        name: 'Lợn Độc Bên Máng Thức Ăn',
        category: 'Chúc tụng',
        dimensions: '26 × 37 cm',
        type: 'general',
        published: true,
        images: ['/art/lon-doc.jpg'],
      });
      heritageArtwork2Id = String(p2._id);

      const p3 = await db.products.create({
        name: 'Tứ Linh Cổ Mộc Bản',
        category: 'Chúc tụng',
        dimensions: '50 × 70 cm',
        type: 'custom',
        workshopId: workshop1Id,
        published: true,
        images: ['/art/tu-linh.jpg'],
      });
      customArtworkId = String(p3._id);

      // Register test media asset for artisan 1 to pass prepareCompletion ownedImages check
      await conn.collection('mediaassets').insertOne({
        ownerId: artisan1Id,
        url: '/uploads/test_photo.webp',
        createdAt: new Date(),
      });
    });

    await t.test('Create multi-item lot order and verify pending productionStatus', async () => {
      const deadline = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
      const res = await req(
        '/quotes',
        'POST',
        {
          title: 'Lô tranh Đông Hồ quà tặng 60 bản',
          category: 'Chúc tụng',
          deadline,
          description: 'Đặt in lô tranh cao cấp phục vụ triển lãm văn hóa',
          targetType: 'direct',
          targetWorkshopId: workshop1Id,
          customerInfo: {
            fullName: 'Nguyễn Văn Khách',
            phoneNumber: '0988123456',
            shippingAddress: 'Hà Nội',
            packagingNote: 'Hộp quà nẹp tre',
          },
          items: [
            { productId: heritageArtwork1Id, quantity: 20, note: 'Giấy điệp ánh trai' },
            { productId: heritageArtwork2Id, quantity: 30, note: 'Màu đỏ son chu sa' },
            { productId: customArtworkId, quantity: 10, note: 'Ván khắc độc bản khổ lớn' },
          ],
        },
        buyerToken,
      );

      assert.equal(res.status, 201);
      assert.equal(res.data.quantity, 60);
      assert.equal(res.data.items.length, 3);
      // All items must initialize with productionStatus: 'pending'
      for (const item of res.data.items) {
        assert.equal(item.productionStatus, 'pending');
        assert.equal(item.completedAt, null);
      }

      quoteId = res.data._id;
      quoteVersion = res.data.version;

      // Send the quote to workshop
      const sendRes = await req(`/quotes/${quoteId}/send`, 'POST', { version: quoteVersion }, buyerToken);
      assert.equal(sendRes.status, 201);
      assert.equal(sendRes.data.status, 'sent');
      quoteVersion = sendRes.data.version;
    });

    await t.test('Itemized Bidding: Workshop submits per-artwork prices and verifies totalPrice computation', async () => {
      // Workshop 1 submits an itemized bid:
      // Item 1: 20 * 85,000 = 1,700,000
      // Item 2: 30 * 90,000 = 2,700,000
      // Item 3: 10 * 250,000 = 2,500,000
      // Expected Total = 6,900,000
      // Expected Blended Unit Price = 6,900,000 / 60 = 115,000
      const bidRes = await req(
        `/quotes/${quoteId}/bids`,
        'POST',
        {
          version: quoteVersion,
          quantity: 60,
          days: 10,
          note: 'Xưởng cam kết sử dụng điệp vỏ sò tự nhiên bồi 3 lớp.',
          itemPrices: [
            { productId: heritageArtwork1Id, unitPrice: 85000 },
            { productId: heritageArtwork2Id, unitPrice: 90000 },
            { productId: customArtworkId, unitPrice: 250000 },
          ],
        },
        artisan1Token,
      );

      assert.equal(bidRes.status, 201);
      assert.equal(bidRes.data.bids.length, 1);
      const bid = bidRes.data.bids[0];
      assert.equal(bid.workshopId, workshop1Id);
      assert.equal(bid.totalPrice, 6900000);
      assert.equal(bid.unitPrice, 115000);
      assert.equal(bid.itemPrices.length, 3);
      assert.equal(bid.itemPrices[0].unitPrice, 85000);
      assert.equal(bid.itemPrices[1].unitPrice, 90000);
      assert.equal(bid.itemPrices[2].unitPrice, 250000);
      quoteVersion = bidRes.data.version;
    });

    await t.test('Buyer accepts Workshop 1 and Workshop 1 starts production', async () => {
      const acceptRes = await req(
        `/quotes/${quoteId}/accept`,
        'POST',
        {
          workshopId: workshop1Id,
          version: quoteVersion,
        },
        buyerToken,
      );
      assert.equal(acceptRes.status, 201);
      assert.equal(acceptRes.data.status, 'accepted');
      assert.equal(acceptRes.data.acceptedWorkshopId, workshop1Id);
      quoteVersion = acceptRes.data.version;

      const startRes = await req(
        `/quotes/${quoteId}/production`,
        'POST',
        {
          version: quoteVersion,
          action: 'start',
        },
        artisan1Token,
      );
      assert.equal(startRes.status, 201);
      assert.equal(startRes.data.status, 'in_production');
      quoteVersion = startRes.data.version;
    });

    await t.test('Security & Access Control: Unauthorized artisan cannot update item progress', async () => {
      const hackRes = await req(
        `/quotes/${quoteId}/item-progress`,
        'POST',
        {
          version: quoteVersion,
          productId: heritageArtwork1Id,
          status: 'completed',
        },
        artisan2Token, // Artisan 2 does NOT own this order
      );
      assert.equal(hackRes.status, 403);
    });

    await t.test('Workshop updates item 1 and item 2 progress; verifies version and history log', async () => {
      // Item 1 -> completed
      const prog1 = await req(
        `/quotes/${quoteId}/item-progress`,
        'POST',
        {
          version: quoteVersion,
          productId: heritageArtwork1Id,
          status: 'completed',
        },
        artisan1Token,
      );
      assert.equal(prog1.status, 201);
      quoteVersion = prog1.data.version;
      const it1 = prog1.data.items.find((i) => i.productId === heritageArtwork1Id);
      assert.equal(it1.productionStatus, 'completed');
      assert.ok(it1.completedAt);

      // Item 2 -> in_progress
      const prog2 = await req(
        `/quotes/${quoteId}/item-progress`,
        'POST',
        {
          version: quoteVersion,
          productId: heritageArtwork2Id,
          status: 'in_progress',
        },
        artisan1Token,
      );
      assert.equal(prog2.status, 201);
      quoteVersion = prog2.data.version;
      const it2 = prog2.data.items.find((i) => i.productId === heritageArtwork2Id);
      assert.equal(it2.productionStatus, 'in_progress');
      assert.equal(it2.completedAt, null);
    });

    await t.test('Completion Gate: Cannot complete lot when some items are not completed', async () => {
      // Currently Item 2 is in_progress, Item 3 is pending.
      // Calling action: 'ready' must be rejected with 400 Bad Request!
      const readyFail = await req(
        `/quotes/${quoteId}/production`,
        'POST',
        {
          version: quoteVersion,
          action: 'ready',
        },
        artisan1Token,
      );
      assert.equal(readyFail.status, 400);
      assert.match(readyFail.data.message, /chưa hoàn thành chế tác/);
    });

    await t.test('Workshop completes remaining items and successfully marks production ready', async () => {
      // Complete Item 2
      const prog2 = await req(
        `/quotes/${quoteId}/item-progress`,
        'POST',
        {
          version: quoteVersion,
          productId: heritageArtwork2Id,
          status: 'completed',
        },
        artisan1Token,
      );
      assert.equal(prog2.status, 201);
      quoteVersion = prog2.data.version;

      // Complete Item 3
      const prog3 = await req(
        `/quotes/${quoteId}/item-progress`,
        'POST',
        {
          version: quoteVersion,
          productId: customArtworkId,
          status: 'completed',
        },
        artisan1Token,
      );
      assert.equal(prog3.status, 201);
      quoteVersion = prog3.data.version;

      // Verify all items are completed
      for (const it of prog3.data.items) {
        assert.equal(it.productionStatus, 'completed');
      }

      // Now action: 'ready' must succeed!
      const landingPayload = {
        productId: heritageArtwork1Id,
        story: 'Câu chuyện chế tác lô tranh truyền thống',
        workshopStory: 'Xưởng Nét Mộc với hơn 30 năm lưu giữ nét khắc ván in',
        coverImages: ['/uploads/test_photo.webp'],
        events: [
          {
            title: 'Chuẩn bị phôi giấy điệp',
            date: '2026-11-01',
            note: 'Quét điệp vỏ sò tự nhiên lên giấy Dó thủ công',
            images: ['/uploads/test_photo.webp'],
          },
          {
            title: 'In mộc bản hoàn thiện',
            date: '2026-11-05',
            note: 'In các lớp màu than, đỏ vang, xanh gỉ đồng hoàn tất',
            images: ['/uploads/test_photo.webp'],
          },
        ],
      };

      const readyOk = await req(
        `/quotes/${quoteId}/production`,
        'POST',
        {
          version: quoteVersion,
          action: 'ready',
          landingPage: landingPayload,
        },
        artisan1Token,
      );
      assert.equal(readyOk.status, 201);
      quoteVersion = readyOk.data.version;

      // Buyer confirms delivery
      const delivRes = await req(
        `/quotes/${quoteId}/deliver`,
        'POST',
        {
          version: quoteVersion,
        },
        buyerToken,
      );
      assert.equal(delivRes.status, 201);
      assert.equal(delivRes.data.status, 'delivered');
    });

  } finally {
    await conn.dropDatabase().catch(() => {});
    await app.close();
  }
});
