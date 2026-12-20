import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.54 (uwagi z Discorda 20.12.2026): nowa ogólna baza e-MTB (pokolenie × półka osprzętu + poprawki za markę),
// hardtail rozpoznany z tekstów AI, e-MTB na najtańszym widelcu bez „na granicy”, złotówki na Discordzie (suwak kursu).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const kbSrc = src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="));
const KB = new Function(`${kbSrc}\nreturn KB;`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("baza: pasma e-MTB pokolenie A / B / C × słaby / średni / top, poprawki za markę, dawne kategorie z rocznikami usunięte", async () => {
  const t = KB.chunks.emtb_core.text, core = KB.core;
  for (const x of ["POKOLENIE A, ok. 2016–2019", "POKOLENIE B, ok. 2019–2022", "POKOLENIE C, ok. 2022–2024", "średni: 6000–7500 zł", "top: 9000–11 000 zł",
    "Superior, Kellys, Bulls", "−20–25%", "Sam napęd XT nie robi topu", "Giant Stance E+", "z topowym zawieszeniem do ok. 10 000 zł", "Haibike AllTrail 3", "e-HARDTAIL", "Light eMTB, pierwsza generacja", "Full z małą baterią wewnętrzną", "KOREKTY (orientacyjne"])
    assert.ok(t.includes(x), `wpis e-MTB: ${x}`);
  for (const gone of ["Full Bosch gen.4 / EP8, klasa podstawowa", "Full nowa generacja, duża bateria", "Full carbon premium", "HT podstawowy, stary układ"]) assert.ok(!t.includes(gone), `usunięte: ${gone}`);
  for (const x of ["POKOLENIE B, ok. 2019–2022", "marka mniej znana w PL", "lekkie e-MTB", "e-HARDTAIL"]) assert.ok(core.includes(x), `część ogólna: ${x}`);
  assert.ok(!core.includes("2019–2022, Bosch CX gen. 4 625 Wh / Shimano EP8 504–630 Wh / Specialized 2.1 500–700 Wh, alu | sprzedaż PL 6000–8500 zł"), "stare pasmo z części ogólnej usunięte");
});

const now = Date.now();
const A = { id: "5400000001", title: "Canyon Torque AL alt", price: 1000 };
const DESC = "Verkaufe mein E-Mountainbike, ca. 1000 km, Verschleißteile neu, gepflegter Zustand.";
const FAKTY = { rocznik: 2021, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2020–2022", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const NEAR = "https://discord.com/api/webhooks/3/near";
const run = async ({ cards, ai, cfg = {} }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, selectedBikes: ["canyon_torque"], profitTiers: [32, 32, 32, 32], nightCheckEnabled: false, nearWebhook: NEAR, ...cfg },
    world: { search: () => phase === 1 ? [A] : [A, ...cards], detail: () => ({ desc: DESC }), groq: () => groqResp("elektryk_gorski"), ai } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await check(app);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const resOf = async (app, id) => (JSON.parse(await app.ls("ddf_results") || "[]")).find(x => x.listing?.listingId === id);
const titleIn = (b, t) => JSON.stringify(b.messages || b).includes(t);

await test("Bergamont: AI pisze „brak tylnego amortyzatora”, ale bez pola hardtail → hardtail, wycena przycięta do pasma e-hardtaili, bez „na granicy”", async () => {
  const B = { id: "5400000002", title: "Bergamont E-Mountainbike, ca. 1000 km, Verschleißteile neu", price: 1300 };
  await run({ cards: [B], ai: (b) => b.action ? {} : !titleIn(b, "Tytuł: Bergamont") ? geminiResp(analysisJson({ decyzja: "nie", szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, cena_zakupu_eur: 1000 }))
    : geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", decyzja: "nie", cena_zakupu_eur: 1300, szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 230, fakty: FAKTY,
      widelec: { model: "RockShox 35 Gold", zrodlo: "wyglad", sztywny: false },
      zdjecia: "Bergamont alu, silnik Bosch CX gen.4, napęd 1x; brak tylnego amortyzatora na zdjęciach", ostrzezenia: "możliwe, że to e-hardtail" })) }, async (app) => {
    await app.waitUntil(async () => !!(await resOf(app, B.id)), 40000, "analiza Bergamonta");
    await app.page.waitForTimeout(1500);
    const r = await resOf(app, B.id);
    assert.equal(r.analysis.decyzja, "nie");
    assert.equal(r.analysis.hardtail, true);
    assert.equal(r.analysis.szacowana_sprzedaz_eur, 1030, "przycięte do pasma e-hardtaili 2020+");
    assert.equal(r.analysis.bez_wartosci, true);
    assert.ok(!app.st.discord.some(m => JSON.stringify(m).includes("Bergamont")), "nic na Discordzie");
    const logs = (await app.logs()).join("\n");
    assert.match(logs, /z opisu AI wynika hardtail/);
  });
});

