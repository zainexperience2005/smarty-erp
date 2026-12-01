#!/usr/bin/env node
/**
 * Points the desktop app and the Claude plugin at a deployed Smarty ERP URL, then rebuilds the
 * plugin zip that the web app serves from its Downloads button.
 *
 *   node scripts/configure-url.mjs https://your-app.vercel.app
 *
 * Updates: apps/desktop (default URL), claude-plugin/smarty-erp (connector URL, homepage, skills),
 * apps/web/public/downloads/Smarty-ERP-Claude-plugin.zip. Safe to re-run with a new URL.
 * No dependencies: the zip is written with Node's zlib.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (process.argv[2] ?? "").trim().replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(arg)) {
  console.error("Usage: node scripts/configure-url.mjs https://your-app.vercel.app");
  process.exit(1);
}
const url = arg;
const URL_RE = /https:\/\/[a-z0-9.-]+\.vercel\.app|https:\/\/smarty-erp[a-z0-9.-]*/gi;

function rewrite(rel, fn) {
  const file = path.join(root, rel);
  const before = fs.readFileSync(file, "utf8");
  const after = fn(before);
  if (after !== before) fs.writeFileSync(file, after);
  console.log((after !== before ? "✓ updated " : "· unchanged ") + rel);
}

// Desktop app: the URL it opens by default.
rewrite("apps/desktop/src-tauri/src/lib.rs", (s) => s.replace(URL_RE, url));
rewrite("apps/desktop/package.json", (s) => s.replace(URL_RE, url));

// Claude plugin: connector URL, homepage and the URL in the setup skill.
const plugin = "claude-plugin/smarty-erp";
rewrite(`${plugin}/.mcp.json`, (s) => s.replace(URL_RE, url));
rewrite(`${plugin}/.claude-plugin/plugin.json`, (s) => s.replace(URL_RE, url));
for (const f of ["README.md", "skills/setup-smarty-erp/SKILL.md", "skills/smarty-erp/SKILL.md"]) rewrite(`${plugin}/${f}`, (s) => s.replace(URL_RE, url));
// ChatGPT connector kit: setup steps and project instructions.
const chatgpt = "chatgpt-plugin/smarty-erp";
for (const f of ["README.md", "instructions.md"]) rewrite(`${chatgpt}/${f}`, (s) => s.replace(URL_RE, url));

// Plugin zip (forward-slash paths, deflate).
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [{ abs: p, rel: path.relative(base, p).split(path.sep).join("/") }];
  });
}
function zipDir(dir, out) {
  const files = walk(path.join(root, dir));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const data = fs.readFileSync(f.abs);
    const comp = zlib.deflateRawSync(data);
    const name = Buffer.from(f.rel);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, comp);
    centrals.push(central, name);
    offset += local.length + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  const zipPath = path.join(root, out);
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  fs.writeFileSync(zipPath, Buffer.concat([...locals, cd, end]));
  console.log(`✓ wrote ${out} (${files.length} files) for ${url}`);
}
zipDir(plugin, "apps/web/public/downloads/Smarty-ERP-Claude-plugin.zip");
zipDir(chatgpt, "apps/web/public/downloads/Smarty-ERP-ChatGPT-connector.zip");
