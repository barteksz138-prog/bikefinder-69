import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.88 (właściciel 26.12.2026): „nie da się jakoś zrobić, żeby rozpoznawało Pike'a DJ, a nie zakładało, że to on, jeśli to RockShox”. Gdy wiadomo tylko tyle, że
// to RockShox, pada drugie pytanie: nazwa modelu przy osi albo na łuku, a jeśli jej nie widać, wygląd. Do tego trzy ceny od właściciela. Ogłoszenia w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { dirtStockFork, forkQuestion, forkModelQuestion, normalizeForkModel, forkWhichRockShox, withForkModel, forkNamedAny, normalizeForkAsk, mergeForkAsk, forkAskVerdict, fmtForkAsk, forkAskNote, withSeenFork, fmtFork, forkNeedsCheck, dirtForkDoubt, normalizeFork, isHighDirtFork };`)();
const KB = new Function(`${cut("// ==KB_START==", "// ==KB_END==")}\nreturn KB;`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const BRAKE = { klamka: "tak", tarcza: "tak", zacisk: "tak" };
const SEEN = (luk, napis, marka, model, lagi = "czarne", skad = napis ? "napis" : "ksztalt") => ({ zdjecia: [{ nr: 1, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? 2 : null, marka, model, skad, lagi, hamulce: BRAKE });
const RS = (o = {}) => ({ napis_os: null, napis_os_zdj: null, napis_luk: null, napis_luk_zdj: null, korek: "nie_widac", lagi: "czarne", luk: "zaokraglony", os: "przelotowa", luz: "maly", model: null, pewnosc: 0, skad: "nie_wiem", ...o });
const LOOKS = (pewnosc = 85, o = {}) => RS({ korek: "niebieski pierscien", model: "Pike DJ", pewnosc, skad: "wyglad", ...o });
const first = (...a) => F.normalizeForkAsk(SEEN(...a)), BRAND = ["przod", "ROCKSHOX", "RockShox", null];
const say = (ask) => { const r = F.forkAskVerdict(ask); return r.model ? `${r.rodzaj}: ${r.model} (${r.zrodlo})` : r.rodzaj; };
const PIKE_READ = "drogi: RockShox Pike DJ (napis)", PIKE_LOOK = "drogi: RockShox Pike DJ (wyglad)";

await test("odpowiedzi z próby na żywo (49 widelców RockShox): nowy Pike poznany, inny nigdy nie jest Pike'iem, a „nie wiem” zostaje „nie wiem”", () => {
  // + nowy Pike, ~ nowy Pike, o którym model napisał, że nie wie (albo nie był dość pewny), - inny widelec | napis przy osi | napis na łuku | korek | lagi | model | pewność | skąd
  const rows = `+-|-|nieb|czarne|Pike DJ|75|wyglad
+???? ??|-|nieb|czarne|Pike DJ|85|wyglad
+-|-|nieb|czarne|Pike DJ|85|wyglad
+PIKE DJ|-|nie_widac|czarne|Pike DJ|99|napis
+PIKE DJ|-|nieb|czarne|Pike DJ|100|napis
-SEKTOR|-|nieb|czarne|Sektor|95|napis
--|35|czarny|czarne|35|95|napis
--|-|czarny|czarne|-|0|nie_wiem
+PIKE|-|nieb|czarne|Pike DJ|90|napis
+PIKE DJ|-|nieb|czarne|Pike DJ|98|napis
+-|PIKE DJ|nieb|czarne|Pike DJ|95|napis
~-|-|nie_widac|czarne|-|0|nie_wiem
+-|PIKE|nieb|czarne|Pike DJ|95|wyglad
~-|-|nie_widac|czarne|-|0|nie_wiem
+-|-|nieb|czarne|Pike DJ|75|wyglad
+-|-|nieb|czarne|Pike DJ|85|wyglad
~-|-|nie_widac|czarne|-|0|nie_wiem
+-|-|nieb|czarne|Pike DJ|95|wyglad
--|-|nieb|jasne|Argyle|75|wyglad
--|-|nieb|jasne|Argyle|55|wyglad
-SEKTOR|-|nie_widac|jasne|Sektor|95|napis
--|-|inny|jasne|-|0|nie_wiem
-ARGYLE|318|nieb|jasne|Argyle 318|95|napis
--|426|nieb|jasne|stary Pike|95|napis
-PIKE|454|nieb|jasne|stary Pike|98|napis
--|bomber|czarny|jasne|Marzocchi Bomber|85|napis
-RECON|RECON|nieb|jasne|Recon|98|napis
--|RECON|inny|jasne|Recon|98|napis
-SEKTO|-|nieb|jasne|Sektor|98|napis
--|-|inny|jasne|RL Silver|60|napis
--|-|nieb|czarne|-|0|nie_wiem
--|-|inny|jasne|Sektor|90|wyglad
--|-|nie_widac|czarne|-|0|nie_wiem
--|-|czarny|czarne|-|0|nie_wiem
--|-|inny|czarne|-|0|nie_wiem
-revelation|REVELATION RLT|inny|jasne|Revelation|98|napis
-revelation|-|inny|jasne|Revelation|100|napis
-REBA|-|nieb|jasne|Reba|100|napis
--|-|nieb|jasne|Reba|100|napis
--|REBA RL|nieb|jasne|Reba|99|napis
--|RECON|inny|jasne|Recon|100|napis
-SID SELECT|-|czarny|czarne|SID Select|95|napis
--|35|nieb|czarne|35|95|napis
-XC 30|-|nie_widac|czarne|XC 30|98|napis
-TORA|302|nieb|jasne|Tora 302|99|napis
--|-|czarny|czarne|-|0|nie_wiem
--|-|czarny|czarne|-|0|nie_wiem
--|35|nieb|czarne|35|98|napis
--|-|nie_widac|jasne|Argyle|60|wyglad
--|-|nieb|jasne|Argyle|60|wyglad
--|-|inny|jasne|Recon|55|napis
+PIKE DJ|-|nieb|czarne|Pike DJ|98|napis
+-|-|nieb|czarne|Pike DJ|80|wyglad
+-|-|nieb|czarne|Pike DJ|85|wyglad
~-|-|nieb|czarne|Pike DJ|45|wyglad
+-|-|nieb|czarne|Pike DJ|95|wyglad`.split("\n"), n = (v) => v === "-" ? null : v; assert.equal(rows.length, 56);
  for (const row of rows) {
    const [kind, os, luk, korek, lagi, model, pewnosc, skad] = [row[0], ...row.slice(1).split("|")];
    const m = F.normalizeForkModel(RS({ napis_os: n(os), napis_os_zdj: n(os) ? 1 : null, napis_luk: n(luk), napis_luk_zdj: n(luk) ? 2 : null, korek: korek === "nieb" ? "niebieski pierscien" : korek, lagi, model: n(model), pewnosc: Number(pewnosc), skad }));
    const v = F.forkAskVerdict(F.withForkModel(first(...BRAND, lagi === "jasne" ? "srebrne" : "czarne"), m, "napis"));
    if (kind === "+") { assert.equal(v.rodzaj, "drogi", row); assert.match(v.model, /^RockShox Pike( DJ)?$/, row); assert.equal(v.zrodlo, /PIKE/.test(os + luk) ? "napis" : "wyglad", row); } else if (kind === "~") assert.equal(v.rodzaj, "nie_wiem", row); else assert.notEqual(v.rodzaj, "drogi", row);
  }
});

await test("przeczytana nazwa: Pike DJ i Pike są drogie; 35, Sektor, Recon, Judy, stare numery słabsze; inna marka to sprzeczność", () => {
  const read = (o, base = BRAND, from = "napis") => say(F.withForkModel(first(...base), F.normalizeForkModel(RS(o)), from));
  assert.equal(read({ napis_os: "PIKE DJ", napis_os_zdj: 3, model: "Pike DJ", pewnosc: 98 }), PIKE_READ); assert.equal(read({ napis_luk: ["PIKE", "DJ"], model: "Pike DJ" }), PIKE_READ, "napis bywa listą"); assert.equal(read({ napis_os: "PIKE" }), "drogi: RockShox Pike (napis)");
  for (const [o, want] of [[{ napis_luk: "35", model: "35" }, "35"], [{ napis_luk: 35, model: 35 }, "35"], [{ napis_os: "SEKTOR", model: "Sektor" }, "Sektor"], [{ napis_luk: "RECON" }, "RECON"], [{ napis_os: "ROCKSHOX JUDY", model: "Judy" }, "Judy"], [{ napis_luk: "426", model: "stary Pike" }, "426 (stary)"], [{ napis_os: "PIKE", napis_luk: "454", model: "stary Pike" }, "Pike 454 (stary, nie Pike DJ)"], [{ napis_os: "ARGYLE", napis_luk: "318", model: "Argyle 318" }, "Argyle 318"], [{ napis_luk: "REVELATION RLT", model: "Revelation" }, "Revelation"]]) assert.equal(read(o), `slabszy: RockShox ${want} (napis)`, JSON.stringify(o));
  assert.equal(read({ napis_os: "LYRIK", model: "Lyrik" }), "nie_wiem", "widelec enduro ogląda człowiek"); assert.equal(read({ napis_os: "SID SELECT", model: "SID" }), "nie_wiem");
  assert.equal(read({ napis_os: "PIKE DJ", model: "Pike DJ" }, ["przod", "ROCKSHOX", "RockShox", null, "nie_widac"]), PIKE_READ); assert.equal(read({ napis_os: "PIKE DJ", lagi: "jasne", model: "Pike DJ" }, ["przod", "ROCKSHOX", "RockShox", null, "nie_widac"]), "nie_wiem", "nowa naklejka na starym widelcu");
  assert.equal(read({ napis_luk: "BOMBER", model: "Marzocchi Bomber" }), "nie_wiem", "litery mówią dwie marki"); assert.equal(F.withForkModel(first(...BRAND), F.normalizeForkModel(RS({ napis_luk: "BOMBER" })), "napis").sprzeczne, true);
  assert.equal(read({ napis_os: "RECON", model: "Recon" }, ["przod", null, "RockShox", null], "ksztalt"), "slabszy: RockShox Recon (napis)"); assert.equal(read({ napis_os: "BOMBER DJ", model: "Marzocchi Bomber DJ" }, ["przod", null, null, null], "opis"), "drogi: Marzocchi Bomber DJ (napis)", "sprzedawca pomylił markę");
  for (const t of ["ROCKSHOX", "Rock Shox", "SOLO AIR", "MAXLE LITE", "35 mm", "???? ??", "S?KT?R", "null", "nie widać", "", "-", "TORQUE CAP COMPATIBLE 15x110mm", "26", "DJ", "RL"]) assert.equal(F.normalizeForkModel(RS({ napis_os: t })).napis, null, t);
  // przegląd kodu (Gemini, 26.12.2026): kawałek nazwy, napisy techniczne, „PIKE” z nieodczytanym dopiskiem, „stary Pike”, sprzeczny kolor lag, inna marka niż w ogłoszeniu
  assert.equal(read({ napis_os: "RECON ???", model: "Recon" }), "slabszy: RockShox Recon (napis)"); assert.equal(read({ napis_os: "SEKTO", model: "Sektor" }), "slabszy: RockShox Sektor (napis)"); assert.equal(read({ napis_os: "SEKTO", model: "Pike DJ", pewnosc: 50 }), "nie_wiem"); assert.equal(read({ napis_os: "30 TK", model: "30 TK" }), "slabszy: RockShox 30 TK (napis)"); assert.equal(read({ napis_luk: "30" }), "slabszy: RockShox 30 (napis)");
  assert.equal(read(LOOKS(90, { napis_os: "PIKE ???" })), "nie_wiem", "to może być Pike 454"); assert.equal(read(LOOKS(90, { napis_os: "PIKE ??" })), PIKE_READ); assert.equal(read({ napis_os: "PIKE", model: "stary Pike", pewnosc: 80 }), "nie_wiem"); assert.equal(read(LOOKS(85, { napis_os: "AIR" })), PIKE_LOOK); assert.equal(read(LOOKS(85, { napis_os: "TRAILHEAD.ROCKSHOX.COM" })), PIKE_LOOK);
  assert.equal(say({ ...first("przod", "ROCKSHOX 35 MM", "RockShox", null) }), "nie_wiem"); assert.equal(read({ napis_os: "PIKE DJ", lagi: "jasne", model: "Pike DJ" }), PIKE_READ, "raz czarne, raz jasne = koloru nie znamy"); assert.equal(F.withForkModel(first(...BRAND), F.normalizeForkModel(RS({ lagi: "jasne" })), "napis").lagi, undefined);
  assert.equal(read({ napis_os: "XCM", model: "Suntour XCM" }, ["przod", null, "RockShox", null], "ksztalt"), "slabszy: Suntour XCM (napis)"); assert.equal(read({ napis_os: "XCM", model: "Suntour XCM" }), "nie_wiem");
  const m = F.normalizeForkModel(RS({ napis_os: "PIKE DJ", napis_os_zdj: 3, napis_luk: "PIKE DJ", napis_luk_zdj: 5 }), [1, 2, 3, 4, 5, 6, 7, 12]); assert.deepEqual([m.napis, m.napisZdj], ["PIKE DJ", 3], "ten sam napis w dwóch miejscach raz"); assert.deepEqual((({ napis, napisZdj }) => [napis, napisZdj])(F.normalizeForkModel(RS({ napis_os: "PIKE", napis_os_zdj: 1, napis_luk: "454", napis_luk_zdj: 2 }))), ["PIKE 454", null], "dwa napisy z różnych zdjęć — bez numeru"); assert.equal(F.normalizeForkModel(RS({ napis_luk: "35", napis_luk_zdj: 8 }), [1, 2, 3, 4, 5, 6, 7, 12]).napisZdj, 12, "numer jak w ogłoszeniu");
  for (const x of [null, "tekst", [], { pewnosc: "dużo" }, { model: { a: 1 }, napis_os: { b: 2 } }]) assert.deepEqual(F.normalizeForkModel(x), { napis: null, napisZdj: null, model: null, pewnosc: 0, lagi: null, korek: false });
});

await test("sam wygląd liczy się tylko przy Pike'u DJ, czarnych lagach, od 70% pewności i gdy markę podają litery albo sprzedawca", () => {
  const look = (o, base = BRAND, from = "napis") => say(F.withForkModel(first(...base), F.normalizeForkModel(o), from));
  assert.equal(look(LOOKS(85)), PIKE_LOOK); assert.equal(look(LOOKS(70)), PIKE_LOOK); assert.equal(look(LOOKS(69)), "nie_wiem"); assert.equal(look(LOOKS("85")), PIKE_LOOK); assert.equal(look(LOOKS(85, { napis_os: "???? ??" })), PIKE_LOOK);
  assert.equal(look(LOOKS(95, { lagi: "jasne" })), "nie_wiem"); assert.equal(look(LOOKS(95), ["przod", "ROCKSHOX", "RockShox", null, "nie_widac"]), PIKE_LOOK, "kolor lag z drugiej odpowiedzi"); assert.equal(look(LOOKS(95, { lagi: "nie_widac" }), ["przod", "ROCKSHOX", "RockShox", null, "nie_widac"]), "nie_wiem", "koloru lag nie widać nigdzie");
  for (const model of ["stary Pike", "Pike U-Turn", "Pike 426", "nie Pike DJ", "Pike Select", "Argyle", "35", null]) assert.equal(look(LOOKS(95, { model })), "nie_wiem", String(model));
  assert.equal(look(LOOKS(95), ["przod", null, "RockShox", null], "ksztalt"), "nie_wiem", "marka i model z samego kształtu"); assert.equal(look(LOOKS(95), ["przod", null, null, null], "opis"), PIKE_LOOK);
});

await test("kiedy pada pytanie „który to RockShox”: tylko gdy marka jest pewna, a nazwy nikt nie podał ani nie przeczytał", () => {
  const w = (a, ad = "Dirtbike 26 Zoll") => F.forkWhichRockShox(first(...a), ad);
  for (const a of [BRAND, ["przod", "ROCK SHOX, ROCKSHOX", "RockShox", null], ["przod", "RockShox Solo Air", "RockShox", "Pike DJ"], ["nie_widac", "ROCKSHOX", null, null, "nie_widac"], ["przod", "ROCKSHOXDJ", "RockShox", null], ["przod", "ROCKSHOX MAXLE", "RockShox", null], ["przod", "ROCKSHOX 26", "RockShox", null], ["przod", "ROCKSHOX 35 MM", "RockShox", null], ["przod", "ROCKSHOX, DUAL AIR", "RockShox", null]]) assert.equal(w(a), "napis", JSON.stringify(a));
  for (const a of [["przod", "PIKE DJ", "RockShox", "Pike DJ"], ["przod", "ROCKSHOX RECON", "RockShox", "Recon"], ["przod", "ROCKSHOX LYRIK", "RockShox", "Lyrik"], ["przod", "ROCKSHOX 35", "RockShox", "35"], ["przod", "ROCKSHOX", "RockShox", null, "srebrne"], ["tyl", "ROCKSHOX", "RockShox", null], ["tyl", "CIRCUS", "Manitou", "Circus"], ["przod", "BOMBER DJ", "Marzocchi", "Bomber DJ"], ["przod", null, "Marzocchi", null], ["przod", null, null, null], ["przod", "ROCKSHOX", "Marzocchi", "Bomber"]]) assert.equal(w(a), null, JSON.stringify(a));
  assert.equal(w(["przod", null, "RockShox", null]), "ksztalt"); assert.equal(F.forkWhichRockShox(null, ""), null);
  for (const ad of ["Gabel: RockShox", "Rock Shox Federgabel, Bremse SRAM", "Rockshock Gabel", "Rock Shocks vorne", "RockShox Gabel 35 mm Standrohre", "RockShox Gabel, 30 km gefahren", "RockShox Gabel, statt Suntour", "ohne Mängel mit RockShox Gabel"]) assert.equal(w(["przod", null, null, null], ad), "opis", ad);
  for (const ad of ["keine RockShox Gabel", "RockShox Reverb Sattelstütze", "Marzocchi Gabel, RockShox Reverb", "Federgabel top", "Gabel RockShox Recon", "mit RockShox 35 Gold Gabel", "RockShox Zeb Gabel", "Gabel: RockShox SID", "RockShox 30 Silver Gabel", "Gabel: RockShox Pike", "Gabel neu, Stütze RockShox Reverb", "vorne 26 Zoll, RockShox Reverb", "statt einer alten RockShox Gabel jetzt neu"]) assert.equal(w(["przod", null, null, null], ad), null, ad);
  for (const ad of ["mit RockShox 35 Gold", "Gabel: Rock Shox Judy", "RockShox XC32", "RockShox Gold 35", "RockShox Federgabel 35", "RockShox 318", "RockShox 426", "RockShox Psylo", "ohne Mängel mit RockShox Recon Gabel", "ohne Vorderradbremse mit RockShox 35 Gold"]) { assert.equal(w(BRAND, ad), null, ad); assert.equal(F.forkNamedAny(ad), true, ad); } for (const ad of ["RockShox Gabel 35 mm Standrohre", "RockShox, 28,6 mm", "RockShox, 30 Tage alt", "RockShox 30 Tage alt", "RockShox\n30 EUR", "RockShox 28.6 mm", "keine RockShox Recon Gabel", "statt Suntour mit RockShox"]) assert.equal(F.forkNamedAny(ad), false, ad);
  const two = F.mergeForkAsk(first(...BRAND), first("tyl", null, null, null)); assert.equal(F.forkWhichRockShox(two, ""), null, "zdjęcia się nie zgadzają"); assert.equal(F.forkWhichRockShox(F.withForkModel(first(...BRAND), F.normalizeForkModel(LOOKS()), "napis"), ""), null, "już poznany");
  assert.equal(F.dirtStockFork("Canyon Stitched 360", ""), null, "sam model roweru dalej nie znaczy drogiego widelca"); assert.equal(say(first(...BRAND)), "nie_wiem", "sama marka też nie");
});

await test("treść pytania, opis wyniku, dopisek dla weryfikacji i alert", () => {
  const q = F.forkModelQuestion(5); assert.match(q, /^Na zdjęciach \(5\) jest widelec RockShox/); assert.match(F.forkModelQuestion(1), /^Na zdjęciu jest widelec RockShox/); assert.match(q, /tuż nad osią koła, na przedniej krawędzi goleni/); assert.match(q, /na środku łuku nad oponą/); assert.match(q, /Nie wnioskuj go też z roweru/); assert.ok(!/Stitched|Canyon/.test(q));
  const a = F.withForkModel(first(...BRAND), F.normalizeForkModel(LOOKS(85)), "napis"), b = F.withForkModel(first(...BRAND), F.normalizeForkModel(RS({ napis_os: "PIKE DJ", napis_os_zdj: 3, model: "Pike DJ", pewnosc: 98, skad: "napis" })), "napis");
  assert.equal(F.fmtForkAsk(a), "RockShox Pike DJ poznany po wyglądzie (85% pewności, niebieski pierścień na korku), napis „ROCKSHOX” na zdj. 2, lagi czarne, łuk goleni z przodu (zdj. 1: poprzeczka nad oponą)"); assert.match(F.fmtForkAsk(b), /^RockShox Pike DJ, napis „ROCKSHOX PIKE DJ” na zdj\. 3, lagi czarne/);
  assert.match(F.forkAskNote(a), /To pasmo „Pike DJ \/ Bomber DJ”: wpisz w "widelec" model RockShox Pike DJ z "zrodlo": "wyglad"\. Duży napis „ROCKSHOX” to sama marka/); assert.match(F.forkAskNote(b), /wpisz w "widelec" model RockShox Pike DJ z "zrodlo": "napis"$/);
  const w = F.withSeenFork(F.normalizeFork({ model: "RockShox 35", zrodlo: "napis" }), a); assert.deepEqual([w.model, w.zrodlo, w.pewnosc, w.lagi, w.luk], ["RockShox Pike DJ", "wyglad", 85, "czarne", "przod"]);
  assert.equal(F.fmtFork(w), "RockShox Pike DJ (z wyglądu, 85% pewności — sprawdź)"); assert.equal(F.forkNeedsCheck(w), "sprawdź widelec (RockShox Pike DJ rozpoznany tylko z wyglądu, 85% pewności)");
  const z = F.withSeenFork(F.normalizeFork(null), b); assert.equal(F.fmtFork(z), "RockShox Pike DJ (napis na zdjęciu)"); assert.equal(F.forkNeedsCheck(z), null); assert.equal(F.fmtFork(F.normalizeFork({ model: "RockShox Pike DJ", zrodlo: "wyglad" })), "RockShox Pike DJ (z wyglądu — sprawdź)", "bez drugiego pytania jak dawniej");
  const P = F.normalizeFork({ model: "RockShox Pike DJ", zrodlo: "wyglad" }); for (const x of [a, b]) assert.equal(F.dirtForkDoubt(P, { ask: x, adText: "Dirtbike" }), null, "to jest dowód"); assert.ok(F.dirtForkDoubt(P, { ask: first(...BRAND), adText: "Dirtbike" }), "sama marka dowodem nie jest");
});

await test("ceny właściciela: Stitched z Pike'em DJ 3700 zł, CLLCTV 4200 zł, Airdrop Fade 5000–5500 zł; nowy numer bazy; ściąga mówi, gdzie jest nazwa", () => {
  const t = Object.values(KB.chunks).find(c => /Dirtówki i slopestyle/.test(c.text)).text, line = (re) => t.split("\n").find(l => re.test(l)) || "";
  assert.equal(KB.version, "12.2026-3");
  assert.match(line(/^- Canyon Stitched 360 z RockShox Pike DJ/), /także gdy ogłoszenie nie mówi „Pro” \| bez drogich części ok\. 3700 zł \(≈850 €\), również bez podanego rocznika i z rysami od używania — MOJA CENA/);
  assert.match(line(/^- Canyon Stitched 360 w malowaniu CLLCTV/), /ok\. 4200 zł \(≈965 €\), również z rysami od używania i bez pedałów \(nie odejmuj za nie\)\. TYLKO gdy „CLLCTV” pisze sprzedawca[^\n]* — MOJA CENA/); assert.match(line(/^- Airdrop Fade/), /5000–5500 zł \(≈1150–1260 €\)/); assert.match(line(/^Półka średnia/), /YT Dirt Love, Airdrop Fade:$/);
  assert.ok(Math.abs(3700 / 4.35 - 850) < 2 && Math.abs(4200 / 4.35 - 965) < 2 && Math.abs(5000 / 4.35 - 1150) < 2 && Math.abs(5500 / 4.35 - 1260) < 6);
  assert.match(line(/^- Pike DJ \/ Bomber DJ, reszta podstawowa \| sprzedaż PL 3500/), /3500–4000 zł/, "zwykłe pasmo bez zmian"); assert.match(src, /Nazwa „PIKE DJ” jest mała, często czarna na czarnym: tuż nad osią/); assert.ok(!/RockShoxem ma Pike DJ|DIRT_BRAND_FORKS/.test(src), "samej marki nikt już nie zamienia na Pike'a");
});

// ── Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || ""), isWhich = (b) => isFork(b) && promptOf(b).includes("Modelu nikt nie podał"), isRedo = (b) => promptOf(b).includes("WIDELEC ZE ZDJĘĆ — SPRAWDZONY OSOBNO"), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6880000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const dirt = (sale, model, zrodlo = "napis", o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: (sale - 570) / 500 >= 0.45 ? "tak" : "nie", cena_zakupu_eur: 500, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - 570, fakty: { rocznik: 2019, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2018–2021", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true },
  dirt: { marka: "znana", wyglada_staro: false }, widelec: { model, zrodlo, lagi: "czarne", luk: "przod" }, usterki: [], ...o }), { imagesAttached: 3 });
