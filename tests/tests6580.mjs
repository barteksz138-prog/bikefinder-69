import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import { cleanDetails } from "../lib/discord-bot.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.58 (decyzja właściciela 22.12.2026: „pęknięte rowery licz −50 procent”): rower z pękniętą ramą = połowa ceny takiego samego z całą ramą.
// AI podaje fakt i cenę z całą ramą (pole "pekniecie"), połowę odejmuje program. E-hardtaile bez zmian (tylko mega okazje — tests6500).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const KB = new Function(`${src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="))}\nreturn KB;`)();
const { frameCrackInText, normalizeCrack } = new Function(`${src.match(/\/\/ ==CRACK_START==[\s\S]*?\/\/ ==CRACK_END==/)[0]}\nreturn { frameCrackInText, normalizeCrack };`)();
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const fullPrompt = (b) => [b.staticPrefix, b.system, b.systemInstruction, promptOf(b)].filter(Boolean).map(x => typeof x === "string" ? x : JSON.stringify(x)).join("\n");
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }

const A = { id: "5800000001", title: "Canyon Torque AL alt", price: 1000 };
const CRACKED = "Verkaufe mein Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L. Leider ist der Rahmen am Unterrohr gerissen, alles andere läuft einwandfrei. Abholung in Berlin.";
const WHOLE = "Verkaufe mein Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, kleine Kratzer, sonst top. Abholung in Berlin.";
const PEK = { jest: true, gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_rama_eur: 1700 };
let nr = 10;
// ai: jedna odpowiedź albo funkcja (numer zapytania o to ogłoszenie, treść) → odpowiedź
const run = async ({ price, desc = CRACKED, images = 3, ai, cfg = {}, title = "Canyon Torque AL 6 2021 L" }, check) => {
  const l = { id: `58000000${nr++}`, title, price };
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

await test("Pęknięcie z opisu: cena z całą ramą 1700 € → liczone 850 €, nadal okazja, na Discordzie wyraźnie oznaczona", async () => {
  await run({ price: 500, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1130, pekniecie: PEK } }, async ({ r, msgs, reqs, logs }) => {
    assert.equal(r.decyzja, "tak");
    assert.equal(r.szacowana_sprzedaz_eur, 850);
    assert.equal(r.przewidywany_zysk, 280); // 850 − 500 − 70
    assert.deepEqual(r.pekniecie, { gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_eur: 1700 });
    assert.match(r.krotki_opis, /szacowana sprzedaż PL 850€ \(pęknięta rama — połowa z 1700€\) → zysk ~280€/);
    const m = msgs.find(x => /OKAZJA/.test(x.embeds?.[0]?.title));
    assert.match(m.embeds[0].title, /^🚲 OKAZJA \(pęknięta rama\): Canyon Torque AL 6 2021 L/);
    assert.equal(field(m, "Pęknięta rama"), "dolna rura (z opisu) — z całą ramą 1700€, liczone za połowę");
    assert.match(field(m, "Szac. sprzedaż"), /^850€/);
    assert.match(logs, /💥 Pęknięta rama \(z opisu: dolna rura\): z całą ramą 1700€ → liczę połowę, 850€/);
    const an = reqs.find(b => !isVer(b)), ver = reqs.find(isVer);
    assert.match(promptOf(an), /W tekście jest zapis o pękniętej ramie \(wykrył program\): „Rahmen am Unterrohr gerissen”/);
    assert.match(promptOf(ver), /szacowana sprzedaż 850€ \(już po odjęciu połowy za pękniętą ramę: dolna rura; z całą ramą 1700€\), zysk ~280€/);
    assert.match(promptOf(ver), /samo pęknięcie NIE obala okazji/);
  });
});

await test("AI sama obniżyła cenę → połowa odjęta tylko raz; brak pola z ceną całego → połowa z podanej ceny", async () => {
  await run({ price: 500, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 850, przewidywany_zysk: 280, pekniecie: PEK } }, async ({ r }) => assert.equal(r.szacowana_sprzedaz_eur, 850));
  await run({ price: 500, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1130, pekniecie: { jest: true, gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_rama_eur: null } } },
    async ({ r }) => { assert.equal(r.szacowana_sprzedaz_eur, 850); assert.equal(r.pekniecie.sprzedaz_cala_eur, 1700); });
});

