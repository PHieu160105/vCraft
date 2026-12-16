import { Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ObjectMetadata, ObjectStorage, validateWritableKey } from "./object-storage";

export class R2ObjectStorage implements ObjectStorage {
  private readonly logger = new Logger(R2ObjectStorage.name);
  private readonly bucket: string;
  private readonly client: Pick<S3Client, "send">;
  constructor(config: ConfigService, client?: Pick<S3Client, "send">) {
    this.bucket = config.getOrThrow<string>("R2_BUCKET");
    this.client = client ?? new S3Client({
      region: "auto", endpoint: config.getOrThrow<string>("R2_ENDPOINT"), maxAttempts: 2,
      credentials: {
        accessKeyId: config.getOrThrow<string>("R2_ACCESS_KEY_ID"),
        secretAccessKey: config.getOrThrow<string>("R2_SECRET_ACCESS_KEY"),
      },
      requestHandler: { connectionTimeout: 5000, requestTimeout: 10000 },
    });
  }
  async put(key: string, body: Buffer, metadata: ObjectMetadata) {
    validateWritableKey(key);
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.bucket, Key: key, Body: body, ContentType: metadata.contentType,
        CacheControl: metadata.cacheControl,
        Metadata: { sha256: metadata.sha256 ?? createHash("sha256").update(body).digest("hex") },
      }), { abortSignal: AbortSignal.timeout(20000) });
      return { key, contentType: metadata.contentType, size: body.length };
    } catch {
      this.logger.error("R2 upload failed for key=" + key);
      throw new ServiceUnavailableException("Chưa lưu được ảnh. Vui lòng thử lại.");
    }
  }
  async delete(key: string) {
    validateWritableKey(key);
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(20000) });
    } catch {
      this.logger.error("R2 cleanup failed for key=" + key);
      throw new ServiceUnavailableException("Không thể dọn tệp trên storage");
    }
  }
}
