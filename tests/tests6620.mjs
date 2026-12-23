// v6.62: e-hardtail droższy, niż pozwalają progi, odpada przed AI; rowery górskie analizowane przed szosami.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const TIERS = { profitTiers: [75, 45, 35, 32], transportCostEur: 70, excludeElektryk: false, nightCheckEnabled: false };
const old = { id: "6200000000", title: "Canyon Torque alt", price: 5000 };
const EB = "Verkaufe mein E-MTB, Bosch CX Motor, 625 Wh Akku, 1200 km, Größe L, regelmäßig gewartet, sonst top. Abholung in Berlin.";

// oferty: { id, title, price, desc }; zwraca wyniki, log i kolejność zapytań do AI
const run = async (offers, check, { cfg = {}, road = [] } = {}) => {
  const asked = [];
  const all = [...offers, ...road];
  const app = await openApp({ cfg: { ...TIERS, ...cfg }, world: {
    search: (k, n) => k === "torque" ? (n >= 2 ? [...offers, old] : [old]) : k === "other" && road.length ? (n >= 2 ? road : []) : [],
    detail: (id) => ({ desc: all.find(o => o.id === id)?.desc || EB, images: 2 }),
    ai: (b) => { const l = all.find(o => promptOf(b).includes(`Tytuł: ${o.title}`)); if (l) asked.push(l.id); return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: l?.price || 1000, szacowana_sprzedaz_eur: 500 })); } } });
  try {
    await app.start();
    await app.waitUntil(async () => { const r = JSON.parse(await app.ls("ddf_results") || "[]").map(x => x.listing?.listingId); return offers.every(o => r.includes(o.id)); }, 30000, "wyniki wszystkich ofert");
    const res = Object.fromEntries(JSON.parse(await app.ls("ddf_results")).map(x => [x.listing.listingId, x.analysis]));
    await check({ res, asked, seen: JSON.parse(await app.ls("ddf_seen")), app });
    assert.deepEqual(app.st.errors, []);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
};

await test("E-hardtail po tytule, modelu albo opisie i powyżej 505 € → bez AI, z powodem; do 505 € → AI", async () => {
  const O = [
    { id: "6200000001", title: "Haibike Hardtail E-MTB 29 Zoll", price: 980 },
    { id: "6200000002", title: "Cube Reaction Hybrid 2021", price: 760 },
    { id: "6200000003", title: "Fischer E-Mountainbike 29 Zoll", price: 800, desc: "E-MTB Hardtail mit Bafang Motor, 557 Wh, Rahmenhöhe 48 cm, wenig gefahren." },
    { id: "6200000004", title: "Cube Reaction Hybrid One", price: 500 },
    { id: "6200000005", title: "Scott Aspect eRide 2019", price: 300 },
  ];
  await run(O, ({ res, asked, seen }) => {
    for (const id of ["6200000001", "6200000002", "6200000003"]) { assert.ok(!asked.includes(id), `bez AI: ${id}`); assert.equal(res[id].decyzja, "nie"); assert.match(res[id].krotki_opis, /Odrzucone bez AI — elektryczny hardtail za \d+€, a przy Twoich progach opłaca się najwyżej do 505€/); }
    assert.ok(asked.includes("6200000004"), "500 € może być mega okazją — decyduje AI");
    assert.ok(!asked.includes("6200000005")); assert.match(res["6200000005"].krotki_opis, /najwyżej do 212€/, "do rocznika 2019 niższy sufit");
    assert.equal(seen.find(e => String(e.id).includes("6200000001"))?.rej, "eht", "powód zapamiętany dla „Sprawdź rower”, ale nie na stałe");
  });
});

await test("Fulle, dirty i rowery, o których nie wiadomo, dalej idą do AI", async () => {
  const O = [
    { id: "6200000011", title: "Cube Stereo Hybrid 140", price: 1300, desc: EB + " Kein Hardtail, sondern Fully." },
    { id: "6200000012", title: "NS Dirt Hardtail", price: 900, desc: "Dirtbike, Pike DJ, kaum gefahren, Rahmen top." },
    { id: "6200000013", title: "Raymon E-Mountainbike", price: 1200, desc: EB + " Fährt sich besser als mein altes Hardtail." },
    { id: "6200000014", title: "E-MTB Bosch 29 Zoll", price: 1100, desc: EB + " Verkauf wegen Umstieg auf ein Hardtail." },
  ];
  await run(O, ({ asked }) => { for (const o of O) assert.ok(asked.includes(o.id), `${o.title} → AI`); });
});

