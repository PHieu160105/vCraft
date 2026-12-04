import path from 'node:path';
import { createReadStream } from 'node:fs';
import { WORK, cli, parseArgs, databaseConfig, withDatabases, writeJson, runTool, temporaryConfigs, sha256, DeploymentError } from './env.mjs';
import { snapshot, compareSnapshots, assertEmpty, compatible, mediaReferences } from './database.mjs';
import { inventory, assertReferences } from './media.mjs';

export function requireFrozen(apply, flags) {
  if (apply && !flags.has('--source-frozen')) throw new DeploymentError('Stop all source writers, keep MongoDB running, then explicitly add --source-frozen');
}
export function restoreArgs(config, files) {
  return ['--config', files.target, '--archive=' + files.archive, '--gzip', '--stopOnError',
    '--nsInclude=' + config.source.database + '.*', '--nsExclude=' + config.source.database + '.refreshsessions',
    '--nsFrom=' + config.source.database + '.*', '--nsTo=' + config.target.database + '.*'];
}
export async function migrate() {
  const { apply, flags } = parseArgs(process.argv.slice(2), ['--source-frozen']);
  requireFrozen(apply, flags);
  const config = databaseConfig();
  await runTool('mongodump', ['--version'], { timeout: 10000 });
  await runTool('mongorestore', ['--version'], { timeout: 10000 });
  await withDatabases(config, async (source, target) => {
    await assertEmpty(target);
    const versions = await compatible(source, target);
    assertReferences(await inventory({ includeUploads: true }), await mediaReferences(source));
    const expected = await snapshot(source);
    if (!apply) { console.log(`DRY RUN: ${Object.keys(expected).length} business collections; target empty; no backup/restore executed`); return; }
    const directory = path.join(WORK, 'backup-' + new Date().toISOString().replace(/[:.]/g, '-'));
    const archive = path.join(directory, 'database.archive.gz');
    const report = { version: 1, createdAt: new Date().toISOString(), sourceDatabase: config.source.database,
      targetDatabase: config.target.database, versions, excluded: ['refreshsessions'], expected, status: 'backup-started' };
    const file = path.join(directory, 'manifest.json');
    await writeJson(file, report);
    await temporaryConfigs(config, async files => {
      // Backup is complete, including sessions. Only the restore excludes refreshsessions.
      await runTool('mongodump', ['--config', files.source, '--db', config.source.database, '--archive=' + archive, '--gzip']);
      report.archiveSha256 = await sha256(createReadStream(archive));
      report.status = 'backup-complete'; await writeJson(file, report);
      compareSnapshots(expected, await snapshot(source));
      await assertEmpty(target); // Recheck immediately before the first remote write.
      await runTool('mongorestore', restoreArgs(config, { ...files, archive }));
      compareSnapshots(expected, await snapshot(target));
      compareSnapshots(expected, await snapshot(source));
    });
    report.status = 'verified'; await writeJson(file, report);
    await writeJson(path.join(WORK, 'migration.json'), { backup: path.relative(WORK, file).replaceAll('\\', '/') });
    console.log('Database restored and BSON/count/index/options verified. Backup: ' + path.relative(process.cwd(), directory));
  });
}
cli({ url: import.meta.url, run: migrate });
