import { Schema } from "mongoose";

export const WorkshopReviewModelName = "WorkshopReview";
export const WorkshopReviewSchema = new Schema(
  {
    workshopId: { type: String, required: true },
    authorId: { type: String, required: true },
    authorName: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, maxlength: 1000 },
  },
  { timestamps: true, strict: true },
);

WorkshopReviewSchema.index({ workshopId: 1, authorId: 1 }, { unique: true });
WorkshopReviewSchema.index({ workshopId: 1, createdAt: -1, _id: -1 });
