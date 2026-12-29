import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import { openLaptop } from "./laptop.mjs";
import assert from "node:assert/strict";
// v6.95 (właściciel 29.12.2026: „wyczyść te 300 i dodaj przycisk, abym mógł sam to robić”): „Wyczyść kolejkę” działa też w podglądzie, gdy skaner jest w tle.
// Polecenie idzie przez serwer do ukrytego okna. Pamięć widzianych ogłoszeń zostaje, a oferta, którą skaner właśnie ocenia, kończy się normalnie.
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const detail = (id) => ({ price: 900, desc: `${GOOD} Nr. ${id.slice(-3)} ${"abcdefghij"[id.at(-1)].repeat(40)}`, seller: `9${id.slice(-3)}`, images: 2, imgSet: `s${id.slice(-3)}` }); // każdy rower inny, bo podobne idą po kolei
const A = { id: "6950000001", title: "Canyon Torque AL alt", price: 1000 }, T = (n) => ({ id: `695000001${n}`, title: `Canyon Torque CF Nr${n}`, price: 900, loc: `1${n}115 Ort${n}` });
const dealsOf = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title)).map(d => d.payload.embeds[0].title);
const CFG = { nightCheckEnabled: false, aiParallel: false, profitTiers: [35, 35, 35, 35] };
// AI wstrzymuje pierwszą ocenę nowego roweru, dopóki test nie puści: jedna oferta jest „właśnie oceniana”, reszta czeka
const slowAi = () => { let go; const held = new Promise(r => { go = r; }), w = { cards: [], asked: [], go };
  w.world = { search: (k) => (k === "torque" ? [A, ...w.cards] : []), detail, ai: async (b) => { if (b.action) return {}; if (!ofTitle(b, A.title)) { w.asked.push([1, 2, 3, 4].find(n => ofTitle(b, T(n).title))); await held; } return geminiResp(analysisJson(), { imagesAttached: 2 }); } }; return w; };
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }

