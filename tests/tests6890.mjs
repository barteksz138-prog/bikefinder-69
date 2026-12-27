import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { cleanDetails } from "../lib/discord-bot.mjs";
// v6.89 (właściciel 27.12.2026 o dircie z kołami NOA, który wyszedł „nie”: „widział, że koła to NOA hubs”): pytanie o widelec przepisuje też litery z obręczy i piast,
// a program rozpoznaje markę i podaje ją do wyceny. Do tego: napis z widelca zgodny z ogłoszeniem wygrywa ze stroną łuku, a Qwena, który zniknął z CheapDev, zastępuje Sol
// (ustawienia: tests6600, tests6860). Ogłoszenia w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { forkQuestion, normalizeForkAsk, mergeForkAsk, withForkModel, forkAskVerdict, fmtForkAsk, forkAskNote, forkLetters, forkArchAside, wheelsText, wheelsNote, wheelsField, wheelsNamedIn };`)();
const KB = new Function(`${cut("// ==KB_START==", "// ==KB_END==")}\nreturn KB;`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const BRAKE = { klamka: "tak", tarcza: "tak", zacisk: "tak" };
const SEEN = (luk, napis, marka, model, o = {}) => ({ zdjecia: [{ nr: 1, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? 2 : null, marka, model, skad: napis ? "napis" : "ksztalt", lagi: "czarne", hamulce: BRAKE, ...o });
const K = (obrecze, piasty = null, zdj = 3) => ({ kola: { obrecze, piasty, zdj } }), wheels = (...a) => F.normalizeForkAsk(K(...a)).kola;
const PIKE = ["przod", "PIKE DJ", "RockShox", "Pike DJ"], BOMBER_BACK = ["tyl", "BOMBER DJ marzocchi", "Marzocchi", "Bomber DJ"];

// ── 1. Odczyt kół ──
await test("odpowiedzi z próby na żywo (18 dirtów): NOA, Industry Nine i Hope rozpoznane, zwykłe koła nigdy nie są drogie", () => {
  // obręcze | piasty → marki
  const rows = `DIRTY FIRST 6061-T6 AL ETRTO 559x24|EVO|NOA
Reverse BASE 26, DIRTY FIRST|NOA 120 Klicks|NOA
DIRTY FIRST|null|NOA
FR560, dt, 26|NOA 120 Kliks|NOA
DIRTY FIRST PRO||NOA
ROUGH 30|null|NOA
NOTUBES ZTR ARCH EX|INDUSTRY NINE COMPONENT|Industry Nine
BIKES over BITCHES|Hope PRO4|Hope
Spank spoon 32 OohBah||-
CROSSMAX SX||-
Reverse BLACKØNE||-
ALEXRIMS STITCHED FR30||-
STITCHED FR30|CHED S|-
|DIVISION|-
SUN RIMS SINGLE TRACK SL1||-`.split("\n");
  for (const [o, p, want] of rows.map(r => r.split("|"))) assert.equal(wheels(o || null, p || null).marki.join("+") || "-", want, `${o} | ${p}`);
  for (const [o, p, want] of [["IRTY FIRS", null, "NOA"], ["DIRTY F", null, "NOA"], ["120KLICKS", null, "NOA"], [null, "BL-EVO", "NOA"], [null, "Evo DH", "NOA"], [null, "HYDRA", "Industry Nine"], [null, "i9", "Industry Nine"], [null, "HOPE PRO 2 EVO", "Hope"], ["CHROMAG", null, "Chromag"], ["DIRTY FIRST", "HYDRA2", "Industry Nine+NOA"],
    [null, "EVO", "-"], ["THROUGH 30", null, "-"], ["DIRTY FOX", null, "-"], ["NOAH", null, "-"], ["ROUGH 300", null, "-"]]) assert.equal(wheels(o, p).marki.join("+") || "-", want, `${o} | ${p}`);
});

await test("bez liter nie ma kół w wyniku; każde koło osobno i dwie porcje zdjęć łączą się w jeden odczyt; numer zdjęcia z ogłoszenia", () => {
  for (const v of [undefined, null, {}, { obrecze: null, piasty: "null" }, { obrecze: "nie widać", piasty: "brak" }, "DIRTY FIRST", []]) assert.equal(F.normalizeForkAsk({ kola: v }).kola, undefined, JSON.stringify(v));
  const long = wheels("SPANK SPOON 32 26 INCH, MADE FOR DIRT JUMP AND SLOPESTYLE, TUBELESS READY, DIRTY FIRST"); assert.deepEqual(long.marki, ["NOA"], "marka z całego napisu"); assert.match(F.wheelsText(long), /na obręczach „.{57}…” \(zdj\. 3\)$/);
  // część napisu nieczytelna → zostaje to, co odczytane; domysł i „brak” to nie odczyt
  for (const [v, want] of [[["NOA", "nieczytelne"], "NOA"], ["DIRTY FIRST, dalej nieczytelne", "DIRTY FIRST"], ["HOPE (reszta nieczytelna)", "HOPE"], ["nieczytelne", undefined], ["brak napisu NOA", undefined], ["nie widać, może NOA", undefined], ["chyba HOPE", undefined], [["SPANK", null, "OOZY"], "SPANK OOZY"], [831, "831"]]) assert.equal(wheels(v)?.obrecze, want, JSON.stringify(v));
  assert.deepEqual([wheels(["DIRTY", "FIRST"]).marki, wheels(null, ["INDUSTRY", "NINE"]).marki], [["NOA"], ["Industry Nine"]], "napis w kawałkach");
  assert.deepEqual(F.normalizeForkAsk({ kola: [{ obrecze: "SPANK", piasty: null, zdj: 1 }, { obrecze: "DIRTY FIRST", piasty: "HOPE", zdj: 2 }] }, [4, 9]).kola, { obrecze: "SPANK, DIRTY FIRST", piasty: "HOPE", zdj: 9, marki: ["NOA", "Hope"] });
  const a = F.normalizeForkAsk(SEEN(...PIKE, K("SPANK", null, 1))), b = F.normalizeForkAsk(SEEN("nie_widac", null, null, null, K("spank", "NOA 120 KLICKS", 2)), [8, 12]), m = F.mergeForkAsk(a, b);
  assert.deepEqual(m.kola, { obrecze: "SPANK", piasty: "NOA 120 KLICKS", zdj: 12, marki: ["NOA"] }); assert.deepEqual(F.mergeForkAsk(a, F.normalizeForkAsk(SEEN(...PIKE))).kola, a.kola);
  assert.deepEqual(F.withForkModel(m, { napis: null, napisZdj: null, model: null, pewnosc: 0, lagi: null, korek: false }, "napis").kola, m.kola, "drugie pytanie nie gubi kół");
  assert.equal(F.wheelsText(m.kola), "koła NOA: na obręczach „SPANK”, na piastach „NOA 120 KLICKS” (zdj. 12)"); assert.equal(F.wheelsText(a.kola), null, "zwykłe koła"); assert.equal(F.wheelsText(undefined), null);
  assert.deepEqual(F.wheelsField({ kola: m.kola }), [{ name: "🛞 Koła", value: "NOA (na obręczach „SPANK”, na piastach „NOA 120 KLICKS” (zdj. 12))", inline: true }]); assert.deepEqual(F.wheelsField({}), []);
  assert.match(F.wheelsNote(m.kola), /To NOA, czyli koła z drogimi piastami: policz je według zasady WARTOŚĆ DROGICH CZĘŚCI/); assert.match(F.wheelsNote(wheels(null, "INDUSTRY NINE")), /To Industry Nine, czyli najdroższe koła albo piasty/);
  assert.match(F.wheelsNote(wheels("DIRTY FIRST", "SHIMANO DEORE")), /To NOA, czyli drogie obręcze, ale na zwykłych piastach: [^\n]* Same obręcze podnoszą cenę dużo mniej niż koła z drogimi piastami$/); assert.match(F.wheelsNote(wheels("DIRTY FIRST", "EVO")), /czyli koła z drogimi piastami: [^\n]* tylko jedno koło, dolicz mniej$/, "samo „EVO” mają też piasty NOA");
  assert.match(F.wheelsNote(wheels("ROUGH 30")), /To NOA, czyli obręcze, które zwykle są w komplecie z drogimi piastami \(napisu na piastach nie odczytano\): policz je według zasady/);
});

await test("pytanie prosi o litery z obręczy i piast, ale nie podpowiada marek; odpowiedź na widelec i hamulce bez zmian", () => {
  const q = F.forkQuestion(8);
  assert.match(q, /I jeszcze KOŁA: przepisz litery, które NAPRAWDĘ widać na OBRĘCZACH/); assert.match(q, /"zacisk": "tak \| nie \| nie_widac"\}, "kola": \{"obrecze": "[^"]*", "piasty": "[^"]*", "zdj": 1\}\}\n"luk" na końcu/);
  assert.ok(!/\bnoa\b|dirty|hope|industry|hydra|chromag|klicks/i.test(q), "bez nazw, żeby model ich nie zmyślał");
  const a = F.normalizeForkAsk(SEEN(...PIKE, K("DIRTY FIRST"))); assert.equal(F.forkAskVerdict(a).model, "RockShox Pike DJ"); assert.equal(a.hamulce.tarcza, "tak"); assert.ok(!/DIRTY/.test(F.fmtForkAsk(a)));
});

await test("czy sprzedawca sam pisze o drogich kołach; Hope i Chromag to też hamulce, pedały i mostki", () => {
  for (const [t, want] of [["Laufräder: Noa Hubs 120 Klicks", true], ["Felgen Noa Dirty First", true], ["Naben und Speichen von Industry Nine", true], ["Laufräder: Hope Pro 2 Evo", true], ["Hope Naben, Spank Felgen", true], ["Chromag Felgen", true],
    ["Chromag Vorbau und Hope Bremse", false], ["Hope Tech 4 Bremse, neue Laufräder", false], ["Hope F20 Pedale", false], ["Felgen Spank Spoon", false], ["Gabel Pike DJ, Hope Bremse und DT Swiss Felgen", false], ["DT Swiss Felgen und Hope Tech 3 Bremse", false], ["Felgen Spank mit Hope E4 hinten", false], ["Felgen Spank auf Hope Pro 4", true], ["Laufradsatz mit Hope Naben", true],
    ["Bremse von Hope und DT Swiss Felgen", false], ["Hope E4 und Spank Felgen", false], ["Spank Felgen und Hope E4", false], ["Naben von Hope, Bremse Shimano", true], ["Felgen: Spank, Naben: Hope", true], ["Chromag Sattel und Hope Naben", true], ["Bremsen Hope Tech 3 und Naben Hope Pro 4", true], ["ich hope es passt", false], ["", false]]) assert.equal(F.wheelsNamedIn(t), want, t);
});

// ── 2. Napis z widelca a strona łuku ──
await test("napis z widelca i ogłoszenie mówią to samo: liczy się napis, choć model widzi łuk z tyłu; gdy sprzedawca milczy, zostaje wątpliwość", () => {
  const ask = F.normalizeForkAsk(SEEN(...BOMBER_BACK)), ad = "Canyon Stitched 360 CLLCTV Marzocchi Bomber dj";
  assert.equal(F.forkAskVerdict(ask).rodzaj, "nie_wiem"); assert.equal(F.forkLetters(ask).model, "Marzocchi Bomber DJ");
  const ok = F.forkArchAside(ask, ad); assert.deepEqual(F.forkAskVerdict(ok), { rodzaj: "drogi", model: "Marzocchi Bomber DJ", zrodlo: "napis" }); assert.match(F.fmtForkAsk(ok), /łuk goleni pominięty, bo napis zgadza się z ogłoszeniem/); assert.match(F.forkAskNote(ok), /To pasmo „Pike DJ \/ Bomber DJ”/);
  for (const t of ["Canyon Stitched 360", "Dirtbike mit Marzocchi Gabel", "Bomber Gabel", "kein Bomber DJ verbaut", "Gabel: RockShox Pike DJ"]) assert.equal(F.forkArchAside(ask, t), ask, t);
  const fox = F.normalizeForkAsk(SEEN("tyl", "FOX 36 831", "Fox", "36 831")); for (const [t, same] of [["Gabel Fox 36 831", true], ["Fox 831 Gabel", true], ["Fox 831 36mm", true], ["Fox 831, 32 Speichen", true], ["Fox 32 831", false], ["Fox Float 32 831", false], ["32er Fox 831", false], ["Fox 831 mit 32 mm Standrohren", false], ["Gabel: Fox 831, 32 mm Standrohre", false], ["Fox 831 mit 32er Standrohren", false], ["Fox 831, 32er Kettenblatt", true]]) assert.equal(F.forkArchAside(fox, t) !== fox, same, `${t}: Fox 32 831 to słabsza półka`);
  const plain = F.normalizeForkAsk(SEEN(...PIKE)); assert.equal(F.forkArchAside(plain, "Pike DJ"), plain, "łuk się zgadza"); assert.equal(F.forkLetters(plain), null); assert.equal(F.forkLetters(null), null);
  const circus = F.normalizeForkAsk(SEEN("przod", "CIRCUS PRO", "Manitou", "Circus Pro")); assert.equal(F.forkAskVerdict(circus).rodzaj, "nie_wiem"); assert.equal(F.forkAskVerdict(F.forkArchAside(circus, "Gabel Manitou Circus Pro")).model, "Manitou Circus Pro");
  const other = F.normalizeForkAsk(SEEN("tyl", "PIKE DJ", "Marzocchi", "Bomber DJ")); assert.equal(F.forkLetters(other), null, "marka przeczy literom: łuk nic tu nie zmienia"); assert.equal(F.forkArchAside(other, "Pike DJ"), other);
  assert.equal(F.forkLetters({ ...ask, sprzeczne: true }), null, "zdjęcia się nie zgadzają");
});

await test("baza: nowy numer i zasada, co znaczą napisy na kołach; „Popraw ocenę” zapisuje koła", () => {
  assert.equal(KB.version, "12.2026-4"); const t = KB.chunks.dirt.text;
  assert.match(t, /przeczytaj na zdjęciach napisy na obręczach i piastach: obręcze „DIRTY FIRST” \(także PRO i LIGHT\) i „ROUGH 30” oraz piasty „BL-EVO”, „EVO-DH” albo „120 klicks” to NOA, piasty „HYDRA” to Industry Nine\. Bez takiego napisu na zdjęciu i bez słowa w opisie licz koła jak zwykłe\./);
  assert.match(t, /\+ koła z drogimi piastami \(np\. NOA\) → ok\. 4500 zł/); assert.equal(cleanDetails({ kola: "koła NOA: na obręczach „DIRTY FIRST” (zdj. 3)" }).kola, "koła NOA: na obręczach „DIRTY FIRST” (zdj. 3)");
});

// ── 3. Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || "") && promptOf(b).includes("PRZEDNI WIDELEC"), isRedo = (b) => /=== (?:WIDELEC|KOŁA) ZE ZDJĘĆ/.test(promptOf(b)), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6890000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const dirt = (sale, model = "RockShox Pike DJ", o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: (sale - 590) / 520 >= 0.45 ? "tak" : "nie", cena_zakupu_eur: 520, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - 590, fakty: { rocznik: 2019, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2018–2021", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true },
  dirt: { marka: "znana", wyglada_staro: false }, widelec: { model, zrodlo: "opis", lagi: "czarne" }, usterki: [], ...o }), { imagesAttached: 3 });
const LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a))), all = (b, r) => r?.candidates && isFork(b) ? { ...r, imagesAttached: b.imageUrls.length } : r;
const DESC = "Verkaufe mein Dirtbike, wurde nur auf dem Pumptrack gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.", WITH_PIKE = `${DESC} Gabel: RockShox Pike DJ.`;
const CFG = { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test" };
const run = async ({ title = "Radon Slush Dirtbike", price = 520, desc = WITH_PIKE, images = 3, look, ai, cfg = {} }, check) => {
  const C = { id: "6890000011", title, price }; let phase = 1, n = 0;
  const app = await openApp({ cfg: { ...CFG, ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: id === C.id ? images : 2 }), groq: () => groqResp("dirt"), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : isFork(b) ? all(b, look(++n, b)) : ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const kinds = (reqs) => reqs.map(b => isFork(b) ? "zdjęcia" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza"), NOA = K("DIRTY FIRST", "EVO"), no = () => { throw new Error("nie miało być pytania"); };

await test("okazja: odczyt kół trafia do weryfikacji, na kartę i do alertu, bez dodatkowych pytań", async () => {
  await run({ look: () => LOOK(...PIKE, NOA), ai: (b) => dirt(isVer(b) ? 990 : 860) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "weryfikacja"]); await app.waitLog(/🛞 Koła ze zdjęć \(Gemini 4 Helium\): koła NOA: na obręczach „DIRTY FIRST”, na piastach „EVO” \(zdj\. 3\) — Radon Slush Dirtbike/);
    assert.match(promptOf(reqs[2]), /\n7d\. KOŁA ZE ZDJĘĆ — sprawdzone osobno przez ten sam model: na obręczach „DIRTY FIRST”, na piastach „EVO” \(zdj\. 3\)\. To NOA, czyli koła z drogimi piastami/); assert.ok(promptOf(reqs[2]).indexOf("7c. WIDELEC") < promptOf(reqs[2]).indexOf("7d. KOŁA"));
    assert.equal(r.decyzja, "tak"); assert.deepEqual(r.kola.marki, ["NOA"]); assert.match(r.krotki_opis, /🛞 koła NOA: na obręczach „DIRTY FIRST”/); assert.ok(!/🛞/.test(r._summary));
    const f = deals(app.st)[0].payload.embeds[0].fields.find(x => x.name === "🛞 Koła"); assert.equal(f.value, "NOA (na obręczach „DIRTY FIRST”, na piastach „EVO” (zdj. 3))");
  });
});

await test("„nie”, które zmieniają koła: jedno pytanie, powtórna analiza z odczytem, weryfikacja i okazja", async () => {
  await run({ look: () => LOOK(...PIKE, NOA), ai: (b) => dirt(isVer(b) ? 970 : isRedo(b) ? 990 : 740) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "powtórka", "weryfikacja"]); await app.waitLog(/🛞 Na zdjęciach są koła NOA: [^\n]*, a z nimi mogłaby być okazja — powtarzam analizę/);
    const p = promptOf(reqs[2]); assert.match(p, /=== KOŁA ZE ZDJĘĆ — SPRAWDZONE OSOBNO ===\nZdjęcia obejrzał model, który czyta je pewniej od Ciebie: na obręczach „DIRTY FIRST”[^\n]*Przyjmij ten wynik i wyceń rower od nowa\./); assert.match(p, /=== WIDELEC ZE ZDJĘĆ — SPRAWDZONY OSOBNO ===\n[^\n]*RockShox Pike DJ, napis „PIKE DJ”/);
    assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); assert.ok(reqs[2].imageUrls.length === 3);
  });
});

