import { Global, Module } from "@nestjs/common";
import { CacheService } from "./cache.service";
import { RedisClientService } from "./redis-client.service";

@Global()
@Module({
  providers: [RedisClientService, CacheService],
  exports: [RedisClientService, CacheService],
})
export class RedisModule {}
