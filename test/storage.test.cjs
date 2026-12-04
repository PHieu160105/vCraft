require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { ConfigService } = require('@nestjs/config');
const { MediaService } = require('../dist/modules/media/media.service');
const { LocalObjectStorage } = require('../dist/modules/storage/local-object-storage');
const { R2ObjectStorage } = require('../dist/modules/storage/r2-object-storage');
const actor = { id: 'owner-a', role: 'artisan' };

function fixture(failure) {
  const objects = new Map(), records = [], deleted = [];
  let puts = 0;
  const storage = {
    async put(key, data, metadata) {
      objects.set(key, { data, metadata });
      if (++puts === 2 && failure === 'put') throw new Error('PUT response timeout');
    },
    async delete(key) { deleted.push(key); objects.delete(key); },
  };
  const model = {
    async insertMany(rows) {
      records.push(...(failure === 'db' ? rows.slice(0, 1) : rows));
      if (failure === 'db') throw new Error('partial insert');
    },
    deleteMany(filter) { return { exec: async () => {
      for (let i = records.length - 1; i >= 0; i--)
        if (records[i].ownerId === filter.ownerId && filter.url.$in.includes(records[i].url)) records.splice(i, 1);
    } }; },
  };
  return { objects, records, deleted,
    service: new MediaService(model, storage, new ConfigService({ NODE_ENV: 'test' })) };
}

test('upload optimizes real image bytes while retaining canonical URLs and ownership', async () => {
  const state = fixture();
  const buffer = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: 'red' } }).png().toBuffer();
  const result = await state.service.upload(actor, [{ buffer }]);
  assert.match(result.urls[0], /^\/uploads\/[a-f0-9-]+\.webp$/);
  assert.deepEqual(state.records, [{ url: result.urls[0], ownerId: actor.id }]);
  const object = state.objects.get(result.urls[0].slice(1));
  const image = await sharp(object.data).metadata();
  assert.equal(image.width, 1600); assert.equal(image.height, 800); assert.equal(image.format, 'webp');
  assert.equal(object.metadata.contentType, 'image/webp');
  await assert.rejects(state.service.upload({ ...actor, role: 'buyer' }, [{ buffer }]), { status: 403 });
});

test('invalid later image, uncertain PUT and partial DB insert roll back only this upload', async () => {
  const buffer = await sharp({ create: { width: 5, height: 5, channels: 3, background: 'red' } }).png().toBuffer();
  for (const failure of ['image', 'put', 'db']) {
    const state = fixture(failure);
    state.objects.set('uploads/existing.webp', { data: Buffer.from('keep') });
    await assert.rejects(state.service.upload(actor, [{ buffer },
      { buffer: failure === 'image' ? Buffer.from('not an image') : buffer }]));
    assert.deepEqual([...state.objects.keys()], ['uploads/existing.webp']);
    assert.equal(state.records.length, 0);
    assert.equal(state.deleted.length, failure === 'image' ? 1 : 2);
  }
});

test('local storage rejects unsafe keys and reads/deletes within its own directory', async () => {
  const base = path.resolve('.local');
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'storage-test-'));
  const storage = new LocalObjectStorage(dir);
  try {
    for (const key of ['../secret', 'uploads/../../secret', '/uploads/a.webp', 'art/a.jpg'])
      await assert.rejects(storage.put(key, Buffer.from('x'), { contentType: 'image/webp', cacheControl: '' }));
    await storage.put('uploads/abc.webp', Buffer.from('bytes'), { contentType: 'image/webp', cacheControl: '' });
    assert.equal(await fs.readFile(path.join(dir, 'uploads/abc.webp'), 'utf8'), 'bytes');
    await storage.delete('uploads/abc.webp');
    await storage.delete('uploads/abc.webp');
  } finally {
    assert.ok(dir.startsWith(base + path.sep) && path.basename(dir).startsWith('storage-test-'));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('R2 commands set content metadata, reuse keys and redact upstream failure details', async () => {
  const calls = [];
  const config = new ConfigService({ R2_BUCKET: 'test-bucket' });
  const provider = new R2ObjectStorage(config, { send: async command => { calls.push(command); } });
  const data = Buffer.from('optimized bytes');
  await provider.put('uploads/abc.webp', data, { contentType: 'image/webp', cacheControl: 'immutable' });
  await provider.delete('uploads/abc.webp');
  assert.equal(calls[0].input.Key, 'uploads/abc.webp');
  assert.equal(calls[0].input.Bucket, 'test-bucket');
  assert.equal(calls[0].input.ContentType, 'image/webp');
  assert.match(calls[0].input.Metadata.sha256, /^[a-f0-9]{64}$/);
  assert.equal(calls[1].input.Key, calls[0].input.Key);
  const broken = new R2ObjectStorage(config, { send: async () => { throw new Error('private upstream credentials'); } });
  await assert.rejects(broken.put('uploads/abc.webp', data, { contentType: 'image/webp', cacheControl: '' }),
    error => error.status === 503 && !error.message.includes('private'));
});
