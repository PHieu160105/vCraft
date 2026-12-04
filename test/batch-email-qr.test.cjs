require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');

const TEST_DB_NAME = 'vcraft_test_suite';
process.env.MONGODB_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.NODE_ENV = 'test';
process.env.PUBLIC_URL = 'http://localhost:5173';

const { AppModule } = require('../dist/app.module');
const { MailService } = require('../dist/modules/mail/mail.service');
const { createDatabase } = require('../scripts/database.cjs');

test('Spec 005: Automatic Batch Completion Email with QR Code & Resend Endpoint', async (t) => {
  let app;
  let conn;

  try {
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    conn = app.get(getConnectionToken());
    const db = createDatabase(conn);
    const mailService = app.get(MailService);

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

    await db.users.init();
    await db.workshops.init();
    await db.products.init();
    await db.quotes.init();
    await db.batches.init();

    // Seed buyer & 2 artisans
    const buyerReg = await req('/auth/register', 'POST', {
      name: 'Trần Minh Khách',
      email: 'khachhang_qr@test.local',
      password: 'Password123!',
    });
    assert.equal(buyerReg.status, 201);
    const buyerToken = buyerReg.data.token;

    const art1Reg = await req('/auth/register', 'POST', {
      name: 'Nghệ Nhân Thắng Thầu',
      email: 'xuong_thang@test.local',
      password: 'Password123!',
    });
    assert.equal(art1Reg.status, 201);
    await db.users.updateOne({ _id: art1Reg.data.user.id }, { role: 'artisan' });
    const art1Login = await req('/auth/login', 'POST', {
      email: 'xuong_thang@test.local',
      password: 'Password123!',
    });
    const art1Token = art1Login.data.token;

    const art2Reg = await req('/auth/register', 'POST', {
      name: 'Nghệ Nhân Thua Thầu',
      email: 'xuong_thua@test.local',
      password: 'Password123!',
    });
    assert.equal(art2Reg.status, 201);
    await db.users.updateOne({ _id: art2Reg.data.user.id }, { role: 'artisan' });
    const art2Login = await req('/auth/login', 'POST', {
      email: 'xuong_thua@test.local',
      password: 'Password123!',
    });
    const art2Token = art2Login.data.token;

    const ws1 = await db.workshops.create({
      ownerId: art1Reg.data.user.id,
      name: 'Xưởng Nét Mộc Đông Hồ',
      story: 'Lịch sử làm tranh truyền thống',
      address: 'Làng Đông Hồ, Bắc Ninh',
      latitude: 21.06,
      longitude: 106.08,
      openForVisits: true,
      visitingHours: '08:00–17:00',
      categories: ['Chúc tụng'],
      images: ['/art/in-tranh.jpg'],
      certificates: [],
      approved: true,
    });

    await db.workshops.create({
      ownerId: art2Reg.data.user.id,
      name: 'Xưởng Sắc Điệp',
      story: 'Xưởng phụ',
      address: 'Bắc Ninh',
      latitude: 21.061,
      longitude: 106.081,
      openForVisits: true,
      visitingHours: '08:00–17:00',
      categories: ['Chúc tụng'],
      images: ['/art/in-tranh.jpg'],
      certificates: [],
      approved: true,
    });

    const prod = await db.products.create({
      name: 'Đám cưới chuột',
      category: 'Chúc tụng',
      type: 'general',
      dimensions: '30 × 40 cm',
      material: 'Giấy điệp thủ công',
      images: ['/art/dam-cuoi-chuot.jpg'],
      published: true,
      approvalStatus: 'approved',
    });

    const ownedPhoto = '/uploads/qr-test-photo.webp';
    await conn.models.MediaAsset.create({
      ownerId: art1Reg.data.user.id,
      url: ownedPhoto,
      mime: 'image/webp',
      size: 2048,
    });

    const futureDeadline = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);

    let quoteId;
    let batchId;
    let batchCode;

    await t.test('AC1-AC3: Auto-sends email with embedded & attached QR when workshop completes lot', async () => {
      mailService.clearOutbox();

      const createRes = await req('/quotes', 'POST', {
        title: 'Lô Tranh Quà Tặng Hội Nghị 2026',
        category: 'Chúc tụng',
        quantity: 20,
        deadline: futureDeadline,
        description: 'In giấy điệp mịn, đóng ống giấy kraft',
        customerInfo: {
          fullName: 'Công Ty Cổ Phần Văn Hóa Việt',
          phoneNumber: '0909123456',
          shippingAddress: 'Hà Nội',
        },
        items: [{ productId: String(prod._id), quantity: 20 }],
      }, buyerToken);
      assert.equal(createRes.status, 201);
      quoteId = createRes.data._id;

      const sendRes = await req(`/quotes/${quoteId}/send`, 'POST', { version: createRes.data.version }, buyerToken);
      assert.equal(sendRes.status, 201);

      const bidRes = await req(`/quotes/${quoteId}/bids`, 'POST', {
        version: sendRes.data.version,
        quantity: 20,
        unitPrice: 120000,
        totalPrice: 2400000,
        days: 7,
        note: 'Cam kết đúng tiến độ',
      }, art1Token);
      assert.equal(bidRes.status, 201);

      const acceptRes = await req(`/quotes/${quoteId}/accept`, 'POST', {
        version: bidRes.data.version,
        workshopId: String(ws1._id),
      }, buyerToken);
      assert.equal(acceptRes.status, 201);

      const startRes = await req(`/quotes/${quoteId}/production`, 'POST', {
        version: acceptRes.data.version,
        action: 'start',
      }, art1Token);
      assert.equal(startRes.status, 201);
      assert.equal(mailService.getOutbox().length, 0, 'Must NOT send QR email on production start');

      const today = new Date().toISOString().slice(0, 10);
      const readyRes = await req(`/quotes/${quoteId}/production`, 'POST', {
        version: startRes.data.version,
        action: 'ready',
        landingPage: {
          productId: String(prod._id),
          story: 'Câu chuyện xuất xưởng lô tranh Đám cưới chuột in trên giấy điệp cổ truyền.',
          workshopStory: 'Xưởng Nét Mộc thực hiện toàn bộ 5 bản khắc gỗ.',
          coverImages: [ownedPhoto],
          events: [
            { title: 'Quét điệp & phơi giấy', date: today, note: 'Phơi nắng nhẹ', images: [ownedPhoto] },
            { title: 'In màu & nghiệm thu', date: today, note: 'Đủ 20 bản chuẩn', images: [ownedPhoto] },
          ],
        },
      }, art1Token);
      assert.equal(readyRes.status, 201);
      batchId = readyRes.data.allocations[0].batchId;
      assert.ok(batchId);

      // Verify outbox received exactly 1 email
      const outbox = mailService.getOutbox();
      assert.equal(outbox.length, 1);

      const sent = outbox[0];
      assert.equal(sent.to, 'khachhang_qr@test.local');
      assert.match(sent.subject, /Lô Tranh Quà Tặng Hội Nghị 2026/);
      assert.match(sent.subject, /DH-[A-F0-9]{8}/);

      const codeMatch = sent.subject.match(/DH-[A-F0-9]{8}/);
      batchCode = codeMatch[0];

      const expectedTraceUrl = `http://localhost:5173/#/trace/${batchId}`;
      assert.ok(sent.html.includes(expectedTraceUrl), 'HTML email must include traceUrl');
      assert.ok(sent.html.includes('cid:vcraft-qr-code'), 'HTML email must embed QR via CID');
      assert.ok(sent.html.includes('Công Ty Cổ Phần Văn Hóa Việt'), 'HTML email must greet customerInfo.fullName');
      assert.ok(sent.html.includes('Xưởng Nét Mộc Đông Hồ'), 'HTML email must include workshop name');
      assert.ok(sent.text.includes(expectedTraceUrl), 'Text fallback must include traceUrl');

      assert.equal(sent.attachments.length, 2);
      const inlineAtt = sent.attachments.find((a) => a.cid === 'vcraft-qr-code');
      const downloadAtt = sent.attachments.find((a) => a.filename === `vcraft-qr-${batchCode}.png`);
      assert.ok(inlineAtt && inlineAtt.size > 500, 'Inline QR attachment must be valid PNG');
      assert.ok(downloadAtt && downloadAtt.size > 500, 'Downloadable QR attachment must be valid PNG');
    });

    await t.test('Privacy & Resend QR Email Endpoint (POST /quotes/:id/resend-qr-email)', async () => {
      // Losing workshop must NOT see buyerEmail and must get 403 on resend
      const loserDetail = await req(`/quotes/${quoteId}`, 'GET', null, art2Token);
      assert.equal(loserDetail.status, 200);
      assert.equal(loserDetail.data.buyerEmail, undefined, 'Losing workshop must not see buyerEmail');

      const loserResend = await req(`/quotes/${quoteId}/resend-qr-email`, 'POST', {}, art2Token);
      assert.equal(loserResend.status, 403);

      // Winning workshop sees buyerEmail and can resend
      const winnerDetail = await req(`/quotes/${quoteId}`, 'GET', null, art1Token);
      assert.equal(winnerDetail.status, 200);
      assert.equal(winnerDetail.data.buyerEmail, 'khachhang_qr@test.local');

      const winnerResend = await req(`/quotes/${quoteId}/resend-qr-email`, 'POST', {}, art1Token);
      assert.equal(winnerResend.status, 201);
      assert.equal(winnerResend.data.ok, true);
      assert.equal(winnerResend.data.to, 'khachhang_qr@test.local');
      assert.equal(winnerResend.data.batchCode, batchCode);
      assert.equal(mailService.getOutbox().length, 2);

      // Buyer can also resend
      const buyerResend = await req(`/quotes/${quoteId}/resend-qr-email`, 'POST', {}, buyerToken);
      assert.equal(buyerResend.status, 201);
      assert.equal(mailService.getOutbox().length, 3);
    });

    await t.test('AC4: Fault-tolerance — SMTP failure does not block batch completion', async () => {
      const q2 = await req('/quotes', 'POST', {
        title: 'Lô Tranh Kiểm Thử Lỗi SMTP',
        category: 'Chúc tụng',
        quantity: 10,
        deadline: futureDeadline,
        description: 'Kiểm thử chịu lỗi',
        items: [{ productId: String(prod._id), quantity: 10 }],
      }, buyerToken);
      const s2 = await req(`/quotes/${q2.data._id}/send`, 'POST', { version: q2.data.version }, buyerToken);
      const b2 = await req(`/quotes/${q2.data._id}/bids`, 'POST', {
        version: s2.data.version,
        quantity: 10,
        unitPrice: 100000,
        totalPrice: 1000000,
        days: 5,
      }, art1Token);
      const a2 = await req(`/quotes/${q2.data._id}/accept`, 'POST', {
        version: b2.data.version,
        workshopId: String(ws1._id),
      }, buyerToken);
      const st2 = await req(`/quotes/${q2.data._id}/production`, 'POST', {
        version: a2.data.version,
        action: 'start',
      }, art1Token);

      // Temporarily force MailService to throw
      const origSend = mailService.sendBatchCompletionEmail.bind(mailService);
      mailService.sendBatchCompletionEmail = async () => {
        throw new Error('Simulated SMTP timeout');
      };

      try {
        const today = new Date().toISOString().slice(0, 10);
        const readyRes2 = await req(`/quotes/${q2.data._id}/production`, 'POST', {
          version: st2.data.version,
          action: 'ready',
          landingPage: {
            productId: String(prod._id),
            story: 'Câu chuyện kiểm thử chịu lỗi SMTP.',
            workshopStory: 'Xưởng Nét Mộc.',
            coverImages: [ownedPhoto],
            events: [
              { title: 'Mốc 1', date: today, note: 'Ghi chú 1', images: [ownedPhoto] },
              { title: 'Mốc 2', date: today, note: 'Ghi chú 2', images: [ownedPhoto] },
            ],
          },
        }, art1Token);

        assert.equal(readyRes2.status, 201, 'Batch completion must still succeed even if email fails');
        assert.ok(readyRes2.data.allocations[0].batchId);
        assert.equal(readyRes2.data.allocations[0].status, 'ready');
      } finally {
        mailService.sendBatchCompletionEmail = origSend;
      }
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
