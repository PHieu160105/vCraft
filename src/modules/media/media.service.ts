import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { role } from "../../common/authorization";
import { Actor } from "../auth/interfaces/actor.interface";
import { OBJECT_STORAGE, ObjectStorage } from "../storage/object-storage";

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  constructor(
    @InjectModel("MediaAsset") private readonly assetsModel: Model<Record<string, any>>,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    config: ConfigService,
  ) {
    if (config.get("NODE_ENV") === "production") {
      sharp.concurrency(1);
      sharp.cache({ memory: 16, files: 0, items: 20 });
    }
  }
  async upload(actor: Actor, files: Express.Multer.File[]) {
    role(actor, "artisan", "admin");
    if (!files?.length || files.length > 8) throw new BadRequestException("Chọn từ 1 đến 8 ảnh");
    const created: { key: string; url: string }[] = [];
    try {
      for (const file of files) {
        let buffer: Buffer;
        try {
          if (file.buffer.length > 8 * 1024 * 1024) throw new Error();
          const input = sharp(file.buffer, { limitInputPixels: 40000000 });
          const meta = await input.metadata();
          if (!["jpeg", "png", "webp"].includes(meta.format || "") || (meta.pages && meta.pages > 1))
            throw new Error();
          buffer = await input.rotate().resize({
            width: 1600, height: 1600, fit: "inside", withoutEnlargement: true,
          }).webp({ quality: 82 }).toBuffer();
        } catch {
          throw new BadRequestException("Chỉ nhận ảnh JPEG, PNG, WebP tĩnh, tối đa 8 MB và 40 megapixel");
        }
        const key = "uploads/" + randomUUID() + ".webp";
        // A PUT may have committed even when its response times out.
        created.push({ key, url: "/" + key });
        await this.storage.put(key, buffer, {
          contentType: "image/webp", cacheControl: "public,max-age=31536000,immutable",
        });
      }
      await this.assetsModel.insertMany(created.map(({ url }) => ({ url, ownerId: actor.id })));
      return { urls: created.map(({ url }) => url) };
    } catch (error) {
      const cleanup = await Promise.allSettled([
        this.assetsModel.deleteMany({ ownerId: actor.id, url: { $in: created.map(({ url }) => url) } }).exec(),
        ...created.map(({ key }) => this.storage.delete(key)),
      ]);
      cleanup.forEach((result, index) => {
        if (result.status === "rejected")
          this.logger.error("Upload cleanup failed: " + (index === 0 ? "metadata" : created[index - 1].key));
      });
      throw error;
    }
  }
}
