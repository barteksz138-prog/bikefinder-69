import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.59 (decyzja właściciela 22.12.2026: „Utnij wszystkie ht, oczywiście poza dirtówkami”): każdy e-hardtail wyceniany najwyżej na 4500 zł (1030 €),
// a do rocznika 2019 na 2600 zł (600 €) — także Reaction Hybrid i Powerfly HT. Reguła „tylko mega okazja” (zysk ≥ 2× próg) — tests6500.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const KB = new Function(`${src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="))}\nreturn KB;`)();
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }

const A = { id: "5900000001", title: "Canyon Torque AL alt", price: 1000 };
const PEK = { jest: true, gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_rama_eur: 1700 };
let nr = 10;
// ai: jedna odpowiedź albo funkcja (numer zapytania o to ogłoszenie, treść) → odpowiedź
const run = async ({ price, desc, images = 3, ai, cfg = {}, title }, check) => {
  const l = { id: `59000000${nr++}`, title, price };
  let phase = 1, n = 0;
  const reqs = [];
  const app = await openApp({ cfg: { profitTiers: [45, 45, 45, 45], nightCheckEnabled: false, nearWebhook: "https://discord.com/api/webhooks/3/z", ...cfg }, world: {
    search: (k) => k === "torque" ? (phase >= 2 ? [A, l] : [A]) : [], detail: () => ({ desc, images }),
    ai: (b) => {
      if (b.action) return {};
      if (!promptOf(b).includes(`Tytuł: ${title}`)) return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900 }));
      reqs.push(b);
      return geminiResp(analysisJson({ cena_zakupu_eur: price, ...(typeof ai === "function" ? ai(++n, b) : ai) }));
    } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === l.id), 30000, "wynik analizy");
    await app.waitQueueEmpty();
    const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === l.id).analysis;
    const msgs = app.st.discord.map(d => d.payload).filter(p => JSON.stringify(p).includes(title));
    await check({ r, msgs, reqs, logs: (await app.logs()).join("\n"), app });
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const field = (m, name) => m.embeds[0].fields.find(f => f.name.includes(name))?.value;

