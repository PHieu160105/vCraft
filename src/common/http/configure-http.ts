import { ConfigService } from "@nestjs/config";
import { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { getClientIp, proxyOriginGuard } from "./proxy-origin";
import { requestLogging } from "./request-logging";

export function configureHttp(app: NestExpressApplication, config: ConfigService) {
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
  const keyGenerator = (req: Parameters<typeof getClientIp>[0]) => ipKeyGenerator(getClientIp(req));
  const options = {
    windowMs: 15 * 60 * 1000, standardHeaders: true as const, legacyHeaders: false, keyGenerator,
  };
  const strict = rateLimit({ ...options, limit: 20,
    message: { message: "Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau 15 phút." } });
  app.use("/api/v1/auth/login", strict);
  app.use("/api/v1/auth/register", strict);
  app.use("/api/v1/auth", rateLimit({ ...options, limit: 120 }));
  app.setGlobalPrefix("api/v1");
}