await test("Rozpoznanie e-hardtaila: modele, zaprzeczenia, pedały HT, wersje FS", () => {
  // stałe i funkcje wycięte wprost ze strony skanera
  const pick = (name) => src.match(new RegExp(`^const ${name} = .*$`, "m"))[0];
  const M = new Function(`${["KB_EMTB_RE", "EMOTOR_TEXT_RE", "KB_DIRT_RE", "looksElectric"].map(pick).join("\n")}\n${src.slice(src.indexOf("const EHT_TEXT_RE"), src.indexOf("const normalizeShock"))}\nreturn { eHardtailSign };`)();
  const yes = ["Raymon HardRay E 4.0", "Conway Cairon S 2.0 E-MTB", "Ghost E-Teru Essential Bosch 500 Wh", "Mondraker Prime E-MTB", "KTM Macina Team 291 Bosch CX 625 Wh", "Merida eBig.Nine 400 E-MTB", "Canyon Grand Canyon:ON 7", "Specialized Turbo Levo HT Comp", "Trek Powerfly 5 E-Bike Hardtail"];
  const no = ["Conway Cairon FS 2.0 E-MTB", "Raymon FullRay E-Seven 6.0", "Specialized Turbo Levo Comp mit HT Pedale", "Cube Stereo Hybrid 120", "Haibike AllMtn 3 E-MTB", "Cube Reaction Pro", "Canyon Torque AL 6", "E-MTB Fully Tausch gegen Hardtail"];
  for (const t of yes) assert.ok(M.eHardtailSign(t, EB), t);
  for (const t of no.slice(0, 5)) assert.equal(M.eHardtailSign(t, EB), null, t);
  for (const t of no.slice(5)) assert.equal(M.eHardtailSign(t, ""), null, `bez silnika albo full: ${t}`);
  assert.equal(M.eHardtailSign("E-MTB 29 Zoll", "Bosch CX. Tausch gegen Hardtail möglich."), null);
  assert.equal(M.eHardtailSign("E-MTB 29 Zoll", "Bosch CX. Hardtail gesucht."), null);
  assert.equal(M.eHardtailSign("E-MTB 29 Zoll", "Bosch CX, 500 Wh. Hardtail, Größe L."), "opis");
});

await test("Kolejka: MTB przed szosą, choć szosa przyszła później", async () => {
  const mtb = { id: "6200000021", title: "Canyon Torque AL 5 2021", price: 900 }, mtb2 = { id: "6200000022", title: "Canyon Torque AL 6 2021", price: 950 }, road = { id: "6200000031", title: "Canyon Endurace AL 7.0 2019 Shimano 105", price: 600, desc: "Canyon Endurace AL 7.0, Baujahr 2019, Shimano 105 R7000, Rahmengröße M, sehr gepflegt, Rechnung vorhanden." };
  const job = (l, ago, extra = {}) => ({ listing: { listingId: l.id, title: l.title, price: l.price, href: `https://www.kleinanzeigen.de/s-anzeige/x/${l.id}-217-1234`, desc: "x", bike: "Canyon", ...extra }, stage: "analyze", groqType: extra.profile ? "szosa" : "full", attempts: 0, addedAt: Date.now() - ago });
  const asked = [];
  const app = await openApp({ cfg: { ...TIERS, roadEnabled: true, selectedRoad: ["road_canyon_endurace"] }, ls: { ddf_pending: [job(mtb, 60000), job(road, 1000, { profile: "road" }), job(mtb2, 90000)] }, world: {
    search: () => [], detail: (id) => ({ desc: id === road.id ? road.desc : "Canyon Torque, Baujahr 2021, sehr gepflegt, Fox 38, SRAM GX, Größe L, Rechnung vorhanden." }),
    ai: (b) => { const l = [mtb, mtb2, road].find(o => promptOf(b).includes(`Tytuł: ${o.title}`)); if (l && !asked.includes(l.id)) asked.push(l.id); return geminiResp(analysisJson({ decyzja: "nie", typ_roweru: l === road ? "szosa" : "full", cena_zakupu_eur: l?.price, szacowana_sprzedaz_eur: 500 })); } } });
  try {
    await app.start(); await app.waitUntil(() => asked.length === 3, 30000, "trzy analizy");
    assert.deepEqual(asked, [mtb.id, mtb2.id, road.id], "szosa na końcu, choć jest najnowsza");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
