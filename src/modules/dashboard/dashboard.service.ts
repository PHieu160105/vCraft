import { ForbiddenException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { z } from "zod";
import { role } from "../../common/authorization";
import { parse } from "../../common/validation";
import { Actor } from "../auth/interfaces/actor.interface";

const querySchema = z.object({ days: z.enum(["7", "30", "90"]).default("30") }).strict();
const timezone = "Asia/Ho_Chi_Minh";
const dayMs = 86400000;
const labels: Record<string, string> = {
  sent: "Chờ chào giá", bidding: "Đang chào giá", accepted: "Chờ sản xuất",
  in_production: "Đang sản xuất", ready: "Chờ khách nhận", delivered: "Đã giao",
};
const vnDate = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);

// Use the first committed transition, not updatedAt: editing a bid or saving a
// private journal must never inflate the activity chart.
const firstTransition = (status: string) => ({ $min: { $map: {
  input: { $filter: { input: { $ifNull: ["$history", []] }, as: "h", cond: { $eq: ["$$h.status", status] } } },
  as: "h", in: "$$h.at",
} } });

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel("Quotation") private readonly quotes: Model<Record<string, any>>,
    @InjectModel("Studio") private readonly studios: Model<Record<string, any>>,
    @InjectModel("Artwork") private readonly artworks: Model<Record<string, any>>,
    @InjectModel("Batch") private readonly batches: Model<Record<string, any>>,
  ) {}

  async overview(actor: Actor, input: unknown) {
    role(actor, "admin", "artisan");
    const days = Number(parse(querySchema, input).days);
    const now = new Date();
    const today = vnDate(now);
    const start = new Date(new Date(`${today}T00:00:00+07:00`).getTime() - (days - 1) * dayMs);
    const end = new Date(new Date(`${today}T00:00:00+07:00`).getTime() + dayMs);
    const soon = vnDate(new Date(now.getTime() + 7 * dayMs));
    const artisan = actor.role === "artisan";
    const studio = artisan ? await this.studios.findOne({ ownerId: actor.id }).select("_id name").lean() : null;
    if (artisan && !studio) throw new ForbiddenException("Chưa có hồ sơ xưởng");
    const studioId = studio ? String(studio._id) : null;

    const filter: any = { status: { $in: ["sent", "bidding", "accepted", "in_production", "delivered"] } };
    if (artisan) filter.$or = [
      { recipients: studioId }, { targetWorkshopId: studioId }, { "allocations.workshopId": studioId },
    ];
    const pipeline: any[] = [{ $match: filter }, { $set: {
      sentAt: firstTransition("sent"), deliveredAt: firstTransition("delivered"),
      ...(artisan ? {
        own: { $arrayElemAt: [{ $filter: { input: { $ifNull: ["$allocations", []] }, as: "a", cond: { $eq: ["$$a.workshopId", studioId] } } }, 0] },
        hasBid: { $in: [studioId, { $ifNull: ["$bids.workshopId", []] }] },
      } : {}),
    } }];
    pipeline.push({ $set: { stage: artisan ? { $switch: { branches: [
      { case: { $and: [{ $eq: ["$status", "delivered"] }, { $eq: ["$own.workshopId", studioId] }] }, then: "delivered" },
      ...["ready", "in_production", "accepted"].map(status => ({ case: { $eq: ["$own.status", status] }, then: status })),
      { case: { $in: ["$status", ["sent", "bidding"]] }, then: { $cond: ["$hasBid", "bidding", "sent"] } },
    ], default: "other" } } : "$status" } });

    const projection = { _id: 0, id: { $toString: "$_id" }, title: 1, status: "$stage", deadline: 1,
      quantity: artisan ? { $ifNull: ["$own.quantity", "$quantity"] } : "$quantity", updatedAt: 1 };
    const pendingProduction = artisan ? { stage: { $in: ["accepted", "in_production"] } } : {
      stage: { $in: ["accepted", "in_production"] },
      allocations: { $elemMatch: { status: { $in: ["accepted", "in_production"] } } },
    };
    const needsBid = { stage: "sent", deadline: { $gte: today } };
    const dateGroup = (field: string): any[] => [
      { $match: { [field]: { $gte: start, $lt: end } } },
      { $group: { _id: { $dateToString: { date: `$${field}`, format: "%Y-%m-%d", timezone } }, count: { $sum: 1 } } },
    ];
    pipeline.push({ $facet: {
      states: [{ $match: { stage: { $ne: "other" } } }, { $group: { _id: "$stage", count: { $sum: 1 } } }],
      received: dateGroup("sentAt"),
      delivered: artisan ? [{ $match: { _id: { $in: [] } } }] : dateGroup("deliveredAt"),
      recent: [{ $match: { stage: { $in: artisan ? ["accepted", "in_production", "ready", "delivered"] : Object.keys(labels) } } },
        { $sort: { updatedAt: -1, _id: -1 } }, { $limit: 6 }, { $project: projection }],
      attention: [
        { $match: { $or: [
          { ...pendingProduction, deadline: { $lte: soon, $regex: /^\d{4}-\d{2}-\d{2}$/ } },
          ...(artisan ? [needsBid, { stage: "accepted" }] : []),
        ] } },
        { $set: { priority: { $switch: { branches: [
          { case: { $and: [{ $in: ["$stage", ["accepted", "in_production"]] }, { $lt: ["$deadline", today] }] }, then: 0 },
          { case: { $and: [{ $in: ["$stage", ["accepted", "in_production"]] }, { $lte: ["$deadline", soon] }] }, then: 1 },
          { case: { $eq: ["$stage", "accepted"] }, then: 2 },
        ], default: 3 } } } },
        { $sort: { priority: 1, deadline: 1, _id: 1 } }, { $limit: 6 },
        { $project: { ...projection, priority: 1 } },
      ],
      unanswered: artisan ? [{ $match: needsBid }, { $count: "count" }] : [{ $match: { _id: { $in: [] } } }],
    } });

    const [summary, pendingArtworks, approvedStudios, pendingStudios, completed] = await Promise.all([
      this.quotes.aggregate(pipeline).then(rows => rows[0]),
      artisan ? Promise.resolve(0) : this.artworks.countDocuments({ type: "custom", approvalStatus: "pending" }),
      artisan ? Promise.resolve(0) : this.studios.countDocuments({ approved: true }),
      artisan ? Promise.resolve(0) : this.studios.countDocuments({ approved: false }),
      artisan ? this.completedBatches(studioId!, start, end) : Promise.resolve([]),
    ]);
    const counts = Object.fromEntries(summary.states.map((entry: any) => [entry._id, entry.count]));
    const count = (key: string): number => Number(counts[key] || 0);
    const metrics = artisan ? [
      { key: "unanswered", label: "Chờ chào giá", value: summary.unanswered[0]?.count || 0, tab: "quotes" },
      { key: "accepted", label: "Chờ bắt đầu", value: count("accepted"), tab: "quotes" },
      { key: "production", label: "Đang sản xuất", value: count("in_production"), tab: "quotes" },
      { key: "ready", label: "Chờ khách nhận", value: count("ready"), tab: "quotes" },
    ] : [
      { key: "active", label: "Đơn đang xử lý", value: ["sent", "bidding", "accepted", "in_production"].reduce((n, s) => n + count(s), 0), tab: "quotes" },
      { key: "production", label: "Đang sản xuất", value: count("in_production"), tab: "quotes" },
      { key: "pending", label: "Tranh chờ duyệt", value: pendingArtworks, tab: "artworks" },
      { key: "studios", label: "Xưởng đã duyệt", value: approvedStudios, tab: "artisans" },
    ];
    const received = new Map(summary.received.map((entry: any) => [entry._id, entry.count]));
    const finished = new Map((artisan ? completed : summary.delivered).map((entry: any) => [entry._id, entry.count]));
    return {
      role: actor.role, generatedAt: now.toISOString(), workshopName: studio?.name || null,
      period: { days, start: vnDate(start), end: today, timezone }, metrics,
      trend: Array.from({ length: days }, (_, i) => {
        const date = vnDate(new Date(start.getTime() + i * dayMs));
        return { date, received: received.get(date) || 0, completed: finished.get(date) || 0 };
      }),
      statusBreakdown: Object.entries(labels).filter(([key]) => artisan || key !== "ready")
        .map(([key, label]) => ({ key, label: !artisan && key === "sent" ? "Đã gửi tới xưởng" : artisan && key === "bidding" ? "Đã chào giá" : label, value: count(key) })),
      attention: summary.attention.map((entry: any) => ({ ...entry,
        reason: ["Quá hạn sản xuất", "Sắp đến hạn", "Chờ bắt đầu", "Chờ chào giá"][entry.priority],
      })),
      pending: artisan ? [] : [
        { label: "Tranh độc bản chờ duyệt", count: pendingArtworks, tab: "artworks" },
        { label: "Xưởng chờ duyệt", count: pendingStudios, tab: "artisans" },
      ],
      recentOrders: summary.recent,
    };
  }

  private completedBatches(studioId: string, start: Date, end: Date) {
    return this.batches.aggregate([
      { $match: { workshopId: studioId, quoteId: { $type: "string" }, createdAt: { $gte: start, $lt: end } } },
      { $lookup: { from: this.quotes.collection.name, let: {
        q: { $convert: { input: "$quoteId", to: "objectId", onError: null, onNull: null } }, b: { $toString: "$_id" },
      }, pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$q"] } } },
        { $match: { $expr: { $gt: [{ $size: { $filter: {
          input: { $ifNull: ["$allocations", []] }, as: "a", cond: { $and: [
            { $eq: ["$$a.workshopId", studioId] }, { $eq: ["$$a.batchId", "$$b"] }, { $eq: ["$$a.status", "ready"] },
          ] },
        } } }, 0] } } }, { $project: { _id: 1 } },
      ], as: "linked" } },
      { $match: { "linked.0": { $exists: true } } },
      { $group: { _id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d", timezone } }, count: { $sum: 1 } } },
    ]);
  }
}