await test("„nie” zostaje „nie”: zwykłe koła bez powtórki, a drogie, z którymi dalej nie ma zysku, widać na karcie", async () => {
  await run({ look: () => LOOK(...PIKE, K("ALEXRIMS")), ai: () => dirt(740) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia"]); assert.equal(r.decyzja, "nie"); assert.equal(r.kola, undefined); assert.ok(!/🛞/.test(r.krotki_opis)); await app.waitLog(/🛞 Koła ze zdjęć \(Gemini 4 Helium\): na obręczach „ALEXRIMS” \(zdj\. 3\), czyli nic z drogich marek/); });
  await run({ look: () => LOOK(...PIKE, NOA), ai: (b) => dirt(isRedo(b) ? 800 : 740) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "powtórka"]); assert.equal(r.decyzja, "nie"); assert.equal((r.krotki_opis.match(/🛞/g) || []).length, 1); assert.deepEqual(r.kola.marki, ["NOA"]); });
});

await test("bez pytania o koła: sprzedawca sam je podaje, z kołami też nie byłoby okazji, brak klucza CheapDev, rower to nie dirt", async () => {
  await run({ desc: `${WITH_PIKE} Laufräder: Noa Hubs 120 Klicks.`, look: no, ai: () => dirt(740) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza"]); assert.equal(r.decyzja, "nie"); });
  await run({ look: no, ai: () => dirt(590) }, async (app, r, reqs) => assert.deepEqual(kinds(reqs), ["analiza"], "zysk 0 € + 230 € z kół < 234 €"));
  await run({ cfg: { cheapdevKey: "", claudeKey: "sk-ant-test" }, look: no, ai: () => dirt(740) }, async (app, r, reqs) => assert.deepEqual(kinds(reqs), ["analiza"]));
});

await test("na pierwszych zdjęciach nie widać liter na kołach: pytanie o kolejne, już bez szukania nazwy widelca; numer zdjęcia z ogłoszenia", async () => {
  await run({ images: 12, look: (n) => n === 1 ? LOOK("przod", "ROCKSHOX", "RockShox", null) : LOOK("nie_widac", null, null, null, K(null, "NOA 120 Klicks", 2)), ai: (b) => dirt(isVer(b) || isRedo(b) ? 990 : 740) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "zdjęcia", "powtórka", "weryfikacja"]); assert.deepEqual(reqs.slice(1, 3).map(b => b.imageUrls.length), [8, 4]); await app.waitLog(/🛞 Napisów na kołach nie widać na 8 zdjęciach — pytam o kolejne \(4\)/); await app.waitLog(/na piastach „NOA 120 Klicks” \(zdj\. 9\)/); assert.equal(r.decyzja, "tak");
  });
  await run({ images: 12, look: () => LOOK("przod", "ROCKSHOX", "RockShox", null, K("SPANK")), ai: () => dirt(740) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia"], "litery już są"); assert.equal(r.decyzja, "nie"); });
  // Sprzedawca milczy o widelcu, na pierwszych zdjęciach jest słabszy: zostają koła, więc dalsze zdjęcia też trzeba obejrzeć. Drogi widelec sam wystarczy do powtórnej analizy
  const weak = (sale) => dirt(sale, "nieznany", { widelec: { model: "nieznany", zrodlo: "nieznany" } });
  await run({ images: 12, desc: DESC, look: (n) => n === 1 ? LOOK("przod", "RECON", "RockShox", "Recon") : LOOK("nie_widac", null, null, null, K(null, "HYDRA", 2)), ai: (b) => isVer(b) || isRedo(b) ? dirt(990, "RockShox Recon") : weak(600) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs).slice(0, 4), ["analiza", "zdjęcia", "zdjęcia", "powtórka"]); await app.waitLog(/🛞 Napisów na kołach nie widać na 8 zdjęciach — pytam o kolejne \(4\)/); assert.match(promptOf(reqs[3]), /na piastach „HYDRA” \(zdj\. 9\)\. To Industry Nine/); assert.deepEqual(r.kola.marki, ["Industry Nine"]);
  });
  await run({ images: 12, desc: DESC, look: () => LOOK(...PIKE), ai: (b) => isVer(b) || isRedo(b) ? dirt(960) : weak(600) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "powtórka", "weryfikacja"]); assert.equal(r.decyzja, "tak"); });
  // Z dalszych zdjęć bierzemy wtedy same koła: ani inny napis z widelca, ani brak napisu nie zmieniają tego, co widać na pierwszych
  await run({ images: 12, desc: DESC, look: (n) => n === 1 ? LOOK("przod", "RECON", "RockShox", "Recon") : LOOK(...PIKE), ai: () => weak(600) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "zdjęcia"]); assert.equal(r.decyzja, "nie"); });
  await run({ images: 12, desc: DESC, look: (n) => n === 1 ? LOOK(...BOMBER_BACK) : LOOK("nie_widac", null, null, null), ai: () => weak(600) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "zdjęcia"]); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^na widelcu jest napis „BOMBER DJ marzocchi”/); });
});

