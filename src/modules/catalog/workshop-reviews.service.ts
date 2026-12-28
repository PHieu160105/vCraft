import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { z } from "zod";
import { id, parse, text } from "../../common/validation";
import { Actor } from "../auth/interfaces/actor.interface";
import { StudioModelName } from "./schemas/workshops.schema";
import { WorkshopReviewModelName } from "./schemas/workshop-review.schema";

const PAGE_SIZE = 6;
const pageSchema = z.coerce.number().int().min(1).max(100000);
const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: text(1000),
});
const publicFields = { _id: 1, authorName: 1, rating: 1, comment: 1, createdAt: 1 };

@Injectable()
export class WorkshopReviewsService {
  constructor(
    @InjectModel(StudioModelName) private readonly studios: Model<Record<string, unknown>>,
    @InjectModel(WorkshopReviewModelName) private readonly reviews: Model<Record<string, unknown>>,
  ) {}

  private async getWorkshopId(key: string) {
    const workshop = await this.studios.exists({ _id: parse(id, key), approved: true });
    if (!workshop) throw new NotFoundException("Không tìm thấy xưởng");
    return String(workshop._id);
  }

  async list(key: string, pageValue: unknown) {
    const workshopId = await this.getWorkshopId(key);
    const page = parse(pageSchema, pageValue ?? 1);
    const [result] = await this.reviews.aggregate([
      { $match: { workshopId } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $facet: {
        items: [
          { $skip: (page - 1) * PAGE_SIZE },
          { $limit: PAGE_SIZE },
          { $project: publicFields },
        ],
        summary: [{ $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } }],
      } },
    ]);
    const summary = result.summary[0];
    const total = summary?.count ?? 0;
    return {
      items: result.items,
      total,
      average: summary?.average ?? null,
      pages: Math.ceil(total / PAGE_SIZE),
    };
  }

  async create(key: string, actor: Actor, body: unknown) {
    const workshopId = await this.getWorkshopId(key);
    const review = parse(reviewSchema, body);
    await this.reviews.init();
    try {
      await this.reviews.create({
        workshopId,
        authorId: actor.id,
        authorName: actor.name,
        ...review,
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
        throw new ConflictException("Bạn đã đánh giá xưởng này.");
      }
      throw error;
    }
    return { saved: true };
  }
}
