require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_cart_quotes_' + Date.now();
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';

const { AppModule } = require('../dist/app.module');
const { createDatabase } = require('../scripts/database.cjs');

test('Cart and Quotes Integration - Phase 6 Full Verification', async t => {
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
  let heritageArtwork1;
  let heritageArtwork2;
  let customArtwork1;

  try {
    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.carts.init();
    await db.quotes.init();

    await t.test('setup initial test accounts and data', async () => {
      // 1. Buyer
      const bRes = await req('/auth/register', 'POST', {
        name: 'Nguyễn Văn Mua',
        email: 'buyer_phase6@test.local',
        password: 'Password123!',
      });
      assert.equal(bRes.status, 201);
      buyerToken = bRes.data.token;

      // 2. Artisan 1
      const a1Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Đông Hồ 1',
        email: 'artisan1_phase6@test.local',
        password: 'Password123!',
      });
      assert.equal(a1Res.status, 201);
      await db.users.updateOne({ email: 'artisan1_phase6@test.local' }, { role: 'artisan' });
      artisan1Token = a1Res.data.token;

      const ws1 = await db.workshops.create({
        ownerId: a1Res.data.user?.id || a1Res.data.id || 'owner_a1',
        name: 'Xưởng Tranh Dân Gian Đông Hồ A',
        story: 'Gia đình 4 đời làm tranh Đông Hồ truyền thống.',
        address: 'Làng Đông Hồ, Bắc Ninh',
        approved: true,
        openForVisits: true,
      });
      workshop1Id = ws1._id.toString();

      // 3. Artisan 2
      const a2Res = await req('/auth/register', 'POST', {
        name: 'Nghệ Nhân Đông Hồ 2',
        email: 'artisan2_phase6@test.local',
        password: 'Password123!',
      });
      assert.equal(a2Res.status, 201);
      await db.users.updateOne({ email: 'artisan2_phase6@test.local' }, { role: 'artisan' });
      artisan2Token = a2Res.data.token;

      const ws2 = await db.workshops.create({
        ownerId: a2Res.data.user?.id || a2Res.data.id || 'owner_a2',
        name: 'Xưởng Khắc Gỗ Dân Tộc B',
        story: 'Bảo tồn kỹ thuật khắc gỗ và pha chế màu tự nhiên.',
        address: 'Làng Đông Hồ, Bắc Ninh',
        approved: true,
        openForVisits: true,
      });
      workshop2Id = ws2._id.toString();

      // 4. Heritage Artworks (general)
      heritageArtwork1 = await db.products.create({
        name: 'Đám Cưới Chuột',
        category: 'Sinh hoạt',
        description: 'Bức tranh trào phúng độc đáo mô tả đám cưới chuột.',
        dimensions: '37 x 26 cm',
        material: 'Giấy điệp, màu tự nhiên',
        images: ['/art/dam-cuoi-chuot.jpg'],
        type: 'general',
      });

      heritageArtwork2 = await db.products.create({
        name: 'Vinh Hoa Phú Quý',
        category: 'Chúc tụng',
        description: 'Cặp tranh chúc tụng mang lại may mắn, bình an.',
        dimensions: '37 x 26 cm',
        material: 'Giấy điệp, màu tự nhiên',
        images: ['/art/vinh-hoa.jpg'],
        type: 'general',
      });

      // 5. Custom Artwork (owned by Workshop 1)
      customArtwork1 = await db.products.create({
        name: 'Chúa Sơn Lâm Độc Bản',
        category: 'Lịch sử & dân gian',
        description: 'Ván khắc độc bản phục dựng lại mẫu tranh cổ của xưởng.',
        dimensions: '40 x 30 cm',
        material: 'Giấy điệp cổ, mực nho',
        images: ['/art/chua-son-lam.jpg'],
        type: 'custom',
        workshopId: workshop1Id,
      });

      assert.ok(heritageArtwork1._id);
      assert.ok(heritageArtwork2._id);
      assert.ok(customArtwork1._id);
    });

    // Test Case 1: Thêm tranh vào giỏ -> Cập nhật số lượng -> Kiểm tra API giỏ hàng
    await t.test('Test Case 1: Thêm tranh vào giỏ -> Cập nhật số lượng -> Kiểm tra giỏ hàng', async () => {
      // Thêm Tranh 1: 10 bản
      const add1 = await req('/cart/items', 'POST', {
        productId: heritageArtwork1._id.toString(),
        quantity: 10,
        note: 'In bằng màu tự nhiên từ lá chàm',
      }, buyerToken);
      assert.equal(add1.status, 201);
      assert.equal(add1.data.totalItems, 1);
      assert.equal(add1.data.totalQuantity, 10);

      // Thêm Tranh 2: 5 bản
      const add2 = await req('/cart/items', 'POST', {
        productId: heritageArtwork2._id.toString(),
        quantity: 5,
        note: 'Đóng khung mộc',
      }, buyerToken);
      assert.equal(add2.status, 201);
      assert.equal(add2.data.totalItems, 2);
      assert.equal(add2.data.totalQuantity, 15);
      assert.equal(add2.data.hasCustomArtwork, false);

      // Cập nhật số lượng Tranh 1 lên 20 bản
      const upd = await req('/cart/items/' + heritageArtwork1._id.toString(), 'PATCH', {
        quantity: 20,
      }, buyerToken);
      assert.equal(upd.status, 200);
      assert.equal(upd.data.totalQuantity, 25);

      // GET /cart kiểm tra snapshot
      const cartGet = await req('/cart', 'GET', null, buyerToken);
      assert.equal(cartGet.status, 200);
      assert.equal(cartGet.data.items.length, 2);
      assert.equal(cartGet.data.totalQuantity, 25);
      assert.equal(cartGet.data.items[0].artworkName, 'Đám Cưới Chuột');
      assert.equal(cartGet.data.items[0].quantity, 20);
    });

    // Test Case 2: Đơn lô chứa tranh custom cố tình chọn Bidding -> Bị chặn HTTP 400
    await t.test('Test Case 2: Tạo đơn lô chứa tranh custom cố tình chọn Bidding -> Bị chặn HTTP 400', async () => {
      // Thêm tranh custom vào giỏ
      const addCustom = await req('/cart/items', 'POST', {
        productId: customArtwork1._id.toString(),
        quantity: 10,
        note: 'Ván in độc bản của xưởng',
      }, buyerToken);
      assert.equal(addCustom.status, 201);
      assert.equal(addCustom.data.hasCustomArtwork, true);
      assert.equal(addCustom.data.targetWorkshopId, workshop1Id);

      // Cố tình gửi đơn chứa tranh custom với targetType: 'bidding'
      const failBidding = await req('/quotes', 'POST', {
        title: 'Đơn Lô Vi Phạm Bản Quyền - Bidding Tranh Custom',
        deadline: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
        description: 'Cố tình đưa tranh độc quyền lên sàn đấu giá',
        targetType: 'bidding',
        targetWorkshopId: null,
        items: [
          { productId: customArtwork1._id.toString(), quantity: 10 },
          { productId: heritageArtwork1._id.toString(), quantity: 10 },
        ],
      }, buyerToken);

      assert.equal(failBidding.status, 400);
      assert.match(failBidding.data.message, /độc bản/i);
    });

    // Test Case 3: Đơn lô chứa tranh custom gửi đúng xưởng -> Thành công HTTP 201
    let directQuoteId;
    await t.test('Test Case 3: Tạo đơn lô chứa tranh custom gửi đúng xưởng -> Thành công HTTP 201', async () => {
      const okDirect = await req('/quotes', 'POST', {
        title: 'Đơn Lô Đặt Trực Tiếp Xưởng Đông Hồ A',
        deadline: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        description: 'Lô tranh phục vụ triển lãm di sản văn hóa',
        targetType: 'direct',
        targetWorkshopId: workshop1Id,
        customerInfo: {
          fullName: 'Trần Thị Liên',
          phoneNumber: '0987654321',
          shippingAddress: '12 Tràng Tiền, Hà Nội',
          packagingNote: 'Hộp giấy bồi hoa văn Đông Hồ sang trọng',
        },
        items: [
          { productId: customArtwork1._id.toString(), quantity: 10, note: 'Khắc dấu triện xưởng' },
          { productId: heritageArtwork1._id.toString(), quantity: 20, note: 'Giấy điệp ánh trai' },
        ],
      }, buyerToken);

      assert.equal(okDirect.status, 201);
      directQuoteId = okDirect.data._id;
      assert.equal(okDirect.data.targetType, 'direct');
      assert.equal(okDirect.data.targetWorkshopId, workshop1Id);
      assert.equal(okDirect.data.quantity, 30); // 10 + 20
      assert.equal(okDirect.data.items.length, 2);
      assert.equal(okDirect.data.customerInfo.fullName, 'Trần Thị Liên');

      // Gửi yêu cầu tới xưởng (status: draft -> sent)
      const sendRes = await req(`/quotes/${directQuoteId}/send`, 'POST', { version: okDirect.data.version }, buyerToken);
      assert.equal(sendRes.status, 201);
      assert.equal(sendRes.data.status, 'sent');

      // Xưởng khác (Workshop 2) cố tình bid vào đơn Direct -> Bị chặn 403
      const illegalBid = await req(`/quotes/${directQuoteId}/bids`, 'POST', {
        unitPrice: 150000,
        quantity: 30,
        days: 10,
        note: 'Xưởng 2 cố tình chào giá vào đơn Direct',
        version: sendRes.data.version,
      }, artisan2Token);
      assert.equal(illegalBid.status, 403);

      // Xưởng được chỉ định (Workshop 1) gửi chào giá -> Thành công
      const validBid = await req(`/quotes/${directQuoteId}/bids`, 'POST', {
        unitPrice: 120000,
        quantity: 30,
        days: 7,
        note: 'Xưởng cam kết chế tác đúng ván khắc nguyên bản',
        version: sendRes.data.version,
      }, artisan1Token);
      assert.equal(validBid.status, 201);

      // Khách hàng chấp thuận xưởng 1 nhận trọn gói 100% lô
      const acceptRes = await req(`/quotes/${directQuoteId}/accept`, 'POST', {
        workshopId: workshop1Id,
        version: validBid.data.version,
      }, buyerToken);
      assert.equal(acceptRes.status, 201);
      assert.equal(acceptRes.data.status, 'accepted');
      assert.equal(acceptRes.data.acceptedWorkshopId, workshop1Id);
      assert.equal(acceptRes.data.allocations.length, 1);
      assert.equal(acceptRes.data.allocations[0].quantity, 30);
      assert.equal(acceptRes.data.allocations[0].workshopId, workshop1Id);
    });

    // Test Case 4: Đơn lô 100% tranh di sản -> Gửi Bidding thành công -> Chọn 1 xưởng nhận trọn gói
    await t.test('Test Case 4: Đơn lô 100% tranh di sản -> Gửi Bidding thành công -> 1 Xưởng nhận 100%', async () => {
      // Tạo đơn Bidding 100% di sản
      const bidQuote = await req('/quotes', 'POST', {
        title: 'Đơn Lô Quà Tặng Doanh Nghiệp - Bidding',
        deadline: new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10),
        description: '50 bộ tranh di sản làm quà tặng ngoại giao',
        targetType: 'bidding',
        targetWorkshopId: null,
        customerInfo: {
          fullName: 'Công ty Cổ phần Quà Việt',
          phoneNumber: '0901234567',
          shippingAddress: 'Khu công nghệ cao Láng Hòa Lạc',
          packagingNote: 'Hộp sơn mài quà tặng',
        },
        items: [
          { productId: heritageArtwork1._id.toString(), quantity: 30 },
          { productId: heritageArtwork2._id.toString(), quantity: 20 },
        ],
      }, buyerToken);

      assert.equal(bidQuote.status, 201);
      assert.equal(bidQuote.data.quantity, 50);
      const bQuoteId = bidQuote.data._id;

      // Gửi đơn lên sàn Bidding
      const sendBid = await req(`/quotes/${bQuoteId}/send`, 'POST', { version: bidQuote.data.version }, buyerToken);
      assert.equal(sendBid.status, 201);
      assert.equal(sendBid.data.status, 'sent');

      // Cả 2 xưởng cùng tham gia chào giá cạnh tranh
      const bidA1 = await req(`/quotes/${bQuoteId}/bids`, 'POST', {
        unitPrice: 110000,
        quantity: 50,
        days: 12,
        note: 'Xưởng 1 chào giá 110.000đ/bản',
        version: sendBid.data.version,
      }, artisan1Token);
      assert.equal(bidA1.status, 201);
      assert.equal(bidA1.data.status, 'bidding');

      const bidA2 = await req(`/quotes/${bQuoteId}/bids`, 'POST', {
        unitPrice: 95000,
        quantity: 50,
        days: 9,
        note: 'Xưởng 2 chào giá cạnh tranh 95.000đ/bản',
        version: bidA1.data.version,
      }, artisan2Token);
      assert.equal(bidA2.status, 201);

      // Khách hàng chọn Xưởng 2 nhận trọn gói 100% lô tranh
      const acceptWinning = await req(`/quotes/${bQuoteId}/accept`, 'POST', {
        workshopId: workshop2Id,
        version: bidA2.data.version,
      }, buyerToken);

      assert.equal(acceptWinning.status, 201);
      assert.equal(acceptWinning.data.status, 'accepted');
      assert.equal(acceptWinning.data.acceptedWorkshopId, workshop2Id);
      assert.equal(acceptWinning.data.allocations.length, 1);
      assert.equal(acceptWinning.data.allocations[0].quantity, 50); // Toàn bộ 50 bản in
      assert.equal(acceptWinning.data.allocations[0].workshopId, workshop2Id);
      assert.equal(acceptWinning.data.allocations[0].unitPrice, 95000);
    });

  } finally {
    await app.close();
    await conn.dropDatabase().catch(() => {});
  }
});
