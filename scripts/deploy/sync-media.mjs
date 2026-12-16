import path from 'node:path';
import { WORK, cli, parseArgs, writeJson, DeploymentError } from './env.mjs';
import { inventory, r2Client, sync } from './media.mjs';

export async function syncMedia() {
  const { flags, apply } = parseArgs(process.argv.slice(2), ['--assets-only', '--include-uploads']);
  if (flags.has('--assets-only') === flags.has('--include-uploads')) throw new DeploymentError('Choose exactly one of --assets-only or --include-uploads');
  const manifest = await inventory({ includeUploads: flags.has('--include-uploads') });
  const file = path.join(WORK, 'media-' + manifest.scope + '.json');
  const storage = r2Client();
  try {
    await writeJson(file, manifest);
    const result = await sync(manifest, { ...storage, apply });
    if (apply) await writeJson(path.join(WORK, 'media-applied.json'), manifest);
    console.log(`${apply ? 'APPLY' : 'DRY RUN'}: ${result.unchanged} unchanged; ${result.upload} ${apply ? 'uploaded' : 'would upload'}; no remote objects deleted`);
    console.log('Manifest: ' + path.relative(process.cwd(), file));
  } finally { storage.client.destroy(); }
}
cli({ url: import.meta.url, run: syncMedia });
