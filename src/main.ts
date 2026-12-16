import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { join } from "node:path";
import "reflect-metadata";
import { AppModule } from "./app.module";
import { configureHttp } from "./common/http/configure-http";
import { MetricsService } from "./modules/metrics/metrics.service";
import { RedisClientService } from "./modules/redis/redis-client.service";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);
  configureHttp(app, config, {
    metrics: app.get(MetricsService),
    redis: app.get(RedisClientService),
  });
  app.enableShutdownHooks();
  if (config.get("NODE_ENV") !== "production") {
    app.useStaticAssets(join(process.cwd(), "public", "art"), { prefix: "/art/" });
    app.useStaticAssets(join(process.cwd(), ".local", "uploads"), { prefix: "/uploads/" });
    app.useStaticAssets(join(process.cwd(), ".local", "qr"), { prefix: "/qr/" });
    app.useStaticAssets(join(process.cwd(), "frontend", "public", "films"), { prefix: "/films/" });
    app.useStaticAssets(join(process.cwd(), "frontend", "public", "animation"), { prefix: "/animation/" });
    app.useStaticAssets(join(process.cwd(), "frontend", "dist"));
    const doc = new DocumentBuilder().setTitle("vCraft · Đông Hồ API")
      .setDescription("Artisan studios, provenance, quotations and village administration.")
      .setVersion("1.0.0").addBearerAuth().build();
    SwaggerModule.setup("docs", app, SwaggerModule.createDocument(app, doc), { customJs: [], customCss: "" });
  }
  await app.listen(config.getOrThrow<number>("PORT"), config.getOrThrow<string>("HOST"));
}
bootstrap().catch(() => {
  // Lower-level providers already report sanitized errors. Never print raw connection strings.
  console.error("Startup failed. Check environment validation and provider configuration.");
  process.exit(1);
});
