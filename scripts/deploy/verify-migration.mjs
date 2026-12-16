import path from 'node:path';
import { createReadStream } from 'node:fs';
import { WORK, cli, parseArgs, databaseConfig, withDatabases, readJson, writeJson, sha256, DeploymentError } from './env.mjs';
import { snapshot, compareSnapshots, mediaReferences } from './database.mjs';
import { assertReferences, r2Client, verifyMedia } from './media.mjs';

export async function verify() {
  parseArgs(process.argv.slice(2));
  const pointer = await readJson(path.join(WORK, 'migration.json'));
  const manifestPath = path.resolve(WORK, pointer.backup);
  if (path.relative(WORK, manifestPath).startsWith('..')) throw new DeploymentError('Invalid backup manifest path');
  const backup = await readJson(manifestPath);
  const archive = path.join(path.dirname(manifestPath), 'database.archive.gz');
  if (await sha256(createReadStream(archive)) !== backup.archiveSha256) throw new DeploymentError('Backup archive checksum differs');
  const config = databaseConfig();
  if (backup.sourceDatabase !== config.source.database || backup.targetDatabase !== config.target.database) throw new DeploymentError('Configured databases differ from the completed migration');
  const media = await readJson(path.join(WORK, 'media-applied.json'));
  if (media.scope !== 'include-uploads') throw new DeploymentError('Full migration requires an include-uploads media manifest');
  await withDatabases(config, async (source, target) => {
    compareSnapshots(backup.expected, await snapshot(target));
    assertReferences(media, await mediaReferences(target));
  });
  const storage = r2Client();
  try {
    const result = await verifyMedia(media, storage);
    await writeJson(path.join(WORK, 'verification.json'), { verifiedAt: new Date().toISOString(), database: 'matches backup', media: result });
    console.log(`PASS: database matches backup; ${result.verified} objects checked; ${result.downloadedSamples} byte-checksum samples downloaded`);
  } finally { storage.client.destroy(); }
}
cli({ url: import.meta.url, run: verify });
