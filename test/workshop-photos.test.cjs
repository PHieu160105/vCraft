const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoClient, ObjectId } = require('mongodb');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { seedWorkshopPhotos } = require('../scripts/seed-workshop-photos.cjs');
const photos = require('../frontend/src/lib/workshop-reference-photos.json');
const { workshopBooks } = require('../scripts/data/workshop-stories.cjs');

test('demo photo import preserves existing photos and other data, backs up changes, and is repeatable', async t => {
  const client = new MongoClient('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  const db = client.db('vcraft_test_workshop_photos_' + randomUUID().replaceAll('-', ''));
  const backupDirectory = path.resolve(__dirname, '../.local/photo-import-test-' + randomUUID());
  try {
    await client.connect();
    for (const book of workshopBooks) {
      const owner = new ObjectId();
      await db.collection('accounts').insertOne({ _id: owner, email: book.ownerEmail, role: 'artisan' });
      await db.collection('studios').insertOne({ ownerId: String(owner), name: book.name, story: 'Keep this story',
        address: 'Keep address', latitude: 21, longitude: 106, approved: true,
        images: ['/uploads/owned-photo.webp', '/art/in-tranh.jpg'], certificates: ['/uploads/certificate.webp'] });
    }
    await db.collection('studios').insertOne({ ownerId: 'test-owner', name: 'Xưởng 1', images: ['/uploads/test.webp'], story: 'Test data' });
    // Matching a display name is insufficient: this is not the configured demo owner.
    await db.collection('studios').insertOne({ ownerId: 'other-owner', name: photos[0].workshopName, images: ['/uploads/other.webp'] });
    const before = await db.collection('studios').find().toArray();
    await t.test('dry run does not write records or create a backup', async () => {
      const result = await seedWorkshopPhotos(db, { dryRun: true, backupDirectory });
      assert.equal(result.updated, 0); assert.equal(result.backupPath, null);
      assert.deepEqual(await db.collection('studios').find().toArray(), before);
      await assert.rejects(fs.access(backupDirectory));
    });
    await t.test('updates only the three identified workshops and preserves previous image order', async () => {
      const result = await seedWorkshopPhotos(db, { backupDirectory });
      assert.equal(result.updated, 3);
      const backup = JSON.parse(await fs.readFile(result.backupPath, 'utf8'));
      assert.equal(backup.workshops.length, 3);
      assert.ok(backup.workshops.every(studio => studio.images[0] === '/uploads/owned-photo.webp'));
      const after = await db.collection('studios').find().toArray();
      for (let i = 0; i < before.length; i++) {
        const original = before[i], current = after.find(row => row._id.equals(original._id));
        if (i >= 3) { assert.deepEqual(current, original); continue; }
        const photo = photos.find(photo => photo.workshopName === original.name);
        assert.deepEqual(current.images, [photo.src, ...original.images]);
        const { images, updatedAt, ...rest } = current;
        assert.deepEqual(rest, originalWithoutImages(original));
      }
    });
    await t.test('rerun preserves an owner-selected cover and does not duplicate assets', async () => {
      const netMoc = await db.collection('studios').findOne({ ownerId: before[0].ownerId });
      const reordered = [netMoc.images[1], netMoc.images[0], netMoc.images[2]];
      await db.collection('studios').updateOne({ _id: netMoc._id }, { $set: { images: reordered } });
      assert.equal((await seedWorkshopPhotos(db, { backupDirectory })).updated, 0);
      assert.deepEqual((await db.collection('studios').findOne({ _id: netMoc._id })).images, reordered);
    });
    await t.test('a missing demo owner/workshop aborts before touching any workshop', async () => {
      await db.collection('studios').updateOne({ ownerId: before[2].ownerId }, { $set: { name: 'Renamed by user' } });
      const snapshot = await db.collection('studios').find().toArray();
      await assert.rejects(seedWorkshopPhotos(db, { backupDirectory }), /Missing expected demo workshop/);
      assert.deepEqual(await db.collection('studios').find().toArray(), snapshot);
      await db.collection('studios').updateOne({ ownerId: before[2].ownerId }, { $set: { name: before[2].name } });
    });
    await t.test('a full gallery aborts without silently dropping user images', async () => {
      await db.collection('studios').updateOne({ ownerId: before[0].ownerId }, { $set: { images: Array.from({ length: 8 }, (_, i) => '/uploads/photo-' + i + '.webp') } });
      const snapshot = await db.collection('studios').find().toArray();
      await assert.rejects(seedWorkshopPhotos(db, { backupDirectory }), /Eight-photo limit reached/);
      assert.deepEqual(await db.collection('studios').find().toArray(), snapshot);
    });
    await t.test('homepage selection excludes test workshops and handles missing approved demos', async () => {
      const { selectHomeWorkshops } = await import('../frontend/src/lib/workshop-reference-photos.mjs');
      const input = [{ name: 'Trường Con' }, { name: 'Xưởng 1' }, ...photos.map(photo => ({ name: photo.workshopName, approved: true }))];
      assert.deepEqual(selectHomeWorkshops(input).map(studio => studio.name), photos.map(photo => photo.workshopName));
      assert.deepEqual(selectHomeWorkshops([{ name: photos[0].workshopName, approved: false }]), []);
      assert.deepEqual(selectHomeWorkshops(null), []);
      assert.deepEqual(selectHomeWorkshops(), []);
    });
  } finally {
    try { await db.dropDatabase(); } finally { await client.close(); }
    const localRoot = path.resolve(__dirname, '../.local') + path.sep;
    assert.ok(backupDirectory.startsWith(localRoot));
    await fs.rm(backupDirectory, { recursive: true, force: true });
  }
});
function originalWithoutImages(studio) { const { images, updatedAt, ...rest } = studio; return rest; }
