// v6.70: karta skanera odświeża się sama, gdy serwer na laptopie ma nową wersję strony.
// Pilnujemy: zaczęta analiza kończy się przed odświeżeniem (bez drugiej płatnej), skanowanie wraca samo, serwer nie słyszy „zatrzymany”,
// brak odświeżenia w czasie restartu serwera i gdy właściciel używa karty, najwyżej jedno odświeżenie na wersję, zatrzymany skaner zostaje zatrzymany.
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const NEW = "v9.99 (test)", QUICK = { updateQuietMs: 1, updateEveryMs: 300, autostartRetryMs: 700 };
const asNew = (html) => html.replace(/const APP_VERSION = "[^"]+"/, `const APP_VERSION = "${NEW}"`);
const ls = (app, k) => app.page.evaluate((x) => localStorage.getItem(x), k).catch(() => null); // w chwili odświeżenia strona nie odpowiada
const events = async (app) => { try { return JSON.parse((await ls(app, "ddf_events")) || "[]").map((e) => e.msg || e.text || JSON.stringify(e)); } catch { return []; } };
const version = (app) => app.page.evaluate(() => document.body.innerText).then((t) => (t.match(/v\d+\.\d+ \([^)]+\)/i) || [])[0]?.toLowerCase() || null).catch(() => null);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const old = { id: "3000000000", title: "Canyon Torque alt", price: 5000 }, fresh = { id: "3000000001", title: "Canyon Torque AL 5 2021", price: 900, loc: "52076 Aachen", desc: "Sehr gepflegt, Rahmengröße M." };
const world = (more = {}) => ({ search: (k, n) => (k !== "torque" ? [] : n >= 2 ? [fresh, old] : [old]), groq: () => groqResp("full"), detail: () => ({ desc: "Canyon Torque AL 5 aus 2021, Rahmengröße M, sehr gepflegt, alles funktioniert einwandfrei, Rechnung vorhanden.", images: 4 }), ai: () => geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 950, decyzja: "nie", oplaca_sie: false })), ...more });

