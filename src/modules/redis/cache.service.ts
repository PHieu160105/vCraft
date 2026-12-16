import { Injectable, Optional } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { MetricsService } from "../metrics/metrics.service";
import { RedisClientService } from "./redis-client.service";

// Atomic 1-RTT read: fetches current domain version (initializing if absent)
// and reads the matching versioned payload in one round-trip.
const GET_VERSIONED_LUA = `
local ver = redis.call('GET', KEYS[1])
if not ver then
  ver = ARGV[1]
  redis.call('SET', KEYS[1], ver)
end
local val = redis.call('GET', ARGV[2] .. ver .. ':' .. ARGV[3])
return {ver, val}
`;

export function hashCacheQuery(params: Record<string, unknown>): string {
  const normalized = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined && params[k] !== "" && params[k] !== null)
    .map((k) => `${k}=${String(params[k])}`)
    .join("&");
  return createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

function nextVersionToken(): string {
  return `${Date.now()}-${randomBytes(3).toString("hex")}`;
}

@Injectable()
export class CacheService {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly redis: RedisClientService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  private runSingleFlight<T>(flightKey: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(flightKey) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = task().finally(() => {
      if (this.inFlight.get(flightKey) === promise) {
        this.inFlight.delete(flightKey);
      }
    });
    this.inFlight.set(flightKey, promise);
    return promise;
  }

  async getVersioned<T>(
    domain: string,
    suffix: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.redis.isCacheEnabled() || !this.redis.isAvailable()) {
      this.metrics?.recordCache(domain, "bypass");
      return loader();
    }

    const versionKey = this.redis.prefixed(`ver:${domain}`);
    const dataPrefix = this.redis.prefixed(`${domain}:v`);
    let version: string;

    try {
      const response = (await this.redis.execute(
        (client) =>
          client.eval(GET_VERSIONED_LUA, 1, versionKey, nextVersionToken(), dataPrefix, suffix),
        `getVersioned:${domain}`,
      )) as [string, string | null];
      version = String(response[0]);
      if (typeof response[1] === "string") {
        this.metrics?.recordCache(domain, "hit");
        return JSON.parse(response[1]) as T;
      }
    } catch {
      this.metrics?.recordCache(domain, "error");
      return loader();
    }

    // Cache MISS: coalesce concurrent loaders for the exact (domain, version, suffix) tuple.
    // Storing under the version observed BEFORE loader() prevents a concurrent write from being overwritten by stale data.
    const fullDataKey = `${dataPrefix}${version}:${suffix}`;
    return this.runSingleFlight(fullDataKey, async () => {
      this.metrics?.recordCache(domain, "miss");
      const value = await loader();
      try {
        const serialized = JSON.stringify(value);
        await this.redis.execute(
          (client) => client.set(fullDataKey, serialized, "EX", ttlSeconds),
          `setVersioned:${domain}`,
        );
      } catch {
        this.metrics?.recordCache(domain, "error");
      }
      return value;
    });
  }

  async getDirect<T>(
    domain: string,
    keySuffix: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.redis.isCacheEnabled() || !this.redis.isAvailable()) {
      this.metrics?.recordCache(domain, "bypass");
      return loader();
    }

    const fullKey = this.redis.prefixed(keySuffix);
    try {
      const cached = await this.redis.execute((client) => client.get(fullKey), `getDirect:${domain}`);
      if (typeof cached === "string") {
        this.metrics?.recordCache(domain, "hit");
        return JSON.parse(cached) as T;
      }
    } catch {
      this.metrics?.recordCache(domain, "error");
      return loader();
    }

    return this.runSingleFlight(fullKey, async () => {
      this.metrics?.recordCache(domain, "miss");
      const value = await loader();
      try {
        const serialized = JSON.stringify(value);
        await this.redis.execute(
          (client) => client.set(fullKey, serialized, "EX", ttlSeconds),
          `setDirect:${domain}`,
        );
      } catch {
        this.metrics?.recordCache(domain, "error");
      }
      return value;
    });
  }

  async bumpVersion(domain: string): Promise<void> {
    if (!this.redis.isConfigured() || !this.redis.isAvailable()) return;
    const versionKey = this.redis.prefixed(`ver:${domain}`);
    try {
      // Stored without TTL so volatile-lru never evicts version markers.
      await this.redis.execute(
        (client) => client.set(versionKey, nextVersionToken()),
        `bumpVersion:${domain}`,
      );
      this.metrics?.recordInvalidation(domain);
    } catch {
      this.metrics?.recordCache(domain, "error");
    }
  }

  async del(domain: string, keySuffix: string): Promise<void> {
    if (!this.redis.isConfigured() || !this.redis.isAvailable()) return;
    const fullKey = this.redis.prefixed(keySuffix);
    try {
      await this.redis.execute((client) => client.del(fullKey), `del:${domain}`);
      this.metrics?.recordInvalidation(domain);
    } catch {
      this.metrics?.recordCache(domain, "error");
    }
  }
}
