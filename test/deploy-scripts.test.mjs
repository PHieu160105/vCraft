import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { ROOT, canonical, databaseUri, databaseConfig, storageConfig, parseArgs, temporaryConfigs, runTool, client, sha256 } from '../scripts/deploy/env.mjs';
import { assertEmpty, snapshot, compareSnapshots, included } from '../scripts/deploy/database.mjs';
import { validKey, inventory, assertReferences, sync, verifyMedia } from '../scripts/deploy/media.mjs';
import { requireFrozen, restoreArgs } from '../scripts/deploy/migrate-database.mjs';

async function fixture(action) {
  const base = path.join(ROOT, '.local', 'deploy-tests');
  await fs.mkdir(base, { recursive: true });
  const root = await fs.mkdtemp(path.join(base, 'case-'));
  try { return await action(root); }
  finally { const rel = path.relative(base, root); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) await fs.rm(root, { recursive: true, force: true }); }
}
async function add(root, relative, text = 'image-fixture') {
  await fs.mkdir(path.dirname(path.join(root, relative)), { recursive: true });
  await fs.writeFile(path.join(root, relative), text);
}

test('configuration rejects system/test/implicit databases, placeholders and non-Atlas target', () => {
  for (const uri of ['mongodb://127.0.0.1/', 'mongodb://127.0.0.1/admin', 'mongodb://127.0.0.1/vcraft_test']) assert.throws(() => databaseUri(uri));
  assert.throws(() => databaseConfig({ SOURCE_MONGODB_URI: 'mongodb://127.0.0.1/vcraft', TARGET_MONGODB_URI: 'mongodb://127.0.0.1/cloud' }));
  assert.throws(() => databaseConfig({ SOURCE_MONGODB_URI: 'mongodb://127.0.0.1/vcraft', TARGET_MONGODB_URI: 'mongodb+srv://<user>:<pass>@cluster.mongodb.net/cloud' }));
  const config = databaseConfig({ SOURCE_MONGODB_URI: 'mongodb://127.0.0.1/vcraft', TARGET_MONGODB_URI: 'mongodb+srv://demo:fake@cluster.mongodb.net/cloud' });
  assert.equal(config.target.database, 'cloud');
  assert.throws(() => databaseConfig({ SOURCE_MONGODB_URI: config.targetUri, TARGET_MONGODB_URI: config.targetUri }));
});
test('storage rejects a bucket path and dry-run is the default', () => {
  const env = { R2_ENDPOINT: 'https://example.r2.cloudflarestorage.com/bucket', R2_BUCKET: 'bucket', R2_ACCESS_KEY_ID: 'fake', R2_SECRET_ACCESS_KEY: 'fake' };
  assert.throws(() => storageConfig(env));
  env.R2_ENDPOINT = 'https://example.r2.cloudflarestorage.com';
  assert.equal(storageConfig(env).bucket, 'bucket');
  assert.equal(parseArgs([]).apply, false);
  assert.throws(() => parseArgs(['--apply', '--dry-run']));
  assert.throws(() => parseArgs(['--drop']));
  assert.throws(() => requireFrozen(true, new Set()));
  requireFrozen(true, new Set(['--source-frozen']));
});
test('restore remaps namespaces, excludes sessions and never supplies drop/URI flags', () => {
  const args = restoreArgs({ source: { database: 'old' }, target: { database: 'cloud' } }, { target: 'config.yml', archive: 'backup.gz' });
  assert.ok(args.includes('--nsFrom=old.*')); assert.ok(args.includes('--nsTo=cloud.*'));
  assert.ok(args.includes('--nsExclude=old.refreshsessions')); assert.ok(args.includes('--stopOnError'));
  assert.equal(args.some(arg => arg.includes('mongodb') || arg === '--drop'), false);
});
test('target with any document blocks restore, including collections unrelated to the app', async () => {
  const db = { listCollections: () => ({ toArray: async () => [{ name: 'unknown', type: 'collection' }] }), collection: () => ({ findOne: async () => ({ _id: 1 }) }) };
  await assert.rejects(assertEmpty(db), /contains documents/);
  db.collection = () => ({ findOne: async () => null });
  await assertEmpty(db);
});
test('temporary secret config is removed after success and failure', async () => {
  const config = { sourceUri: 'mongodb://fake-user:secret@localhost/app', targetUri: 'mongodb+srv://fake:secret@cluster.mongodb.net/cloud' };
  let paths;
  await assert.rejects(temporaryConfigs(config, async files => {
    paths = files;
    assert.ok((await fs.readFile(files.source, 'utf8')).includes(config.sourceUri));
    throw new Error('fixture failure');
  }));
  await assert.rejects(fs.access(paths.source)); await assert.rejects(fs.access(paths.target));
  await temporaryConfigs(config, async files => { paths = files; });
  await assert.rejects(fs.access(paths.source));
});
test('subprocess failures do not expose provider output or URI', async () => {
  const spawnProcess = (name, args, options) => {
    assert.equal(options.shell, false);
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    queueMicrotask(() => { child.stderr.emit('data', Buffer.from('mongodb+srv://fake:secret@host')); child.emit('close', 1); });
    return child;
  };
  await assert.rejects(runTool('mongorestore', ['--config', 'temporary.yml'], { spawnProcess }), error => !error.message.includes('secret') && /failed/.test(error.message));
});
test('inventory matches Worker allowlist, excludes HTML/directories and scopes uploads', async () => fixture(async root => {
  await add(root, 'public/art/a.webp'); await add(root, 'public/art/SOURCES.md', 'credits');
  await add(root, 'frontend/public/films/a.mp4'); await add(root, 'frontend/public/films/xem-thu.html', 'preview');
  await add(root, '.local/uploads/owner.webp'); await add(root, '.local/qr/0123456789abcdef01234567.png');
  const assets = await inventory({ root });
  assert.equal(assets.files.length, 3);
  assert.ok(assets.skipped.includes('frontend/public/films/xem-thu.html'));
  const full = await inventory({ root, includeUploads: true }); assert.equal(full.files.length, 5);
  assertReferences(full, ['uploads/owner.webp']);
  assert.throws(() => assertReferences(assets, ['uploads/owner.webp']));
  for (const key of ['uploads/../secret.webp', 'art/%2e%2e.png', 'art/nested/file.png', 'qr/random.png']) assert.equal(validKey(key), false);
}));
test('sync dry-run never PUTs, apply verifies bytes/metadata, rerun skips matching objects', async () => fixture(async root => {
  await add(root, 'public/art/a.webp');
  const manifest = await inventory({ root }); const objects = new Map(); const methods = [];
  const client = { send: async command => {
    const type = command.constructor.name, data = command.input; methods.push(type);
    if (type === 'HeadObjectCommand') {
      if (!objects.has(data.Key)) throw Object.assign(new Error(), { name: 'NotFound' });
      return objects.get(data.Key);
    }
    if (type === 'PutObjectCommand') {
      assert.equal(await sha256([data.Body]), manifest.files[0].sha256);
      objects.set(data.Key, { ContentLength: data.Body.length, ContentType: data.ContentType, CacheControl: data.CacheControl, Metadata: data.Metadata });
      return {};
    }
    throw new Error('Unexpected mutation');
  } };
  assert.deepEqual(await sync(manifest, { client, bucket: 'fixture', root }), { unchanged: 0, upload: 1 });
  assert.equal(methods.includes('PutObjectCommand'), false);
  assert.deepEqual(await sync(manifest, { client, bucket: 'fixture', root, apply: true }), { unchanged: 0, upload: 1 });
  methods.length = 0;
  assert.deepEqual(await sync(manifest, { client, bucket: 'fixture', root, apply: true }), { unchanged: 1, upload: 0 });
  assert.equal(methods.includes('PutObjectCommand'), false);
}));
test('sync rejects files changed since inventory and never deletes remote objects', async () => fixture(async root => {
  await add(root, '.local/uploads/owner.webp');
  const manifest = await inventory({ root, includeUploads: true });
  await add(root, '.local/uploads/owner.webp', 'changed');
  const methods = [], client = { send: async command => { methods.push(command.constructor.name); throw Object.assign(new Error(), { name: 'NotFound' }); } };
  await assert.rejects(sync(manifest, { client, bucket: 'fixture', root, apply: true }), /changed/);
  assert.deepEqual(methods, ['HeadObjectCommand']);
  manifest.scope = 'assets-only';
  await assert.rejects(sync(manifest, { client, bucket: 'fixture', root }), /scope/);
}));
test('media verification detects corrupt bytes even when remote metadata looks correct', async () => fixture(async root => {
  await add(root, 'public/art/a.webp'); const manifest = await inventory({ root }); const file = manifest.files[0];
  const client = { send: async command => command.constructor.name === 'HeadObjectCommand'
    ? { ContentLength: file.size, ContentType: file.contentType, CacheControl: file.cacheControl, Metadata: { sha256: file.sha256 } }
    : { Body: [Buffer.from('corrupted')] } };
  await assert.rejects(verifyMedia(manifest, { client, bucket: 'fixture' }), /sample checksum/);
}));
test('snapshot comparison preserves BSON types and detects changed documents/index order', async () => {
  assert.equal(included('refreshsessions'), false); assert.equal(included('system.profile'), false);
  assert.equal(canonical({ a: 1, b: 2 }), canonical({ b: 2, a: 1 }));
  compareSnapshots({ accounts: { count: 2 } }, { accounts: { count: 2 } });
  assert.throws(() => compareSnapshots({ index: [['a', 1], ['b', 1]] }, { index: [['b', 1], ['a', 1]] }));
});
test('snapshot verifies an isolated real MongoDB copy without touching application databases', async () => {
  const mongo = client('mongodb://127.0.0.1:27017/?directConnection=true');
  const name = 'vcraft_deploy_test_' + randomUUID().replaceAll('-', '');
  const a = mongo.db(name + '_source'), b = mongo.db(name + '_target');
  try {
    await mongo.connect();
    await a.createCollection('accounts'); await b.createCollection('accounts');
    const records = [{ _id: 1, email: 'fixture@example.test', nested: { at: new Date('2026-01-01') } }];
    await a.collection('accounts').insertMany(records); await b.collection('accounts').insertMany(records);
    await a.collection('accounts').createIndex({ email: 1, _id: -1 }, { unique: true });
    await b.collection('accounts').createIndex({ email: 1, _id: -1 }, { unique: true });
    await a.collection('refreshsessions').insertOne({ secret: 'fixture' });
    const expected = await snapshot(a);
    compareSnapshots(expected, await snapshot(b));
    await b.collection('accounts').updateOne({ _id: 1 }, { $set: { email: 'changed@example.test' } });
    const changed = await snapshot(b);
    assert.throws(() => compareSnapshots(expected, changed), /verification failed/);
  } finally {
    // Names are generated here with a fixed test-only prefix, never read from env.
    if (name.startsWith('vcraft_deploy_test_')) await Promise.allSettled([a.dropDatabase(), b.dropDatabase()]);
    await mongo.close();
  }
});