// ── E-hardtaile: sufit dla każdego modelu ──
const EF = (rocznik) => ({ rocznik, rocznik_zrodlo: "podany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true });
const EB = "Verkaufe mein E-MTB, Bosch CX Motor, 625 Wh Akku, 1200 km, Größe L, regelmäßig gewartet, sonst top. Abholung in Berlin.";
const eht = (o = {}) => ({ typ_roweru: "elektryk_gorski", hardtail: true, decyzja: "tak", szacowana_sprzedaz_eur: 1560, fakty: EF(2023), pekniecie: { jest: false }, ...o });
const E = { excludeElektryk: false };
await test("E-hardtail zaznaczony przez AI: wycena 1560 € ucięta do 1030 € (4500 zł) → „nie”, bez „na granicy”", async () => {
  // tytuł bez nazwy modelu: rozpoznany z nazwy e-hardtail za 800 € od v6.62 odpada przed AI (tests6620)
  await run({ price: 800, title: "Cube E-MTB Pro 750 2023", desc: EB, cfg: E, ai: eht({ przewidywany_zysk: 690 }) }, async ({ r, msgs, logs }) => {
    assert.equal(r.szacowana_sprzedaz_eur, 1030);
    assert.equal(r.decyzja, "nie");
    assert.equal(msgs.length, 0, "nic na Discordzie");
    assert.match(logs, /📐 e-hardtail: szacunek 1560€ ponad pasmo e-hardtaili \(do 1030€\) — przycinam/);
  });
});
await test("E-hardtail jako mega okazja dalej przechodzi, z uciętą wyceną; do rocznika 2019 sufit 600 € (2600 zł)", async () => {
  await run({ price: 400, title: "Trek Powerfly 7 2022", desc: EB, cfg: E, ai: eht({ fakty: EF(2022), przewidywany_zysk: 1090 }) }, async ({ r, msgs }) => {
    assert.equal(r.decyzja, "tak"); // (1030 − 400 − 70) / 400 = 140% ≥ 2 × 45%
    assert.match(field(msgs.find(x => /OKAZJA/.test(x.embeds?.[0]?.title)), "Szac. sprzedaż"), /^1030€/);
  });
  await run({ price: 400, title: "Trek Powerfly 5 2019", desc: EB, cfg: E, ai: eht({ fakty: EF(2019), szacowana_sprzedaz_eur: 990, przewidywany_zysk: 520 }) }, async ({ r }) => {
    assert.equal(r.szacowana_sprzedaz_eur, 600);
    assert.equal(r.decyzja, "nie");
  });
});
await test("AI nie zaznaczyła hardtaila, ale nazwa mówi wszystko (Cube Reaction) → też ucięty; pęknięty e-hardtail = połowa z uciętej ceny", async () => {
  await run({ price: 500, title: "Cube Reaction Hybrid SLX 2022", desc: EB, cfg: E, ai: eht({ hardtail: false, przewidywany_zysk: 690 }) }, async ({ r, logs }) => {
    assert.equal(r.hardtail, true);
    assert.equal(r.szacowana_sprzedaz_eur, 1030);
    assert.match(logs, /„Cube Reaction” to hardtail, choć pole „hardtail” nie było zaznaczone/);
  });
  await run({ price: 500, title: "Cube Reaction Hybrid 2021", desc: EB + " Rahmen am Unterrohr gerissen.", cfg: E, ai: eht({ fakty: EF(2021), pekniecie: { ...PEK, sprzedaz_cala_rama_eur: 1560 } }) }, async ({ r }) => {
    assert.equal(r.pekniecie.sprzedaz_cala_eur, 1030);
    assert.equal(r.szacowana_sprzedaz_eur, 515);
  });
});
await test("Dirty (sztywny tył) i e-MTB z tylnym amortyzatorem — bez sufitu", async () => {
  await run({ price: 700, title: "Canyon Stitched 360 Pro 2022", desc: "Verkaufe mein Dirtbike Canyon Stitched 360 Pro mit Pike DJ, Hardtail, top Zustand, Größe L, wenig gefahren. Abholung in Berlin.",
    ai: { typ_roweru: "dirt", decyzja: "tak", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, widelec: { model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false }, dirt: { marka: "znana", wyglada_staro: false }, hardtail: true } }, async ({ r }) => {
    assert.equal(r.szacowana_sprzedaz_eur, 1500);
    assert.equal(r.hardtail, false);
    assert.equal(r.decyzja, "tak");
  });
  await run({ price: 900, title: "Cube Stereo Hybrid 140 2022 Reaction Sattel", desc: EB, cfg: E, ai: eht({ hardtail: false, fakty: EF(2022), przewidywany_zysk: 590 }) }, async ({ r }) => assert.equal(r.szacowana_sprzedaz_eur, 1560));
});
await test("Nazwy samych hardtaili; katalog e-MTB nie ma już e-hardtaila powyżej 4500 zł", () => {
  const f = new Function(`${src.match(/const EHT_MODEL_RE = .*\n/)[0]}${src.match(/const EHT_MODEL_NEG_RE = .*\n/)[0]}return (t) => !EHT_MODEL_NEG_RE.test(t) && EHT_MODEL_RE.test(t);`)();
  for (const t of ["Cube Reaction Hybrid Pro 625", "CUBE Damen Reaction Hybrid", "Merida eBIG.NINE 400", "Merida eBig Seven", "Scott Aspect eRIDE 920", "Scott Scale eRide 910", "Giant Fathom E+ 2", "Haibike SDURO HardNine 4.0", "Canyon Grand Canyon:ON 8", "Focus Whistler2 6.9"]) assert.ok(f(t), t);
  for (const t of ["Cube Stereo Hybrid 140", "Cube Stereo Hybrid mit Reaction Lenker", "Trek Powerfly FS 7", "Trek Powerfly 5", "Haibike AllTrail 3", "Bulls Copperhead EVO AM", "Ghost Kato FS", "Tausche Cube Reaction gegen Fully", "Specialized Turbo Levo", "Merida eONE-SIXTY", "Giant Trance X E+", "Scott Genius eRIDE"]) assert.ok(!f(t), t);
  for (const [id, h] of [["emtb_cube", "## Cube Reaction Hybrid"], ["emtb_trek", "## Trek Powerfly HT"]]) {
    const t = KB.chunks[id].text, k = t.indexOf(h), sec = t.slice(k, t.indexOf("\n## ", k + 5));
    assert.match(sec.split("\n")[0], /e-MTB hardtail .*"hardtail": true/);
    for (const l of sec.split("\n").slice(1)) for (const m of l.split("sprzedaż PL")[1].matchAll(/(\d) (\d{3})(?= zł|–)/g)) assert.ok(+(m[1] + m[2]) <= (/^- 2018/.test(l) ? 2600 : 4500), l);
  }
  for (const t of [KB.core, KB.chunks.emtb_core.text]) assert.match(t, /e-HARDTAIL .*2020\+: 3000–4500 zł \(≈690–1030 €\); to najwyższa cena dla KAŻDEGO modelu .*nie dotyczy dirtów/);
});

console.log(results.join("\n"));
await closeBrowser();
if (results.some(r => r.startsWith("❌"))) process.exit(1);
