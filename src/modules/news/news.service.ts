import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { role } from "../../common/authorization";
import { id, parse } from "../../common/validation";
import { Actor } from "../auth/interfaces/actor.interface";
import { newsInput } from "../news/dto/news.dto";
import { CacheService } from "../redis/cache.service";
@Injectable()
export class NewsService {
  constructor(
    @InjectModel("Bulletin")
    private readonly newsModel: Model<Record<string, any>>,
    @Optional() private readonly cache?: CacheService,
  ) {}
  list() {
    const load = () =>
      this.newsModel
        .find({ published: true })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
    return this.cache ? this.cache.getDirect("news", "news:list", 600, load) : load();
  }
  all(actor: Actor) {
    role(actor, "admin");
    return this.newsModel.find().sort({ createdAt: -1 }).lean();
  }
  async create(actor: Actor, body: unknown) {
    role(actor, "admin");
    const created = await this.newsModel.create({
      ...parse(newsInput, body),
      authorId: actor.id,
    });
    await this.cache?.del("news", "news:list");
    return created;
  }
  async edit(actor: Actor, key: string, body: unknown) {
    role(actor, "admin");
    const result = await this.newsModel.findByIdAndUpdate(
      parse(id, key),
      { $set: parse(newsInput, body) },
      { new: true },
    );
    if (!result) throw new NotFoundException();
    await this.cache?.del("news", "news:list");
    return result;
  }
  async remove(actor: Actor, key: string) {
    role(actor, "admin");
    const r = await this.newsModel.findByIdAndDelete(parse(id, key));
    if (!r) throw new NotFoundException();
    await this.cache?.del("news", "news:list");
    return { deleted: true };
  }
}
