// v6.39: serwer lokalny (server.mjs) — strona, handlery api/*.js w stylu Vercela, przeniesienie pamięci, samoaktualizacja (tar).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-srv-"));
process.env.DDF_DATA_DIR = path.join(TMP, "data");
process.env.DDF_LOG_DIR = path.join(TMP, "logs");
process.env.DDF_QUIET = "1";
const { server, untar, applyFiles } = await import(path.join(ROOT, "server.mjs"));
await new Promise(r => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;
const VERCEL = "https://bikefinder-69.vercel.app";

// 1. Strona
let r = await fetch(`${BASE}/`);
assert.equal(r.status, 200);
assert.ok((await r.text()).includes("DirtDealFinder"), "index.html");
r = await fetch(`${BASE}/ustawienia/cokolwiek`);
assert.equal(r.status, 200, "inne ścieżki → index.html (jak rewrite na Vercelu)");
r = await fetch(`${BASE}/..%2f..%2fserver.mjs`);
assert.ok(!(await r.text()).includes("createServer"), "bez wychodzenia poza public/");

// 2. Handlery api/*.js (ładowane jak na Vercelu)
r = await fetch(`${BASE}/api/discord`);
assert.equal(r.status, 405, "discord: tylko POST");
r = await fetch(`${BASE}/api/discord`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ webhookUrl: "https://evil.example/x", payload: { content: "x" } }) });
assert.equal(r.status, 400); assert.match((await r.json()).error, /Discorda/);
r = await fetch(`${BASE}/api/discord`, { method: "POST", body: "{zly json" });
assert.equal(r.status, 400, "zły JSON → 400");
r = await fetch(`${BASE}/api/scrape?url=${encodeURIComponent("https://evil.example/")}`);
assert.equal(r.status, 400); assert.match((await r.json()).error, /kleinanzeigen/);
r = await fetch(`${BASE}/api/gemini`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "anthropic", model: "claude-haiku-5-5" }) });
assert.equal(r.status, 400); assert.match((await r.json()).error, /apiKey/);
r = await fetch(`${BASE}/api/nieznane`);
assert.equal(r.status, 404);
r = await fetch(`${BASE}/api/version`);
assert.equal((await r.json()).local, true);
r = await fetch(`${BASE}/api/log?lines=5`);
assert.equal(r.status, 200); assert.match(await r.text(), /\/api\/(discord|scrape|gemini) \d{3}/, "log zapytań");

// v6.41: bot Discord — akcje skanera tylko z tego komputera, wyłączony bot odpowiada czytelnie (bez łączenia z Discordem)
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ action: "config" }) });
assert.equal(r.status, 403);
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", body: JSON.stringify({ action: "config", setup: { on: false, guild: "123456789012345678" } }) });
assert.equal(r.status, 200); assert.match((await r.json()).error, /wyłączony/);
assert.ok(fs.existsSync(path.join(process.env.DDF_DATA_DIR, "discord-bot.json")), "ustawienia bota w data/");
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", body: JSON.stringify({ action: "publish", category: "deal" }) });
assert.match((await r.json()).error, /nie jest skonfigurowany/);
r = await fetch(`${BASE}/api/discord-bridge`);
assert.equal(r.status, 405);
// v6.44: znak życia karty i odczyt uwag / promptów
r = await fetch(`${BASE}/api/heartbeat`, { method: "POST", body: JSON.stringify({ running: false, webhook: "" }) });
assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);
assert.ok(fs.existsSync(path.join(process.env.DDF_DATA_DIR, "watchdog.json")), "stan powiadomień w data/");
r = await fetch(`${BASE}/api/heartbeat`, { method: "POST", headers: { Origin: "https://evil.example" }, body: "{}" });
assert.equal(r.status, 403);
r = await fetch(`${BASE}/api/uwagi`);
assert.equal(r.status, 200); assert.deepEqual((await r.json()).entries, []);
r = await fetch(`${BASE}/api/uwagi`, { method: "POST", body: JSON.stringify({ id: "brak" }) });
assert.equal(r.status, 404);

