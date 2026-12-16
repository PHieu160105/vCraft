import { Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { RequestHandler } from "express";

export function requestLogging(write: (entry: string) => void =
  entry => Logger.log(entry, "HTTP")): RequestHandler {
  return (req, res, next) => {
    const provided = req.headers["x-request-id"];
    const requestId = typeof provided === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(provided)
      ? provided : randomUUID();
    const started = performance.now();
    res.setHeader("X-Request-ID", requestId);
    res.once("finish", () => write(JSON.stringify({
      requestId, method: req.method,
      // Log route templates, never OAuth queries, arbitrary paths, bodies or credentials.
      route: typeof req.route?.path === "string" ? req.route.path : "unmatched",
      status: res.statusCode, durationMs: Math.round(performance.now() - started),
    })));
    next();
  };
}
