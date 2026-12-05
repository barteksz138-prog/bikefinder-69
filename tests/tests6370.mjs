import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.37 (prośba właściciela): podniesienie limitu ceny nie wrzuca nagle starych ofert do analizy; przycisk „Wyczyść kolejkę”.
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const GOOD = "Sehr gepflegtes Bike, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const okAi = (b) => b.action ? {} : geminiResp(analysisJson({ decyzja: "nie", szacowana_sprzedaz_eur: 950 }), { imagesAttached: b.imageUrls?.length || 0 });
const now = Date.now();

await test("Podniesiony limit ceny: nowo widoczne oferty (także z dzisiaj) tylko zapamiętane, bez analizy", async () => {
  const NEW1 = { id: "3000000011", title: "Canyon Torque CF 8", price: 1300, date: "Heute, 10:00" };
  const NEW2 = { id: "3000000012", title: "Canyon Torque CF 9", price: 1350, date: "Heute, 09:00" };
  const app = await openApp({ cfg: { maxBuyPrice: 1400 },
    ls: { ddf_seen: [{ id: A.id, price: 1000, lowest: 1000, lastSeenAt: now }],
          ddf_scan_state: { searches: { canyon_torque: { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1000" } } } },
    world: { search: (k) => k === "torque" ? [A, NEW1, NEW2] : [], detail: () => ({ desc: GOOD, images: 2 }), ai: okAi } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/, 30000);
    await app.waitLog(/nowy zakres cen — 2 wcześniej niewidocznych ofert tylko zapamiętuję/);
    assert.equal(genReqs(app.st).length, 0, "bez analizy");
    const st = JSON.parse(await app.ls("ddf_scan_state"));
    assert.equal(st.searches.canyon_torque.priceRange, "200:1400");
    const seen = await app.ls("ddf_seen");
    assert.ok(seen.includes(NEW1.id) && seen.includes(NEW2.id), "zapamiętane");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Zapamiętane „za drogie” po podniesieniu limitu: bez obniżki — bez analizy; z obniżką — analiza", async () => {
  const SAME = { id: "3000000021", title: "Canyon Torque CF 7 same", price: 1300 };
  const DROP = { id: "3000000022", title: "Canyon Torque CF 7 drop", price: 1150 };
  const app = await openApp({ cfg: { maxBuyPrice: 1400 },
    ls: { ddf_seen: [{ id: A.id, price: 1000, lowest: 1000, lastSeenAt: now },
                     { id: SAME.id, price: 1300, lowest: 1300, overMax: true, lastSeenAt: now },
                     { id: DROP.id, price: 1300, lowest: 1300, overMax: true, lastSeenAt: now }],
          ddf_scan_state: { searches: { canyon_torque: { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" } } } },
    world: { search: (k) => k === "torque" ? [A, SAME, DROP] : [], detail: () => ({ desc: GOOD, images: 2 }), ai: okAi } });
  try {
    await app.start();
    await app.waitUntil(() => genReqs(app.st).some(b => promptOf(b).includes(DROP.title)), 30000, "analiza obniżki");
    await app.waitLog(/Cykl #1 zakończony/, 30000);
    assert.ok(!genReqs(app.st).some(b => promptOf(b).includes(SAME.title)), "bez obniżki nie powinno iść do AI");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Przycisk „Wyczyść kolejkę”: pojawia się przy ofertach w kolejce, drugie kliknięcie czyści", async () => {
  const job = (id) => ({ listing: { listingId: id, title: `Canyon Torque ${id}`, price: 900, href: `https://www.kleinanzeigen.de/s-anzeige/x/${id}-217-1234`, desc: "", bike: "Canyon Torque" },
    source: "new", stage: "analyze", groqType: "full", attempts: 0, addedAt: now, nextAttemptAt: 0 });
  const app = await openApp({ ls: { ddf_pending: [job("4000000001"), job("4000000002"), job("4000000003")] }, world: { search: () => [], ai: okAi } });
  try {
    const btn = app.page.getByRole("button", { name: /Wyczyść kolejkę do analizy \(3\)/ });
    await btn.click();
    await app.page.getByRole("button", { name: /Na pewno usunąć 3 ogłoszeń/ }).click();
    await app.waitLog(/Wyczyszczono kolejkę do analizy: 3 ogłoszeń/);
    assert.deepEqual(JSON.parse(await app.ls("ddf_pending")), []);
    assert.equal(await app.page.getByRole("button", { name: /Wyczyść kolejkę/ }).count(), 0, "przycisk znika przy pustej kolejce");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
