import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, DeploymentError, sha256, storageConfig } from './env.mjs';
const require = createRequire(import.meta.url);
export const { S3Client, HeadObjectCommand, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', json: 'application/json; charset=utf-8', md: 'text/plain; charset=utf-8' };
export function validKey(key) {
  const match = /^(art|uploads|films|animation|qr)\/([a-zA-Z0-9][a-zA-Z0-9_.-]*)$/.exec(key);
  if (!match) return false;
  const [, prefix, name] = match, ext = name.split('.').at(-1).toLowerCase();
  return prefix === 'art' ? /^(jpg|jpeg|png|webp|svg)$/.test(ext) || name === 'SOURCES.md'
    : prefix === 'uploads' ? ext === 'webp'
    : prefix === 'qr' ? /^[a-f0-9]{24}\.png$/.test(name)
    : prefix === 'films' ? /^(mp4|svg)$/.test(ext) : /^(png|webp|json)$/.test(ext);
}
export function r2Client(env = process.env) {
  const config = storageConfig(env);
  return { bucket: config.bucket, client: new S3Client({ ...config, region: 'auto', maxAttempts: 2,
    requestHandler: { connectionTimeout: 5000, requestTimeout: 20000 } }) };
}
export async function inventory({ root = ROOT, includeUploads = false } = {}) {
  const sources = [['public/art', 'art'], ['frontend/public/films', 'films'], ['frontend/public/animation', 'animation']];
  if (includeUploads) sources.push(['.local/uploads', 'uploads'], ['.local/qr', 'qr']);
  const files = [], skipped = [];
  for (const [directory, prefix] of sources) {
    let entries;
    try { entries = await fs.readdir(path.join(root, directory), { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const entry of entries) {
      const relative = path.posix.join(directory, entry.name), key = prefix + '/' + entry.name;
      if (entry.isSymbolicLink()) throw new DeploymentError('Symlink in media source is not supported');
      if (!entry.isFile() || !validKey(key)) { skipped.push(relative); continue; }
      const source = path.join(root, relative), stat = await fs.stat(source);
      files.push({ key, source: relative, size: stat.size, sha256: await sha256(createReadStream(source)),
        contentType: TYPES[entry.name.split('.').at(-1).toLowerCase()],
        cacheControl: prefix === 'uploads' ? 'public,max-age=31536000,immutable' : prefix === 'qr' ? 'public,max-age=3600' : 'public,max-age=3600,s-maxage=86400' });
    }
  }
  return { version: 1, scope: includeUploads ? 'include-uploads' : 'assets-only', files: files.sort((a, b) => a.key.localeCompare(b.key)), skipped: skipped.sort() };
}
export function assertReferences(manifest, references) {
  const keys = new Set(manifest.files.map(file => file.key));
  const missing = references.filter(key => !validKey(key) || !keys.has(key));
  if (missing.length) throw new DeploymentError(`Referenced media missing or unsupported (${missing.length}); inspect preflight report before migration`);
}
export async function head(client, bucket, key) {
  try { return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(30000) }); }
  catch (error) {
    if (error.$metadata?.httpStatusCode === 404 || ['NotFound', 'NoSuchKey'].includes(error.name)) return null;
    throw error;
  }
}
export function sameObject(remote, file) {
  return Boolean(remote && remote.ContentLength === file.size && remote.ContentType === file.contentType && remote.Metadata?.sha256 === file.sha256 && remote.CacheControl === file.cacheControl);
}
export async function sync(manifest, { client, bucket, root = ROOT, apply = false } = {}) {
  const results = { unchanged: 0, upload: 0 };
  for (const file of manifest.files) {
    if (!validKey(file.key) || (manifest.scope === 'assets-only' && /^(uploads|qr)\//.test(file.key))) throw new DeploymentError('Invalid media manifest scope/key');
    const source = path.resolve(root, file.source), relative = path.relative(root, source);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new DeploymentError('Media source escapes workspace');
    if (sameObject(await head(client, bucket, file.key), file)) { results.unchanged++; continue; }
    results.upload++;
    if (!apply) continue;
    const stat = await fs.stat(source);
    if (stat.size !== file.size || await sha256(createReadStream(source)) !== file.sha256) throw new DeploymentError('Media changed after inventory; regenerate manifest before uploading');
    // Buffer one file at a time so retrying a fixed PUT cannot replay a consumed stream.
    const real = await fs.realpath(source), realRoot = await fs.realpath(root);
    const realRelative = path.relative(realRoot, real);
    if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) throw new DeploymentError('Media symlink escapes workspace');
    const body = await fs.readFile(source);
    if (body.length !== file.size || await sha256([body]) !== file.sha256) throw new DeploymentError('Media changed before upload');
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: file.key, Body: body, ContentType: file.contentType,
      CacheControl: file.cacheControl, Metadata: { sha256: file.sha256 } }), { abortSignal: AbortSignal.timeout(120000) });
    if (!sameObject(await head(client, bucket, file.key), file)) throw new DeploymentError('Uploaded media metadata verification failed');
  }
  return results;
}
export async function verifyMedia(manifest, { client, bucket } = {}) {
  const sampled = new Set();
  for (const file of manifest.files) {
    if (!validKey(file.key) || !sameObject(await head(client, bucket, file.key), file)) throw new DeploymentError('Remote media missing or checksum/size/type/cache metadata differ');
    const prefix = file.key.split('/')[0];
    if (!sampled.has(prefix)) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: file.key }), { abortSignal: AbortSignal.timeout(120000) });
      if (!result.Body || await sha256(result.Body) !== file.sha256) throw new DeploymentError('Downloaded media sample checksum differs');
      sampled.add(prefix);
    }
  }
  return { verified: manifest.files.length, downloadedSamples: sampled.size };
}