await test("powtórna analiza z kołami się nie udaje: „niepewne” z powodem, a nie ciche „nie”", async () => {
  const down = { __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } };
  await run({ look: () => LOOK(...PIKE, NOA), ai: (b) => isRedo(b) ? down : dirt(740) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "na zdjęciach są koła NOA: na obręczach „DIRTY FIRST”, na piastach „EVO” (zdj. 3), a wycena ich nie liczyła"); assert.equal((r.krotki_opis.match(/🛞/g) || []).length, 0); assert.equal(deals(app.st).length, 0); });
});

await test("Bomber DJ w tytule i na goleniach, a model widzi łuk z tyłu: okazja; gdy sprzedawca milczy, „niepewne” z pytaniem, a nie „nie”", async () => {
  const bomber = (sale, o) => dirt(sale, "Marzocchi Bomber DJ", o), weak = (sale) => dirt(sale, "nieznany", { widelec: { model: "nieznany", zrodlo: "nieznany" } }), look = () => LOOK(...BOMBER_BACK);
  await run({ title: "Canyon Stitched 360 Marzocchi Bomber dj", desc: DESC, look, ai: () => bomber(960) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "weryfikacja"]); assert.match(promptOf(reqs[2]), /7c\. WIDELEC ZE ZDJĘĆ[^\n]*Marzocchi Bomber DJ, napis „BOMBER DJ marzocchi” na zdj\. 2, lagi czarne, łuk goleni pominięty, bo napis zgadza się z ogłoszeniem\. To pasmo „Pike DJ \/ Bomber DJ”/);
    assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); assert.ok(!/łuk/.test(r.ostrzezenia || ""), r.ostrzezenia);
  });
  await run({ title: "NS Decade 26 Dirt", desc: DESC, look, ai: (b) => isVer(b) ? weak(600) : bomber(960) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^na widelcu jest napis „BOMBER DJ marzocchi”, choć łuk goleni wygląda jak w Manitou, a wycena liczyła [^;]*; z właściwym widelcem zysk ok\. \d+€$/); assert.equal(deals(app.st).length, 0); });
  await run({ title: "NS Decade 26 Dirt", desc: DESC, look, ai: () => weak(600) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia"]); assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "na widelcu jest napis „BOMBER DJ marzocchi”, choć łuk goleni wygląda jak w Manitou; z tym widelcem zysk ok. 355€, ze słabszym 10€"); assert.equal(r.pytanie, "Ist die Gabel eine Marzocchi Bomber DJ?"); });
  await run({ title: "NS Decade 26 Dirt", desc: DESC, look, ai: () => weak(770) }, async (app, r) => { assert.equal(r.decyzja, "niepewne", "także przy wycenie ponad pasmem słabszego widelca"); assert.match(r.powod_decyzji, /z tym widelcem zysk ok\. 525€, ze słabszym 180€/); });
});