await test("Po obniżce zysk poniżej progu: „tak” od AI → „nie”, a blisko progu „na granicy” z oznaczeniem pękniętej ramy", async () => {
  await run({ price: 600, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1030, pekniecie: PEK } }, async ({ r, msgs, logs }) => {
    assert.equal(r.decyzja, "nie");
    assert.equal(r.przewidywany_zysk, 180); // 850 − 600 − 70 = 30% < 45%
    assert.ok(!/decyzja "tak" ale policzony zysk/.test(logs), "bez czerwonego wpisu o sprzecznych liczbach");
    const m = msgs.find(x => /NA GRANICY/.test(x.embeds?.[0]?.title));
    assert.match(m.embeds[0].title, /^🤏 NA GRANICY \(pęknięta rama\): /);
    assert.match(field(m, "Pęknięta rama"), /liczone za połowę/);
    assert.match(field(m, "Opłaca się do"), /537€/); // (850 − 70) / 1,45
    assert.ok(!msgs.some(x => /OKAZJA/.test(x.embeds?.[0]?.title)));
  });
});

await test("„Niepewne” tylko przez pęknięcie, a liczby są dobre → weryfikacja zamiast listy niepewnych", async () => {
  await run({ price: 500, ai: (n, b) => ({ decyzja: isVer(b) ? "tak" : "niepewne", niepewne_kategoria: isVer(b) ? null : "inne", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1130, powod_decyzji: "pęknięta rama", pekniecie: PEK }) }, async ({ r, reqs }) => {
    assert.equal(r.decyzja, "tak");
    assert.deepEqual(reqs.map(b => isVer(b) ? "ver" : "an"), ["an", "ver"]);
  });
});

const PHOTO = { ...PEK, gdzie: "zdj. 3, kreska na dolnej rurze", zrodlo: "zdjecie" };
await test("Pęknięcie tylko ze zdjęcia, a z całą ramą to okazja → dokładniejsza analiza ze wszystkimi zdjęciami; gdy tam go nie ma — zwykła okazja", async () => {
  await run({ price: 700, desc: WHOLE, images: 9, ai: (n) => ({ decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 930, pekniecie: n === 1 ? PHOTO : { jest: false } }) }, async ({ r, reqs, msgs }) => {
    assert.equal(reqs.length, 3, "analiza, dokładniejsza, weryfikacja");
    assert.match(promptOf(reqs[1]), /Poprzednia analiza z 4 zdjęciami dała "niepewne" \(Możliwe pęknięcie ramy \(tylko ze zdjęć\): zdj\. 3, kreska na dolnej rurze; z całą ramą zysk ~930€, z pękniętą ~80€\)/);
    assert.ok(isVer(reqs[2]));
    assert.equal(r.decyzja, "tak");
    assert.equal(r.szacowana_sprzedaz_eur, 1700);
    assert.equal(r.pekniecie, null);
    const m = msgs.find(x => /OKAZJA/.test(x.embeds?.[0]?.title));
    assert.ok(!/pęknięta/.test(m.embeds[0].title));
    assert.equal(field(m, "Pęknięta rama"), undefined);
  });
});
await test("Pęknięcie tylko ze zdjęcia w obu analizach → „niepewne” z oboma zyskami (decyduje człowiek)", async () => {
  await run({ price: 700, desc: WHOLE, images: 9, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 930, pekniecie: PHOTO } }, async ({ r, msgs, app }) => {
    assert.equal(r.decyzja, "niepewne");
    assert.equal(r.niepewne_kategoria, "pekniecie");
    assert.match(r.krotki_opis, /^Możliwe pęknięcie ramy \(tylko ze zdjęć\) — zdj\. 3, kreska na dolnej rurze; z całą ramą zysk ~930€, z pękniętą ~80€ \(zakup 700€\)/);
    await app.waitUntil(() => app.st.discord.some(d => JSON.stringify(d.payload).includes("Możliwe pęknięcie ramy")), 15000, "lista niepewnych");
    assert.ok(!msgs.some(x => /OKAZJA/.test(x.embeds?.[0]?.title)));
  });
});
await test("AI pisze „z opisu”, a w opisie nie ma słowa o uszkodzeniu → traktowane jak zdjęcie, nie jak pewne pęknięcie", async () => {
  await run({ price: 700, desc: WHOLE, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 930, pekniecie: PEK } }, async ({ r }) => {
    assert.equal(r.decyzja, "niepewne");
    assert.equal(r.pekniecie.zrodlo, "zdjecie");
  });
});

