// v6.71: poprawki samoodświeżania karty (przegląd v6.70): STOP w trakcie wznawiania, zbyt długa analiza, zlecenie z Discorda w ostatniej chwili,
// wznawianie do skutku, znak życia karty, która dopiero czeka, i karty-podglądu.
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const NEW = "v9.99 (test)", QUICK = { updateQuietMs: 1, updateEveryMs: 300, autostartRetryMs: 700 };
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const TALK = { id: "11111111-2222-3333-4444-555555555555", lease: "66666666-7777-8888-9999-000000000000", text: "Ist noch da.", want: "zgoda", pay: "cash", deal: null };
const asNew = (html) => html.replace(/const APP_VERSION = "[^"]+"/, `const APP_VERSION = "${NEW}"`), pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ls = (app, k) => app.page.evaluate((x) => localStorage.getItem(x), k).catch(() => null);
const events = async (app) => { try { return JSON.parse((await ls(app, "ddf_events")) || "[]").map((e) => e.msg); } catch { return []; } };
const old = { id: "3000000000", title: "Canyon Torque alt", price: 5000 }, fresh = { id: "3000000001", title: "Canyon Torque AL 5 2021", price: 900, loc: "52076 Aachen", desc: "Sehr gepflegt, Rahmengröße M." };
const no = () => geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 950, decyzja: "nie", oplaca_sie: false }));
const world = (more = {}) => ({ search: (k, n) => (k !== "torque" ? [] : n >= 2 ? [fresh, old] : [old]), groq: () => groqResp("full"), detail: () => ({ desc: "Canyon Torque AL 5 aus 2021, Rahmengröße M, sehr gepflegt, alles funktioniert einwandfrei, Rechnung vorhanden.", images: 4 }), ai: no, ...more });
const bridge = (b) => (b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 });
const scans = (app) => app.st.searchCalls.torque || 0;

await test("„Nie wznawiaj” w czasie, gdy start czeka na bota: skaner nie rusza, choć bot potem odpowiada, i nic nie jest ponawiane", async () => {
  let asked = 0; const app = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: QUICK, world: world({ discord: (b) => { if (b.action === "config") asked++; return asked < 3 && b.action === "config" ? { ok: false, status: 503, error: "Bot się łączy" } : bridge(b); } }) });
  try {
    await app.waitUntil(async () => (await events(app)).some((x) => /spróbuję wznowić skanowanie za minutę/.test(x)), 15000, "pierwsza nieudana próba");
    await app.page.getByRole("button", { name: "⏹ Nie wznawiaj" }).click(); await pause(2500);
    assert.equal(scans(app), 0); assert.equal(await ls(app, "ddf_autorun"), null); assert.ok((await events(app)).some((x) => /⏹ Autostart anulowany/.test(x))); assert.equal(await app.page.getByRole("button", { name: "⏹ Nie wznawiaj" }).count(), 0);
    await app.start(); await app.waitUntil(() => scans(app) > 0, 15000, "zwykły Start dalej działa"); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
  // to samo, gdy odpowiedź bota jest akurat w drodze: start rusza 5 s po wczytaniu karty, a bot odpowiada po 1,5 s
  let waiting = 0; const app2 = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: QUICK, world: world({ discord: bridge }) });
  try {
    await app2.page.route("**/api/discord-bridge", async (route) => { const b = JSON.parse(route.request().postData()); if (b.action === "config") { waiting++; await pause(1500); waiting--; } await route.fulfill({ contentType: "application/json", body: JSON.stringify(bridge(b)) }).catch(() => {}); });
    await app2.waitUntil(async () => (await events(app2)).some((x) => /🔁 Autostart/.test(x)), 5000, "karta"); await pause(2500); await app2.waitUntil(() => waiting > 0, 8000, "start czeka na bota");
    await app2.page.getByRole("button", { name: "⏹ Nie wznawiaj" }).click(); await pause(3000); assert.equal(scans(app2), 0, "spóźniona odpowiedź bota nie uruchamia skanera"); assert.equal(await ls(app2, "ddf_autorun"), null);
  } finally { await app2.close(); }
});

