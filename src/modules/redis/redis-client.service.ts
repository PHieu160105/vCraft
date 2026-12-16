import { Injectable, Logger, OnModuleDestroy, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import { MetricsService } from "../metrics/metrics.service";

export type RedisConnectionState = "connected" | "degraded" | "disabled";

export interface RedisCommandExecutor {
  status?: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: any[]): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  ping(): Promise<string>;
  connect?(): Promise<void>;
  quit?(): Promise<string>;
  disconnect?(): void;
}

const FAILURE_WINDOW_MS = 10_000;
const FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_MS = 30_000;

@Injectable()
export class RedisClientService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisClientService.name);
  private readonly prefix: string;
  private readonly cacheEnabledFlag: boolean;
  private client: RedisCommandExecutor | null = null;
  private state: RedisConnectionState = "disabled";
  private failureTimestamps: number[] = [];
  private circuitOpenUntil = 0;

  constructor(
    config: ConfigService,
    @Optional() private readonly metrics?: MetricsService,
    @Optional() customClient?: RedisCommandExecutor,
  ) {
    this.prefix = config.get<string>("REDIS_KEY_PREFIX", "vcraft:dev:");
    const url = config.get<string>("REDIS_URL", "").trim();
    this.cacheEnabledFlag = Boolean(config.get<boolean>("CACHE_ENABLED", Boolean(url)));

    if (customClient) {
      this.client = customClient;
      this.state = "connected";
      this.metrics?.setRedisState(true);
      return;
    }

    if (!url) {
      this.state = "disabled";
      this.metrics?.setRedisState(false);
      return;
    }

    const isTls = url.startsWith("rediss://");
    const redis = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      commandTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
      ...(isTls ? { tls: {} } : {}),
    });

    redis.on("ready", () => {
      this.state = "connected";
      this.failureTimestamps = [];
      this.circuitOpenUntil = 0;
      this.metrics?.setRedisState(true);
    });
    redis.on("close", () => {
      if (this.state !== "disabled") {
        this.state = "degraded";
        this.metrics?.setRedisState(false);
      }
    });
    redis.on("error", () => {
      // Never log raw error messages or connection strings that may contain credentials.
      this.recordFailure("connection");
    });

    this.client = redis;
    this.state = "degraded";
    redis.connect().catch(() => {
      this.recordFailure("initial-connect");
    });
  }

  getPrefix(): string {
    return this.prefix;
  }

  prefixed(key: string): string {
    return this.prefix + key;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  isCacheEnabled(): boolean {
    return this.client !== null && this.cacheEnabledFlag;
  }

  getState(): RedisConnectionState {
    if (!this.client) return "disabled";
    if (Date.now() < this.circuitOpenUntil) return "degraded";
    return this.state;
  }

  isAvailable(): boolean {
    if (!this.client) return false;
    const now = Date.now();
    if (now < this.circuitOpenUntil) return false;
    // Allow half-open recovery probe once circuit cooldown elapses.
    return this.state === "connected" || (this.circuitOpenUntil > 0 && now >= this.circuitOpenUntil);
  }

  private recordFailure(context: string) {
    const now = Date.now();
    this.state = "degraded";
    this.metrics?.setRedisState(false);
    this.failureTimestamps = this.failureTimestamps.filter((ts) => now - ts <= FAILURE_WINDOW_MS);
    this.failureTimestamps.push(now);
    if (this.failureTimestamps.length >= FAILURE_THRESHOLD && now >= this.circuitOpenUntil) {
      this.circuitOpenUntil = now + CIRCUIT_OPEN_MS;
      this.failureTimestamps = [];
      this.logger.warn(`Redis circuit breaker opened for ${CIRCUIT_OPEN_MS / 1000}s (${context}); falling back to MongoDB`);
    }
  }

  private recordSuccess() {
    if (this.state !== "connected" || this.circuitOpenUntil > 0) {
      this.state = "connected";
      this.circuitOpenUntil = 0;
      this.failureTimestamps = [];
      this.metrics?.setRedisState(true);
    }
  }

  async execute<T>(op: (client: RedisCommandExecutor) => Promise<T>, label: string): Promise<T> {
    if (!this.client || !this.isAvailable()) {
      throw new Error("Redis unavailable");
    }
    try {
      const result = await op(this.client);
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure(label);
      throw error;
    }
  }

  async onModuleDestroy() {
    if (!this.client) return;
    const current = this.client;
    this.client = null;
    this.state = "disabled";
    this.metrics?.setRedisState(false);
    try {
      if (current.quit) await current.quit();
      else current.disconnect?.();
    } catch {
      current.disconnect?.();
    }
  }
}
