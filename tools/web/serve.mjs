#!/usr/bin/env node
// serve.mjs — zero-dependency static server for app/ (dev, Playwright e2e, screenshots).
//
// Why not `python3 -m http.server`: its listen backlog is 5, so when several browsers load the
// app's ~30 ES modules at once the OS resets connections (net::ERR_CONNECTION_RESET). One failed
// module import leaves the page on "Loading the anatomy rig…" forever. That made e2e flaky under
// parallel workers. This server uses a 511-deep backlog and keep-alive.
//
// Usage: node tools/web/serve.mjs [port=5173] [host=127.0.0.1]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../app");
const port = Number(process.argv[2] ?? 5173);
const host = process.argv[3] ?? "127.0.0.1";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".usdz": "model/vnd.usdz+zip",
  ".glb": "model/gltf-binary", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8"
};

const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400).end(); return; }
  let file = path.join(root, rel);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) { file = path.join(file, "index.html"); st = fs.existsSync(file) ? fs.statSync(file) : null; }
    if (err || !st) { res.writeHead(404, { "content-type": "text/plain" }).end("not found"); return; }
    res.writeHead(200, {
      "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": st.size,
      "cache-control": "no-store"
    });
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
});
server.listen({ port, host, backlog: 511 }, () => console.log(`serving app/ at http://${host}:${port}`));
