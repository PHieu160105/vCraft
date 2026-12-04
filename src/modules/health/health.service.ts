import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";
import { ConfigService } from "@nestjs/config";
@Injectable()
export class HealthService {
  constructor(
    @InjectConnection()
    private readonly connection: Connection,
    private readonly config: ConfigService,
  ) {}
  async check() {
    try {
      if (!this.connection.db) throw new Error("Disconnected");
      await this.connection.db.admin().ping();
      return { status: "ok", database: "connected",
        commit: this.config.get<string>("RENDER_GIT_COMMIT") || this.config.get<string>("RELEASE_SHA") || "local" };
    } catch {
      throw new ServiceUnavailableException("Database unavailable");
    }
  }
}
