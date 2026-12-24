import { closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openLaptop } from "./laptop.mjs";
// v6.76: skaner w ukrytym oknie na prawdziwym serwerze i prawdziwym Chromium (lib/background.mjs, lib/hidden-chrome.mjs)
const KEY = "tajny-klucz-anthropic-0001", ads = [["1000000001", "Canyon Torque AL alt"], ["2000000001", "Canyon Torque CF jeden"], ["2000000002", "Canyon Torque CF dwa"], ["2000000003", "Canyon Torque CF trzy"], ["2000000004", "Canyon Torque CF cztery"]].map(([id, title], i) => ({ id, title, price: 900 + i }));
const FAST = { scannerKeepMs: 250, scannerStateMs: 400, scannerWatchedMs: 300, viewEveryMs: 300, scannerRetryMs: 300, autostartRetryMs: 700, updateQuietMs: 0, updateEveryMs: 500 };
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const open = async ({ env = {}, tlo = {} } = {}) => {
  const w = { n: 1 }, world = { search: (k) => (k === "torque" ? ads.slice(0, w.n) : []), detail: (id) => ({ desc: `Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung ${id}`, images: 4, imgSet: id.slice(-2), seller: id }), ai: (b) => (b.action ? {} : geminiResp(analysisJson(), { imagesAttached: 4 })) };
  w.lap = await openLaptop({ world, test: FAST, env: { DDF_TLO_TEST: JSON.stringify({ tick: 400, poll: 100, after: [400, 800, 1500], ...tlo }), ...env } });
  w.deals = () => w.lap.st.discord.filter((d) => d.payload.embeds && /OKAZJA/.test(d.payload.embeds[0].title)).map((d) => ads.find((a) => d.payload.embeds[0].title.includes(a.title))?.id);
  w.tlo = () => w.lap.get("/api/tlo"); w.on = (ms = 40000) => w.lap.wait(async () => { const t = await w.tlo(); return t.running && (await w.lap.get("/api/skaner")).holder?.kind === "tlo"; }, ms, "skaner w tle działa");
  w.card = async (o = {}) => { const a = await w.lap.tab({ cfg: { claudeKey: KEY }, ...o }); await a.start(); await a.waitLog(/Cykl #1 zakończony/); return a; };
  w.click = (a, name) => a.page.getByRole("button", { name, exact: true }).click(); w.box = async (a) => (await a.page.getByTestId("view-only").innerText()).replace(/\s+/g, " ");
  w.move = async (a) => { await w.click(a, "🌙 Przenieś skanowanie w tło"); await a.page.getByText("przeniesie do niego pamięć skanera razem z kluczami").waitFor(); await w.click(a, "Przenieś"); };
  w.fresh = async () => { const id = ads[w.n].id; w.n++; await w.lap.wait(() => w.deals().includes(id), 25000, `alert ${id}`); };
  return w;
};

await test("Karta → tło → karta: cała pamięć w obie strony, żadnego powtórzonego alertu, klucz nie trafia na dysk programu; zabity Chrome i zabity serwer wracają same", async () => {
  const w = await open(), { lap } = w, once = () => assert.deepEqual(w.deals().sort(), ads.slice(1, w.n).map((x) => x.id).sort(), "każda okazja raz"), back = async (x) => { await w.click(x, "↩️ Skanuj w tej karcie"); await x.waitLog(/Skanowanie wróciło do tej karty razem z całą pamięcią/, 40000); await x.waitLog(/Cykl #1 zakończony/, 20000); };
  try {
    const a = await w.card(); await w.fresh(); await a.waitQueueEmpty(); assert.equal((await w.tlo()).on, false);
    await w.move(a); await w.on(); await lap.wait(async () => /Skaner działa w tle od .* Tę kartę możesz zamknąć/.test(await w.box(a)), 8000, "podgląd w karcie"); await w.fresh(); await a.waitUntil(async () => (await a.text()).includes("Wysłano na Discord: Canyon Torque CF dwa"), 8000, "dziennik tła w karcie"); assert.equal(await a.ls("ddf_autorun"), null, "odświeżona karta nie ruszy obok");
    await back(a); const t = await w.tlo(); assert.deepEqual([t.on, t.left, lap.chromes().length, fs.existsSync(lap.file("okno"))], [false, false, 0, false], "ukryty Chrome zamknięty, jego pamięć z kluczami skasowana"); assert.equal((await lap.get("/api/skaner")).holder.kind, "karta"); once();
    assert.deepEqual(JSON.parse(await a.ls("ddf_seen")).map((x) => String(x.id)).filter((id) => ads.some((x) => x.id === id)).sort(), ads.slice(0, 3).map((x) => x.id)); assert.equal(JSON.parse(await a.ls("ddf_results")).length, 2, "wyniki z karty i z tła"); assert.equal(JSON.parse(await a.ls("ddf_cfg")).claudeKey, KEY);
    assert.ok(!/została pamięć skanera/.test(await a.text()), "po powrocie nie ma ostrzeżenia o porzuconej pamięci"); await w.move(a); await w.on(); const { ctx } = a; await a.page.close(); const [pid] = lap.chromes(); process.kill(pid, "SIGKILL"); await lap.wait(() => { const [x] = lap.chromes(); return x && x !== pid; }, 20000, "nowy Chrome"); await w.on(); await w.fresh();
    await lap.stop(); await lap.wait(() => !lap.chromes().length, 8000, "Chrome bez serwera sam się zamyka"); await lap.start(); await w.on(); await w.fresh();
    const b = await lap.tab({ ctx, keep: true }); await lap.wait(async () => /Skaner działa w tle/.test(await w.box(b)), 8000, "podgląd po ponownym otwarciu"); await back(b); once(); assert.equal(JSON.parse(await b.ls("ddf_cfg")).claudeKey, KEY);
    const files = ["data", "logs"].flatMap((d) => fs.readdirSync(lap.file(d), { recursive: true }).map((f) => lap.file(d, String(f)))).filter((f) => fs.statSync(f).isFile()); assert.ok(files.length >= 4); for (const f of files) assert.ok(!fs.readFileSync(f, "utf8").includes(KEY), path.basename(f)); assert.ok(!lap.out().includes(KEY)); assert.deepEqual(lap.st.errors, []);
  } finally { await lap.close(); }
});

await test("Zatrzymanie i start tła z karty; ukryte okno samo przechodzi na nową wersję strony; zwykły restart serwera (aktualizacja) nic nie gubi", async () => {
  const w = await open(), { lap } = w;
  try {
    const a = await w.card(); await w.move(a); await w.on(); await w.fresh();
    await w.click(a, "⏹ Zatrzymaj"); await lap.wait(async () => /jest zatrzymany/.test(await w.box(a)), 15000, "zatrzymany"); const n = lap.st.searchCalls.torque; await new Promise((r) => setTimeout(r, 1500)); assert.equal(lap.st.searchCalls.torque, n, "nic nie pobiera"); assert.equal((await w.tlo()).stopped, true); assert.equal(lap.chromes().length, 1);
    await w.click(a, "▶ Uruchom w tle"); await w.on(15000); await w.fresh();
    lap.setPage(FAST, (h) => h.replace(/APP_VERSION = "v[^"]+"/, 'APP_VERSION = "v9.99 (próba)"')); await lap.wait(async () => /^v9\.99/.test((await w.tlo()).app || ""), 40000, "nowa wersja w ukrytym oknie"); await w.on(); await w.fresh();
    await lap.stop("SIGTERM"); assert.equal(lap.chromes().length, 0); await lap.start(); await w.on(); await w.fresh(); assert.deepEqual(w.deals().sort(), ads.slice(1).map((x) => x.id).sort(), "każda okazja raz"); assert.deepEqual(lap.st.errors, []);
  } finally { await lap.close(); }
});

await test("Gdy ukryte okno nie wstanie, karta skanuje dalej sama i mówi dlaczego; bez Chrome nie proponuje przeniesienia", async () => {
  const w = await open({ env: { DDF_CHROME: "/bin/false" }, tlo: { start: 4000 } }), { lap } = w;
  try {
    const a = await w.card(); await w.move(a); await a.waitLog(/Skaner nie przeszedł w tło: .*Skanuję dalej w tej karcie/, 20000); await a.waitUntil(async () => (await a.countLogs(/Uruchamiam skanowanie/)) >= 2, 10000, "karta skanuje dalej"); await w.fresh(); assert.equal((await w.tlo()).on, false); assert.equal((await lap.get("/api/skaner")).holder.kind, "karta"); assert.equal(await a.ls("ddf_autorun"), "1");
    lap.env.DDF_CHROME = "/nie/ma/chrome"; await lap.stop(); await lap.start(); await a.page.getByText("wymaga Chrome albo Edge").waitFor({ timeout: 10000 }).catch(() => {}); await a.stop(); await a.waitStopped(); await a.page.getByText("wymaga Chrome albo Edge").waitFor({ timeout: 10000 });
  } finally { await lap.close(); }
});

await test("Pamięć z kluczami wydaje tylko własna strona: obcy adres, brak adresu i podmieniona nazwa komputera dostają odmowę", async () => {
  const w = await open(), { lap } = w;
  try {
    const ask = async (headers, body = { action: "stop" }, method = "POST") => (await fetch(`${lap.base}/api/tlo`, { method, headers: { "Content-Type": "application/json", ...headers }, ...(method === "POST" ? { body: JSON.stringify(body) } : {}) })).status;
    for (const h of [{}, { Origin: "https://evil.example" }, { Origin: "http://localhost:9999" }, { Origin: "null" }]) assert.equal(await ask(h), 403, JSON.stringify(h)); assert.equal(await ask({ Origin: lap.base }), 200); assert.equal(await ask({ Origin: lap.base }, { action: "cos" }), 400); assert.equal(await ask({ Origin: lap.base }, undefined, "PUT"), 405);
    const http = await import("node:http"), raw = await new Promise((ok) => { const r = http.request({ host: "127.0.0.1", port: lap.port, path: "/api/tlo", method: "POST", headers: { Host: "evil.example", Origin: "http://evil.example", "Content-Type": "application/json" } }, (x) => { x.resume(); ok(x.statusCode); }); r.end('{"action":"stop"}'); }); assert.equal(raw, 403);
  } finally { await lap.close(); }
});

console.log(results.join("\n"));
await closeBrowser();
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
