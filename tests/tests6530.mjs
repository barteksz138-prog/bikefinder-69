import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.53 (decyzja właściciela 19.12.2026): po szybkim przeglądzie list 60 s przerwy (było do 150 s od początku poprzedniego ≈ 130 s przerwy).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("stałe: przerwa 60 s od końca przeglądu, listy w pełnym przejściu co 80 s", async () => {
  assert.match(src, /const FAST_LANE_PAUSE_MS = 60 \* 1000;/);
  assert.match(src, /const FAST_LANE_EVERY_MS = 80 \* 1000;/);
  assert.match(src, /const waitMs = fastLaneRef\.current\.on \? FAST_LANE_PAUSE_MS : 60000;/);
});

await test("aplikacja: status przerwy w szybkim torze pokazuje ok. 60 s, a nie ok. 130 s", async () => {
  const now = Date.now();
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false },
    ls: { ddf_scan_state: { searches: { canyon_torque: { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" } } } },
    world: { feed: () => [], search: () => [], ai: (b) => b.action ? {} : geminiResp(analysisJson()) } });
  try {
    // w testach sen jest skrócony do 5 ms — przerwę widać w statusie (termin „za N s” liczony od jej początku)
    await app.start();
    await app.waitLog(/Cykl #1 zakończony .*listy kategorii z przerwą 60 s/, 60000);
    const seen = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 20000 && !seen.some(x => /następny przegląd list za \d+ s/.test(x))) {
      seen.push(await app.page.evaluate(() => document.body.innerText));
      await app.page.waitForTimeout(2);
    }
    const m = seen.map(x => x.match(/następny przegląd list za (\d+) s/)).find(Boolean);
    assert.ok(m, "status przerwy widoczny");
    assert.ok(+m[1] >= 55 && +m[1] <= 60, `przerwa ${m[1]} s`);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
