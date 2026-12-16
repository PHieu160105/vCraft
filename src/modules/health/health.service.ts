import { Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";
import { ConfigService } from "@nestjs/config";
import { RedisClientService } from "../redis/redis-client.service";
@Injectable()
export class HealthService {
  constructor(
    @InjectConnection()
    private readonly connection: Connection,
    private readonly config: ConfigService,
    @Optional() private readonly redis?: RedisClientService,
  ) {}
  async check() {
    try {
      if (!this.connection.db) throw new Error("Disconnected");
      await this.connection.db.admin().ping();
      return {
        status: "ok",
        database: "connected",
        redis: this.redis?.getState() ?? "disabled",
        cacheEnabled: this.redis?.isCacheEnabled() ?? false,
        commit: this.config.get<string>("RENDER_GIT_COMMIT") || this.config.get<string>("RELEASE_SHA") || "local",
      };
    } catch {
      throw new ServiceUnavailableException("Database unavailable");
    }
  }
}
