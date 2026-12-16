import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.40: tryb próbny listy kategorii — 1 strona najnowszych MTB co cykl + sito z fraz wyszukiwań, tylko porównanie (bez analizy)
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const now = Date.now();
const baseline = { searches: { canyon_torque: { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" } } };
const A = { id: "4000000001", title: "Canyon Torque AL stary", price: 900 };
const OLD = { id: "4000000002", title: "Cube Aim 27,5", price: 300 };
const NEWT = { id: "4000000003", title: "Canyon Torque CF 8 2021", price: 1200 }; // bez daty — próg 6 h zależy od godziny testu
const JUNK = { id: "4000000004", title: "Woom 2 Kinderfahrrad pink", price: 250, date: "Heute, 10:01" };
const TOOEXP = { id: "4000000005", title: "Canyon Torque CF 9", price: 1390, desc: "Rahmen" };
const genReqs = (st) => st.aiReqs.filter(b => !b.action);

await test("Lista kategorii: nowe karty przez sito, porównanie z wyszukiwaniem, bez analizy i bez zapisu do pamięci ofert", async () => {
  const feed = (k, n) => n === 1 ? [OLD] : [NEWT, JUNK, OLD];
  const search = (k, n) => k !== "torque" ? [] : n === 1 ? [A] : [A, NEWT];
  const app = await openApp({ cfg: { feedTrial: true, maxBuyPrice: 1400 }, ls: { ddf_seen: [{ id: A.id, price: 900, lowest: 900, lastSeenAt: now }], ddf_scan_state: baseline },
    world: { feed, search, ai: () => ({}) } });
  try {
    await app.start();
    await app.waitLog(/🧪 Lista kategorii \(próba, bez analizy\): MTB: start \(1 kart zapamiętanych\)/, 30000);
    await app.waitLog(/🧪 Lista kategorii \(próba, bez analizy\): MTB: 1 str\., 2 nowych, sito 1 \(Canyon Torque\)/, 90000);
    await app.waitLog(/Cykl #2 zakończony/, 60000);
    const ft = JSON.parse(await app.ls("ddf_feed_trial"));
    assert.equal(ft.ids[NEWT.id].m, "canyon_torque");
    assert.ok(ft.ids[NEWT.id].f && ft.ids[NEWT.id].sr, "lista i wyszukiwanie");
    assert.ok(ft.ids[NEWT.id].f <= ft.ids[NEWT.id].sr, "lista przed wyszukiwaniem w tym samym cyklu");
    assert.ok(!ft.ids[JUNK.id].m, "śmieć odrzucony przez sito");
    const seen = await app.ls("ddf_seen");
    assert.ok(!seen.includes(JUNK.id), "lista nie zapisuje do pamięci ofert");
    assert.ok(!app.st.groqReqs.some(b => JSON.stringify(b).includes("Woom")), "śmieć nie idzie do Groqa");
    assert.ok(!genReqs(app.st).some(b => JSON.stringify(b).includes("Woom")), "śmieć nie idzie do AI");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Podsumowanie próby: lista miała / sito odrzuciło / listy nie było; e-MTB osobno", async () => {
  const t = now - 3 * 3600e3;
  const ids = {
    "4100000001": { f: t, nw: 1, m: "canyon_torque", sr: t + 4 * 60e3, sid: "canyon_torque", t: "Canyon Torque OK" },
    "4100000002": { f: t, nw: 1, sr: t + 60e3, sid: "canyon_torque", t: "Torque nur im Text" },
    "4100000003": { sr: t, sid: "canyon_torque", t: "Torque falsche Kategorie" },
    "4100000004": { sr: t, sid: "trek_rail", t: "Trek Rail 5" },
    "4100000005": { f: t, nw: 1 },
  };
  const app = await openApp({ cfg: { feedTrial: true }, ls: { ddf_scan_state: baseline, ddf_feed_trial: { startedAt: t, ids, last: { mtb: ["4100000005"] }, pages: 9, gaps: 1, reportAt: 0 } },
    world: { feed: () => [], search: () => [], ai: () => ({}) } });
  try {
    await app.start();
    await app.waitLog(/🧪 Próba listy kategorii \(3\.0 h\): nowe karty 3, sito przepuściło 1 · nowe oferty z wyszukiwań: lista miała 1 \(średnio 4 min wcześniej\) · sito odrzuciło 1 \(„Torque nur im Text”\) · listy nie było 1 \(„Torque falsche Kategorie”\) · e-MTB 1 \(zostają wyszukiwaniami\) · tylko z listy 0 · strony 10, braki ciągłości 1/, 30000);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Sito: wszystkie słowa frazy jako całe słowa, opis z karty, zakres cen wyszukiwania; brak ciągłości → strona 2", async () => {
  const P1 = Array.from({ length: 3 }, (_, i) => ({ id: `420000000${i}`, title: `Fahrrad ${i}`, price: 500, date: "Heute, 10:00" }));
  const urls = [];
  const feed = (k, n, st, url) => { urls.push(url); if (n === 1) return [OLD]; if (/seite:2/.test(url)) return [OLD]; return [...P1, { id: "4200000009", title: "Enduro Fully", desc: "Verkaufe mein Canyon Torque, top", price: 800, date: "Heute, 10:02" }, { ...TOOEXP, price: 1500, id: "4200000010" }, { id: "4200000011", title: "Canyon Torquemada", price: 700 }]; };
  const app = await openApp({ cfg: { feedTrial: true, maxBuyPrice: 1400 }, ls: { ddf_scan_state: baseline }, world: { feed, search: () => [], ai: () => ({}) } });
  try {
    await app.start();
    await app.waitLog(/MTB: 2 str\., 6 nowych, sito 1 \(Canyon Torque\)/, 90000);
    assert.ok(urls.some(u => /seite:2\/preis:200:1400\/c217\+fahrraeder\.type_s:mountainbike/.test(u)), "strona 2");
    assert.ok(urls.every(u => /anzeige:angebote/.test(u)), "tylko oferty");
    const ft = JSON.parse(await app.ls("ddf_feed_trial"));
    assert.equal(ft.ids["4200000009"].m, "canyon_torque", "fraza w opisie karty");
    assert.ok(!ft.ids["4200000010"].m, "powyżej limitu ceny");
    assert.ok(!ft.ids["4200000011"].m, "tylko całe słowa");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
