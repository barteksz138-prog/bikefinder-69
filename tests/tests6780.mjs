import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.78 (uwagi kolegów z Discorda, 24.12.2026): czarny Manitou Circus wzięty za Pike DJ / Bombera (łuk goleni z tyłu, modele z seryjnie słabszym
// widelcem, krótkie pytanie o widelec), karbonowe szosy na tarczach wycenione z pasma rowerów na Di2, stary Enduro „X-Wing” sprzed 2017
// i osobne ceny Giant Stance E+ 1 oraz E+ 0 Pro. Dane w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { normalizeFork, archOf, forkCore, isHighDirtFork, forkNamedIn, dirtWeakStockFork, dirtStockFork, dirtForkDoubt, dirtForkWeakSale, normalizeForkAsk, forkQuestion, forkLettering };`)();
const R = new Function(`const EUR_PLN_RATE = 4.35;\n${cut("// ==ROAD_START==", "// ==ROAD_END==")}\nreturn { KB_ROAD, roadSaleCapPln, normalizeDrivetrain, roadVerifyNote, buildRoadStaticPrefix };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }

// ── 1. Widelec: które nazwy to wysoka półka i czy sprzedawca ją podaje ──
await test("wysoka półka w dircie: Pike DJ, Bomber, Fox 36 831, Circus Pro; nie: Circus, stary Pike, Fox 32, dopiski w nawiasie", async () => {
  for (const m of ["RockShox Pike DJ", "Rock Shox Pike", "Marzocchi Bomber DJ", "Marzocchi Bomber", "Marzocchi DJ (2021)", "Fox 36 831", "FOX 831", "Manitou Circus Pro", "Marzocchi Bomber Z1", "RockShox Pike DJ (nie stary U-Turn)"]) assert.equal(F.isHighDirtFork(m), true, m);
  for (const m of ["Manitou Circus Expert", "Manitou Circus (bez PRO)", "Manitou Circus", "RockShox Pike U-Turn (stary, naklejka Pike DJ)", "stary RockShox Pike", "Fox 32 831", "RockShox Argyle", "Marzocchi Dirt Jumper 3", "Marzocchi DJ 3", "Marzocchi Bomber DJ 3", "Marzocchi Bomber 66", "RockShox", "X-Fusion Slant", "SR Suntour (nie Pike DJ)", "", null]) assert.equal(F.isHighDirtFork(m), false, String(m));
  assert.equal(F.forkCore("Marzocchi Bomber Z1 (full-sus 150 mm, nie dirtowy Pike DJ)"), "Marzocchi Bomber Z1");
  assert.equal(F.forkCore("Marzocchi Bomber Z1 (ucięty nawias, nie Pike"), "Marzocchi Bomber Z1");
  assert.equal(F.forkNamedIn("RockShox Pike DJ", "Verkaufe Dirtbike mit Pike DJ Gabel"), true);
  assert.equal(F.forkNamedIn("RockShox Pike DJ", "Verkaufe Dirtbike, Gabel top"), false);
  assert.equal(F.forkNamedIn("Marzocchi Bomber DJ", "Gabel: Marzochi DJ 26"), true, "częsta literówka");
  for (const [m, t] of [["Marzocchi Bomber DJ", "Gabel: Marzocchi Dirt Jumper 3"], ["Marzocchi Bomber DJ", "Marzocchi Bomber Z1"], ["Marzocchi Bomber DJ", "Marzocchi DJ 2"], ["Fox 36 831", "Fox Griffe, Gabel Fox 32"], ["RockShox Pike DJ", "kein Pike DJ, sondern Manitou"], ["RockShox Pike DJ", "alte Rock Shox Pike 409"], ["Manitou Circus Pro", "Manitou Circus Expert (nicht Pro)"]]) assert.equal(F.forkNamedIn(m, t), false, t);
  assert.equal(F.forkNamedIn("Fox 36 831", "Fox Float 36 Gabel"), true); assert.equal(F.forkNamedIn("RockShox Pike DJ", "Gabel nicht original, Pike DJ von 2022"), true);
  assert.equal(F.forkNamedIn("Manitou Circus Pro", "Manitou Circus Expert"), false);
  assert.equal(F.forkNamedIn("Manitou Circus Pro", "Gabel Manitou Circus Comp Pro 100 mm"), true);
});

await test("modele z seryjnie słabszym widelcem: Bruce 1 i Dirt Love Core 1; Bruce 2, sam „Bruce” i inne Dirt Love — nie", async () => {
  const id = (t, d) => F.dirtWeakStockFork(t, d)?.id || null;
  for (const t of ["Rose The Bruce 1", "ROSE Bruce I in silber", "rose the bruce 1 (M)", "Bruce 1 Dirtbike 2022"]) assert.equal(id(t), "bruce1", t);
  for (const t of ["YT Dirt Love Core 1 L", "Yt dirtlove core 1", "YT Industries Dirt Love AL Core One"]) assert.equal(id(t), "dirtlovecore1", t);
  for (const t of ["Rose The Bruce 2", "Rose The Bruce", "Rose Bruce in schwarz", "Bruce 1 oder Bruce 2", "YT Dirt Love Core 2", "YT Dirt Love 2019", "Rose Bruce 12 Zoll"]) assert.equal(id(t), null, t);
  assert.equal(id("Dirtbike Rose", "Verkaufe mein The Bruce 1 in M"), "bruce1");
  assert.equal(id("Rose The Bruce 2", "besser als das Bruce 1"), null, "tytuł z inną wersją wygrywa");
  assert.equal(F.dirtStockFork("Rose The Bruce 2", "").id, "bruce2", "lista z drogim widelcem bez zmian");
});

// ── 2. Czy jest dowód ──
await test("dowód na drogi widelec: nazwa w ogłoszeniu, napis albo łuk goleni z przodu; z tyłu = Manitou; Z1 / Z2 i Circus bez „PRO” = słabszy", async () => {
  const weak = F.dirtWeakStockFork("Rose The Bruce 1"), stock = F.dirtStockFork("Rose The Bruce 2", "");
  const w = (model, zrodlo, luk) => F.normalizeFork({ model, zrodlo, luk });
  const d = (fork, o = {}) => { const r = F.dirtForkDoubt(fork, { final: true, ...o }); return r ? `${r.id}${r.cut ? "!" : "?"}` : null; };
  const P = "RockShox Pike DJ";
  // zwykły dirt
  assert.equal(d(w(P, "wyglad", "przod")), null); assert.equal(d(w(P, "wyglad", "tył")), "luk!"); assert.equal(d(w(P, "wyglad", "nie_widac")), "niepewny?"); assert.equal(d(w(P, "wyglad")), "niepewny?");
  assert.equal(d(w(P, "wyglad", "tyl"), { final: false }), "niepewny?", "w pierwszej analizie rozstrzygnie pytanie");
  assert.equal(d(w(P, "napis")), "niepewny?", "v6.79: sam napis odczytany przez AI to za mało"); assert.equal(d(w(P, "napis", "przod")), null); assert.equal(d(w(P, "opis")), "niepewny?", "AI pisze „z opisu”, a w ogłoszeniu tego nie ma");
  assert.equal(d(w(P, "opis"), { adText: "mit Pike DJ" }), null); assert.equal(d(w(P, "wyglad", "tyl"), { adText: "mit Pike DJ" }), null, "sprzedawca podaje widelec");
  assert.equal(d(w("Manitou Circus Expert", "wyglad", "tyl")), null, "to i tak słabszy");
  // krótkie pytanie wygrywa z długim poleceniem
  const ask = (o) => ({ ask: F.normalizeForkAsk({ gdzie: "zdj. 2, łuk nad oponą", ...o }) });
  assert.equal(d(w(P, "wyglad", "przod"), ask({ luk: "tyl" })), "luk!"); assert.equal(d(w(P, "wyglad", "tyl"), ask({ luk: "przod" })), null);
  assert.equal(d(w(P, "wyglad", "przod"), ask({ luk: "nie_widac" })), "niepewny?"); assert.equal(d(w(P, "wyglad", "przod"), ask({ luk: "przod", napis: "CIRCUS" })), "niepewny?");
  assert.equal(d(w(P, "napis"), ask({ luk: "tyl" })), "niepewny?", "napis Pike i łuk z tyłu — sprzeczne");
  // napis odczytany w krótkim pytaniu bywa zmyślony (próba na żywo: „ROCKSHOX” na gołym Manitou), więc nigdy nie jest dowodem; przeciwny daje „nie wiadomo”
  for (const n of ["RST Dirt", "SR SUNTOUR", "ARGYLE", "MARZOCCHI Z1", "Dirt Jumper 3", "EXPERT", "Manitou"]) assert.equal(d(w(P, "napis"), ask({ luk: "przod", napis: n })), "niepewny?", n);
  for (const n of ["PIKE", "RockShox", "26"]) { assert.equal(d(w(P, "wyglad"), ask({ luk: "nie_widac", napis: n })), "niepewny?", n); assert.equal(d(w(P, "wyglad"), ask({ luk: "przod", napis: n })), null, n); }
  assert.equal(d(w(P, "napis"), ask({ luk: "nie_widac" })), "niepewny?", "drugie spojrzenie napisu nie widzi"); assert.equal(d(w(P, "napis"), ask({ luk: "przod" })), null);
  assert.match(F.dirtForkDoubt(w(P, "wyglad"), { final: true, ...ask({ luk: "przod", napis: "RST Dirt" }) }).why, /widać chyba napis „RST Dirt”/);
  // model z seryjnym Circusem
  for (const m of ["przod", "nie_widac", undefined]) assert.equal(d(w(P, "wyglad", m), { weak }), "seryjny!");
  assert.equal(d(w(P, "wyglad", "przod"), { weak, final: false }), "seryjny!", "bez czekania na weryfikację");
  assert.equal(d(w(P, "napis"), { weak, final: false }), "niepewny?"); assert.equal(d(w(P, "napis"), { weak, ...ask({ luk: "przod", napis: "PIKE" }) }), null);
  assert.equal(d(w(P, "napis"), { weak, ...ask({ luk: "przod" }) }), "niepewny?"); assert.equal(d(w(P, "napis"), { weak, ...ask({ luk: "nie_widac" }) }), "seryjny!");
  assert.equal(d(w(P, "opis"), { weak, adText: "Bruce 1 mit neuer Pike DJ" }), null);
  assert.equal(d(w(P, "wyglad"), { weak, ...ask({ luk: "przod", napis: "PIKE DJ" }) }), null, "napis z krótkiego pytania"); assert.equal(d(w(P, "wyglad"), { weak, ...ask({ luk: "przod", napis: "ROCKSHOX" }) }), "niepewny?");
  for (const adText of ["Rose The Bruce 1, Gabel wurde getauscht", "Bruce 1 mit neuer Federgabel", "Gabel upgegradet"]) { assert.equal(d(w(P, "wyglad"), { weak, adText, final: false }), "niepewny?", adText); assert.equal(d(w(P, "wyglad", "przod"), { weak, adText }), null, adText); }
  assert.equal(d(w(P, "wyglad"), { weak, adText: "Gabel und Bremsen gewartet, neue Kette" }), "seryjny!", "serwis to nie wymiana");
  // model z seryjnym Pike DJ (decyzja właściciela 15.11.2026) zostaje, chyba że widać łuk z tyłu
  assert.equal(d(w(P, "seryjny"), { stock }), null); assert.equal(d(w(P, "seryjny", "tyl"), { stock }), "luk!"); assert.equal(d(w(P, "seryjny")), "niepewny?"); assert.equal(d(w(P, "wyglad"), { stock, ...ask({ luk: "nie_widac" }) }), null, "to jego seryjny widelec");
  // trailowy Bomber i Circus Pro
  assert.equal(d(w("Marzocchi Bomber Z1 (nie dirtowy Pike DJ)", "wyglad", "przod")), "z1!"); assert.equal(d(w("Marzocchi Bomber Z2", "opis"), { adText: "Marzocchi Bomber Z2" }), "z1!");
  assert.equal(d(w("Manitou Circus Pro", "wyglad", "tyl")), "pro!"); assert.equal(d(w("Manitou Circus Pro", "napis")), "niepewny?"); assert.equal(d(w("Manitou Circus Pro", "napis"), ask({ luk: "tyl", napis: "CIRCUS PRO" })), null); assert.equal(d(w("Manitou Circus Pro", "napis"), ask({ luk: "tyl", napis: "CIRCUS" })), "pro!"); assert.equal(d(w("Manitou Circus Pro", "napis"), ask({ luk: "tyl" })), "pro!");
  assert.equal(d({ ...w(P, "wyglad"), sztywny: true }), null);
  const s = F.dirtForkDoubt(w(P, "wyglad"), { weak, final: true });
  assert.equal(s.model, "Manitou Circus Expert"); assert.equal(s.zrodlo, "seryjny"); assert.match(s.why, /Bruce 1 ma seryjnie Manitou Circus Expert/);
});

await test("łuk goleni: pisownia z ogonkami, domysł bez wskazania zdjęcia = „nie widać”; pytanie nie zdradza roweru ani oceny", async () => {
  assert.deepEqual(["przód", "PRZOD", "tył", "tyl", "nie widać", "nie_widac", "bok", null].map(F.archOf), ["przod", "przod", "tyl", "tyl", "nie_widac", "nie_widac", null, null]);
  assert.deepEqual(F.normalizeForkAsk({ luk: "tył", napis: "null", gdzie: "zdj. 1" }), { luk: "tyl", napis: null, gdzie: "zdj. 1" });
  assert.deepEqual(F.normalizeForkAsk({ luk: "przod", napis: "PIKE" }), { luk: "nie_widac", napis: "PIKE", gdzie: null });
  assert.deepEqual(F.normalizeForkAsk("bzdura"), { luk: "nie_widac", napis: null, gdzie: null });
  const q = F.forkQuestion(3);
  assert.match(q, /^Na zdjęciach \(3\) jest rower/); assert.match(F.forkQuestion(1), /^Na zdjęciu jest rower/);
  assert.ok(!/manitou|pike|marzocchi|circus|fox|dirt/i.test(q), "bez podpowiadania marki"); assert.ok(!/mostek/i.test(q), "„mostek” to u rowerzystów mostek kierownicy");
  assert.equal(F.normalizeFork({ model: null, luk: "tyl" }).luk, undefined);
});

await test("cena ze słabszym widelcem: −1500 zł, nie niżej niż pasmo; policzona już tanio — bez zmian; rama bez marki osobno", async () => {
  const f = (eur, u) => F.dirtForkWeakSale(eur, 4.35, u);
  assert.equal(f(965), 620); assert.equal(f(860), 529, "do 2300 zł"); assert.equal(f(1380), 1035); assert.equal(f(690), 690, "3000 zł to już słabszy widelec"); assert.equal(f(758), 758);
  assert.equal(f(805, true), 368, "3500 zł − 1900 zł"); assert.equal(f(740, true), 345, "do 1500 zł"); assert.equal(f(400, true), 400);
});

// ── 3. Szosy: limit z grupy ──
await test("karbon na tarczach: mechaniczna 105 / Ultegra / GRX mają limit, Di2, AXS, 12s wyższych grup, szczęki i alu — nie", async () => {
  const N = (grupa, biegi = "2x11", hamulce = "tarczowe_hydr") => ({ grupa, biegi, hamulce, zrodlo: "opis" });
  const c = (naped, o = {}) => R.roadSaleCapPln({ typ: "szosa", material: "karbon", naped, title: "Canyon Ultimate CF SL Disc", ...o });
  assert.equal(c(N("Shimano 105 R7000")), 6000); assert.equal(c(N("Shimano 105")), 6000); assert.equal(c(N(null, null)), 6000); assert.equal(c(N("SRAM Rival 22")), 6000);
  assert.equal(c(N("Shimano Tiagra 4700", "2x10")), 5000); assert.equal(c(N("Shimano Ultegra R8000")), 7000); assert.equal(c(N("SRAM Force 22")), 7000);
  assert.equal(c(N("Shimano 105 R7100", "2x12")), 7000); assert.equal(c(N("Shimano 105", "2x12")), 7000);
  for (const g of ["Shimano Ultegra R8070 Di2", "Shimano 105 Di2 R7150", "SRAM Rival AXS", "SRAM Red eTap", "Shimano Dura-Ace R9120", "Campagnolo Chorus", "Shimano Ultegra R8070", "Shimano 105 R7170"]) assert.equal(c(N(g)), null, g);
  assert.equal(c(N("Shimano 105 R7120")), 7000, "R7120 to mechaniczna 105 12s"); assert.equal(c(N("Shimano 105", null), { adText: "Shimano 105, 12-fach" }), 7000); assert.equal(c(N("Shimano 105", null), { adText: "Shimano 105, 22 Gänge" }), 6000);
  assert.equal(c(N("Shimano Ultegra", "2x12")), null, "Ultegra 12s jest tylko elektroniczna");
  assert.equal(c(N("Shimano Ultegra"), { adText: "Schaltung Ultegra Di2, top" }), null, "Di2 tylko w opisie");
  assert.equal(c(N("Shimano Ultegra"), { adText: "Rahmen Di2 ready, mechanische Ultegra" }), 7000, "„Di2 ready” to nie Di2");
  assert.equal(c(N("Shimano Ultegra"), { adText: "Ultegra Di2 kompatibel mit 11-fach Kassette" }), null); assert.equal(c(N("Shimano R7100", "2x12")), 7000); assert.equal(c(N("Shimano R8000")), 7000);
  assert.equal(R.normalizeDrivetrain({ grupa: "Shimano 105", biegi: "2x12-fach", zrodlo: "opis" }).biegi, "2x12"); assert.equal(R.normalizeDrivetrain({ grupa: "x", biegi: "11-fach" }).biegi, null);
  assert.equal(c(N("Shimano 105"), { title: "Cube Attain GTC Race Carbon-Look" }), 6000, "„Look” to nie marka"); assert.equal(c(N("Shimano 105"), { title: "Look 785 Huez Disc" }), 6600);
  for (const t of ["mechanische Schaltung, kein Di2", "Ultegra mechanisch statt Di2", "Ultegra mechanisch, nicht elektronisch", "kompatibel mit Di2", "Rahmen für Di2 vorbereitet", "ohne eTap, kein AXS", "kein Shimano Ultegra Di2", "Verkauf wegen Umstieg auf Di2"]) assert.equal(c(N("Shimano Ultegra"), { adText: t }), 7000, t);
  assert.equal(c(N("Shimano 105", "2x11", "szczekowe")), null); assert.equal(c(N("Shimano 105"), { material: "alu" }), null); assert.equal(c(null), null);
  assert.equal(c(N("Shimano 105"), { title: "Giant Propel Advanced 2 Disc" }), 7500, "aero"); assert.equal(c(N("Shimano 105"), { title: "Trek Domane SL 5" }), 6600, "marka premium");
  assert.equal(c(N("Shimano 105"), { adText: "Zipp Service Course Lenker und Vorbau" }), 6000, "Zipp to też kierownice");
  for (const t of ["mit Carbon Laufrädern", "Mavic Cosmic Pro Carbon", "Carbon-Laufradsatz 50 mm", "Laufradsatz: DT Swiss ARC 1400", "Zipp 303 S", "Laufräder aus Carbon"]) assert.equal(c(N("Shimano 105"), { adText: t }), 7200, t);
  assert.equal(c(N("Shimano 105"), { adText: "Carbon Rahmen und Carbon Gabel, Laufräder Alu" }), 6000); assert.equal(c(N("Shimano 105"), { adText: "Laufräder top, Carbon Rahmen, Design Bora Hansgrohe" }), 6000); assert.equal(c(N("Shimano 105"), { aiText: "karbonowe koła 50 mm" }), 7200);
  for (const o of [{ adText: "Laufräder: Aluminium (nicht Carbon)" }, { adText: "keine Carbonlaufräder" }, { adText: "eines der leichtesten Carbonräder" }, { aiText: "felgi aluminiowe, nie karbonowe koła" }, { aiText: "brak wzmianki o karbonowych obręczach" }]) assert.equal(c(N("Shimano 105"), o), 6000, JSON.stringify(o));
  const g = (naped, o = {}) => c(naped, { typ: "gravel", title: "Rose Backroad", ...o });
  assert.equal(g(N("Shimano GRX RX600", "1x11")), 6500); assert.equal(g(N("SRAM Rival 1", "1x11")), 7300); assert.equal(g(N("Shimano GRX RX820", "2x12")), null); assert.equal(g(N("SRAM Force AXS", "1x12")), null);
});

await test("baza szos: tabela KARBON NA TARCZACH, bez dopisków o budżecie 800 €, pasma na Di2 oznaczone, 105 w karbonie = dolna granica", async () => {
  const all = [R.KB_ROAD.core, ...Object.values(R.KB_ROAD.chunks).map(c => c.text)].join("\n");
  assert.equal(R.KB_ROAD.version, "12.2026");
  assert.ok(!/budżet 800/.test(all) && !/rzadko poniżej 800/.test(all));
  for (const t of ["KARBON NA TARCZACH — rama karbonowa i tarcze HYDRAULICZNE: najpierw GRUPA, potem model", "szosa, 105 2x11 (5800, R7000), SRAM Rival / Apex mechaniczny | 4850–5850 zł", "szosa, Ultegra 2x11 mechaniczna (6800, R8000), SRAM Force mechaniczny | 5300–6750 zł",
    "rama karbonowa: 105 i Rival → dolna granica", "→ weź niższe"]) assert.ok(R.KB_ROAD.core.includes(t), t);
  assert.match(R.KB_ROAD.chunks.road_canyon.text, /Canyon Ultimate — karbon, tarczowe hydrauliczne \| 8400–9950 zł [^\n]*\[Di2 \/ 12s\]/);
  assert.match(R.KB_ROAD.chunks.road_giant.text, /Giant TCR — karbon, tarczowe hydrauliczne \| 9000–9900 zł [^\n]*\[Di2 \/ 12s\]/);
  assert.match(R.KB_ROAD.chunks.road_cube.text, /Cube Attain — karbon, tarczowe hydrauliczne \| 4200–4400 zł \(≈965–1010 €\) \| n=12\n/, "niskie pasmo zostaje w użyciu");
  assert.match(R.roadVerifyNote({ fk: {}, current: {}, photosN: 0, typeConflictNote: "", frameMaterial: null }), /pasmo modelu z dopiskiem \[Di2 \/ 12s\] jest za wysokie/);
  assert.match(R.buildRoadStaticPrefix({ notesSection: "", transportCostEur: 70, chatInfo: "" }), /Przerzutki elektroniczne → dopisz „Di2”, „AXS” albo „eTap”/);
});

// ── 4. Baza MTB i ściągi ──
await test("baza MTB: Enduro X-Wing sprzed 2017 i „rama rozstrzyga” także bez weryfikacji, Stance E+ 1 osobno od 0 Pro, dirty", async () => {
  const kb = src.slice(src.indexOf(' "version": "12.2026-2"'), src.indexOf("const KB_ROAD = {"));
  for (const t of ["RAMA ROZSTRZYGA, nie rok z tytułu", "do 2016 (X-Wing z linkami NA ZEWNĄTRZ pod dolną rurą i pętlą pod suportem, bywa przednia przerzutka) = rower sprzed 2017", "Stance E+ 1 / E+ 2 / bez podanej wersji | SyncDrive Sport", "Stance E+ 0 Pro / E+ 1 Pro | SyncDrive Pro",
    "Rose The Bruce 1 ma seryjnie Manitou Circus Expert", "YT Dirt Love Core 1 ma seryjnie Manitou Circus Expert", "Marzocchi Bomber Z1 / Z2 (widelce do trailu i enduro; w dircie to nie Bomber DJ)"]) assert.ok(kb.includes(t), t);
  assert.ok(!kb.includes("Stance E+ | SyncDrive Sport"));
  const gen = src.slice(src.indexOf('{ name: "Specialized Enduro"'), src.indexOf('{ name: "Trek Slash"'));
  assert.match(gen, /do 2016 \(ODRZUCANE\)[^\n]*NA ZEWNĄTRZ pod dolną rurą[^\n]*najpóźniej 2016/); assert.match(gen, /2017–2019: rama „X-Wing”[^\n]*linki WEWNĄTRZ ramy/);
  const guide = src.slice(src.indexOf("const DIRT_FORK_GUIDE = `"), src.indexOf("const MAX_PHOTOS_ALL"));
  assert.match(guide, /Łuk z TYŁU \(po stronie ramy\) = zawsze Manitou/); assert.match(guide, /"luk": "przod" \| "tyl" \| "nie_widac"/); assert.match(guide, /DIRT_WEAK_STOCK_FORKS\.map/);
});