await test("Nowa wersja w trakcie analizy: analiza kończy się raz, karta się odświeża, skanowanie wraca samo, a serwer nie dostaje „zatrzymany”", async () => {
  let ready = false, aiStarted = 0;
  const app = await openApp({ cfg: { groqClassifierKey: "gsk_x" }, test: QUICK, world: world({
    version: () => ({ local: true, app: ready ? NEW : undefined, restarting: false }), page: (html) => (ready ? asNew(html) : html),
    ai: async () => { aiStarted++; ready = true; await pause(2500); return geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 950, decyzja: "nie", oplaca_sie: false })); } }) });
  try {
    await app.start();
    await app.waitUntil(() => app.st.pageLoads === 2, 40000, "odświeżenie karty");
    await app.waitUntil(async () => (await events(app)).some((x) => /🔁 Autostart/.test(x)), 10000, "karta po odświeżeniu");
    const saved = JSON.parse((await ls(app, "ddf_results")) || "[]").filter((r) => String(r.listing?.listingId) === fresh.id);
    assert.equal(saved.length, 1, "wynik zaczętej analizy jest w pamięci"); assert.equal(aiStarted, 1);
    const searches = app.st.searchCalls.torque;
    await app.waitUntil(() => app.st.searchCalls.torque > searches, 30000, "skanowanie po odświeżeniu"); assert.equal(aiStarted, 1, "bez drugiej płatnej analizy");
    const log = await events(app); assert.ok(log.some((x) => /🔁 Na laptopie jest nowa wersja v9\.99 —/.test(x)), log.join(" | ")); assert.ok(log.some((x) => /🏷️ Wersja aplikacji: v9\.99/.test(x)), log.join(" | ")); assert.ok(!log.some((x) => /⏹ Zatrzymano/.test(x)), log.join(" | "));
    assert.ok((app.st.heartbeats || []).slice(1).some((h) => h.running)); const first = app.st.heartbeats.findIndex((h) => h.running), last = app.st.heartbeats.map((h) => h.running).lastIndexOf(true);
    assert.ok(app.st.heartbeats.slice(first, last).filter((h) => !h.running).length <= 1, JSON.stringify(app.st.heartbeats.map((h) => h.running))); // jedyne „false” to pierwszy znak życia świeżo wczytanej karty
    await pause(1500); assert.equal(app.st.pageLoads, 2, "jedno odświeżenie"); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await test("Bez odświeżenia: ta sama wersja, restart serwera w toku, stary serwer bez pola app, ktoś używa karty; a gdy strona dalej jest stara, tylko jedna próba", async () => {
  for (const [name, v, cfg] of [["ta sama", null, QUICK], ["restart", { local: true, app: NEW, restarting: true }, QUICK], ["stary serwer", { local: true, sha: "abc" }, QUICK], ["w użyciu", { local: true, app: NEW, restarting: false }, { updateEveryMs: 300 }]]) {
    let mine = null; const app = await openApp({ test: cfg, world: world({ version: () => v || { local: true, app: mine, restarting: false }, page: (html) => { mine = html.match(/const APP_VERSION = "([^"]+)"/)[1]; return name === "w użyciu" ? asNew(html).replace(NEW, mine) : html; } }) });
    try { await app.start(); const n = app.st.searchCalls.torque || 0, asks = app.st.versionAsks || 0; await app.waitUntil(() => (app.st.searchCalls.torque || 0) > n + 3, 30000, "kilka cykli"); assert.equal(app.st.pageLoads, 1, name); assert.equal(name === "w użyciu", (app.st.versionAsks || 0) === asks, name); await app.stop(); await app.waitStopped(); } finally { await app.close(); }
  }
  let on = false; const app = await openApp({ test: QUICK, world: world({ version: () => ({ local: true, app: on ? NEW : null, restarting: false }), page: (html, n, nav) => (nav ? html : asNew(html)) }) }); // serwer obiecuje nową, a przeglądarka dalej dostaje starą
  try { await app.start(); on = true; await app.waitUntil(() => app.st.pageLoads === 2, 30000, "pierwsza próba"); const n = app.st.searchCalls.torque; await app.waitUntil(() => app.st.searchCalls.torque > n + 3, 40000, "skanowanie dalej"); assert.equal(app.st.pageLoads, 2); } finally { await app.close(); }
});

await test("Serwer nie poda nowej strony: skaner skanuje dalej na starej wersji, bez odświeżania", async () => {
  const app = await openApp({ test: QUICK, world: world({ version: () => ({ local: true, app: NEW, restarting: false }), page: (html, n, nav) => (nav ? html : { status: 500, body: "" }) }) });
  try { await app.start(); await app.waitUntil(async () => (await events(app)).filter((x) => /🔁 Na laptopie jest nowa wersja/.test(x)).length >= 1, 30000, "próba"); const n = app.st.searchCalls.torque; await app.waitUntil(() => app.st.searchCalls.torque > n + 2, 40000, "skanowanie dalej"); assert.equal(app.st.pageLoads, 1); assert.equal(await ls(app, "ddf_autorun"), "1"); assert.deepEqual(app.st.errors, []); } finally { await app.close(); }
});

await test("Zatrzymany skaner: karta przechodzi na nową wersję i zostaje zatrzymana; STOP w trakcie kończenia analiz działa jak zwykły STOP", async () => {
  let ready = false; const app = await openApp({ test: QUICK, world: world({ version: () => ({ local: true, app: ready ? NEW : null, restarting: false }), page: (html) => (ready ? asNew(html) : html) }) });
  try { await pause(800); assert.equal(app.st.pageLoads, 1); ready = true; await app.waitUntil(() => app.st.pageLoads === 2, 10000, "odświeżenie"); await pause(6500); assert.equal(app.st.searchCalls.torque || 0, 0, "bez startu"); assert.equal(app.st.pageLoads, 2); assert.equal(await version(app), NEW); } finally { await app.close(); }
  let go = false; const app2 = await openApp({ cfg: { groqClassifierKey: "gsk_x" }, test: { updateQuietMs: 1 }, world: world({ version: () => ({ local: true, app: go ? NEW : null, restarting: false }), page: (html, n, nav) => (nav ? html : asNew(html)), ai: async () => { go = true; await pause(6000); return geminiResp(analysisJson()); } }) });
  try { await app2.start(); await app2.waitUntil(async () => (await events(app2)).some((x) => /🔁 Na laptopie jest nowa wersja/.test(x)), 30000, "kończenie analiz"); await app2.stop(); await app2.waitUntil(async () => (await events(app2)).some((x) => /⏹ Zatrzymano/.test(x)), 20000, "zatrzymanie"); await pause(700); assert.equal(app2.st.pageLoads, 1); assert.equal(await ls(app2, "ddf_autorun"), null); } finally { await app2.close(); }
});

await test("Po odświeżeniu bot jeszcze nie odpowiada: start ponawiany co minutę, aż się uda", async () => {
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" }; let tries = 0; const t0 = Date.now();
  const app = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: { autostartRetryMs: 1500 }, world: world({ discord: (b) => { if (b.action !== "config") return { ok: true, status: 200 }; tries++; return Date.now() - t0 < 9000 ? { ok: false, status: 503, error: "Bot się łączy" } : { ok: true, channels: { near: true, uncertain: true }, connected: true }; } }) });
  try { await app.waitUntil(() => (app.st.searchCalls.torque || 0) > 0, 30000, "start za którymś razem"); assert.ok(tries >= 3, String(tries)); assert.deepEqual(app.st.errors, []); } finally { await app.close(); }
});


await closeBrowser();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
