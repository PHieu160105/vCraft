import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function bucket(bytes = "0123456789") {
  const body = new TextEncoder().encode(bytes);
  const metadata = { size: body.length, etag: "v1", httpEtag: '"v1"', uploaded: new Date("2026-12-01T00:00:00Z") };
  const calls = [];
  return { calls, metadata,
    async head(key) { calls.push(["head", key]); return key.includes("missing") ? null : metadata; },
    async get(key, options = {}) {
      calls.push(["get", key, options]);
      if (key.includes("missing")) return null;
      const range = options.range;
      const selected = range ? body.slice(range.offset, range.offset + range.length) : body;
      return { ...metadata, body: new Blob([selected]).stream() };
    },
  };
}
const run = (path, options = {}, storage = bucket()) =>
  worker.fetch(new Request("https://media.example" + path, options), { MEDIA_BUCKET: storage });

test("full GET/HEAD preserve MIME, streaming bytes and conditional cache behavior", async () => {
  const storage = bucket();
  const response = await run("/art/dai-cat.jpg", {}, storage);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.equal(response.headers.get("content-length"), "10");
  assert.equal(response.headers.get("cdn-cache-control"), "public,max-age=86400");
  assert.equal(await response.text(), "0123456789");
  assert.equal(storage.calls.filter(call => call[0] === "head").length, 0, "plain GET skips redundant R2 HEAD");
  assert.equal(storage.calls.filter(call => call[0] === "get").length, 1);
  const head = await run("/films/a.mp4", { method: "HEAD" }, storage);
  assert.equal(head.headers.get("content-type"), "video/mp4");
  assert.equal(await head.text(), "");
  assert.equal(storage.calls.filter(call => call[0] === "get").length, 1);
  for (const headers of [{ "if-none-match": 'W/"v1"' }, { "if-none-match": "*" },
    { "if-modified-since": "Wed, 02 Dec 2026 00:00:00 GMT" }]) {
    const cached = await run("/art/a.png", { headers }, storage);
    assert.equal(cached.status, 304); assert.equal(await cached.text(), "");
  }
  assert.equal((await run("/art/a.png", { headers: {
    "if-none-match": '"other"', "if-modified-since": "Wed, 02 Dec 2026 00:00:00 GMT",
  } })).status, 200, "ETag condition takes precedence over modified date");
});

test("video byte ranges: fixed/open/suffix, invalid and If-Range", async () => {
  for (const [range, expected, contentRange] of [
    ["bytes=0-3", "0123", "bytes 0-3/10"], ["bytes=7-", "789", "bytes 7-9/10"],
    ["bytes=-2", "89", "bytes 8-9/10"], ["bytes=8-999", "89", "bytes 8-9/10"],
  ]) {
    const response = await run("/films/a.mp4", { headers: { range } });
    assert.equal(response.status, 206); assert.equal(await response.text(), expected);
    assert.equal(response.headers.get("content-range"), contentRange);
    assert.equal(Number(response.headers.get("content-length")), expected.length);
  }
  for (const range of ["bytes=10-", "bytes=-0", "bytes=4-1", "bytes=0-1,3-4", "bytes=a-b", "bytes=-"]) {
    const response = await run("/films/a.mp4", { headers: { range } });
    assert.equal(response.status, 416); assert.equal(response.headers.get("content-range"), "bytes */10");
  }
  for (const value of ['"stale"', 'W/"v1"', "Mon, 30 Nov 2026 00:00:00 GMT"]) {
    assert.equal((await run("/films/a.mp4", { headers: { range: "bytes=0-1", "if-range": value } })).status, 200);
  }
  assert.equal((await run("/films/a.mp4", { headers: { range: "bytes=0-1", "if-range": '"v1"' } })).status, 206);
  assert.equal((await run("/films/a.mp4", { headers: { range: "bytes=0-1" } }, bucket(""))).status, 416);
});

test("restricts keys/methods, immutable uploads, missing/failed/changed objects are not cached", async () => {
  for (const path of ["/", "/uploads/.env", "/art/a.html", "/films/xem-thu.html", "/qr/not-an-id.png",
    "/art/a%2Fb.jpg", "/unknown/a.png", "/art/sub/a.png"]) assert.equal((await run(path)).status, 404);
  assert.equal((await run("/art/a.png", { method: "PUT", body: "data" })).status, 405);
  assert.equal((await run("/uploads/a.webp")).headers.get("cache-control"), "public,max-age=31536000,immutable");
  assert.equal((await run("/uploads/a.webp")).headers.get("cdn-cache-control"), "public,max-age=31536000,immutable");
  assert.equal((await run("/qr/" + "a".repeat(24) + ".png")).headers.get("cache-control"), "public,max-age=3600");
  assert.equal((await run("/qr/" + "a".repeat(24) + ".png")).headers.get("cdn-cache-control"), "public,max-age=3600");
  assert.equal((await run("/art/missing.webp")).status, 404);
  for (const storage of [
    { get: async () => null }, { get: async () => { throw new Error("private provider error"); } },
    { ...bucket(), get: async () => ({ etag: "changed" }) },
  ]) {
    const response = await run("/art/a.png", {}, storage);
    assert.ok([404, 503].includes(response.status));
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("cdn-cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
});