await test("Sprzedawca pisze o pękniętej ramie, a AI tego nie policzyła → ostrzeżenie na początku, cena bez zmian", async () => {
  await run({ price: 700, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 930, ostrzezenia: "zdjęcia katalogowe", pekniecie: { jest: false } } }, async ({ r, msgs }) => {
    assert.equal(r.szacowana_sprzedaz_eur, 1700);
    const m = msgs.find(x => /OKAZJA/.test(x.embeds?.[0]?.title));
    assert.match(field(m, "Do sprawdzenia"), /^w opisie jest zapis o pękniętej ramie \(„Rahmen am Unterrohr gerissen”\), a wycena go nie liczy — sprawdź; zdjęcia katalogowe/);
  });
});

await test("Limit wieku liczony od ceny z całą ramą, dopiero potem połowa; zysk „jako alu” też z połowy", async () => {
  await run({ price: 400, desc: CRACKED.replace("Torque AL 6", "Torque") + " Neupreis 3.000 €.", ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1230, pekniecie: PEK, rama: { material: "karbon", zrodlo: "wyglad", dowod: "zdj. 1", sprzedaz_alu_eur: 1200 } }, title: "Canyon Torque 2021 L" }, async ({ r }) => {
    const whole = r.pekniecie.sprzedaz_cala_eur;
    assert.ok(whole < 1700 && whole >= 3000 * 0.37 && whole <= 3000 * 0.75, `limit wieku od całego: ${whole}`);
    assert.equal(r.szacowana_sprzedaz_eur, Math.round(whole / 2));
    assert.match(r.ostrzezenia, /jako alu zysk ~130€/); // 1200 / 2 − 400 − 70
  });
});

await test("Zwykły rower („jest”: false albo brak pola) — wycena i wiadomość bez zmian", async () => {
  for (const pekniecie of [{ jest: false, gdzie: null, zrodlo: null, sprzedaz_cala_rama_eur: null }, undefined, null]) {
    await run({ price: 700, desc: WHOLE, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 930, pekniecie } }, async ({ r, msgs, reqs }) => {
      assert.equal(r.szacowana_sprzedaz_eur, 1700);
      assert.equal(r.pekniecie, null);
      assert.ok(!/pęknięta/i.test(msgs[0].embeds[0].title + r.krotki_opis));
      assert.ok(!promptOf(reqs[0]).includes("wykrył program): „"), "bez podpowiedzi o pęknięciu");
    });
  }
});

