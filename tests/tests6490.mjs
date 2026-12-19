import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.49 (decyzja właściciela 19.12.2026): nowe wyszukiwania (Specialized Status, Cube TWO15, Bulls Wild Edge, Raymon TrailRay),
// Giant raz zaznaczony, druga sieć — rowery spoza wyszukiwań od 700 € ze słowem typu w tytule / opisie karty.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const now = Date.now();
const base = (ids) => ({ searches: Object.fromEntries(ids.map(id => [id, { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" }])) });
const LANE = { last: { mtb: ["1"], dirt: ["1"], ebike: ["1"] }, lastFullAt: 9e15, gaps: 0 };
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const analyzed = (st, t) => genReqs(st).some(b => promptOf(b).includes(t));
const ok = (b) => b.action ? {} : geminiResp(analysisJson());
const TWO = { id: "4900000001", title: "Cube Two 15 pro Mountain Bike", price: 1200 };
const NET = { id: "4900000002", title: "Haibike Xduro Enduro Fully", price: 950 };
const NET_CHEAP = { id: "4900000003", title: "Ghost Kato Fully", price: 650 };
const NO_KW = { id: "4900000004", title: "Scott Aspect 940 Mountainbike", price: 900 };
const NET_DESC = { id: "4900000005", title: "Mondraker Foxy", desc: "Verkaufe mein Enduro, top Zustand", price: 1100 };
const NET_EB = { id: "4900000006", title: "Orbea Wild FS E-MTB", price: 1300 };

await test("Sito: odmiana pisowni „Cube Two 15” łapie wyszukiwanie Cube TWO15", async () => {
  const feed = (k, n) => k === "feed" && n > 1 ? [TWO] : [];
  const app = await openApp({ cfg: { fastLane: true, unknownNet: false, nightCheckEnabled: false, maxBuyPrice: 1400, selectedBikes: ["cube_two15"] },
    ls: { ddf_scan_state: base(["cube_two15"]), ddf_fast_lane: LANE }, world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => analyzed(app.st, TWO.title), 60000, "Cube Two 15 przez sito");
    await app.waitLog(/⚡ Listy kategorii: 1 nowych ofert do analizy \(Cube TWO15\)/, 20000);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Druga sieć: od 700 € ze słowem typu (tytuł albo opis karty, także lista e-bike) → analiza; tańsze i bez słowa — nie", async () => {
  const feed = (k, n) => n === 1 ? [] : k === "feed" ? [NET, NET_CHEAP, NO_KW, NET_DESC] : k === "feedebike" ? [NET_EB] : [];
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400, excludeElektryk: false },
    ls: { ddf_scan_state: base(["canyon_torque"]), ddf_fast_lane: LANE }, world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => analyzed(app.st, NET.title) && analyzed(app.st, NET_DESC.title) && analyzed(app.st, NET_EB.title), 60000, "analiza z drugiej sieci");
    const p = promptOf(genReqs(app.st).find(b => promptOf(b).includes(NET.title)));
    assert.match(p, /Model\/kategoria wyszukiwania: 🕸 Spoza wyszukiwań \(od 700 €\)/);
    const seen = await app.ls("ddf_seen");
    assert.ok(!seen.includes(NET_CHEAP.id) && !seen.includes(NO_KW.id), "poniżej 700 € i bez słowa typu — nietknięte");
    assert.ok(!app.st.groqReqs.some(b => /Ghost Kato|Scott Aspect/.test(JSON.stringify(b))), "nie idą do Groqa");
    await app.waitLog(/🕸 spoza wyszukiwań/, 10000);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Druga sieć wyłączona w Ustawieniach → rowery spoza wyszukiwań nietknięte", async () => {
  const feed = (k, n) => k === "feed" && n > 1 ? [NET] : [];
  const app = await openApp({ cfg: { fastLane: true, unknownNet: false, nightCheckEnabled: false, maxBuyPrice: 1400 },
    ls: { ddf_scan_state: base(["canyon_torque"]), ddf_fast_lane: LANE }, world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => (app.st.searchCalls.feed || 0) >= 4, 30000, "kilka przeglądów list");
    assert.ok(!(await app.ls("ddf_seen") || "").includes(NET.id));
    assert.ok(!analyzed(app.st, NET.title));
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Giant zaznaczony raz (giantV649), potem odznaczenie zostaje", async () => {
  const app = await openApp({ cfg: { giantV649: false, selectedBikes: ["canyon_torque"] }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.locator("summary", { hasText: "⚙️ Zaawansowane" }).click();
    await app.page.getByLabel("Szybki tor").check(); // dowolna zmiana → zapis ustawień
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_cfg") || "{}").giantV649 === true, 8000, "zapis");
    const c = JSON.parse(await app.ls("ddf_cfg"));
    assert.ok(c.selectedBikes.includes("giant"), "Giant zaznaczony");
    assert.ok(c.selectedBikes.includes("canyon_torque"));
    assert.ok(c.knownBikes.includes("specialized_status") && c.knownBikes.includes("raymon_trailray"), "nowe wyszukiwania na liście");
  } finally { await app.close(); }
  const app2 = await openApp({ cfg: { giantV649: true, selectedBikes: ["canyon_torque"] }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app2.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app2.page.locator("summary", { hasText: "⚙️ Zaawansowane" }).click();
    await app2.page.getByLabel("Szybki tor").check();
    await app2.waitUntil(async () => JSON.parse(await app2.ls("ddf_cfg") || "{}").fastLane === true, 8000, "zapis");
    assert.ok(!JSON.parse(await app2.ls("ddf_cfg")).selectedBikes.includes("giant"), "po migracji wybór właściciela");
  } finally { await app2.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