const all = (b, r) => r?.candidates && isFork(b) ? { ...r, imagesAttached: b.imageUrls.length } : r, LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a))), J = (o) => geminiResp(JSON.stringify(o));
const DESC = "Verkaufe mein Dirtbike, wurde nur auf dem Pumptrack gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.", WEAK = () => dirt(530, "RockShox (model nieczytelny)");
const CFG = { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test" };
const run = async ({ title = "NS Decade 26 Dirt", price = 500, desc = DESC, images = 3, general = () => LOOK(...BRAND), which, ai = WEAK, cfg = {} }, check) => {
  const C = { id: "6880000011", title, price }; let phase = 1, n = 0;
  const app = await openApp({ cfg: { ...CFG, ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: id === C.id ? images : 2 }), groq: () => groqResp("dirt"), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : isWhich(b) ? all(b, which(++n, b)) : isFork(b) ? all(b, general(b)) : ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const kinds = (reqs) => reqs.map(b => isWhich(b) ? "który" : isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza");
const withPike = (b) => isVer(b) || isRedo(b) ? dirt(850, "RockShox Pike DJ", "wyglad") : WEAK();

await test("nazwa przy osi: „PIKE DJ” z drugiego pytania, powtórka z Pike'em, weryfikacja, okazja bez pytania o widelec", async () => {
  await run({ which: () => J(RS({ napis_os: "PIKE DJ", napis_os_zdj: 2, model: "Pike DJ", pewnosc: 98, skad: "napis" })), ai: withPike }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "powtórka", "weryfikacja"]); assert.equal(reqs[2].model, "gemini-4-helium"); assert.equal(reqs[2].imageUrls.length, 3); await app.waitLog(/🔩 Który RockShox \(Gemini 4 Helium\): przy osi albo na łuku jest „PIKE DJ” \(zdj\. 2\) — NS Decade 26 Dirt/);
    assert.match(promptOf(reqs[4]), /7c\. WIDELEC ZE ZDJĘĆ[^\n]*RockShox Pike DJ, napis „ROCKSHOX PIKE DJ” na zdj\. 2/); assert.equal(r.decyzja, "tak"); assert.deepEqual([r.widelec.model, r.widelec.zrodlo], ["RockShox Pike DJ", "napis"]); assert.ok(!/Pike/.test(r.pytanie), r.pytanie); assert.equal(deals(app.st).length, 1);
  });
});

await test("nazwy nie widać, ale widelec poznany po wyglądzie: okazja z dopiskiem „z wyglądu, 85% pewności” i pytaniem do sprzedawcy", async () => {
  await run({ which: () => J(LOOKS(85)), ai: withPike }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "powtórka", "weryfikacja"]); await app.waitLog(/🔩 Który RockShox \(Gemini 4 Helium\): nazwy nie widać, z wyglądu Pike DJ \(85% pewności\)/);
    for (const i of [3, 4]) assert.match(promptOf(reqs[i]), /RockShox Pike DJ poznany po wyglądzie \(85% pewności, niebieski pierścień na korku\)/, String(i));
    assert.equal(r.decyzja, "tak"); assert.deepEqual([r.widelec.model, r.widelec.zrodlo, r.widelec.pewnosc], ["RockShox Pike DJ", "wyglad", 85]); assert.equal(r.pytanie, "Ist die Gabel eine RockShox Pike DJ?"); assert.match(r.ostrzezenia, /rozpoznany tylko z wyglądu, 85% pewności/);
    const t = JSON.stringify(deals(app.st)[0].payload); assert.match(t, /RockShox Pike DJ \(z wyglądu, 85% pewności — sprawdź\)/); assert.match(t, /Ist die Gabel eine RockShox Pike DJ\?/);
  });
});