// ── 5. Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const isAsk = (b) => promptOf(b).includes("Odpowiedz tylko o jego PRZEDNIM WIDELCU");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6780000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const FAKTY = { rocznik: 2021, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2020–2022", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const dirt = (price, sale, widelec, o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "tak", cena_zakupu_eur: price, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - price - 70, fakty: FAKTY, dirt: { marka: "znana", wyglada_staro: false }, widelec, ...o }));
const ASK = (o) => geminiResp(JSON.stringify(o), { imagesAttached: 3 });
const DESC = "Verkaufe mein Dirtbike, wurde kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const twoPhase = async ({ cards, cfg = {}, world = {} }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], nearWebhook: "https://discord.com/api/webhooks/3/z", groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: () => ({ desc: DESC, images: 3 }), groq: () => groqResp("dirt"), ...world, ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : world.ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); }
  finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const resOf = async (app, id) => {
  await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === id), 40000, "wynik analizy");
  await app.waitQueueEmpty();
  return JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === id).analysis;
};
const nears = (st) => st.discord.filter(d => d.payload?.embeds && /granicy/i.test(JSON.stringify(d.payload.embeds[0])));

await test("Dirt Love Core 1 z „Bomberem Z1” z wyglądu: 965 € → 620 €, „nie”, bez weryfikacji i bez pytania o widelec", async () => {
  const C = { id: "6780000011", title: "YT Dirt Love Core 1 L", price: 550 };
  await twoPhase({ cards: [C], world: { ai: () => dirt(550, 965, { model: "Marzocchi Bomber Z1 (full-sus 150 mm, nie dirtowy Pike DJ)", zrodlo: "wyglad", sztywny: false }) } }, async (app) => {
    const r = await resOf(app, C.id), g = genReqs(app.st).filter(b => !ofTitle(b, A.title));
    assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 620); assert.equal(deals(app.st).length, 0); assert.equal(nears(app.st).length, 0);
    assert.equal(g.length, 1, "jedna analiza"); assert.match(promptOf(g[0]), /TEN MODEL MA SERYJNIE SŁABSZY WIDELEC ===\n[^\n]*YT Dirt Love Core 1 — seryjnie Manitou Circus Expert/);
    assert.match(r.krotki_opis, /widelec policzony jako słabszy: Bomber Z1 \/ Z2 to widelec do trailu/);
    await app.waitLog(/📐 Słabszy widelec zamiast „Marzocchi Bomber Z1”: szacunek 965€ → 620€/);
    assert.equal(await app.countLogs(/decyzja "tak" ale policzony zysk/), 0, "bez czerwonego wpisu, bo to program obniżył wycenę");
  });
});

