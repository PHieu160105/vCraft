import { ConfigService } from "@nestjs/config";
import { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { MetricsService } from "../../modules/metrics/metrics.service";
import { RedisClientService } from "../../modules/redis/redis-client.service";
import { RedisRateLimitStore } from "../../modules/redis/redis-rate-limit.store";
import { getClientIp, proxyOriginGuard } from "./proxy-origin";
import { requestLogging } from "./request-logging";

export function createRateLimiter(options: {
  bucket: string;
  windowMs: number;
  limit: number;
  message?: Record<string, string>;
  redis?: RedisClientService | null;
}) {
  const keyGenerator = (req: Parameters<typeof getClientIp>[0]) => ipKeyGenerator(getClientIp(req));
  const useRedis = Boolean(options.redis?.isConfigured());
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: true as const,
    legacyHeaders: false,
    keyGenerator,
    passOnStoreError: true,
    ...(options.message ? { message: options.message } : {}),
    ...(useRedis && options.redis ? { store: new RedisRateLimitStore(options.redis, options.bucket) } : {}),
  });
}

export function configureHttp(
  app: NestExpressApplication,
  config: ConfigService,
  deps: { metrics?: MetricsService | null; redis?: RedisClientService | null } = {},
) {
  const metrics = deps.metrics ?? null;
  const redis = deps.redis ?? null;

  if (metrics) {
    app.use((req: any, res: any, next: () => void) => {
      const started = performance.now();
      res.once("finish", () => {
        const route = typeof req.route?.path === "string" ? req.route.path : "unmatched";
        if (req.path !== "/metrics") {
          metrics.observeHttp(req.method, route, res.statusCode, (performance.now() - started) / 1000);
        }
      });
      next();
    });
  }
  app.use(requestLogging());
  app.use(proxyOriginGuard(config.get<string>("ORIGIN_SECRET", ""), config.get("NODE_ENV") === "production"));
  app.use(cookieParser());
  app.use(helmet({
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:", "https://lh3.googleusercontent.com",
        "https://tile.openstreetmap.org", "https://*.tile.openstreetmap.org", "https://*.tile.openstreetmap.fr"],
      connectSrc: ["'self'"], fontSrc: ["'self'", "data:"], mediaSrc: ["'self'", "blob:"],
      upgradeInsecureRequests: null,
    } },
  }));
  app.enableCors({
    origin: config.getOrThrow<string>("CORS_ORIGIN").split(",").map(value => value.trim()).filter(Boolean),
    credentials: true,
  });
  const strict = createRateLimiter({
    bucket: "auth-strict",
    windowMs: 15 * 60 * 1000,
    limit: 20,
    message: { message: "Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau 15 phút." },
    redis,
  });
  app.use("/api/v1/auth/login", strict);
  app.use("/api/v1/auth/register", strict);
  app.use("/api/v1/auth", createRateLimiter({
    bucket: "auth-general",
    windowMs: 15 * 60 * 1000,
    limit: 120,
    redis,
  }));
  app.setGlobalPrefix("api/v1", { exclude: ["metrics"] });
}