await test("przeczytane „35”: zostaje „nie” bez powtórki; wycena wpisała Pike'a z wyglądu, a na łuku jest „35”: powtórka ze słabszym i koniec okazji", async () => {
  const is35 = () => J(RS({ napis_luk: "35", napis_luk_zdj: 1, model: "35", pewnosc: 95, skad: "napis" }));
  await run({ which: is35 }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który"]); assert.equal(r.decyzja, "nie"); assert.equal(deals(app.st).length, 0); });
  await run({ which: is35, ai: (b) => isRedo(b) ? dirt(560, "RockShox 35") : dirt(850, "RockShox Pike DJ", "wyglad") }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "powtórka"]); assert.match(promptOf(reqs[3]), /RockShox 35, napis „ROCKSHOX 35” na zdj\. 1/); assert.equal(r.decyzja, "nie"); assert.equal(r.widelec.model, "RockShox 35"); assert.equal(deals(app.st).length, 0); });
});

await test("nie wiadomo, który to RockShox: „niepewne” z powodem i pytaniem, a dalsze zdjęcia idą od razu z drugim pytaniem", async () => {
  await run({ images: 12, which: () => J(RS()) }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "który"]); assert.deepEqual(reqs.slice(1).map(b => b.imageUrls.length), [8, 8, 4]); await app.waitLog(/🔩 Nazwy RockShoxa nie widać na 8 zdjęciach — pytam o kolejne \(4\)/);
    assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "widelec to RockShox, ale modelu nie widać na zdjęciach; z Pike'em DJ zysk ok. 305€, ze słabszym -40€"); assert.equal(r.pytanie, "Ist die Gabel eine RockShox Pike DJ?"); assert.equal(deals(app.st).length, 0);
  });
  await run({ images: 12, which: (n) => J(n === 1 ? RS() : RS({ napis_os: "PIKE DJ", napis_os_zdj: 3, model: "Pike DJ", pewnosc: 97, skad: "napis" })), ai: withPike }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "który", "powtórka", "weryfikacja"]); await app.waitLog(/„PIKE DJ” \(zdj\. 10\)/); assert.equal(r.decyzja, "tak"); });
});