await test("Bruce 1 z „Pike DJ” z wyglądu: liczony Circus Expert, bez „na granicy”; Pike podany w opisie → okazja bez pytania", async () => {
  const C = { id: "6780000021", title: "Rose The Bruce 1 silber", price: 480 }, D = { id: "6780000022", title: "Rose The Bruce 1 Umbau", price: 400 };
  await twoPhase({ cards: [C, D], world: { detail: (id) => ({ desc: id === D.id ? `${DESC} Gabel: RockShox Pike DJ.` : DESC, images: 3 }),
    ai: (b) => ofTitle(b, C.title) ? dirt(480, 700 + 160, { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: "przod" }, { decyzja: "nie" }) : dirt(400, 860, { model: "RockShox Pike DJ", zrodlo: "opis" }) } }, async (app) => {
    const r = await resOf(app, C.id);
    assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 529); assert.equal(r.widelec.model, "Manitou Circus Expert"); assert.equal(r.widelec.zrodlo, "seryjny");
    assert.match(r.ostrzezenia, /^widelec policzony jako słabszy: Rose \(The\) Bruce 1 ma seryjnie Manitou Circus Expert/);
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja z Pike w opisie");
    assert.match(deals(app.st)[0].payload.embeds[0].title, /Umbau/); assert.equal(nears(app.st).length, 0);
    assert.equal(genReqs(app.st).filter(isAsk).length, 0);
  });
});

