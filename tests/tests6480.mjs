import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.48 (decyzja właściciela 19.12.2026): szybki tor — listy kategorii (MTB, dirty z BMX / „Andere Fahrräder”, e-bike) co 2,5 min,
// oferty z sita od razu do analizy; pełne przejście wyszukiwań co godzinę. Niepewne na Discord zaraz po analizie.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const now = Date.now();
const base = (ids) => ({ searches: Object.fromEntries(ids.map(id => [id, { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" }])) });
const A = { id: "4800000001", title: "Canyon Torque AL stary", price: 900 };
const OLD = { id: "4800000002", title: "Cube Aim 27,5", price: 300 };
const NEWT = { id: "4800000003", title: "Canyon Torque CF 8 2021", price: 1000 };
const JUNK = { id: "4800000004", title: "Woom 2 Kinderfahrrad pink", price: 250 };
const DIRT = { id: "4800000005", title: "Canyon Torque Dirt umgebaut", price: 600 };
const EB = { id: "4800000006", title: "Canyon Torque:ON 8 2022", price: 1300 };
const FUEL = { id: "4800000007", title: "Trek Fuel EX8 Fully 29", price: 1100 };
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const analyzed = (st, t) => genReqs(st).some(b => promptOf(b).includes(t));
const ok = (b) => b.action ? {} : geminiResp(analysisJson());

await test("Szybki tor: pełne przejście na starcie, potem same listy; nowa oferta z listy MTB → sito → analiza bez wyszukiwania; śmieć odpada", async () => {
  const feed = (k, n) => k !== "feed" ? [] : n === 1 ? [OLD] : [NEWT, JUNK, OLD];
  const search = (k) => k === "torque" ? [A] : [];
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400 }, ls: { ddf_seen: [{ id: A.id, price: 900, lowest: 900, lastSeenAt: now }], ddf_scan_state: base(["canyon_torque"]) },
    world: { feed, search, ai: ok } });
  try {
    await app.start();
    await app.waitLog(/⚡ Listy kategorii: MTB: start \(1 kart zapamiętanych\)/, 30000);
    await app.waitLog(/Cykl #1 zakończony .*pełne przejście wyszukiwań/, 60000);
    await app.waitLog(/⚡ Listy kategorii: 1 nowych ofert do analizy \(Canyon Torque\)/, 60000);
    await app.waitUntil(() => analyzed(app.st, NEWT.title), 30000, "analiza oferty z listy");
    await app.waitUntil(() => (app.st.searchCalls.feed || 0) >= 4, 30000, "kolejne przeglądy list");
    assert.equal(app.st.searchCalls.torque, 1, "wyszukiwanie tylko w pełnym przejściu");
    assert.ok((app.st.searchCalls.feeddirt || 0) >= 2 && (app.st.searchCalls.feedebike || 0) >= 2, "listy dirtów i e-bike");
    const seen = await app.ls("ddf_seen");
    assert.ok(seen.includes(NEWT.id), "oferta z listy w pamięci");
    assert.ok(!seen.includes(JUNK.id), "karta spoza sita nie jest zapamiętywana");
    assert.ok(!app.st.groqReqs.some(b => JSON.stringify(b).includes("Woom")), "śmieć nie idzie do Groqa");
    const fl = JSON.parse(await app.ls("ddf_fast_lane"));
    assert.ok(fl.lastFullAt > 0, "zapisany czas pełnego przejścia");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Listy dirtów (BMX / sonstiges) i e-bike: trafienia sita idą do analizy; adresy z filtrami typów", async () => {
  const urls = [];
  const feed = (k, n, st, url) => { urls.push(url); if (n === 1) return []; return k === "feeddirt" ? [DIRT] : k === "feedebike" ? [EB] : []; };
  // pierwsza lista każdego rodzaju jest pusta → „start” trwa, dopóki nie przyjdzie karta; dlatego pamięć poprzedniej listy podajemy z góry
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400 },
    ls: { ddf_scan_state: base(["canyon_torque"]), ddf_fast_lane: { last: { mtb: ["1"], dirt: ["1"], ebike: ["1"] }, lastFullAt: 9e15, gaps: 0 } },
    world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => analyzed(app.st, DIRT.title) && analyzed(app.st, EB.title), 60000, "analiza dirta i e-MTB z list");
    assert.ok(urls.some(u => /preis:200:1400\/c217\+fahrraeder\.type_s:\(bmx,sonstiges\)$/.test(u)), "lista dirtów: " + urls.slice(0, 4).join(" | "));
    assert.ok(urls.some(u => /preis:200:1400\/c217\+fahrraeder\.type_s:ebike$/.test(u)), "lista e-bike");
    assert.ok(!app.st.searchCalls.torque, "ostatnie pełne przejście świeże → bez wyszukiwań");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Sito: „Fuel EX” łapie „Fuel EX8”", async () => {
  const feed = (k, n) => k === "feed" && n > 1 ? [FUEL] : [];
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400, selectedBikes: ["trek_fuel_ex"] },
    ls: { ddf_scan_state: base(["trek_fuel_ex"]), ddf_fast_lane: { last: { mtb: ["1"], dirt: ["1"], ebike: ["1"] }, lastFullAt: 9e15, gaps: 0 } },
    world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => analyzed(app.st, FUEL.title), 60000, "Fuel EX8 przez sito");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Blokada listy (HTTP 403) → przerwa jak przy wyszukiwaniach, bez kolejnych zapytań", async () => {
  const feed = (k, n) => k === "feed" && n > 1 ? { status: 403 } : [];
  const app = await openApp({ cfg: { fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400 },
    ls: { ddf_scan_state: base(["canyon_torque"]), ddf_fast_lane: { last: { mtb: ["1"], dirt: ["1"], ebike: ["1"] }, lastFullAt: 9e15, gaps: 0 } },
    world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitLog(/⛔ Kleinanzeigen blokuje listę kategorii \(HTTP 403\) — przerwa 20 min/, 60000);
    const calls = app.st.searchCalls.feed;
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(app.st.searchCalls.feed, calls, "w przerwie bez zapytań");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Wyłączony szybki tor: dawny cykl (wyszukiwania co cykl, bez list)", async () => {
  const app = await openApp({ cfg: { fastLane: false, nightCheckEnabled: false, maxBuyPrice: 1400 }, ls: { ddf_scan_state: base(["canyon_torque"]) },
    world: { feed: () => [], search: (k) => k === "torque" ? [A] : [], ai: ok } });
  try {
    await app.start();
    await app.waitLog(/Cykl #2 zakończony .*czekam 60 s/, 60000);
    assert.ok(app.st.searchCalls.torque >= 2);
    assert.ok(!app.st.searchCalls.feeddirt && !app.st.searchCalls.feedebike, "bez list");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Niepewne na Discord zaraz po analizie — nie czekają, aż skończą się wyszukiwania", async () => {
  let sentWhileSearching = null;
  const isUnc = (b) => /Niepewn/i.test(JSON.stringify(b));
  const search = async (k, n, st) => {
    if (k === "torque") return [A, NEWT];
    if (k === "slash" && n === 1) { // drugie wyszukiwanie cyklu #1 trwa, dopóki niepewny nie trafi na Discord (najwyżej 15 s)
      const t0 = Date.now();
      while (Date.now() - t0 < 15000 && !st.discord.some(isUnc)) await new Promise(r => setTimeout(r, 100));
      sentWhileSearching = st.discord.some(isUnc);
    }
    return [];
  };
  const app = await openApp({ cfg: { fastLane: false, nightCheckEnabled: false, maxBuyPrice: 1400, selectedBikes: ["canyon_torque", "trek_slash"] },
    ls: { ddf_seen: [{ id: A.id, price: 900, lowest: 900, lastSeenAt: now }], ddf_scan_state: base(["canyon_torque", "trek_slash"]) },
    world: { search, ai: (b) => b.action ? {} : geminiResp(analysisJson({ decyzja: "niepewne", niepewne_kategoria: "nieznany_model", szacowana_sprzedaz_eur: null, przewidywany_zysk: 0, oplaca_sie: false, krotki_opis: "Nieznany model" })) } });
  try {
    await app.start();
    await app.waitUntil(() => sentWhileSearching !== null, 60000, "drugie wyszukiwanie");
    assert.equal(sentWhileSearching, true, "niepewny wysłany w trakcie wyszukiwań");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