await test("Polecenia: zasada w analizie, pole w odpowiedzi, uszkodzony rower to nie część (etap 1), szosy bez zmian", async () => {
  await run({ price: 500, ai: { decyzja: "nie", szacowana_sprzedaz_eur: 900, przewidywany_zysk: 330, pekniecie: { jest: false } }, cfg: { groqClassifierKey: "gsk_test" } }, async ({ reqs, app }) => {
    const p = fullPrompt(reqs[0]);
    assert.match(p, /=== PĘKNIĘTA RAMA \(pole "pekniecie"/);
    assert.match(p, /Pęknięcie NIE jest powodem do "nie" ani "niepewne", a "kompletny_rower" zostaje true/);
    assert.match(p, /"pekniecie": \{ "jest": true \| false/);
    assert.match(JSON.stringify(app.st.groqReqs[0] || {}), /Rower z pękniętą ramą albo uszkodzony/);
  });
  const road = src.slice(src.indexOf("// ==ROAD_START=="), src.indexOf("// ==ROAD_END=="));
  assert.ok(!road.includes("pekniecie"), "tor szos bez pola pekniecie");
  assert.match(road, /uszkodzenia karbonu \(pęknięcie, odprysk do włókien, naprawa ramy lub widelca\) → odrzuć albo „niepewne”/);
});

await test("Baza cen: pęknięta rama = połowa, naprawiona dalej „niepewne / odrzuć”, w e-MTB to samo; niesprawny silnik od v6.65 to usterka z listy", () => {
  assert.match(KB.core, /- PĘKNIĘTA RAMA albo wahacz \(decyzja właściciela 22\.12\.2026\) → rower wart POŁOWĘ ceny takiego samego z całą ramą/);
  assert.match(KB.core, /- rama po naprawie \(spawana, klejona, laminowana\) → niepewne albo odrzuć; niesprawny silnik → usterka z listy NAPRAWY/);
  assert.ok(!/pęknięcia i spawy ramy/.test(KB.core));
  assert.match(KB.chunks.emtb_core.text, /Wady istotne \(bateria innej firmy niż Bosch uszkodzona.*→ niepewne \/ odrzuć\. Usterki z listy NAPRAWY.*niesprawny albo zalany silnik i błędy napędu, brak baterii albo martwa bateria przy Boschu/); // v6.65
  assert.match(KB.chunks.emtb_core.text, /Pęknięta rama: połowa ceny takiego samego roweru z całą ramą/);
  assert.match(KB.core, /e-HARDTAIL .*2020\+: 3000–4500 zł/); // decyzja 22.12.2026: nie podnosić
});

await test("Wykrywanie zapisu o pękniętej ramie w tekście (bez przeczeń, innych części i wymienionych ram)", () => {
  for (const t of ["Santa Cruz Nomad CC Rahmenbruch", "Riss im Rahmen", "Rahmen leider gebrochen, sonst top", "Haarriss am Oberrohr", "Hinterbau gebrochen", "Riss an der Kettenstrebe links",
    "Schwinge ist angerissen", "Kein Umfaller, Rahmen gerissen", "Rahmen gebrochen, kann nicht mehr gefahren werden", "Haarriß im Rahmen", "frame is cracked", "Carbonbruch an der Sitzstrebe", "Rahmen an der Kettenstrebe gebrochen"]) assert.ok(frameCrackInText(t), t);
  for (const t of ["Keine Risse am Rahmen", "Rahmen ohne Risse oder Dellen", "Kein Rahmenbruch, keine Dellen", "5 Jahre Garantie auf Rahmenbruch", "Rahmen wurde nach einem Riss auf Garantie getauscht",
    "Rahmen top, Schaltauge gebrochen", "Riss im Lack am Rahmen", "Keine Kratzer, Dellen oder Risse im Rahmen", "Rahmen Größe L, Speiche gebrochen", "Rahmenhöhe 48 cm, Reifen gerissen", "Rahmen in Top Zustand. Griff eingerissen.", "Rahmen gebrochen und durch neuen Rahmen ersetzt", WHOLE]) assert.equal(frameCrackInText(t), null, t);
  assert.deepEqual(normalizeCrack({ jest: true, gdzie: "wahacz", zrodlo: "opis", sprzedaz_cala_rama_eur: "1600" }, "Hinterbau gebrochen"), { gdzie: "wahacz", zrodlo: "opis", cala: 1600 });
  assert.equal(normalizeCrack({ jest: false, gdzie: "wahacz" }, "Riss"), null);
  assert.equal(normalizeCrack(undefined, "Riss"), null);
});

await test("„Popraw ocenę” zapisuje też pękniętą ramę", () => {
  assert.deepEqual(cleanDetails({ typ: "full", pekniecie: "dolna rura (z opisu)", obce: "x" }), { typ: "full", pekniecie: "dolna rura (z opisu)" });
});

console.log(results.join("\n"));
await closeBrowser();
if (results.some(r => r.startsWith("❌"))) process.exit(1);
