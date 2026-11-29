import { Schema } from "mongoose";

export const RefreshSessionModelName = "RefreshSession";

export const RefreshSessionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedByHash: { type: String, default: null },
  },
  { timestamps: true, strict: true },
);

// Automatically clean up expired sessions in MongoDB
RefreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