// ── 4. Model, którego dostawca już nie ma ──
await test("błąd „nie ma takiego modelu” odróżniony od przeciążenia i chwilowej awarii", () => {
  const re = new Function(`${src.match(/^const RELAY_NO_MODEL_RE = .*$/m)[0]}\nreturn RELAY_NO_MODEL_RE;`)();
  for (const t of ["CheapDev HTTP 404 model_not_found: Модели сейчас нет", "The model `gpt-6.2-sol` does not exist or you do not have access to it", "Model gemini-4.1-helium not found", "This model is no longer available"]) assert.ok(re.test(t), t);
  for (const t of ["model overloaded, try again later", "HTTP 404 page not found", "The model is temporarily unavailable", "Model gpt-6.2-sol timed out. File not found", "upstream_empty"]) assert.ok(!re.test(t), t);
});
await test("CheapDev odpowiada „404 model_not_found”: okazję sprawdza Sol, następne idą od razu do niego, a na Discordzie jest jedna wiadomość", async () => {
  const HEL = "gemini-4-helium", SOL = "gpt-6.2-sol", DS = "deepseek-v4.1-flash", gone = { __status: 404, __json: { error: { message: "CheapDev HTTP 404 model_not_found: Модели сейчас нет. Вместо неё укажите другой ID", code: 404 } } };
  const T = (n) => ({ id: `689000002${n}`, title: `Canyon Torque CF Nm${n}`, price: 900 }), good = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin."; let phase = 1;
  const app = await openApp({ cfg: { ...CFG, profitTiers: [35, 35, 35, 35], claudeKey: "sk-ant-test", statusWebhook: "https://discord.com/api/webhooks/9/s", geminiModel: "relays", strongModel: "relays", relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"], relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver: HEL }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "", ver: "" } } },
    world: { detail: () => ({ desc: good, images: 3 }), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : b.model === HEL ? gone : geminiResp(analysisJson()), search: (k) => k === "torque" ? (phase >= 2 ? [A, T(1), T(2), T(3)] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await app.waitUntil(() => deals(app.st).length === 3, 60000, "trzy okazje");
    const reqs = app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)); assert.deepEqual(reqs.filter(isVer).map(b => b.model), [HEL, SOL, SOL, SOL]); assert.ok(reqs.filter(b => !isVer(b)).every(b => b.model === DS));
    await app.waitLog(/🚫 CheapDev nie ma już modelu Gemini 4 Helium\. Zamiast niego pytam od razu GPT-6\.2 Sol przez CheapDev\. Inny model wybierzesz w Ustawieniach → Dostawcy AI\./); assert.equal(await app.countLogs(/🚫 CheapDev nie ma już modelu/), 1);
    assert.equal(app.st.discord.filter(d => /nie ma już modelu Gemini 4 Helium/.test(JSON.stringify(d.payload))).length, 1);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("model zniknął, a zapasu nie ma: komunikat też przychodzi, raz", async () => {
  const gone = { __status: 404, __json: { error: { message: "CheapDev HTTP 404 model_not_found", code: 404 } } }, T = (n) => ({ id: `689000003${n}`, title: `Canyon Torque CF Nm${n}`, price: 900 }); let phase = 1;
  const app = await openApp({ cfg: { ...CFG, statusWebhook: "https://discord.com/api/webhooks/9/s", geminiModel: "relays", strongModel: "relays", relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"], relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: "deepseek-v4.1-flash", ver: "gpt-6.2-sol" }, anthropic: { an: "", ver: "" }, freemodel: { an: "", ver: "" } } },
    world: { detail: () => ({ desc: DESC, images: 2 }), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : gone, search: (k) => k === "torque" ? (phase >= 2 ? [A, T(1), T(2)] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitLog(/🚫 CheapDev nie ma już modelu DeepSeek V4\.1 Flash\. Nie ma go kto zastąpić, więc takie oceny się nie udają\. Inny model wybierzesz w Ustawieniach → Dostawcy AI\./, 40000);
    await app.waitUntil(() => [1, 2].every(n => app.st.aiReqs.some(b => ofTitle(b, T(n).title))), 40000, "obie oferty"); await app.waitUntil(() => app.st.discord.some(d => /Nie ma go kto zastąpić/.test(JSON.stringify(d.payload))), 20000, "komunikat na Discordzie");
    assert.equal(await app.countLogs(/🚫 CheapDev nie ma już modelu/), 1); assert.equal(app.st.discord.filter(d => /Nie ma go kto zastąpić/.test(JSON.stringify(d.payload))).length, 1);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