await test("Skaner w tle, podgląd w karcie: dwa kliknięcia usuwają czekające oferty, zaczęta ocena się kończy; wyczyszczone nie wracają, nowe są oceniane", async () => {
  const w = slowAi(), FAST = { scannerKeepMs: 250, scannerStateMs: 400, scannerWatchedMs: 300, viewEveryMs: 300, scannerRetryMs: 300, autostartRetryMs: 700, updateQuietMs: 0 };
  const lap = await openLaptop({ world: w.world, test: FAST, env: { DDF_TLO_TEST: JSON.stringify({ tick: 400, poll: 100, after: [400, 800, 1500] }) } });
  const state = async () => (await lap.get("/api/skaner?patrze=1&mam=0")).state;
  try {
    const a = await lap.tab({ cfg: CFG }), btn = (name) => a.page.getByRole("button", { name }); await a.start(); await a.waitLog(/Cykl #1 zakończony/);
    await btn("🌙 Przenieś skanowanie w tło").click(); await a.page.getByRole("button", { name: "Przenieś", exact: true }).click(); await lap.wait(async () => (await lap.get("/api/tlo")).running, 40000, "tło działa");
    assert.equal(await btn(/Wyczyść kolejkę/).count(), 0, "pusta kolejka = bez przycisku"); assert.match(await btn(/Zacznij od zera/).innerText(), /nie działa w podglądzie/);
    w.cards.push(T(1), T(2), T(3)); await lap.wait(async () => w.asked.length === 1 && (await state()).pending === 3, 30000, "jedna oceniana, dwie czekają"); const n = w.asked[0];
    await btn(/Wyczyść kolejkę do analizy \(2\)/).click(); await a.page.waitForTimeout(800); assert.equal((await state()).pending, 3, "jedno kliknięcie nic nie usuwa");
    await btn(/Na pewno usunąć 2 ogłoszeń/).click(); await btn(/✅ Usunięto z kolejki: 2 · właśnie oceniane zostają: 1/).waitFor({ timeout: 10000 });
    await lap.wait(async () => (await state()).pending === 1, 8000, "została oceniana"); await lap.wait(async () => /Wyczyszczono kolejkę do analizy: 2 ogłoszeń usuniętych bez analizy \(wrócą tylko przy spadku ceny\), a te, które właśnie oceniam \(1\), dokończę/.test(await a.text()), 8000, "wpis w dzienniku tła");
    await lap.wait(async () => (await btn(/Usunięto z kolejki|Wyczyść kolejkę/).count()) === 0, 15000, "gdy zostały tylko oceniane, przycisku nie ma");
    assert.equal((await lap.get("/api/tlo")).running, true, "skaner działa dalej"); w.go(); await lap.wait(() => dealsOf(lap.st).some(t => t.includes(T(n).title)), 30000, "okazja z zaczętej oceny"); await lap.wait(async () => (await state()).pending === 0, 15000, "kolejka pusta");
    w.cards.push(T(4)); await lap.wait(() => dealsOf(lap.st).some(t => t.includes(T(4).title)), 30000, "nowa oferta oceniona"); assert.deepEqual([...new Set(w.asked)], [n, 4], "wyczyszczone nie wracają"); assert.deepEqual(lap.st.errors, []);
  } finally { w.go(); await lap.close(); }
});

await test("Skaner w tej karcie: czyszczenie w trakcie oceny też zostawia zaczętą i daje z niej okazję", async () => {
  const w = slowAi(), app = await openApp({ cfg: CFG, world: w.world });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); w.cards.push(T(1), T(2), T(3)); await app.waitUntil(() => w.asked.length === 1, 25000, "pierwsza ocena ruszyła"); const n = w.asked[0];
    await app.page.getByRole("button", { name: /Wyczyść kolejkę do analizy \(2\)/ }).click(); await app.page.getByRole("button", { name: /Na pewno usunąć 2 / }).click();
    await app.waitLog(/Wyczyszczono kolejkę do analizy: 2 ogłoszeń usuniętych bez analizy .* \(1\), dokończę/); assert.deepEqual(JSON.parse(await app.ls("ddf_pending")).map(j => j.listing.listingId), [T(n).id]);
    w.go(); await app.waitUntil(() => dealsOf(app.st).some(t => t.includes(T(n).title)), 25000, "okazja z zaczętej oceny"); await app.waitQueueEmpty(); assert.deepEqual([...new Set(w.asked)], [n], "usunięte bez pytania do AI"); assert.equal(await app.countLogs(/Oferta zmieniła się w trakcie analizy/), 0); assert.deepEqual(app.st.errors, []);
  } finally { w.go(); await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("Pełna kolejka (300): na nową ofertę robi miejsce najstarsza czekająca, a nie ta, którą skaner właśnie ocenia", async () => {
  const w = slowAi(), now = Date.now(), job = (i) => { const id = String(6950001000 + i); return { listing: { listingId: id, title: `Canyon Torque CF Stück${i}`, price: 900, href: `https://www.kleinanzeigen.de/s-anzeige/x/${id}-217-1234`, desc: "", bike: "Canyon Torque" }, source: "new", stage: "analyze", groqType: "full", attempts: 0, addedAt: now - 3600000 + i * 1000, nextAttemptAt: 0 }; };
  const app = await openApp({ cfg: CFG, world: w.world, ls: { ddf_pending: Array.from({ length: 300 }, (_, i) => job(i)) } }), ids = async () => JSON.parse(await app.ls("ddf_pending")).map(j => j.listing.listingId);
  try {
    await app.start(); await app.waitUntil(() => w.asked.length === 1, 25000, "najstarsza jest oceniana"); w.cards.push(T(1)); await app.waitLog(/Kolejka: usunięto 1 najstarszych ofert/, 30000);
    const left = await ids(); assert.ok(left.includes("6950001000"), "oceniana zostaje"); assert.ok(!left.includes("6950001001"), "wypada następna najstarsza"); assert.ok(left.includes(T(1).id)); assert.equal(left.length, 300);
    w.go(); await app.waitUntil(() => dealsOf(app.st).some(t => /Stück0(?!\d)/.test(t)), 25000, "okazja z zaczętej oceny"); assert.equal(await app.countLogs(/Oferta zmieniła się w trakcie analizy/), 0); assert.deepEqual(app.st.errors, []);
  } finally { w.go(); await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