await test("zwykły dirt z „Pike DJ” z wyglądu: jedno krótkie pytanie przed weryfikacją — łuk goleni z przodu → okazja, z tyłu → „nie”, nie widać → „niepewne”", async () => {
  const run = (n, ask, check) => {
    const C = { id: `678000003${n}`, title: `NS Decade 26 Dirt ${n}`, price: 500 };
    return twoPhase({ cards: [C], world: { ai: (b) => isAsk(b) ? ask : dirt(500, 980, { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: "przod" }) } }, async (app) => {
      const r = await resOf(app, C.id), g = genReqs(app.st).filter(b => !ofTitle(b, A.title));
      assert.equal(g.filter(isAsk).length, 1); assert.equal(g.filter(isVer).length, 1);
      assert.equal(g.findIndex(isAsk) < g.findIndex(isVer), true, "pytanie przed weryfikacją");
      await check(app, r, promptOf(g.find(isVer)), g.find(isAsk));
    });
  };
  await run(1, ASK({ luk: "przod", napis: null, gdzie: "zdj. 1, łuk przed oponą od zewnątrz" }), async (app, r, ver, q) => {
    assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1);
    assert.match(ver, /7c\. ŁUK GOLENI WIDELCA — osobne sprawdzenie samych zdjęć: łuk goleni z przodu \(zdj\. 1, łuk przed oponą od zewnątrz\)/);
    assert.ok(!promptOf(q).includes("NS Decade"), "pytanie bez nazwy roweru"); assert.equal((q.images || q.imageUrls || []).length > 0 || JSON.stringify(q).includes("img.kleinanzeigen.de"), true);
    await app.waitLog(/🔩 Widelec — krótkie pytanie do .*: łuk goleni z przodu \(zdj\. 1/);
    assert.ok(JSON.parse(await app.ls("ddf_events")).some(e => /^🔩 Widelec/.test(e.msg)), "zostaje w dzienniku");
  });
  await run(2, ASK({ luk: "tyl", napis: "CIRCUS", gdzie: "zdj. 2, łuk przy ramie" }), async (app, r) => {
    assert.equal(r.decyzja, "nie"); assert.equal(deals(app.st).length, 0); assert.equal(r.szacowana_sprzedaz_eur, 635); assert.equal(r.widelec.model, "Manitou Circus");
    await app.waitLog(/🔧 Widelec: .* wpisał „RockShox Pike DJ”, ale łuk goleni jest z tyłu, a tak ma tylko Manitou — liczę słabszy/);
  });
  await run(3, ASK({ luk: "nie_widac", napis: null, gdzie: null }), async (app, r) => {
    assert.equal(r.decyzja, "niepewne"); assert.equal(deals(app.st).length, 0); assert.equal(r.szacowana_sprzedaz_eur, 980, "wycena bez zmian, decyduje człowiek");
    assert.match(r.powod_decyzji, /obejrzyj widelec: „RockShox Pike DJ” tylko z wyglądu, na zdjęciach nie widać, czy łuk goleni jest z przodu; ze słabszym zysk ~65€/);
  });
});

