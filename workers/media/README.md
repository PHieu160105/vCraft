# vCraft media Worker

Worker chỉ phục vụ GET/HEAD cho art/, uploads/, films/, animation/, qr/ trong bucket R2 qua binding MEDIA_BUCKET. Không chạy NestJS hay tối ưu ảnh.

~~~powershell
npm.cmd ci
npm.cmd test
npm.cmd run check
~~~

check dùng wrangler deploy --dry-run, không cần key/bucket thật. Nếu chạy từ repo root, dùng npm run test:worker hoặc npm run check:worker.

Trước deploy thật:

1. Tạo R2 Standard bucket private.
2. Điền bucket_name/name trong wrangler.jsonc.
3. Xác thực Cloudflare bằng wrangler login hoặc token dành cho CI.
4. Chỉ khi đã sẵn sàng triển khai: npm run deploy.
5. Điền URL workers.dev vào media destination trong vercel.json.

Không bật public PUT, không đặt S3 secret trong code Worker. remote=false tránh truy cập production bucket khi phát triển local; deploy vẫn bind bucket được chỉ định.

Các test dùng bucket giả. Cần nghiệm thu R2 thật sau khi upload dữ liệu: MIME, 200/HEAD/304, MP4 Range 206/416, ảnh missing 404 và lỗi bucket 503.

workers.dev không dùng Cache API như custom domain. Worker đặt cache headers để browser/proxy Vercel có thể cache; không tự gọi caches.default.
