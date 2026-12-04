export const OBJECT_STORAGE = Symbol("OBJECT_STORAGE");
export interface ObjectMetadata {
  contentType: string;
  cacheControl: string;
  sha256?: string;
}
export interface StoredObject { key: string; contentType: string; size: number }
export interface ObjectStorage {
  put(key: string, body: Buffer, metadata: ObjectMetadata): Promise<StoredObject>;
  delete(key: string): Promise<void>;
}
export function validateWritableKey(key: string): void {
  if (!/^(uploads\/[a-f0-9-]+\.webp|qr\/[a-f0-9]{24}\.png)$/.test(key))
    throw new Error("Invalid storage object key");
}
