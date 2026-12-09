import type { ClientRateLimitInfo, Options, Store } from "express-rate-limit";
import { RedisClientService } from "./redis-client.service";

const INCREMENT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

export class RedisRateLimitStore implements Store {
  private windowMs = 15 * 60 * 1000;
  public readonly localKeys = false;
  public readonly prefix: string;

  constructor(
    private readonly redis: RedisClientService,
    bucket: string,
  ) {
    this.prefix = redis.prefixed(`rl:${bucket}:`);
  }

  init(options: Options) {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const fullKey = this.prefix + key;
    const [hits, ttlMs] = (await this.redis.execute(
      (client) => client.eval(INCREMENT_LUA, 1, fullKey, this.windowMs),
      "rateLimit:increment",
    )) as [number, number];
    return {
      totalHits: Number(hits),
      resetTime: new Date(Date.now() + Math.max(1000, Number(ttlMs))),
    };
  }

  async decrement(key: string): Promise<void> {
    const fullKey = this.prefix + key;
    try {
      await this.redis.execute(
        (client) =>
          client.eval(
            "local v = redis.call('GET', KEYS[1]); if v and tonumber(v) > 0 then redis.call('DECR', KEYS[1]) end; return 1",
            1,
            fullKey,
          ),
        "rateLimit:decrement",
      );
    } catch {
      // Best-effort decrement; never fail caller.
    }
  }

  async resetKey(key: string): Promise<void> {
    const fullKey = this.prefix + key;
    try {
      await this.redis.execute((client) => client.del(fullKey), "rateLimit:reset");
    } catch {
      // Best-effort reset.
    }
  }
}