// 3. Przeniesienie pamięci
r = await fetch(`${BASE}/api/migrate`, { method: "OPTIONS", headers: { Origin: VERCEL, "Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true" } });
assert.equal(r.status, 204);
assert.equal(r.headers.get("access-control-allow-origin"), VERCEL);
assert.equal(r.headers.get("access-control-allow-private-network"), "true");
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ ddf_cfg: "{}" }) });
assert.equal(r.status, 403, "obcy adres");
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify({ ddf_seen: "[]" }) });
assert.equal(r.status, 400, "bez ddf_cfg");
r = await fetch(`${BASE}/api/migrate`);
assert.equal(r.status, 404, "nic do wczytania");
const MEM = { ddf_cfg: JSON.stringify({ claudeKey: "sk-ant-x", maxBuyPrice: 1400 }), ddf_seen: JSON.stringify([{ id: "1", price: 900 }]), ddf_autorun: "1", obcy: "x" };
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify(MEM) });
assert.deepEqual(await r.json(), { ok: true, keys: 3 });
r = await fetch(`${BASE}/api/migrate`);
const got = await r.json();
assert.equal(got.ddf_cfg, MEM.ddf_cfg); assert.ok(!("obcy" in got), "tylko klucze ddf_*");

// 3b. Strona na localhost sama wczytuje przeniesioną pamięć (skrypt w <head>, przed aplikacją)
const pw = await import("playwright").then(m => m.default || m).catch(() => import("/opt/npm-tools/node_modules/playwright/index.js").then(m => m.default || m));
const browser = await pw.chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.request().url().startsWith(BASE) ? route.continue() : route.fulfill({ body: "", contentType: "text/javascript" }));
  await page.goto(BASE + "/");
  const ls = await page.evaluate(() => ({ cfg: localStorage.getItem("ddf_cfg"), seen: localStorage.getItem("ddf_seen"), auto: localStorage.getItem("ddf_autorun"), n: window.__DDF_MIGRATED }));
  assert.equal(ls.cfg, MEM.ddf_cfg); assert.equal(ls.seen, MEM.ddf_seen); assert.equal(ls.auto, "1"); assert.equal(ls.n, 3);
  r = await fetch(`${BASE}/api/migrate`);
  assert.equal(r.status, 404, "po wczytaniu plik odłożony — drugi raz się nie wczyta");
  // druga wizyta z istniejącą pamięcią — nic nie nadpisuje
  await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify({ ddf_cfg: "{\"inne\":1}" }) });
  await page.reload();
  assert.equal(await page.evaluate(() => localStorage.getItem("ddf_cfg")), MEM.ddf_cfg, "istniejąca pamięć nie jest nadpisywana");
} finally { await browser.close(); }

// 4. Samoaktualizacja: paczka tar.gz w formacie GitHuba (katalog repo-sha/, nagłówki pax)
const SRC = path.join(TMP, "src"), REPO_DIR = path.join(SRC, "bikefinder-69-abc123");
const longDir = "public/" + "d".repeat(60) + "/" + "e".repeat(60);
for (const [f, body] of [["api/x.js", "export default 1"], ["lib/bot.mjs", "export const x = 1"], ["lib/inne.txt", "nie"], ["public/index.html", "<html>nowa</html>"], ["tests/t.mjs", "test"], ["docs/a.md", "a"], ["start.bat", "echo"], [`${longDir}/plik.txt`, "dlugi"]]) {
  fs.mkdirSync(path.dirname(path.join(REPO_DIR, f)), { recursive: true }); fs.writeFileSync(path.join(REPO_DIR, f), body);
}
const tgz = path.join(TMP, "p.tar.gz");
execFileSync("tar", ["--format=pax", "-czf", tgz, "-C", SRC, "bikefinder-69-abc123"]);
const files = untar(zlib.gunzipSync(fs.readFileSync(tgz)));
assert.ok(files.some(f => f.name.endsWith(`${longDir}/plik.txt`)), "długie ścieżki (pax)");
const DEST = path.join(TMP, "inst");
fs.mkdirSync(path.join(DEST, "public"), { recursive: true });
fs.writeFileSync(path.join(DEST, "public/index.html"), "<html>stara</html>");
let changed = applyFiles(files, DEST).sort();
assert.deepEqual(changed, ["api/x.js", "lib/bot.mjs", `${longDir}/plik.txt`, "public/index.html", "start.bat"].sort()); // v6.41: lib/*.mjs (bot Discord)
assert.equal(fs.readFileSync(path.join(DEST, "public/index.html"), "utf8"), "<html>nowa</html>");
assert.ok(!fs.existsSync(path.join(DEST, "tests")), "testy i notatki nie są kopiowane");
changed = applyFiles(files, DEST);
assert.deepEqual(changed, [], "bez zmian przy tej samej wersji");

server.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log("SERVER TESTS OK");
