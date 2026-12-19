import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.52 (decyzja właściciela 19.12.2026): szosy / gravele TYLKO jako okazje (bez „niepewnych” i „na granicy”) i w rozmiarze
// na 176 cm wzrostu (53–56 cm / M / M-L). Inny albo nieznany rozmiar — okazja tylko przy zysku ≥ 65% ceny zakupu.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const blk = src.match(/const ROAD_FIT_CM_MIN[\s\S]*?return m \? roadSizeOne\(m\[1\]\) : null;\n\};/);
const S = new Function(`${blk[0]}\nreturn { roadSizeFits, ROAD_OTHER_SIZE_MIN_PROFIT };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("rozmiar ramy: 53–56 cm i M / M-L pasują, reszta nie, brak rozmiaru = nie wiadomo; rozmiar także z tytułu / opisu", async () => {
  assert.equal(S.ROAD_OTHER_SIZE_MIN_PROFIT, 65);
  const f = (r, title = "", desc = "") => S.roadSizeFits(r, { title, fullDesc: desc });
  for (const r of ["56 cm", "53", "54,5 cm", "RH 55", "M", "m", "M/L", "54/M"]) assert.equal(f(r), true, `pasuje: ${r}`);
  for (const r of ["58 cm", "52", "60", "RH 62", "L", "XL", "S", "XS", "S/M", "L/XL"]) assert.equal(f(r), false, `nie pasuje: ${r}`);
  assert.equal(f(null), null); assert.equal(f(""), null);
  assert.equal(f(null, "Canyon Endurace Rahmengröße 54"), true);
  assert.equal(f(null, "Rose Pro SL", "Rahmenhöhe: 58 cm, Ultegra"), false);
  assert.equal(f(null, "Trek Domane", "Größe: 56cm"), true);
  assert.equal(f(null, "Cube Attain 28 Zoll 2x11", "Shimano 105, 22 Gänge"), null, "28 Zoll / 22 Gänge to nie rozmiar");
  assert.equal(f(null, "Rose Gr. L Carbon"), false);
});

// ── Aplikacja ──
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const R0 = { id: "3000000001", title: "Canyon Endurace AL 6.0 alt", price: 600 };
const NAPED = { grupa: "Shimano Ultegra R8000", biegi: "2x11", zrodlo: "opis", hamulce: "tarczowe" };
const FAKTY = { rocznik: 2018, rocznik_zrodlo: "opis", rocznik_zakres: null, e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const deals = (st) => st.discord.filter(d => d.payload.embeds && /OKAZJA/.test(d.payload.embeds[0].title));

await test("aplikacja: okazja tylko w pasującym rozmiarze albo przy zysku ≥ 65%; „niepewne” i „na granicy” szos → nic na Discordzie", async () => {
  const C = {
    fit:    { id: "3000006521", title: "Canyon Endurace CF 8.0 Ultegra 2018", price: 500, size: "56 cm", sale: 800, desc: "Rahmenhöhe 56 cm, Ultegra R8000, 2018." },
    big:    { id: "3000006522", title: "Canyon Endurace CF SL Disc 2018", price: 500, size: "60 cm", sale: 800, desc: "Rahmenhöhe 60 cm, Ultegra R8000, 2018." },
    bigMega:{ id: "3000006523", title: "Canyon Endurace CF SLX 2018", price: 500, size: "60 cm", sale: 1000, desc: "Rahmenhöhe 60 cm, Ultegra Di2, 2018." },
    noSize: { id: "3000006524", title: "Canyon Endurace CF Disc 7.0 2018", price: 500, size: null, sale: 800, desc: "Ultegra R8000, 2018, guter Zustand." },
    unc:    { id: "3000006525", title: "Canyon Endurace WMN CF 2018", price: 500, size: "54", sale: 800, desc: "Rahmenhöhe 54 cm.", decyzja: "niepewne" },
    near:   { id: "3000006526", title: "Canyon Endurace CF 7.0 2018", price: 500, size: "55", sale: 650, desc: "Rahmenhöhe 55 cm, 105.", decyzja: "nie" },
  };
  const byId = Object.fromEntries(Object.values(C).map(c => [c.id, c]));
  const byTitle = (p) => Object.values(C).find(c => p.includes(`Tytuł: ${c.title}`));
  let phase = 1;
  const app = await openApp({ cfg: { profitTiers: [27, 27, 27, 27], transportCostEur: 70, groqClassifierKey: "gsk_test", roadEnabled: true, selectedRoad: ["road_canyon_endurace"],
      roadWebhook: "https://discord.com/api/webhooks/1/road", uncertainWebhook: "https://discord.com/api/webhooks/1/unc", nearWebhook: "https://discord.com/api/webhooks/1/near" },
    world: { detail: (id) => ({ desc: byId[id]?.desc || "Alt.", images: 3 }), groq: () => groqResp("szosa"),
      search: (k, n, st, url) => /Canyon Endurace/.test(url) ? [R0, ...(phase >= 2 ? Object.values(C).map(({ id, title, price }) => ({ id, title, price })) : [])] : k === "torque" ? [A] : [],
      ai: (b) => {
        if (b.action) return {};
        const p = (b.messages?.[0]?.parts || []).map(x => x.text || "").join("\n") || b.messages?.[0]?.content || "";
        const c = byTitle(typeof p === "string" ? p : JSON.stringify(p));
        if (!c) return geminiResp(analysisJson({ typ_roweru: "szosa", decyzja: "nie", szacowana_sprzedaz_eur: 300, przewidywany_zysk: -100, naped: NAPED }));
        return geminiResp(analysisJson({ typ_roweru: "szosa", decyzja: c.decyzja || "tak", niepewne_kategoria: c.decyzja === "niepewne" ? "za_malo_opisu" : undefined,
          cena_zakupu_eur: c.price, szacowana_sprzedaz_eur: c.sale, przewidywany_zysk: c.sale - c.price - 70, rozmiar_ramy: c.size, naped: NAPED, fakty: FAKTY,
          rama: { material: "karbon", zrodlo: "tekst", dowod: null, sprzedaz_alu_eur: null } }), { imagesAttached: b.imageUrls?.length || 0 });
      } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    const res = async () => JSON.parse(await app.ls("ddf_results") || "[]");
    await app.waitUntil(async () => { const r = await res(); return Object.values(C).every(c => r.some(x => x.listing.listingId === c.id)); }, 90000, "wszystkie szosy ocenione");
    await app.page.waitForTimeout(3000);
    const r = await res(), dec = (c) => r.find(x => x.listing.listingId === c.id).analysis.decyzja;
    assert.equal(dec(C.fit), "tak", "56 cm, 46% → okazja");
    assert.equal(dec(C.big), "nie", "60 cm, 46% → nie");
    assert.equal(dec(C.bigMega), "tak", "60 cm, 86% → okazja");
    assert.equal(dec(C.noSize), "nie", "rozmiar nieznany, 46% → nie");
    assert.equal(dec(C.unc), "nie", "niepewne → nie");
    assert.equal(dec(C.near), "nie");
    const d = deals(app.st).map(x => x.payload.embeds[0].title).join(" | ");
    assert.equal(deals(app.st).length, 2, d);
    assert.match(d, /CF 8\.0 Ultegra/); assert.match(d, /CF SLX/);
    assert.ok(!app.st.discord.some(x => /Niepewny|NA GRANICY|Na granicy/i.test(JSON.stringify(x.payload))), "bez niepewnych i na granicy");
    const why = (c) => r.find(x => x.listing.listingId === c.id).analysis.krotki_opis || "";
    assert.match(why(C.big), /\(Rozmiar 60 cm nie pasuje \(53–56 cm \/ M\), a zysk \d+% < 65%\)/);
    assert.match(why(C.noSize), /\(Rozmiar nieznany nie pasuje/);
    assert.match(why(C.unc), /szosa „niepewna” — szosy tylko jako okazje/);
    assert.ok(!/nie pasuje/.test(why(C.fit)) && !/nie pasuje/.test(why(C.bigMega)));
  } finally { await close(app); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
