require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_quotes_lot_' + Date.now();
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';

const { AppModule } = require('../dist/app.module');
const { createDatabase } = require('../scripts/database.cjs');

test('Quotes Module - Multi-Item Batch Order & Copyright Guard Test Suite', async t => {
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

  let buyerToken;
  let artisan1Token;
  let artisan2Token;
  let workshop1Id;
  let workshop2Id;
  let generalArt1Id;
  let generalArt2Id;
  let customArtWs1Id;
  let customArtWs2Id;

  try {
    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.quotes.init();

    await t.test('setup accounts, workshops and artworks', async () => {
      // Buyer
      const bRes = await req('/auth/register', 'POST', {
        name: 'Trần Văn Doanh Nghiệp',
        email: 'buyer_lot@test.local',
        password: 'Password123!',
      });
      assert.equal(bRes.status, 201);
      buyerToken = bRes.data.token;

      // Artisan 1 & Workshop 1
      const a1Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Thuận Thành',
        email: 'artisan1_lot@test.local',
        password: 'Password123!',
      });
      await db.users.updateOne({ email: 'artisan1_lot@test.local' }, { role: 'artisan' });
      artisan1Token = a1Res.data.token;
      const ws1 = await db.workshops.create({
        ownerId: a1Res.data.user.id,
        name: 'Xưởng Tranh Thuận Thành',
        categories: ['Sinh hoạt', 'Chúc tụng'],
        approved: true,
      });
      await conn.collection('mediaassets').insertOne({
        ownerId: a1Res.data.user.id,
        url: '/uploads/test_photo.webp',
        createdAt: new Date(),
      });
      workshop1Id = String(ws1._id);

      // Artisan 2 & Workshop 2
      const a2Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Đông Hồ Cổ',
        email: 'artisan2_lot@test.local',
        password: 'Password123!',
      });
      await db.users.updateOne({ email: 'artisan2_lot@test.local' }, { role: 'artisan' });
      artisan2Token = a2Res.data.token;
      const ws2 = await db.workshops.create({
        ownerId: a2Res.data.user.id,
        name: 'Xưởng Tranh Cổ',
        categories: ['Sinh hoạt'],
        approved: true,
      });
      workshop2Id = String(ws2._id);

      // General Artworks (Public woodblocks)
      const g1 = await db.products.create({
        name: 'Hội Đu',
        category: 'Sinh hoạt',
        type: 'general',
        price: 120000,
        dimensions: '26 × 37 cm',
        images: ['/art/hoi-du.jpg'],
        published: true,
      });
      generalArt1Id = String(g1._id);

      const g2 = await db.products.create({
        name: 'Đám Cưới Chuột',
        category: 'Sinh hoạt',
        type: 'general',
        price: 150000,
        dimensions: '26 × 37 cm',
        images: ['/art/dam-cuoi-chuot.jpg'],
        published: true,
      });
      generalArt2Id = String(g2._id);

      // Custom Artworks (Owned by specific workshops)
      const c1 = await db.products.create({
        name: 'Vinh Hoa Phú Quý (Bản phục chế ván độc quyền)',
        category: 'Chúc tụng',
        type: 'custom',
        workshopId: workshop1Id,
        price: 500000,
        dimensions: '37 × 52 cm',
        images: ['/art/vinh-hoa.jpg'],
        published: true,
      });
      customArtWs1Id = String(c1._id);

      const c2 = await db.products.create({
        name: 'Gà Đại Cát (Ván khắc độc bản cổ)',
        category: 'Chúc tụng',
        type: 'custom',
        workshopId: workshop2Id,
        price: 450000,
        dimensions: '26 × 37 cm',
        images: ['/art/ga-dai-cat.jpg'],
        published: true,
      });
      customArtWs2Id = String(c2._id);
    });

    // 1. Create General Multi-Item Lot Quote
    await t.test('POST /quotes creates multi-item lot and computes total quantity', async () => {
      const res = await req('/quotes', 'POST', {
        title: 'Lô tranh Tết 2026',
        deadline: '2026-12-25',
        description: 'Bồi giấy điệp 3 lớp, đóng khung gỗ sồi',
        targetType: 'bidding',
        customerInfo: {
          fullName: 'Trần Văn Doanh Nghiệp',
          phoneNumber: '0987654321',
          shippingAddress: 'Số 10 Phố Tràng Tiền, Hà Nội',
          packagingNote: 'Hộp quà cao cấp',
        },
        items: [
          { productId: generalArt1Id, quantity: 30, note: 'Khung mộc' },
          { productId: generalArt2Id, quantity: 20, note: 'Lót kính' },
        ],
      }, buyerToken);

      assert.equal(res.status, 201);
      assert.equal(res.data.quantity, 50); // 30 + 20
      assert.equal(res.data.items.length, 2);
      assert.equal(res.data.items[0].artworkName, 'Hội Đu');
      assert.equal(res.data.items[1].artworkName, 'Đám Cưới Chuột');
      assert.equal(res.data.customerInfo.fullName, 'Trần Văn Doanh Nghiệp');
      assert.equal(res.data.status, 'draft');
    });

    // 2. Copyright Rule 1: Custom Artwork FORBIDDEN from Bidding
    await t.test('Copyright Rule 1: Bidding with custom artwork is rejected with 400', async () => {
      const res = await req('/quotes', 'POST', {
        title: 'Thử đấu thầu tranh độc bản',
        deadline: '2026-12-25',
        description: 'Cố tình gửi tranh custom lên sàn bidding',
        targetType: 'bidding',
        items: [
          { productId: generalArt1Id, quantity: 10 },
          { productId: customArtWs1Id, quantity: 10 },
        ],
      }, buyerToken);

      assert.equal(res.status, 400);
      assert.match(res.data.message, /Tranh độc bản không được phép đưa lên đấu thầu công khai/);
    });

    // 3. Copyright Rule 2: Custom Artwork from multiple different workshops in one order is rejected
    await t.test('Copyright Rule 2: Custom artworks from different workshops in one order rejected', async () => {
      const res = await req('/quotes', 'POST', {
        title: 'Gom tranh độc bản của 2 xưởng',
        deadline: '2026-12-25',
        description: 'Tranh custom của cả xưởng 1 và xưởng 2',
        targetType: 'direct',
        targetWorkshopId: workshop1Id,
        items: [
          { productId: customArtWs1Id, quantity: 10 },
          { productId: customArtWs2Id, quantity: 10 },
        ],
      }, buyerToken);

      assert.equal(res.status, 400);
      assert.match(res.data.message, /Không thể đặt tranh độc bản của nhiều xưởng trong cùng một đơn/);
    });

    // 4. Copyright Rule 3: Target workshop must match the custom artwork owner
    await t.test('Copyright Rule 3: Custom artwork sent to wrong workshop is rejected', async () => {
      const res = await req('/quotes', 'POST', {
        title: 'Gửi tranh xưởng 1 sang xưởng 2',
        deadline: '2026-12-25',
        description: 'Sai xưởng sở hữu ván in',
        targetType: 'direct',
        targetWorkshopId: workshop2Id, // customArtWs1Id belongs to workshop1!
        items: [
          { productId: customArtWs1Id, quantity: 10 },
        ],
      }, buyerToken);

      assert.equal(res.status, 400);
      assert.match(res.data.message, /Tranh độc bản chỉ được phép giao cho chính xưởng sở hữu ván in/);
    });

    // 5. Successful Direct Order with Custom Artwork & Decisive 1-Workshop Acceptance
    let directQuoteId;
    let quoteVersion = 0;

    await t.test('Direct Order creation, sending, bidding and single-workshop acceptance', async () => {
      // 5.1 Create direct order to Workshop 1
      const createRes = await req('/quotes', 'POST', {
        title: 'Đơn đặt riêng tác phẩm độc bản',
        deadline: '2026-12-25',
        description: 'Yêu cầu phục chế ván in theo nghệ nhân Thuận Thành',
        targetType: 'direct',
        targetWorkshopId: workshop1Id,
        items: [
          { productId: generalArt1Id, quantity: 20 },
          { productId: customArtWs1Id, quantity: 10 },
        ],
      }, buyerToken);

      assert.equal(createRes.status, 201);
      assert.equal(createRes.data.quantity, 30);
      assert.equal(createRes.data.targetType, 'direct');
      assert.equal(createRes.data.targetWorkshopId, workshop1Id);
      directQuoteId = createRes.data._id;
      quoteVersion = createRes.data.version;

      // 5.2 Send quote to Workshop 1
      const sendRes = await req(`/quotes/${directQuoteId}/send`, 'POST', {
        version: quoteVersion,
      }, buyerToken);

      assert.equal(sendRes.status, 201);
      assert.equal(sendRes.data.status, 'sent');
      assert.deepEqual(sendRes.data.recipients, [workshop1Id]);
      quoteVersion = sendRes.data.version;

      // 5.3 Workshop 2 (not target) tries to bid -> FORBIDDEN
      const rogueBid = await req(`/quotes/${directQuoteId}/bids`, 'POST', {
        version: quoteVersion,
        unitPrice: 100000,
        quantity: 30,
        days: 10,
        note: 'Xưởng 2 nhận trộm',
      }, artisan2Token);
      assert.equal(rogueBid.status, 403);

      // 5.4 Workshop 1 (target) bids -> SUCCESS
      const targetBid = await req(`/quotes/${directQuoteId}/bids`, 'POST', {
        version: quoteVersion,
        unitPrice: 250000,
        quantity: 30,
        days: 12,
        note: 'Xưởng Thuận Thành nhận trọn gói 30 bức',
      }, artisan1Token);
      assert.equal(targetBid.status, 201);
      assert.equal(targetBid.data.status, 'bidding');
      assert.equal(targetBid.data.bids.length, 1);
      quoteVersion = targetBid.data.version;

      // 5.5 Buyer accepts Workshop 1 as the SINGLE winning workshop
      const acceptRes = await req(`/quotes/${directQuoteId}/accept`, 'POST', {
        workshopId: workshop1Id,
        version: quoteVersion,
      }, buyerToken);

      assert.equal(acceptRes.status, 201);
      assert.equal(acceptRes.data.status, 'accepted');
      assert.equal(acceptRes.data.acceptedWorkshopId, workshop1Id);
      assert.equal(acceptRes.data.allocations.length, 1);
      assert.equal(acceptRes.data.allocations[0].workshopId, workshop1Id);
      assert.equal(acceptRes.data.allocations[0].quantity, 30);
      assert.equal(acceptRes.data.allocations[0].unitPrice, 250000);
      quoteVersion = acceptRes.data.version;

      // 5.6 Workshop 1 starts production & completes
      const startRes = await req(`/quotes/${directQuoteId}/production`, 'POST', {
        version: quoteVersion,
        action: 'start',
      }, artisan1Token);
      assert.equal(startRes.status, 201);
      assert.equal(startRes.data.status, 'in_production');
      quoteVersion = startRes.data.version;

      // Update progress for each item in the lot to completed
      for (const item of startRes.data.items) {
        const progRes = await req(`/quotes/${directQuoteId}/item-progress`, 'POST', {
          version: quoteVersion,
          productId: item.productId,
          status: 'completed',
        }, artisan1Token);
        assert.equal(progRes.status, 201);
        quoteVersion = progRes.data.version;
      }

      const landingPayload = {
        productId: generalArt1Id,
        story: 'Câu chuyện chế tác lô tranh truyền thống',
        workshopStory: 'Xưởng Tranh Thuận Thành',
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
            note: 'In các lớp màu',
            images: ['/uploads/test_photo.webp'],
          },
        ],
      };

      const readyRes = await req(`/quotes/${directQuoteId}/production`, 'POST', {
        version: quoteVersion,
        action: 'ready',
        landingPage: landingPayload,
      }, artisan1Token);
      assert.equal(readyRes.status, 201);
      quoteVersion = readyRes.data.version;

      // 5.7 Buyer confirms delivery
      const delivRes = await req(`/quotes/${directQuoteId}/deliver`, 'POST', {
        version: quoteVersion,
      }, buyerToken);
      assert.equal(delivRes.status, 201);
      assert.equal(delivRes.data.status, 'delivered');
    });

  } finally {
    await conn.dropDatabase().catch(() => {});
    await app.close();
  }
});