await test("marka tylko z kształtu: dalsze zdjęcia dostają zwykłe pytanie, bo litery mogą być tam; wycena z drogiego pasma nie idzie do „niepewnych”", async () => {
  let g = 0;
  await run({ images: 12, general: () => ++g === 1 ? LOOK("przod", null, "RockShox", null) : LOOK("nie_widac", "PIKE DJ", "RockShox", "Pike DJ", "nie_widac"), which: () => J(LOOKS(90)), ai: withPike }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "widelec", "powtórka", "weryfikacja"]); assert.equal(r.decyzja, "tak"); assert.equal(r.widelec.zrodlo, "napis"); });
  await run({ price: 700, which: () => J(RS()), ai: () => dirt(860, "RockShox (model nieczytelny)", "napis", { decyzja: "nie", cena_zakupu_eur: 700, przewidywany_zysk: 90 }) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który"]); assert.equal(r.decyzja, "nie"); });
});

await test("model z seryjnym Pike'iem DJ, a na zdjęciach sama marka: najpierw rozpoznanie, dopiero bez niego widelec przyjęty z fabryki", async () => {
  const o = { title: "Rose The Bruce 2 schwarz", ai: (b) => isRedo(b) ? dirt(560, "RockShox 35") : dirt(850, "RockShox Pike DJ", "seryjny") };
  await run({ ...o, images: 12, which: () => J(RS()) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "weryfikacja"], "bez dalszych zdjęć"); assert.equal(r.decyzja, "tak"); assert.equal(r.widelec.zrodlo, "seryjny"); assert.ok(!/Pike/.test(r.pytanie)); });
  await run({ ...o, which: () => J(RS({ napis_os: "PIKE DJ", napis_os_zdj: 1, model: "Pike DJ", pewnosc: 98, skad: "napis" })) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "weryfikacja"]); assert.equal(r.widelec.zrodlo, "napis"); });
  await run({ ...o, which: () => J(RS({ napis_luk: "35", napis_luk_zdj: 1, model: "35", pewnosc: 95, skad: "napis" })) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "powtórka"]); assert.equal(r.decyzja, "nie", "ktoś wymienił widelec"); assert.equal(r.widelec.model, "RockShox 35"); });
});

