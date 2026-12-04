import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OBJECT_STORAGE } from "./object-storage";
import { LocalObjectStorage } from "./local-object-storage";
import { R2ObjectStorage } from "./r2-object-storage";

@Module({
  providers: [{
    provide: OBJECT_STORAGE, inject: [ConfigService],
    useFactory: (config: ConfigService) => config.get("MEDIA_STORAGE") === "r2"
      ? new R2ObjectStorage(config) : new LocalObjectStorage(),
  }],
  exports: [OBJECT_STORAGE],
})
export class StorageModule {}
