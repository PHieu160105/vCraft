import { createHash } from 'node:crypto';
import { DeploymentError, canonical } from './env.mjs';

export function included(name) { return name !== 'refreshsessions' && !name.startsWith('system.'); }
export async function assertEmpty(db) {
  for (const { name, type } of await db.listCollections().toArray()) {
    if (type !== 'collection') throw new DeploymentError('Target contains a view or unsupported collection; choose a clean target');
    if (await db.collection(name).findOne({}, { projection: { _id: 1 } }))
      throw new DeploymentError('Target database contains documents. Nothing was cleared; use a new empty target or inspect existing data');
  }
}
export async function snapshot(db) {
  const result = {};
  const collections = (await db.listCollections().toArray()).filter(entry => included(entry.name)).sort((a, b) => a.name.localeCompare(b.name));
  for (const { name, type, options = {} } of collections) {
    if (type !== 'collection') throw new DeploymentError('Source has a view or unsupported collection; manual migration review required');
    const hash = createHash('sha256'); let count = 0;
    for await (const document of db.collection(name).find({}, { promoteValues: false, promoteLongs: false }).sort({ _id: 1 })) {
      hash.update(canonical(document) + '\n'); count++;
    }
    // Compound index field order is semantic: represent it as an ordered array.
    const indexes = (await db.collection(name).listIndexes().toArray()).map(({ ns, ...index }) =>
      ({ ...index, key: Object.entries(index.key) })).sort((a, b) => a.name.localeCompare(b.name));
    result[name] = { count, sha256: hash.digest('hex'), options, indexes };
  }
  return result;
}
export function compareSnapshots(expected, actual) {
  if (canonical(expected) !== canonical(actual)) throw new DeploymentError('Database verification failed: collection/count/BSON checksum/index/options differ');
  return true;
}
export async function compatible(source, target) {
  const [a, b] = await Promise.all([source.command({ buildInfo: 1 }), target.command({ buildInfo: 1 })]);
  if (a.version.split('.')[0] !== b.version.split('.')[0]) throw new DeploymentError('Source and target MongoDB major versions differ; review compatibility before restoring');
  return { source: a.version, target: b.version };
}
export async function mediaReferences(db) {
  const references = new Set();
  function visit(value) {
    if (typeof value === 'string' && /^\/(art|uploads|films|animation|qr)\//.test(value)) references.add(value.slice(1));
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object' && !Buffer.isBuffer(value)) Object.values(value).forEach(visit);
  }
  for (const entry of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (!included(entry.name)) continue;
    for await (const document of db.collection(entry.name).find()) visit(document);
  }
  return [...references].sort();
}
