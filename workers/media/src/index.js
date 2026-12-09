const TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  svg: "image/svg+xml", mp4: "video/mp4", json: "application/json; charset=utf-8",
};
function mediaKey(rawUrl) {
  // Validate before URL normalization; filenames in the application are ASCII.
  const rawPath = rawUrl.replace(/^https?:\/\/[^/]+/, "").split(/[?#]/)[0];
  const match = rawPath.match(/^\/(art|uploads|films|animation|qr)\/([a-zA-Z0-9][a-zA-Z0-9_.-]*)$/);
  if (!match) return null;
  const [, prefix, filename] = match;
  const ext = filename.split(".").at(-1).toLowerCase();
  const valid = prefix === "art" ? /^(jpg|jpeg|png|webp|svg)$/.test(ext) || filename === "SOURCES.md"
    : prefix === "uploads" ? ext === "webp"
    : prefix === "qr" ? /^[a-f0-9]{24}\.png$/.test(filename)
    : prefix === "films" ? /^(mp4|svg)$/.test(ext)
    : /^(png|webp|json)$/.test(ext);
  return valid ? { key: prefix + "/" + filename, prefix, type: TYPES[ext] || "text/plain; charset=utf-8" } : null;
}
function error(status, extra = {}) {
  return new Response(null, { status, headers: {
    "Cache-Control": "no-store", "CDN-Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra,
  } });
}
function parseRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] ? (match[2] ? Math.min(size - 1, Number(match[2])) : size - 1) : size - 1;
  if (![start, end, ...(match[1] ? [] : [Number(match[2])])].every(Number.isSafeInteger) ||
      start < 0 || start >= size || end < start || (!match[1] && Number(match[2]) === 0)) return null;
  return { offset: start, length: end - start + 1 };
}
const seconds = value => Math.floor(new Date(value).getTime() / 1000);
function ifRangeMatches(value, etag, uploaded) {
  if (!value) return true;
  if (value.startsWith('"') || value.startsWith("W/")) return value === etag;
  return Number.isFinite(Date.parse(value)) && seconds(uploaded) <= seconds(value);
}
function buildHeaders(media, object, etag) {
  const browserCache = media.prefix === "uploads" ? "public,max-age=31536000,immutable"
    : media.prefix === "qr" ? "public,max-age=3600" : "public,max-age=3600,s-maxage=86400";
  const cdnCache = media.prefix === "uploads" ? "public,max-age=31536000,immutable"
    : media.prefix === "qr" ? "public,max-age=3600" : "public,max-age=86400";
  return new Headers({
    "Content-Type": media.type,
    "Content-Length": String(object.size),
    ETag: etag,
    "Last-Modified": new Date(object.uploaded).toUTCString(),
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": browserCache,
    "CDN-Cache-Control": cdnCache,
  });
}

export default {
  async fetch(request, env, ctx) {
    if (!["GET", "HEAD"].includes(request.method)) return error(405, { Allow: "GET, HEAD" });
    const media = mediaKey(request.url);
    if (!media) return error(404);
    try {
      const noneMatch = request.headers.get("if-none-match");
      const modifiedSince = request.headers.get("if-modified-since");
      const rawRange = request.headers.get("range");
      const isPlainGet = request.method === "GET" && noneMatch === null && !modifiedSince && !rawRange;

      // Fast path for plain GET: try Cloudflare Edge Cache (effective on Custom Domains),
      // then fall back to a single R2 GET without a redundant HEAD round-trip.
      if (isPlainGet) {
        const edgeCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;
        const cacheKey = edgeCache ? new Request(request.url, { method: "GET" }) : null;
        if (edgeCache && cacheKey) {
          const hit = await edgeCache.match(cacheKey);
          if (hit) return hit;
        }
        const stored = await env.MEDIA_BUCKET.get(media.key, {});
        if (!stored) return error(404);
        if (!("body" in stored)) return error(503);
        const etag = stored.httpEtag || '"' + stored.etag + '"';
        const response = new Response(stored.body, { status: 200, headers: buildHeaders(media, stored, etag) });
        if (edgeCache && cacheKey) {
          const putTask = edgeCache.put(cacheKey, response.clone()).catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(putTask);
          else await putTask;
        }
        return response;
      }

      const object = await env.MEDIA_BUCKET.head(media.key);
      if (!object) return error(404);
      const etag = object.httpEtag || '"' + object.etag + '"';
      const headers = buildHeaders(media, object, etag);
      const notModified = noneMatch !== null
        ? noneMatch.split(",").some(value => value.trim() === "*" || value.trim().replace(/^W\//, "") === etag)
        : modifiedSince && Number.isFinite(Date.parse(modifiedSince)) && seconds(object.uploaded) <= seconds(modifiedSince);
      if (notModified) {
        headers.delete("Content-Length");
        return new Response(null, { status: 304, headers });
      }
      if (request.method === "HEAD") return new Response(null, { status: 200, headers });
      let range;
      if (rawRange && ifRangeMatches(request.headers.get("if-range"), etag, object.uploaded)) {
        range = parseRange(rawRange, object.size);
        if (!range) return error(416, { "Content-Range": "bytes */" + object.size });
        headers.set("Content-Length", String(range.length));
        headers.set("Content-Range", "bytes " + range.offset + "-" +
          (range.offset + range.length - 1) + "/" + object.size);
      }
      // Ensure the body still matches metadata if an object changes between HEAD and GET.
      const stored = await env.MEDIA_BUCKET.get(media.key, {
        onlyIf: { etagMatches: object.etag }, ...(range ? { range } : {}),
      });
      if (!stored || !("body" in stored)) return error(503);
      return new Response(stored.body, { status: range ? 206 : 200, headers });
    } catch {
      return error(503);
    }
  },
};
