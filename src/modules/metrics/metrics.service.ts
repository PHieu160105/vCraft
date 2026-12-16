import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export type CacheOutcome = "hit" | "miss" | "error" | "bypass";

@Injectable()
export class MetricsService {
  private readonly registry = new Registry();
  private readonly httpDuration: Histogram<string>;
  private readonly cacheRequests: Counter<string>;
  private readonly cacheInvalidations: Counter<string>;
  private readonly redisState: Gauge<string>;

  constructor(config: ConfigService) {
    if (config.get<string>("NODE_ENV") !== "test") {
      collectDefaultMetrics({ register: this.registry, prefix: "vcraft_nodejs_" });
    }
    this.httpDuration = new Histogram({
      name: "vcraft_http_request_duration_seconds",
      help: "HTTP request duration in seconds",
      labelNames: ["method", "route", "status_code"],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
      registers: [this.registry],
    });
    this.cacheRequests = new Counter({
      name: "vcraft_cache_requests_total",
      help: "Total cache lookup outcomes by domain",
      labelNames: ["domain", "outcome"],
      registers: [this.registry],
    });
    this.cacheInvalidations = new Counter({
      name: "vcraft_cache_invalidations_total",
      help: "Total cache invalidations triggered by mutations",
      labelNames: ["domain"],
      registers: [this.registry],
    });
    this.redisState = new Gauge({
      name: "vcraft_redis_state",
      help: "Redis connection state (1 = connected, 0 = degraded or disabled)",
      registers: [this.registry],
    });
    this.redisState.set(0);
  }

  observeHttp(method: string, route: string, statusCode: number, durationSeconds: number) {
    this.httpDuration.observe(
      { method, route, status_code: String(statusCode) },
      Math.max(0, durationSeconds),
    );
  }

  recordCache(domain: string, outcome: CacheOutcome) {
    this.cacheRequests.inc({ domain, outcome });
  }

  recordInvalidation(domain: string) {
    this.cacheInvalidations.inc({ domain });
  }

  setRedisState(connected: boolean) {
    this.redisState.set(connected ? 1 : 0);
  }

  contentType(): string {
    return this.registry.contentType;
  }

  async render(): Promise<string> {
    return this.registry.metrics();
  }
}
