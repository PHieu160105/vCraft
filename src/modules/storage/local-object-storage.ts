import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { ObjectMetadata, ObjectStorage, validateWritableKey } from "./object-storage";

export class LocalObjectStorage implements ObjectStorage {
  constructor(private readonly root = resolve(process.cwd(), ".local")) {}
  private path(key: string) {
    validateWritableKey(key);
    const target = resolve(this.root, key);
    if (!target.startsWith(resolve(this.root) + sep)) throw new Error("Invalid storage path");
    return target;
  }
  async put(key: string, body: Buffer, metadata: ObjectMetadata) {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
    return { key, contentType: metadata.contentType, size: body.length };
  }
  async delete(key: string) {
    try { await unlink(this.path(key)); }
    catch (error: any) { if (error.code !== "ENOENT") throw error; }
  }
}
