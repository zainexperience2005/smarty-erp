import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const dir = process.argv[2];
const b = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
for (const n of fs.readdirSync(dir).filter((d) => d.startsWith(process.argv[3] ?? ""))) {
  const f = path.join(dir, n, "code.html"); if (!fs.existsSync(f)) continue;
  await p.goto(pathToFileURL(f).href, { waitUntil: "networkidle" }).catch(() => {});
  await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(dir, n + ".png"), fullPage: true });
}
await b.close();