await test("bez drugiego pytania: Manitou, jasne lagi, nazwa z pierwszego pytania, nieznana marka, widelec nazwany przez sprzedawcę", async () => {
  const no = { which: () => { throw new Error("nie miało być pytania"); } };
  await run({ ...no, general: () => LOOK("tyl", "CIRCUS", "Manitou", "Circus", "srebrne"), ai: () => dirt(530, "Manitou Circus") }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec"]); assert.equal(r.decyzja, "nie"); });
  await run({ ...no, general: () => LOOK("przod", "ROCKSHOX", "RockShox", null, "srebrne") }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec"]); assert.equal(r.decyzja, "nie", "Pike DJ ma czarne lagi"); });
  await run({ ...no, general: () => LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ"), ai: withPike }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "powtórka", "weryfikacja"]); assert.equal(r.decyzja, "tak"); });
  await run({ ...no, general: () => LOOK("przod", null, null, null) }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec"]); assert.equal(r.decyzja, "nie"); });
  await run({ ...no, desc: `${DESC} Gabel: RockShox 35 Gold.` }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza"], "sprzedawca podał widelec"); assert.equal(r.decyzja, "nie"); });
});

await test("CheapDev nie odpowiada na drugie pytanie: jeszcze jedna próba tym samym modelem, potem „niepewne”; STOP między pytaniami nie powtarza pierwszego", async () => {
  const down = { __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } };
  await run({ which: (n) => n === 1 ? down : J(LOOKS(90)), ai: withPike }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "który", "powtórka", "weryfikacja"]); await app.waitLog(/⚠️ Który RockShox \(Gemini 4 Helium\): [^\n]* pytam jeszcze raz/); assert.equal(r.decyzja, "tak"); });
  await run({ images: 12, which: () => down }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "który", "który"], "po dwóch błędach dalsze zdjęcia już nie idą"); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^widelec to RockShox, ale modelu nie widać/); });
  const C = { id: "6880000031", title: "NS Decade 26 Dirt", price: 500 }; let phase = 1, held = true;
  const app = await openApp({ cfg: CFG, world: { detail: () => ({ desc: DESC, images: 3 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
    ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : isWhich(b) ? { ...all(b, J(LOOKS(90))), ...(held ? { __delay: 20000 } : {}) } : isFork(b) ? all(b, LOOK(...BRAND)) : withPike(b) } });
  try {
    const reqs = () => kinds(app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title))); await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => reqs().length === 3, 30000, "drugie pytanie w toku"); await app.stop(); await app.waitStopped(); held = false; await app.start(); await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja po wznowieniu");
    assert.deepEqual(reqs(), ["analiza", "widelec", "który", "który", "powtórka", "weryfikacja"]);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("weryfikacja mimo to wpisuje „RockShox 35” i słabszą cenę: „niepewne” z powodem, a nie ciche „nie”; gdy i z Pike'em nie ma zysku, zostaje „nie”", async () => {
  const ai = (b) => isVer(b) ? dirt(550, "RockShox 35") : dirt(850, "RockShox Pike DJ", "wyglad"), which = () => J(LOOKS(90));
  await run({ which, ai }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "ze zdjęć wynika RockShox Pike DJ, a wycena liczyła „RockShox 35”; z właściwym widelcem zysk ok. 325€"); assert.equal(deals(app.st).length, 0); });
  await run({ price: 640, which, ai: (b) => isVer(b) ? dirt(550, "RockShox 35") : dirt(1010, "RockShox Pike DJ", "wyglad") }, async (app, r) => { assert.equal(r.decyzja, "nie"); });
});

await test("powtórka też liczy słabszy: „niepewne” bez płatnej weryfikacji; „bez wartości” tylko przez źle rozpoznany widelec też", async () => {
  const general = () => LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ");
  await run({ general }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "powtórka"]); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^ze zdjęć wynika RockShox Pike DJ, a wycena liczyła „RockShox”; z właściwym widelcem zysk ok\. 305€/); });
  await run({ general, ai: (b) => isRedo(b) ? dirt(530, "RockShox Argyle", "wyglad", { bez_wartosci: true, bez_wartosci_powod: "stary widelec RockShox Argyle" }) : WEAK() }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^ze zdjęć wynika RockShox Pike DJ, a wycena liczyła „RockShox Argyle”/); });
  await run({ general, ai: (b) => isRedo(b) ? dirt(530, "RockShox Argyle", "wyglad", { bez_wartosci: true, bez_wartosci_powod: "stary napęd 3x8 i hamulce V-brake" }) : WEAK() }, async (app, r) => { assert.equal(r.decyzja, "nie", "powód nie dotyczy widelca"); });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
