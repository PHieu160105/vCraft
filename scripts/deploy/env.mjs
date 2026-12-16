import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
export const { MongoClient, BSON } = require('mongoose').mongo;
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const WORK = path.join(ROOT, '.local', 'deploy');
export class DeploymentError extends Error {}
export function requireValue(env, name) {
  const value = env[name]?.trim();
  if (!value || /<[^>]+>|TEN_USER|MAT_KHAU/.test(value)) throw new DeploymentError(`Missing or placeholder configuration: ${name}`);
  return value;
}
export function databaseUri(value, { atlas = false } = {}) {
  let uri;
  try { uri = new URL(value); } catch { throw new DeploymentError('Invalid MongoDB URI'); }
  const database = decodeURIComponent(uri.pathname.slice(1));
  if (!['mongodb:', 'mongodb+srv:'].includes(uri.protocol) || !/^[a-zA-Z0-9_-]+$/.test(database) ||
      /^(admin|config|local)$|test/i.test(database)) throw new DeploymentError('Specify a non-system, non-test database in the MongoDB URI');
  if (atlas && (uri.protocol !== 'mongodb+srv:' || !uri.hostname.endsWith('.mongodb.net')))
    throw new DeploymentError('TARGET_MONGODB_URI must point to MongoDB Atlas using mongodb+srv');
  return { database, host: uri.host.toLowerCase() };
}
export function databaseConfig(env = process.env) {
  const sourceUri = requireValue(env, 'SOURCE_MONGODB_URI');
  const targetUri = requireValue(env, 'TARGET_MONGODB_URI');
  const source = databaseUri(sourceUri);
  const target = databaseUri(targetUri, { atlas: true });
  if (source.host === target.host && source.database === target.database)
    throw new DeploymentError('Source and target must be different databases');
  return { sourceUri, targetUri, source, target };
}
export function storageConfig(env = process.env) {
  const endpoint = requireValue(env, 'R2_ENDPOINT');
  let url;
  try { url = new URL(endpoint); } catch { throw new DeploymentError('Invalid R2_ENDPOINT'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.r2.cloudflarestorage.com') ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password)
    throw new DeploymentError('R2_ENDPOINT must be the HTTPS S3 account endpoint without a bucket path');
  return { endpoint, bucket: requireValue(env, 'R2_BUCKET'), credentials: {
    accessKeyId: requireValue(env, 'R2_ACCESS_KEY_ID'), secretAccessKey: requireValue(env, 'R2_SECRET_ACCESS_KEY'),
  } };
}
export function parseArgs(args, allowed = []) {
  const flags = new Set(args);
  if (args.some(arg => !['--dry-run', '--apply', ...allowed].includes(arg))) throw new DeploymentError('Unknown command option');
  if (flags.has('--dry-run') && flags.has('--apply')) throw new DeploymentError('Choose --dry-run or --apply');
  return { flags, apply: flags.has('--apply') };
}
export function safeCode(error) { return String(error?.code || error?.name || 'UnknownError').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 70); }
export function cli(main) {
  if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === main.url) {
    main.run().catch(error => {
      console.error(error instanceof DeploymentError ? error.message : `Operation failed [${safeCode(error)}]. Credentials and provider details omitted.`);
      process.exitCode = 1;
    });
  }
}
export function client(uri) {
  return new MongoClient(uri, { serverSelectionTimeoutMS: 15000, connectTimeoutMS: 10000, socketTimeoutMS: 30000, appName: 'vcraft-migration' });
}
export async function withDatabases(config, action) {
  const source = client(config.sourceUri), target = client(config.targetUri);
  try { await Promise.all([source.connect(), target.connect()]); return await action(source.db(), target.db()); }
  finally { await Promise.allSettled([source.close(), target.close()]); }
}
export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}
export async function readJson(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
export function canonical(value) {
  function sorted(input) {
    if (Array.isArray(input)) return input.map(sorted);
    if (input && typeof input === 'object') return Object.fromEntries(Object.keys(input).sort().map(key => [key, sorted(input[key])]));
    return input;
  }
  return JSON.stringify(sorted(BSON.EJSON.serialize(value, { relaxed: false })));
}
export async function sha256(stream) {
  const hash = createHash('sha256');
  for await (const bytes of stream) hash.update(bytes);
  return hash.digest('hex');
}
export function runTool(name, args, { timeout = 30 * 60 * 1000, spawnProcess = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const executable = process.platform === 'win32' ? `${name}.exe` : name;
    const child = spawnProcess(executable, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new DeploymentError(`${name} timed out; inspect the saved backup and target before retrying`)); }, timeout);
    child.stdout?.on('data', chunk => { if (output.length < 4096) output += chunk.toString(); });
    child.stderr?.on('data', () => {}); // Tool errors may contain a URI: never forward them to logs.
    child.once('error', () => { clearTimeout(timer); reject(new DeploymentError(`${name} unavailable; install MongoDB Database Tools and add its bin directory to PATH`)); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new DeploymentError(`${name} failed (exit ${code}); backup is retained, target is not automatically cleared`));
    });
  });
}
export async function temporaryConfigs(config, action) {
  await fs.mkdir(WORK, { recursive: true, mode: 0o700 });
  const directory = await fs.mkdtemp(path.join(WORK, 'credentials-'));
  const source = path.join(directory, 'source.yml'), target = path.join(directory, 'target.yml');
  try {
    await fs.chmod(directory, 0o700);
    await fs.writeFile(source, `uri: ${JSON.stringify(config.sourceUri)}\n`, { mode: 0o600 });
    await fs.writeFile(target, `uri: ${JSON.stringify(config.targetUri)}\n`, { mode: 0o600 });
    return await action({ source, target });
  } finally {
    const relative = path.relative(WORK, directory);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) await fs.rm(directory, { recursive: true, force: true });
  }
}
