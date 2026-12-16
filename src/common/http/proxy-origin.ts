import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { Request, RequestHandler } from "express";

const clientIp = Symbol("verified-client-ip");
type VerifiedRequest = Request & { [clientIp]?: string };
export function getClientIp(req: Request): string {
  return (req as VerifiedRequest)[clientIp] || req.ip || req.socket?.remoteAddress || "";
}
export function proxyOriginGuard(secret: string, production: boolean): RequestHandler {
  const digest = createHash("sha256").update(secret).digest();
  return (req, res, next) => {
    // Express routes are case-insensitive by default; protect their aliases too.
    if (!/^\/api(?:\/|$)/i.test(req.path)) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Vercel-CDN-Cache-Control", "no-store");
    if (!production || (req.method === "GET" && req.path === "/api/v1/health")) return next();
    const value = req.headers["x-origin-secret"];
    if (typeof value !== "string" || !timingSafeEqual(digest, createHash("sha256").update(value).digest()))
      return void res.status(403).json({ message: "Request must pass through the frontend proxy" });
    const ip = req.headers["x-vercel-forwarded-for"];
    if (typeof ip !== "string" || !isIP(ip))
      return void res.status(400).json({ message: "Missing or invalid verified client IP" });
    (req as VerifiedRequest)[clientIp] = ip;
    next();
  };
}
