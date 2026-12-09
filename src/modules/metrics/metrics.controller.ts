import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "node:crypto";
import { Request, Response } from "express";
import { MetricsService } from "./metrics.service";

@Controller("metrics")
export class MetricsController {
  private readonly production: boolean;
  private readonly tokenDigest: Buffer | null;

  constructor(
    private readonly metrics: MetricsService,
    config: ConfigService,
  ) {
    this.production = config.get<string>("NODE_ENV") === "production";
    const token = config.get<string>("METRICS_TOKEN", "").trim();
    this.tokenDigest = token ? createHash("sha256").update(token).digest() : null;
  }

  @Get()
  async scrape(@Req() req: Request, @Res() res: Response) {
    if (this.production && !this.tokenDigest) {
      throw new NotFoundException();
    }
    if (this.tokenDigest) {
      const header = req.headers.authorization || "";
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (
        !match ||
        !timingSafeEqual(
          this.tokenDigest,
          createHash("sha256").update(match[1].trim()).digest(),
        )
      ) {
        throw new ForbiddenException("Invalid metrics credentials");
      }
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", this.metrics.contentType());
    res.send(await this.metrics.render());
  }
}
