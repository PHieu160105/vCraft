const placeholder = /replace[-_ ]|your[-_ ]|example[.]invalid|^<|^xxxx/i;

function required(env: Record<string, unknown>, name: string): string {
  const value = String(env[name] ?? "").trim();
  if (!value || placeholder.test(value)) throw new Error("Missing or placeholder " + name);
  return value;
}

function httpsOrigin(value: string, name: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search ||
        url.hash || url.pathname !== "/" ||
        /(^localhost$|^127[.]|^0[.]0[.]0[.]0$|^\[?::1\]?$|[.]local$|[.]invalid$)/i.test(url.hostname))
      throw new Error();
    return url.origin;
  } catch {
    throw new Error("Invalid HTTPS origin for " + name);
  }
}

export function validateEnvironment(env: Record<string, unknown>) {
  const mode = String(env.NODE_ENV ?? "development");
  if (!["development", "test", "production"].includes(mode)) throw new Error("Invalid NODE_ENV");
  const production = mode === "production";
  const port = Number(env.PORT ?? 3000);
  const uri = String(env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/vcraft");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) throw new Error("Invalid MONGODB_URI");
  const jwt = String(env.JWT_SECRET ?? "");
  if (jwt.length < 32 || (production && placeholder.test(jwt)))
    throw new Error("JWT_SECRET must be a non-placeholder secret of at least 32 characters");
  // A developer's .env must never make tests call paid/real external services.
  const storage = mode === "test" ? "local" : String(env.MEDIA_STORAGE || (production ? "" : "local"));
  const mail = mode === "test" ? "mock" : String(env.MAIL_PROVIDER ||
    (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS ? "smtp" : production ? "" : "mock"));
  const rawRedisUrl =
    mode === "test" && String(env.ALLOW_TEST_REDIS ?? "").toLowerCase() !== "true"
      ? ""
      : String(env.REDIS_URL ?? "").trim();
  if (rawRedisUrl) {
    if (placeholder.test(rawRedisUrl)) throw new Error("Invalid REDIS_URL");
    try {
      const parsedRedis = new URL(rawRedisUrl);
      if (!["redis:", "rediss:"].includes(parsedRedis.protocol) || !parsedRedis.hostname)
        throw new Error();
    } catch {
      throw new Error("Invalid REDIS_URL");
    }
  }
  const rawPrefix = String(env.REDIS_KEY_PREFIX ?? (production ? "vcraft:prod:" : "vcraft:dev:")).trim();
  if (!/^[a-zA-Z0-9:_-]{1,40}$/.test(rawPrefix)) throw new Error("Invalid REDIS_KEY_PREFIX");
  const redisKeyPrefix = rawPrefix.endsWith(":") ? rawPrefix : rawPrefix + ":";
  const cacheEnabled =
    Boolean(rawRedisUrl) && String(env.CACHE_ENABLED ?? "true").trim().toLowerCase() !== "false";
  const metricsToken = String(env.METRICS_TOKEN ?? "").trim();
  if (metricsToken && production && (metricsToken.length < 32 || placeholder.test(metricsToken) || metricsToken === jwt))
    throw new Error("METRICS_TOKEN must be a separate non-placeholder secret of at least 32 characters");
  if (!["local", "r2"].includes(storage)) throw new Error("Invalid MEDIA_STORAGE");
  if (!["mock", "smtp", "brevo"].includes(mail)) throw new Error("Invalid MAIL_PROVIDER");
  if (production && (storage !== "r2" || mail !== "brevo"))
    throw new Error("Production requires MEDIA_STORAGE=r2 and MAIL_PROVIDER=brevo");
  const result = {
    ...env, NODE_ENV: mode, HOST: env.HOST ?? (production ? "0.0.0.0" : "127.0.0.1"),
    PORT: port, MONGODB_URI: uri, JWT_SECRET: jwt, MEDIA_STORAGE: storage, MAIL_PROVIDER: mail,
    REDIS_URL: rawRedisUrl, REDIS_KEY_PREFIX: redisKeyPrefix, CACHE_ENABLED: cacheEnabled,
    METRICS_TOKEN: metricsToken,
    PUBLIC_URL: String(env.PUBLIC_URL ?? "http://localhost:5173").replace(/\/$/, ""),
    CORS_ORIGIN: String(env.CORS_ORIGIN ?? "http://localhost:5173"),
  };
  if (storage === "r2") {
    const endpoint = httpsOrigin(required(env, "R2_ENDPOINT"), "R2_ENDPOINT");
    if (!new URL(endpoint).hostname.endsWith(".r2.cloudflarestorage.com"))
      throw new Error("R2_ENDPOINT must be the Cloudflare S3 endpoint");
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(required(env, "R2_BUCKET")))
      throw new Error("Invalid R2_BUCKET");
    required(env, "R2_ACCESS_KEY_ID");
    required(env, "R2_SECRET_ACCESS_KEY");
  }
  if (mail === "brevo") {
    required(env, "BREVO_API_KEY");
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(required(env, "MAIL_FROM_EMAIL")))
      throw new Error("Invalid MAIL_FROM_EMAIL");
    required(env, "MAIL_FROM_NAME");
  }
  if (mail === "smtp") {
    for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) required(env, key);
    const smtpPort = Number(env.SMTP_PORT ?? 587);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)
      throw new Error("Invalid SMTP_PORT");
  }
  if (production) {
    try {
      const mongo = new URL(required(env, "MONGODB_URI"));
      if (mongo.protocol !== "mongodb+srv:" || !mongo.hostname.endsWith(".mongodb.net") ||
          !/^\/[a-zA-Z0-9_-]+$/.test(mongo.pathname)) throw new Error();
    } catch {
      throw new Error("Production MONGODB_URI must select an Atlas database explicitly");
    }
    result.PUBLIC_URL = httpsOrigin(required(env, "PUBLIC_URL"), "PUBLIC_URL");
    result.CORS_ORIGIN = httpsOrigin(required(env, "CORS_ORIGIN"), "CORS_ORIGIN");
    if (result.CORS_ORIGIN !== result.PUBLIC_URL)
      throw new Error("CORS_ORIGIN must equal PUBLIC_URL in production");
    const originSecret = required(env, "ORIGIN_SECRET");
    if (originSecret.length < 32 || originSecret === jwt)
      throw new Error("ORIGIN_SECRET must be separate from JWT_SECRET and at least 32 characters");
    required(env, "GOOGLE_CLIENT_ID");
    required(env, "GOOGLE_CLIENT_SECRET");
    if (required(env, "GOOGLE_CALLBACK_URL") !== result.PUBLIC_URL + "/api/v1/auth/google/callback")
      throw new Error("GOOGLE_CALLBACK_URL must use the public frontend origin");
  }
  return result;
}