await test("krótkie pytanie bez odpowiedzi: rozstrzyga pole „luk” z weryfikacji; zysk trzyma się też ze słabszym widelcem → okazja", async () => {
  const run = (n, price, luk, check) => {
    const C = { id: `678000004${n}`, title: `NS Decade Dirtbike ${n}`, price };
    return twoPhase({ cards: [C], world: { ai: (b) => isAsk(b) ? geminiResp("nie wiem", { imagesAttached: 3 }) : dirt(price, 980, { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: isVer(b) ? luk : "nie_widac" }) } }, async (app) => check(app, await resOf(app, C.id)));
  };
  await run(1, 500, "tył", async (app, r) => { assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 635); await app.waitLog(/⚠️ Krótkie pytanie o widelec bez wyniku/); });
  await run(2, 500, "przód", async (app, r) => { assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); });
  await run(3, 300, "nie_widac", async (app, r) => { assert.equal(r.decyzja, "tak", "zysk 265 € także ze słabszym widelcem"); assert.match(r.ostrzezenia, /sprawdź widelec \(RockShox Pike DJ rozpoznany tylko z wyglądu\)/); });
});

await test("„na granicy” z drogim widelcem tylko z wyglądu i bez widocznego łuku goleni nie idzie na Discorda; z widocznym — idzie", async () => {
  const H = { id: "6780000051", title: "NS Decade Dirt schwarz", price: 620 }, V = { id: "6780000052", title: "NS Decade Dirt blau", price: 620 };
  await twoPhase({ cards: [H, V], world: { ai: (b) => dirt(620, 890, { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: ofTitle(b, V.title) ? "przod" : "nie_widac" }, { decyzja: "nie" }) } }, async (app) => {
    await resOf(app, H.id); await resOf(app, V.id);
    await app.waitUntil(() => nears(app.st).length === 1, 20000, "jedna „na granicy”");
    assert.match(JSON.stringify(nears(app.st)[0].payload), /blau/);
    await app.waitLog(/🚫 Bez „na granicy”: widelec „RockShox Pike DJ” tylko z wyglądu — NS Decade Dirt schwarz/);
  });
});

