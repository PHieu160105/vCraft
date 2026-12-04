require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { getConnectionToken } = require('@nestjs/mongoose');
const { hash } = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-only-'.repeat(4);
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/vcraft_test_approval';

const { AppModule } = require('../dist/app.module');

test('Admin Artwork Approval Workflow (Spec 004)', async (t) => {
  let app, base, conn;

  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  conn = app.get(getConnectionToken());

  async function req(url, method = 'GET', body = null, token = null) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (body) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api/v1${url}`, {
      method,
      headers,
      body: payload,
    });
    let data;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  }

  async function ok(url, method = 'GET', body = null, token = null) {
    const res = await req(url, method, body, token);
    assert.ok(
      res.status >= 200 && res.status < 300,
      `Expected success for ${method} ${url}, got ${res.status}: ${JSON.stringify(res.data)}`
    );
    return res.data;
  }

  let adminToken, artisanToken, buyerToken;
  let studioId, customArtworkId;
  const password = 'TestPassword123!';

  try {
    await t.test('seed accounts: admin, artisan with approved studio, buyer', async () => {
      // 1. Create admin in DB
      const adminUser = await conn.models.Account.create({
        name: 'Admin Test',
        email: 'admin@dongho.vn',
        passwordHash: await hash(password, 10),
        role: 'admin',
        active: true,
      });
      const adminLogin = await ok('/auth/login', 'POST', {
        email: 'admin@dongho.vn',
        password,
      });
      adminToken = adminLogin.token;

      // 2. Register buyer
      const buyer = await ok('/auth/register', 'POST', {
        name: 'Test Buyer',
        email: 'buyer@dongho.vn',
        password,
      });
      buyerToken = buyer.token;

      // 3. Admin creates an artisan with studio
      const artisanData = {
        name: 'Nghệ nhân Nguyễn Đăng Chế',
        email: 'artisan@dongho.vn',
        password,
        workshop: {
          name: 'Xưởng Nét Mộc Đông Hồ',
          address: 'Làng Đông Hồ, Bắc Ninh',
          latitude: 21.06,
          longitude: 106.08,
          story: 'Xưởng truyền thống 5 đời làm tranh Đông Hồ',
          categories: ['Chúc tụng'],
          images: ['/art/dai-cat.jpg'],
          certificates: [],
          visitingHours: '08:00–17:00',
          openForVisits: true,
        },
      };
      await ok('/admin/artisans', 'POST', artisanData, adminToken);

      // Login as artisan
      const artisanLogin = await ok('/auth/login', 'POST', {
        email: 'artisan@dongho.vn',
        password,
      });
      artisanToken = artisanLogin.token;

      // Approve the workshop
      const studio = await conn.models.Studio.findOne({ name: 'Xưởng Nét Mộc Đông Hồ' }).lean();
      assert.ok(studio);
      studioId = String(studio._id);
      await ok(`/admin/workshops/${studioId}/approval`, 'PATCH', { approved: true }, adminToken);
    });

    await t.test('artisan creates custom artwork -> defaults to pending, hidden from public catalog', async () => {
      const artworkData = {
        name: 'Vinh Hoa Phú Quý Bản Mộc Cổ',
        category: 'Chúc tụng',
        price: 350000,
        dimensions: '30 × 40 cm',
        material: 'Giấy điệp cổ truyền, màu tự nhiên',
        images: ['/art/dai-cat.jpg'],
        description: 'Khắc tay thủ công từ mộc bản cổ phục dựng',
        story: 'Bức tranh tượng trưng cho phú quý, tài lộc vẹn toàn.',
        published: true,
      };

      const created = await ok('/studio/products', 'POST', artworkData, artisanToken);
      assert.ok(created._id);
      customArtworkId = String(created._id);
      assert.equal(created.type, 'custom');
      assert.equal(created.approvalStatus, 'pending');
      assert.equal(created.rejectedReason, '');

      // Public catalog must NOT include this unapproved custom artwork
      const publicCatalog = await ok('/products', 'GET');
      const foundInAll = (publicCatalog.items || []).some((item) => String(item._id) === customArtworkId);
      assert.equal(foundInAll, false, 'Unapproved custom artwork must not appear in general public catalog');

      const publicCustom = await ok('/products?type=custom', 'GET');
      const foundInCustom = (publicCustom.items || []).some((item) => String(item._id) === customArtworkId);
      assert.equal(foundInCustom, false, 'Unapproved custom artwork must not appear in custom public catalog');

      // Direct lookup must return 404 for unapproved custom artwork
      const directLookup = await req(`/products/${customArtworkId}`, 'GET');
      assert.equal(directLookup.status, 404);
    });

    await t.test('admin custom artworks query lists artwork with stats and populated workshop', async () => {
      const res = await ok('/admin/artworks?type=custom', 'GET', null, adminToken);
      assert.ok(Array.isArray(res.items));
      assert.ok(res.stats);
      assert.equal(res.stats.total, 1);
      assert.equal(res.stats.pending, 1);
      assert.equal(res.stats.approved, 0);
      assert.equal(res.stats.rejected, 0);

      const target = res.items.find((item) => String(item._id) === customArtworkId);
      assert.ok(target, 'Admin must see the pending custom artwork');
      assert.equal(target.approvalStatus, 'pending');
      assert.ok(target.workshop, 'Admin query must populate workshop info');
      assert.equal(target.workshop.name, 'Xưởng Nét Mộc Đông Hồ');

      // Filtering by approvalStatus
      const pendingList = await ok('/admin/artworks?type=custom&approvalStatus=pending', 'GET', null, adminToken);
      assert.equal(pendingList.items.length, 1);

      const approvedList = await ok('/admin/artworks?type=custom&approvalStatus=approved', 'GET', null, adminToken);
      assert.equal(approvedList.items.length, 0);
    });

    await t.test('authorization check: non-admin cannot approve or reject artworks', async () => {
      const forbiddenRes = await req(
        `/admin/artworks/${customArtworkId}/approval`,
        'PATCH',
        { status: 'approved' },
        artisanToken
      );
      assert.equal(forbiddenRes.status, 403);
    });

    await t.test('admin rejects artwork with a reason', async () => {
      const rejectRes = await ok(
        `/admin/artworks/${customArtworkId}/approval`,
        'PATCH',
        {
          status: 'rejected',
          reason: 'Ảnh chụp tư liệu bị mờ. Cần chụp lại ảnh nét mộc rõ ràng trên nền giấy điệp.',
        },
        adminToken
      );
      assert.equal(rejectRes.approvalStatus, 'rejected');
      assert.equal(
        rejectRes.rejectedReason,
        'Ảnh chụp tư liệu bị mờ. Cần chụp lại ảnh nét mộc rõ ràng trên nền giấy điệp.'
      );

      // Verify stats updated
      const res = await ok('/admin/artworks?type=custom', 'GET', null, adminToken);
      assert.equal(res.stats.pending, 0);
      assert.equal(res.stats.rejected, 1);
      assert.equal(res.stats.approved, 0);

      // Artisan views their products and sees rejection reason
      const artisanProducts = await ok('/studio/products', 'GET', null, artisanToken);
      const myArt = artisanProducts.find((p) => String(p._id) === customArtworkId);
      assert.ok(myArt);
      assert.equal(myArt.approvalStatus, 'rejected');
      assert.match(myArt.rejectedReason, /Ảnh chụp tư liệu bị mờ/);
    });

    await t.test('artisan edits rejected artwork -> status automatically resets to pending and clears reason', async () => {
      const updated = await ok(
        `/studio/products/${customArtworkId}`,
        'PATCH',
        {
          name: 'Vinh Hoa Phú Quý Bản Mộc Cổ (Bản Nét)',
          category: 'Chúc tụng',
          price: 380000,
          dimensions: '30 × 40 cm',
          material: 'Giấy điệp thủ công, màu tự nhiên',
          images: ['/art/dai-cat.jpg'],
          description: 'Đã cập nhật ảnh chụp cận cảnh nét khắc gỗ điệp.',
          story: 'Bức tranh tượng trưng cho phú quý, tài lộc vẹn toàn.',
          published: true,
        },
        artisanToken
      );

      assert.equal(updated.name, 'Vinh Hoa Phú Quý Bản Mộc Cổ (Bản Nét)');
      assert.equal(updated.approvalStatus, 'pending', 'Edit must reset approval status to pending');
      assert.equal(updated.rejectedReason, '', 'Edit must clear rejected reason');

      // Admin sees it back in pending
      const res = await ok('/admin/artworks?type=custom', 'GET', null, adminToken);
      assert.equal(res.stats.pending, 1);
      assert.equal(res.stats.rejected, 0);
    });

    await t.test('admin approves artwork -> appears in public catalog and direct product page', async () => {
      const approved = await ok(
        `/admin/artworks/${customArtworkId}/approval`,
        'PATCH',
        { status: 'approved' },
        adminToken
      );
      assert.equal(approved.approvalStatus, 'approved');
      assert.ok(approved.approvedAt);
      assert.ok(approved.approvedBy);

      // Verify stats
      const res = await ok('/admin/artworks?type=custom', 'GET', null, adminToken);
      assert.equal(res.stats.pending, 0);
      assert.equal(res.stats.approved, 1);

      // Public catalog now displays it!
      const publicCustom = await ok('/products?type=custom', 'GET');
      const found = (publicCustom.items || []).find((p) => String(p._id) === customArtworkId);
      assert.ok(found, 'Approved custom artwork must appear in public catalog');
      assert.equal(found.name, 'Vinh Hoa Phú Quý Bản Mộc Cổ (Bản Nét)');

      // Direct product lookup now succeeds
      const direct = await ok(`/products/${customArtworkId}`, 'GET');
      assert.equal(direct.name, 'Vinh Hoa Phú Quý Bản Mộc Cổ (Bản Nét)');
      assert.ok(direct.workshop);
      assert.equal(direct.workshop.name, 'Xưởng Nét Mộc Đông Hồ');
    });

    await t.test('approval endpoint rejects attempts to approve non-custom artworks', async () => {
      // Create a general heritage artwork
      const heritage = await ok(
        '/admin/artworks',
        'POST',
        {
          name: 'Đám Cưới Chuột Di Sản',
          category: 'Chúc tụng',
          description: 'Bức tranh miêu tả đám cưới chuột dí dỏm, châm biếm sâu cay.',
          story: 'Một trong những bức tranh dân gian Đông Hồ nổi tiếng nhất.',
          dimensions: '26 × 37 cm',
          material: 'Giấy điệp cổ',
          images: ['/art/dai-cat.jpg'],
          published: true,
        },
        adminToken
      );
      assert.equal(heritage.type, 'general');

      const invalidApproval = await req(
        `/admin/artworks/${heritage._id}/approval`,
        'PATCH',
        { status: 'approved' },
        adminToken
      );
      assert.equal(invalidApproval.status, 400);
      assert.match(invalidApproval.data.message, /Chỉ có thể phê duyệt tác phẩm độc bản/);
    });
  } finally {
    if (conn) {
      await (conn.db || conn).dropDatabase().catch(() => {});
    }
    if (app) await app.close();
  }
});
