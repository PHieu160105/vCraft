import path from 'node:path';
import { WORK, cli, parseArgs, databaseConfig, client, writeJson, runTool, safeCode, DeploymentError } from './env.mjs';
import { assertEmpty, compatible, mediaReferences } from './database.mjs';
import { inventory, assertReferences, r2Client, ListObjectsV2Command } from './media.mjs';

export async function preflight() {
  parseArgs(process.argv.slice(2));
  const config = databaseConfig(), source = client(config.sourceUri), target = client(config.targetUri);
  const report = { checkedAt: new Date().toISOString(), checks: {}, missingMedia: [] };
  async function check(name, action) {
    try { report.checks[name] = { ok: true, result: await action() }; }
    catch (error) { report.checks[name] = { ok: false, error: error instanceof DeploymentError ? error.message : safeCode(error) }; }
  }
  try {
    await check('databaseTools', async () => { await runTool('mongodump', ['--version'], { timeout: 10000 }); await runTool('mongorestore', ['--version'], { timeout: 10000 }); return 'available'; });
    await check('source', async () => { await source.connect(); return { database: source.db().databaseName, collections: (await source.db().listCollections().toArray()).length }; });
    await check('target', async () => { await target.connect(); await assertEmpty(target.db()); return { database: target.db().databaseName, empty: true }; });
    if (report.checks.source.ok && report.checks.target.ok) await check('versions', () => compatible(source.db(), target.db()));
    const manifest = await inventory({ includeUploads: true });
    await writeJson(path.join(WORK, 'media-manifest.json'), manifest);
    await check('mediaSources', async () => {
      if (!report.checks.source.ok) throw new DeploymentError('Source unavailable; references cannot be verified');
      const references = await mediaReferences(source.db()), keys = new Set(manifest.files.map(file => file.key));
      report.missingMedia = references.filter(key => !keys.has(key));
      assertReferences(manifest, references);
      return { files: manifest.files.length, bytes: manifest.files.reduce((sum, file) => sum + file.size, 0), references: references.length };
    });
    await check('r2', async () => {
      const storage = r2Client();
      try { await storage.client.send(new ListObjectsV2Command({ Bucket: storage.bucket, MaxKeys: 1 }), { abortSignal: AbortSignal.timeout(30000) }); return 'read/list available; write not tested'; }
      finally { storage.client.destroy(); }
    });
    const ok = Object.values(report.checks).every(value => value.ok);
    await writeJson(path.join(WORK, 'preflight.json'), report);
    for (const [name, value] of Object.entries(report.checks)) console.log(`${name}: ${value.ok ? 'PASS' : 'FAIL - ' + value.error}`);
    console.log('Report: .local/deploy/preflight.json; no remote writes performed');
    if (!ok) process.exitCode = 1;
    return report;
  } finally { await Promise.allSettled([source.close(), target.close()]); }
}
cli({ url: import.meta.url, run: preflight });