await test("próba z /api/proba: to samo krótkie pytanie, model weryfikacji i zdjęcia; wynik wraca do serwera, a oceny się nie zmieniają", async () => {
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" }, images = [1, 2].map(n => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/0${n}/0${n}aa?rule=$_59.AUTO`);
  const bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 }, jobs = [["widelec", images], ["amortyzator", images.slice(0, 1)], ["próba", images, { tekst: "Własne pytanie o widelec", poziom: "high", rola: "an" }]].map(([pytanie, i, o], n) => ({ id: `1111111${n}-2222-3333-4444-555555555555`, lease: "66666666-7777-8888-9999-000000000000", kind: "zdjecia", pytanie, images: i, ...o }));
  const app = await openApp({ cfg: { discordBot: BOT }, world: { search: () => [], discord: bridge, replyJob: (n) => jobs[n - 1] || null, ai: (b) => isAsk(b) ? ASK({ luk: "tył", napis: "MANITOU", gdzie: "zdj. 1, łuk przy ramie" }) : /Własne pytanie/.test(promptOf(b)) ? ASK({ cokolwiek: [1, 2] }) : geminiResp("nie wiem", { imagesAttached: 1 }) } });
  try {
    const done = () => app.st.discord.filter(b => b.action === "reply-done"); await app.waitUntil(() => done().length === 3, 20000, "wszystkie wyniki");
    const [a, b, z] = done(); assert.deepEqual(z.reply.ans, { cokolwiek: [1, 2] }, "własne pytanie: odpowiedź bez obróbki"); assert.deepEqual(a.reply.ans, { luk: "tyl", napis: "MANITOU", gdzie: "zdj. 1, łuk przy ramie" }); assert.equal(a.reply.zdjec, 3); assert.equal(b.reply.ans, null); assert.equal(b.reply.raw, "nie wiem");
    const [q1, q2, q3] = genReqs(app.st); assert.equal(promptOf(q3), "Własne pytanie o widelec"); assert.equal(q3.generationConfig.claudeEffort || q3.generationConfig.reasoningEffort, "high"); assert.equal(q3.generationConfig.maxOutputTokens, 32000); assert.deepEqual(q1.imageUrls, images); assert.equal(q1.generationConfig.claudeEffort || q1.generationConfig.reasoningEffort, "low"); assert.match(promptOf(q2), /TYLNY AMORTYZATOR \(damper\)/);
    await app.waitLog(/🔤 Discord „Próba pytania o zdjęcia”: gotowe/); assert.equal(await app.ls("ddf_results"), null, "nic nie trafia do wyników");
  } finally { await app.close(); }
});