await test("e-MTB full na Suntour XCR → bez „na granicy”; ten sam rower na 35 Gold → „na granicy” z kwotami w złotówkach (kurs 4,30)", async () => {
  const X = { id: "5400000003", title: "Cube Stereo 120 E-MTB Fully Suntour", price: 1300 };
  const G = { id: "5400000004", title: "Cube Stereo 140 E-MTB Fully Gold", price: 1300 };
  const resp = (fork) => geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", decyzja: "nie", cena_zakupu_eur: 1300, szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 230, fakty: FAKTY,
    widelec: { model: fork, zrodlo: "wyglad", sztywny: false }, zdjecia: "full alu z tylnym amortyzatorem, Bosch CX" }));
  await run({ cards: [X, G], ai: (b) => b.action ? {} : titleIn(b, "Tytuł: Cube Stereo 120 E-MTB Fully Suntour") ? resp("SR Suntour XCR 34") : titleIn(b, "Tytuł: Cube Stereo 140 E-MTB Fully Gold") ? resp("RockShox 35 Gold RL")
    : geminiResp(analysisJson({ decyzja: "nie", szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, cena_zakupu_eur: 1000 })) }, async (app) => {
    await app.waitUntil(() => app.st.discord.some(m => JSON.stringify(m).includes("Fully Gold")), 40000, "na granicy dla 35 Gold");
    await app.waitUntil(async () => !!(await resOf(app, X.id)), 30000, "analiza XCR");
    await app.page.waitForTimeout(1500);
    const rx = await resOf(app, X.id);
    assert.equal(rx.analysis.bez_wartosci, true);
    assert.match(rx.analysis.bez_wartosci_powod, /najtańszym widelcu/);
    assert.ok(!app.st.discord.some(m => JSON.stringify(m).includes("Fully Suntour")), "XCR bez „na granicy”");
    const near = app.st.discord.find(m => JSON.stringify(m).includes("Fully Gold"));
    const fields = Object.fromEntries(near.payload.embeds[0].fields.map(f => [f.name, f.value]));
    assert.equal(fields["💰 Cena z ogłoszenia"], "**1300€** (≈ 5590 zł)");
    assert.equal(fields["📈 Szac. sprzedaż PL"], "1600€ (≈ 6880 zł)");
    assert.match(fields["✅ Opłaca się do"], /^\*\*\d+€\*\* \(≈ \d+ zł\)$/);
    assert.match(fields["🤝 Proponuj"], /^\*\*\d+€\*\* \(≈ \d+ zł\) \(zysk ~\d+€ \(≈ \d+ zł\) po transporcie\)$/);
  });
});

await test("okazja: złotówki przy cenie, wycenie i zysku według suwaka (kurs z ustawień 4,50); suwak w Ustawieniach", async () => {
  const D = { id: "5400000005", title: "Canyon Torque CF 8 2021", price: 1000 };
  await run({ cards: [D], cfg: { plnRate: 4.5 }, ai: (b) => b.action ? {} : titleIn(b, "Tytuł: Canyon Torque CF 8")
    ? geminiResp(analysisJson({ cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 2000, przewidywany_zysk: 930, typ_roweru: "full" }))
    : geminiResp(analysisJson({ decyzja: "nie", szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, cena_zakupu_eur: 1000 })) }, async (app) => {
    await app.waitUntil(() => app.st.discord.some(m => m.payload?.embeds?.[0]?.title?.includes("Torque CF 8")), 40000, "okazja");
    const m = app.st.discord.find(x => x.payload?.embeds?.[0]?.title?.includes("Torque CF 8"));
    const fields = Object.fromEntries(m.payload.embeds[0].fields.map(f => [f.name, f.value]));
    assert.equal(fields["💰 Cena z ogłoszenia"], "**1000€** (≈ 4500 zł)");
    assert.equal(fields["📈 Szac. sprzedaż PL"], "2000€ (≈ 9000 zł)");
    assert.match(fields["🤑 Przewidywany zysk"], /^\*\*~930€\*\* \(≈ 4185 zł\)/);
    const cfg = JSON.parse(await app.ls("ddf_cfg"));
    assert.equal(cfg.plnRate, 4.5);
    assert.ok(/Kurs złotówki na Discordzie/.test(src) && /type="range" aria-label="Kurs złotówki na Discordzie" min=\{PLN_DISPLAY_RATE_MIN\} max=\{PLN_DISPLAY_RATE_MAX\} step="0\.01"/.test(src), "suwak 4,00–4,60 co 0,01");
    assert.match(src, /const PLN_DISPLAY_RATE_DEFAULT = 4\.30, PLN_DISPLAY_RATE_MIN = 4\.0, PLN_DISPLAY_RATE_MAX = 4\.6;/);
  });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