await test("Bot nie odpowiada długo: karta ponawia do skutku (więcej niż 10 razy) i przez cały czas zgłasza serwerowi „ma działać” z godziną, od której czeka", async () => {
  let asked = 0; const t0 = Date.now(), app = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: { ...QUICK, autostartRetryMs: 150 }, world: world({ discord: (b) => { if (b.action !== "config") return bridge(b); asked++; return asked < 18 ? { ok: false, status: 503, error: "Bot się łączy" } : bridge(b); } }) });
  try {
    await app.waitUntil(() => scans(app) > 0, 30000, "start"); assert.ok(asked >= 18, String(asked));
    const hb = app.st.heartbeats || []; assert.ok(hb.length >= 1); assert.ok(hb.every((h) => h.running), JSON.stringify(hb.map((h) => h.running))); assert.ok(hb[0].activityAt <= t0 + 4000, "od kiedy czeka"); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await test("Analiza trwa dłużej niż limit: odświeżenie czeka na kolejny przegląd, wynik jest zapisany, analiza płatna jeden raz", async () => {
  let ready = false, ai = 0, ended = 0, reloadedAt = 0;
  const app = await openApp({ cfg: { groqClassifierKey: "gsk_x" }, test: { ...QUICK, updateDrainMs: 400 }, world: world({ version: () => ({ local: true, app: ready ? NEW : null, restarting: false }), page: (html, n) => { if (n === 2 && !reloadedAt) reloadedAt = Date.now(); return ready ? asNew(html) : html; }, ai: async () => { ai++; ready = true; await pause(3000); ended = Date.now(); return no(); } }) });
  try {
    await app.start(); await app.waitUntil(() => app.st.pageLoads === 2, 40000, "odświeżenie"); assert.ok(ended && reloadedAt >= ended, "dopiero po końcu analizy"); assert.equal(ai, 1);
    await app.waitUntil(async () => (await events(app)).some((x) => /🔁 Autostart/.test(x)), 10000, "nowa karta"); const seen = await events(app);
    assert.ok(seen.filter((x) => /🔁 Na laptopie jest nowa wersja/.test(x)).length >= 2, "pierwsza próba odłożona"); assert.ok(app.st.holds >= 1, "serwer dostał prośbę o wstrzymanie restartu");
    assert.equal(JSON.parse((await ls(app, "ddf_results")) || "[]").filter((r) => String(r.listing?.listingId) === fresh.id).length, 1); await app.waitUntil(() => app.st.searchCalls.torque > 3, 20000, "skanowanie"); assert.equal(ai, 1); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await test("Zlecenie z Discorda przyszło podczas ostatniego sprawdzania strony: najpierw odpowiedź dla osoby na Discordzie, potem odświeżenie", async () => {
  let ready = false, give = false, given = false, doneAt = 0, reloadedAt = 0;
  const app = await openApp({ cfg: { discordBot: BOT }, test: QUICK, world: world({ discord: (b) => { if (b.action === "reply-done") doneAt = Date.now(); return bridge(b); },
    version: () => ({ local: true, app: ready ? NEW : null, restarting: false }), page: async (html, n, nav) => { if (nav && n === 2) reloadedAt = Date.now(); if (!nav && !given) { give = true; await pause(1800); } return ready ? asNew(html) : html; },
    replyJob: async () => { for (let i = 0; i < 10 && !give; i++) await pause(100); if (give && !given) { given = true; return TALK; } return null; }, ai: async () => { await pause(2500); return geminiResp(JSON.stringify({ stan: "pytanie", sens: "Jest.", odpowiedz_de: "Danke!", odpowiedz_pl: "Dzięki!" })); } }) });
  try { await pause(500); ready = true; await app.waitUntil(() => app.st.pageLoads === 2, 30000, "odświeżenie"); assert.ok(given && doneAt, "zlecenie obsłużone"); assert.ok(reloadedAt >= doneAt, `odświeżenie ${reloadedAt - doneAt} ms od odpowiedzi`); assert.deepEqual(app.st.errors, []); } finally { await app.close(); }
});

await test("Odświeżenie się nie udało, a bot akurat nie odpowiada: skaner wraca sam, a STOP w tym czasie naprawdę zatrzymuje", async () => {
  let ready = false, down = false; const app = await openApp({ cfg: { discordBot: BOT }, test: QUICK, world: world({ version: () => ({ local: true, app: ready ? NEW : null, restarting: false }), page: (html, n, nav) => { if (nav) return html; down = true; return { status: 500, body: "" }; }, discord: (b) => (b.action === "config" && down ? { ok: false, status: 503, error: "Bot się łączy" } : bridge(b)) }) });
  try {
    await app.start(); await app.waitUntil(() => scans(app) > 1, 20000, "skanowanie"); ready = true; await app.waitUntil(() => down, 20000, "nieudane odświeżenie"); ready = false; await pause(2500); const n = scans(app); await pause(800); assert.equal(scans(app), n, "bez bota nie skanuje");
    down = false; await app.waitUntil(() => scans(app) > n + 1, 20000, "wrócił sam"); assert.equal(app.st.pageLoads, 1);
    ready = true; await app.waitUntil(() => down, 20000, "drugie nieudane odświeżenie"); ready = false; await pause(300); await app.stop(); down = false; const m = scans(app); await pause(2500); assert.equal(scans(app), m, "STOP działa"); assert.equal(await ls(app, "ddf_autorun"), null); assert.equal(await app.page.getByRole("button", { name: /Start — skanuj/ }).count(), 1); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await test("Druga karta (podgląd) nie zgłasza serwerowi „zatrzymany” za kartę, która skanuje", async () => {
  const app = await openApp({ test: QUICK, world: world() });
  try {
    await app.start(); await app.waitUntil(() => scans(app) > 1, 20000, "skanowanie"); const b = await openApp({ world: world(), keepContext: app.ctx, test: QUICK });
    try { await b.waitUntil(async () => /tylko podglądem|innej karcie/.test(await b.text()), 15000, "podgląd"); await pause(500); assert.ok((b.st.heartbeats || []).every((h) => h.running), JSON.stringify(b.st.heartbeats)); assert.equal(b.st.searchCalls.torque || 0, 0); } finally { await b.close(); }
  } finally { await app.close(); }
});

await test("Dwie karty i dwa starty naraz: STOP w jednej karcie zatrzymuje też wznawianie w drugiej; spóźniony błąd wznawiania obok ręcznego Startu niczego nie zostawia", async () => {
  const slowConfig = (app, answer, ms) => app.page.route("**/api/discord-bridge", async (route) => { const b = JSON.parse(route.request().postData()); if (b.action === "config") await pause(ms); await route.fulfill({ contentType: "application/json", body: JSON.stringify(b.action === "config" ? answer() : bridge(b)) }).catch(() => {}); });
  const a = await openApp({ cfg: { discordBot: BOT }, test: QUICK, world: world({ discord: bridge }) });
  try {
    await a.start(); await a.waitUntil(() => scans(a) > 1, 20000, "skanowanie"); const b = await openApp({ world: world({ discord: bridge }), keepContext: a.ctx, test: QUICK }); await slowConfig(b, () => bridge({ action: "config" }), 2500);
    try { await pause(5600); await a.stop(); await a.waitStopped(); await pause(4500); assert.equal(b.st.searchCalls.torque || 0, 0, "druga karta nie ruszyła"); assert.equal(await ls(b, "ddf_autorun"), null); assert.equal(await b.page.getByRole("button", { name: "⏹ Nie wznawiaj" }).count(), 0); } finally { await b.close(); }
  } finally { await a.close(); }
  let bad = true; const c = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: QUICK, world: world({ discord: bridge }) });
  try {
    let n = 0; await c.page.route("**/api/discord-bridge", async (route) => { const q = JSON.parse(route.request().postData()), first = q.action === "config" && ++n === 1; if (first) await pause(3000); await route.fulfill({ contentType: "application/json", body: JSON.stringify(first && bad ? { ok: false, status: 503, error: "Bot się łączy" } : bridge(q)) }).catch(() => {}); });
    await c.waitUntil(() => n >= 1, 9000, "wznawianie czeka na bota"); await c.start(); await c.waitUntil(() => scans(c) > 0, 10000, "ręczny start"); await pause(3500); await c.stop(); await c.waitStopped(); const k = scans(c); await pause(1800); assert.equal(scans(c), k); assert.equal(await c.page.getByRole("button", { name: "⏹ Nie wznawiaj" }).count(), 0); assert.equal(c.st.heartbeats.at(-1).running, false); assert.deepEqual(c.st.errors, []);
  } finally { await c.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