await test("szosy: karbon na tarczach z mechaniczną 105 przycięty do pasma grupy → „nie”; ta sama wycena z Di2 → okazja", async () => {
  const M = { id: "6780000061", title: "Canyon Endurace CF SL Disc 7.0", price: 1190 }, E = { id: "6780000062", title: "Canyon Endurace CF SL Disc 8.0 Di2", price: 1190 }, R0 = { id: "6780000060", title: "Canyon Endurace AL 6.0 alt", price: 600 };
  let phase = 1;
  const naped = (grupa) => ({ grupa, biegi: "2x11", zrodlo: "opis", hamulce: "tarczowe_hydr" });
  const app = await openApp({ cfg: { profitTiers: [27, 27, 27, 27], transportCostEur: 70, groqClassifierKey: "gsk_test", roadEnabled: true, selectedRoad: ["road_canyon_endurace"], roadMaxBuyPrice: 1200, maxBuyPrice: 1400, nightCheckEnabled: false },
    world: { detail: () => ({ desc: "Carbon Rennrad, Scheibenbremsen, Rahmenhöhe 54 cm, 2019, sehr guter Zustand, Rechnung vorhanden, wenig gefahren.", images: 3 }), groq: () => groqResp("szosa"),
      ai: (b) => b.action ? {} : geminiResp(analysisJson({ typ_roweru: "szosa", decyzja: ofTitle(b, R0.title) ? "nie" : "tak", cena_zakupu_eur: 1190, szacowana_sprzedaz_eur: ofTitle(b, R0.title) ? 500 : 1930, przewidywany_zysk: 670, rozmiar_ramy: "54 cm",
        fakty: { ...FAKTY, rocznik: 2019, rocznik_zrodlo: "podany", rocznik_zakres: null }, naped: naped(ofTitle(b, E.title) ? "Shimano Ultegra R8070 Di2" : "Shimano 105 R7000"), rama: { material: "karbon", zrodlo: "tekst", dowod: null, sprzedaz_alu_eur: null } })),
      search: (k) => k === "torque" ? [A] : (phase >= 2 ? [R0, M, E] : [R0]) } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    const m = await resOf(app, M.id); await resOf(app, E.id);
    assert.equal(m.decyzja, "nie"); assert.equal(m.szacowana_sprzedaz_eur, 1379);
    await app.waitLog(/📐 Karbon na tarczach, Shimano 105 R7000: szacunek 1930€ ponad pasmo tej grupy \(do 6000 zł\) — przycinam do 1379€/);
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja na Di2");
    assert.match(deals(app.st)[0].payload.embeds[0].title, /Di2/);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
