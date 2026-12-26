import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.87 (YT Dirt Love za 250 € wysłany jako okazja, właściciel 26.12.2026): Marzocchi z jasnymi lagami to stary widelec, a brak hamulca kosztuje 150 zł.
// Stalowa rama nie jest znakiem starości („stalowy YT Dirt Love wychodzi do teraz”). Dane w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { forkQuestion, normalizeForkAsk, mergeForkAsk, forkAskVerdict, fmtForkAsk, forkAskNote, forkStickerWarn, forkNamedAny, isHighDirtFork, isOldMarzocchi, withSeenFork, normalizeFork, dirtForkDoubt, forkNamedIn, brakeSeen };`)();
const R = new Function(`${cut("// ==REPAIRS_START==", "// ==REPAIRS_END==")}\nreturn { REPAIRS, brakeInAd, dirtBrakeMissing, normalizeRepairs, repairPrompt, repairTable };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const NO_BRAKE = { klamka: "nie", tarcza: "nie", zacisk: "nie" }, BRAKE = { klamka: "tak", tarcza: "tak", zacisk: "nie_widac" };
const SEEN = (luk, napis, marka, model, lagi = "nie_widac", hamulce = BRAKE) => ({ zdjecia: [{ nr: 1, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? 3 : null, marka, model, skad: napis ? "napis" : "ksztalt", lagi, hamulce });
const ask = (...a) => F.normalizeForkAsk(SEEN(...a));

// ── 1. Widelec ──
await test("odczyt: kolor lag i hamulce tylko, gdy je widać; pytanie prosi o jedno i drugie", async () => {
  assert.equal(ask("przod", "bomber", "Marzocchi", null, "srebrne").lagi, "srebrne"); assert.equal(ask("przod", null, null, null, "zlote").lagi, "złote"); assert.equal(ask("przod", null, null, null, "czarne").lagi, "czarne");
  for (const v of ["nie_widac", null, "", 7, "białe"]) assert.ok(!("lagi" in ask("przod", null, null, null, v)), String(v));
  assert.deepEqual(ask("przod", null, null, null, "czarne", { klamka: "tak", tarcza: "nie_widac", zacisk: false }).hamulce, { klamka: "tak", zacisk: "nie" });
  for (const v of [null, "tak", {}, { klamka: "nie_widac" }, []]) assert.ok(!("hamulce" in ask("przod", null, null, null, "czarne", v)), JSON.stringify(v));
  assert.match(F.forkQuestion(3), /"lagi": "czarne \| srebrne \| zlote \| nie_widac", "hamulce": \{"klamka": "tak \| nie \| nie_widac"/);
});

await test("werdykt: Marzocchi z jasnymi lagami jest stare; drogi napis na jasnych lagach = nie wiadomo; inne marki bez zmian", async () => {
  const v = (...a) => { const r = F.forkAskVerdict(ask(...a)); return r.model ? `${r.rodzaj}: ${r.model}${r.stary ? " !stary" : ""}` : `${r.rodzaj}${r.jasne ? " !jasne" : ""}`; };
  for (const [a, want] of [
    [["przod", "bomber", "Marzocchi", "Bomber", "srebrne"], "slabszy: Marzocchi (stare, srebrne lagi) !stary"], [["przod", "BOMBER", null, null, "zlote"], "slabszy: Marzocchi (stare, złote lagi) !stary"], [["nie_widac", "MARZOCCHI", "Marzocchi", "Bomber DJ", "srebrne"], "slabszy: Marzocchi (stare, srebrne lagi) !stary"],
    [["przod", "marzocchi Dirt Jam PRO", "Marzocchi", "Dirt Jam PRO", "srebrne"], "slabszy: Marzocchi Dirt Jam PRO (stare, srebrne lagi) !stary"], [["przod", "DIRT JUMPER 3", "Marzocchi", "Dirt Jumper 3", "srebrne"], "slabszy: Marzocchi Dirt Jumper 3 (stare, srebrne lagi) !stary"], [["przod", "marzocchi DJ", "Marzocchi", "DJ", "srebrne"], "slabszy: Marzocchi (stare, srebrne lagi) !stary"],
    [["przod", "DIRT JAM", null, null], "slabszy: Marzocchi DIRT JAM !stary"], [["przod", "DROP OFF III, MARZOCCHI", "Marzocchi", "Drop Off III", "czarne"], "slabszy: Marzocchi Drop Off III !stary"], [["przod", "BOMBER DJ 3", "Marzocchi", "Bomber DJ 3", "czarne"], "slabszy: Marzocchi Bomber DJ 3 !stary"], [["przod", "BOMBER Z2", "Marzocchi", "Bomber Z2", "czarne"], "slabszy: Marzocchi Bomber Z2"], [["przod", "bomber", "Marzocchi", "Bomber", "czarne"], "nie_wiem"], [["przod", "bomber", "Marzocchi", "Bomber"], "nie_wiem"], [["przod", null, "Marzocchi", null, "srebrne"], "nie_wiem"], [["tyl", "bomber", "Marzocchi", null, "srebrne"], "nie_wiem"],
    [["przod", "BOMBER DJ", "Marzocchi", "Bomber DJ", "czarne"], "drogi: Marzocchi Bomber DJ"], [["przod", "BOMBER DJ", "Marzocchi", "Bomber DJ", "srebrne"], "nie_wiem !jasne"], [["przod", "PIKE DJ", "RockShox", "Pike DJ", "czarne"], "drogi: RockShox Pike DJ"], [["przod", "PIKE DJ", "RockShox", "Pike DJ", "srebrne"], "nie_wiem !jasne"],
    [["przod", "FOX 36", "Fox", "36", "zlote"], "drogi: Fox 36"], [["przod", "PIKE 409", "RockShox", "Pike 409", "zlote"], "slabszy: RockShox Pike 409"], [["tyl", "CIRCUS", "Manitou", "Circus", "srebrne"], "slabszy: Manitou Circus"], [["przod", "ROCKSHOX RECON", "RockShox", "Recon", "srebrne"], "slabszy: RockShox Recon"],
  ]) assert.equal(v(...a), want, JSON.stringify(a));
  assert.equal(F.isHighDirtFork("Marzocchi Bomber (stary, srebrne lagi)"), false); assert.equal(F.isHighDirtFork("Marzocchi Bomber DJ"), true); assert.equal(F.isHighDirtFork("Marzocchi Bomber DJ (nie stary)"), true); assert.equal(F.isHighDirtFork("Marzocchi Bomber 4X"), false);
  assert.equal(F.forkAskVerdict(F.normalizeForkAsk({ ...SEEN("przod", "DJ 2", "Marzocchi", "DJ 2", "srebrne"), skad: "ksztalt" })).stary, true, "nazwa starego modelu wystarcza, choć markę zgadnięto");
  assert.equal(F.forkNamedAny("Gabel: Marzocchi Dirt Jam"), true);
});

await test("dwie porcje zdjęć: jasne lagi razem z napisem z drugiej, raz czarne, a raz jasne = nie wiadomo; hamulec widać choć raz = jest", async () => {
  const m = F.mergeForkAsk(ask("przod", null, null, null, "srebrne", NO_BRAKE), ask("przod", "bomber", "Marzocchi", null, "nie_widac", { klamka: "nie_widac" }));
  assert.equal(F.forkAskVerdict(m).stary, true); assert.equal(m.lagi, "srebrne"); assert.equal(F.brakeSeen(m.hamulce), "brak");
  assert.ok(!("lagi" in F.mergeForkAsk(ask("przod", null, null, null, "czarne"), ask("przod", "bomber", "Marzocchi", null, "srebrne")))); assert.equal(F.mergeForkAsk(ask("przod", null, null, null, "zlote"), ask("przod", null, null, null, "srebrne")).lagi, "złote");
  assert.equal(F.brakeSeen(F.mergeForkAsk(ask("przod", null, null, null, "czarne", NO_BRAKE), ask("przod", null, null, null, "czarne", { zacisk: "tak" })).hamulce), "jest");
});

await test("hamulec na zdjęciach: klamka albo zacisk = jest; brak zacisku i klamki albo tarczy = brak; reszta = nie wiadomo", async () => {
  for (const [h, want] of [[NO_BRAKE, "brak"], [{ klamka: "nie", zacisk: "nie" }, "brak"], [{ tarcza: "nie", zacisk: "nie" }, "brak"], [{ klamka: "nie", tarcza: "tak", zacisk: "nie" }, "brak"], [{ klamka: "tak" }, "jest"], [{ zacisk: "tak", klamka: "nie" }, "jest"], [{ klamka: "nie" }, null], [{ tarcza: "tak" }, null], [{ zacisk: "nie" }, null], [{ klamka: "nie", tarcza: "nie" }, null], [null, null]]) assert.equal(F.brakeSeen(h), want, JSON.stringify(h));
});

await test("opis wyniku, dopisek do weryfikacji, alert i dowód na drogi widelec", async () => {
  const old = ask("przod", "bomber", "Marzocchi", "Bomber", "srebrne"), P = F.normalizeFork({ model: "Marzocchi Bomber DJ", zrodlo: "napis" });
  assert.equal(F.fmtForkAsk(old), "Marzocchi (stare, srebrne lagi), napis „bomber” na zdj. 3, lagi srebrne, łuk goleni z przodu (zdj. 1: poprzeczka nad oponą)");
  assert.match(F.forkAskNote(old), /To stare Marzocchi \(nowe mają lagi czarne\): pasmo „słabszy widelec”, wpisz w "widelec" model Marzocchi \(stare, srebrne lagi\)\. Dirty z takim widelcem sprzedawano ok\. 2005–2014, więc gdy ogłoszenie nie podaje rocznika/);
  const dj = ask("przod", "PIKE DJ", "RockShox", "Pike DJ", "srebrne"); assert.match(F.fmtForkAsk(dj), /^napis drogiego widelca na jasnych lagach, napis „PIKE DJ” na zdj\. 3, lagi srebrne/); assert.match(F.forkAskNote(dj), /to może być stary widelec z nową naklejką/);
  let d = F.dirtForkDoubt(P, { ask: old }); assert.deepEqual([d.cut, d.model, d.why], [true, "Marzocchi (stare, srebrne lagi)", "na zdjęciu jest stare Marzocchi (napis „bomber”, srebrne lagi, a nowe mają czarne)"]);
  d = F.dirtForkDoubt(P, { ask: old, adText: "Gabel: Marzocchi Bomber DJ" }); assert.equal(d.cut, false); assert.match(d.note, /^sprzedawca podaje „Marzocchi Bomber DJ”, ale na zdjęciu jest stare Marzocchi/);
  assert.deepEqual([F.dirtForkDoubt(F.normalizeFork({ model: "RockShox Pike DJ", zrodlo: "wyglad" }), { ask: dj }).why], ["lagi są srebrne, a ten widelec ma zawsze czarne"]);
  assert.deepEqual(F.withSeenFork(F.normalizeFork({ model: "Marzocchi", lagi: "szare" }), old), { model: "Marzocchi (stare, srebrne lagi)", zrodlo: "napis", sztywny: false, lagi: "srebrne", luk: "przod" });
  assert.match(F.forkStickerWarn({ model: "Marzocchi Bomber DJ", lagi: "srebrne" }), /nowy Bomber DJ ma czarne; sprawdź, czy to nie stare Marzocchi$/); for (const w of [{ model: "Marzocchi Bomber DJ", lagi: "czarne" }, { model: "Marzocchi (stare, srebrne lagi)", lagi: "srebrne" }, { model: "Manitou Circus Comp", lagi: "srebrne" }, null]) assert.equal(F.forkStickerWarn(w), null, JSON.stringify(w));
  for (const [w, want] of [[{ model: "Marzocchi Bomber", lagi: "srebrne" }, true], [{ model: "Marzocchi Dirt Jumper 2" }, true], [{ model: "Marzocchi (stary)" }, true], [{ model: "Marzocchi Bomber DJ", lagi: "czarne" }, false], [{ model: "Marzocchi Bomber DJ", lagi: "ciemnoszare" }, false], [{ model: "Marzocchi Bomber DJ (nie stary Dirt Jumper)", lagi: "czarne" }, false], [{ model: "Marzocchi Bomber 4X", lagi: "czarne" }, true], [{ model: "Manitou Circus Sport", lagi: "srebrne" }, false], [{ model: "Marzocchi" }, false], [null, false]]) assert.equal(F.isOldMarzocchi(w), want, JSON.stringify(w));
});

await test("„Marzocchi Bomber” w ogłoszeniu to jeszcze nie Bomber DJ: tak nazywają się też stare widelce", async () => {
  const P = F.normalizeFork({ model: "Marzocchi Bomber DJ", zrodlo: "opis" }), why = (adText, a = null) => F.dirtForkDoubt(P, { adText, ask: a })?.why ?? null;
  for (const t of ["Gabel: Marzocchi Bomber DJ", "Marzocchi DJ Federgabel", "Marzocchi Bomber, Baujahr 2022", "Marzocchi Bomber Federgabel 2023"]) assert.equal(F.forkNamedIn("Marzocchi Bomber DJ", t), true, t);
  for (const t of ["Dirt Bike mit Marzocchi Bomber", "Marzocchi Bomber Federgabel, 195 €", "Marzocchi Bomber DJ 3", "Marzocchi Bomber DJ 3, Service 2023", "Marzocchi Bomber 66, Reifen 2024", "Marzocchi Bomber Z1 2021", "Marzocchi Gabel, DJ Bike", "Marzocchi Dirt Jam, DJ"]) assert.equal(F.forkNamedIn("Marzocchi Bomber DJ", t), false, t);
  assert.equal(why("Dirt Bike mit Marzocchi Bomber"), "sprzedawca pisze tylko „Bomber”, a tak nazywają się też stare Marzocchi"); assert.equal(why("Dirt Bike mit Marzocchi Bomber", ask("przod", "BOMBER", "Marzocchi", "Bomber", "czarne")), "sprzedawca pisze tylko „Bomber”, a tak nazywają się też stare Marzocchi");
  assert.match(why("Dirt Bike mit Marzocchi Bomber", ask("przod", "BOMBER", "Marzocchi", "Bomber", "srebrne")), /^na zdjęciu jest stare Marzocchi/); assert.equal(why("Dirt Bike mit Marzocchi Bomber", ask("przod", "BOMBER DJ", "Marzocchi", "Bomber DJ", "czarne")), null); assert.equal(why("Gabel: Bomber DJ"), null);
});

// ── 2. Hamulec w tabeli napraw ──
await test("co sprzedawca pisze o hamulcu: brak, w komplecie, jest albo nic; przedni hamulec i „keine Probleme mit der Bremse” to nie brak", async () => {
  const want = {
    brak: ["Verkauf ohne Bremse", "keine Bremse verbaut", "Rad hat keine Bremsen", "Bremse fehlt", "Die Bremse ist nicht dabei", "Bremsen wurden abgebaut", "Es fehlt nur noch eine Bremse", "fehlende Bremse", "Hinterradbremse fehlt",
      "Bremse hinten fehlt", "ohne funktionierende Bremse", "brakeless", "no brakes", "Fahre ohne Bremsen, deshalb günstig", "Kommt ohne Scheibenbremse", "Keine Bremsanlage", "Bremse ist nicht montiert, liegt nicht bei",
      "Bremse und Pedale fehlen", "ohne jegliche Bremse", "Bremse ist leider nicht dran", "Fehlt noch eine hintere Bremse", "Ohne HR-Bremse, sonst komplett fahrbereit.", "Ohne Shimano-Bremse, Rest wie auf den Fotos.",
      "Hinterradbremse wird nicht mitgeliefert.", "Bremse: fehlt.", "Bremse ist bei dem Preis nicht dabei.", "Ohne Bremshebel und Bremssattel, Scheibe ist noch dran.", "Bremse liegt aber nicht bei.",
      "Ohne Bremse, aber Pedale und neue Griffe liegen bei.", "Preis nicht inkl. Bremse.", "keine Bremse vorne und hinten", "Das Rad hat aktuell keine Bremse dran", "DIRT BIKE - OHNE BREMSE - VB", "Bremse nicht im Preis enthalten",
      "Bremse nicht im Lieferumfang"],
    jest: ["ohne Vorderradbremse", "keine Vorderbremse", "keine Bremse vorne", "ohne vordere Bremse", "vordere Bremse fehlt", "Vorderradbremse fehlt", "Bremse vorne abgebaut", "keine Bremse am Vorderrad", "Bremsen frisch entlüftet",
      "Bremse: Shimano MT200", "ohne Bremsbeläge", "keine Bremsprobleme", "Hydraulische Scheibenbremse hinten", "Bremse greift super, keine Mängel", "Keine Mängel. Bremse top", "Kein Rost, Bremsen gut", "ohne Kratzer mit Bremse",
      "keine Mängel Bremsen top", "Kein Rost Bremse geht gut", "Vorderrad-Bremse abgebaut, hinten hydraulische Scheibenbremse.", "Ohne Bremse fürs Vorderrad, hinten Magura MT5.", "Bremse am VR abgebaut, hinten Shimano Deore.",
      "Bremse fehlt nicht, nur hinten montiert wie üblich.", "Früher ohne Bremse gefahren, jetzt Shimano SLX verbaut.", "Bremse abmontiert, gereinigt und wieder eingebaut.", "Bremsen quietschen nicht", "Keine Probleme mit der Bremse",
      "Der Bremse fehlt etwas Druck", "SRAM Guide T hinten", "Magura MT2", "Hope Tech 3", "Bremse schleift nicht", "Ausgestattet mit einer Vorderbremse", "SRAM Guide T / SRAM Level Bremsen", "Shimano Bremse inkl. neuer Beläge"],
    komplet: ["Bremse (liegt bei): Shimano MT200 Hinterradbremse", "Bremse liegt bei", "Bremsen liegen lose bei", "Bremse ist nicht montiert, liegt aber bei", "Bremse nicht montiert aber dabei", "Bremse wird mitgeliefert",
      "Bremse gebe ich dazu", "beiliegende Hinterradbremse", "Die Hinterradbremse ist aktuell nicht montiert, sie liegt bei",
      "Bremse (liegt bei): Shimano MT200 Hinterradbremse + Shimano Bremsscheibe\nDie Shimano MT200 Hinterradbremse ist aktuell nicht montiert", "Bremse (liegt bei): Shimano MT200", "inkl. Bremse",
      "Hinterradbremse aktuell nicht montiert, sie liegt bei"],
    null: ["Dirt bike yt dirt love", "Es fehlt ein Pedal", "Gabel und Pedale liegen bei", "", null, "Dirt bike 26 Zoll"],
  };
  for (const [w, list] of Object.entries(want)) for (const t of list) assert.equal(String(R.brakeInAd(t)), w, String(t));
});

await test("kiedy odejmujemy: osobne pytanie nie widzi hamulca albo mówi o tym sprzedawca; gdy jedno przeczy drugiemu, nie odejmujemy", async () => {
  const claim = [{ id: "hamulec_brak", zrodlo: "zdjecie" }], m = (raw, o) => R.dirtBrakeMissing(raw, { photos: 5, verify: true, ...o });
  assert.equal(m([], { seen: "brak" }), "zdjecie"); assert.equal(m(claim, { seen: "jest" }), null); assert.equal(m(claim, {}), "zdjecie", "bez osobnego pytania wierzymy weryfikacji");
  assert.equal(m(claim, { verify: false }), null, "pierwszej analizie nie"); assert.equal(m(claim, { photos: 0 }), null); assert.equal(m([], {}), null); assert.equal(m("bzdura", {}), null);
  for (const ad of ["jest", "komplet"]) assert.equal(m(claim, { ad, seen: "brak" }), null, ad);
  assert.equal(m([], { ad: "brak", verify: false }), "opis"); assert.equal(m([], { ad: "brak", seen: "brak" }), "opis"); assert.equal(m(claim, { ad: "brak", seen: "jest" }), null, "sprzedawca i zdjęcia mówią co innego");
});

await test("pozycja w tabeli: 150 zł, raz; nie razem z serwisem hamulców, o którym pisze sprzedawca; AI sama jej nie narzuci; kwoty nie ma w poleceniu", async () => {
  const row = R.REPAIRS.find(r => r[0] === "hamulec_brak"); assert.deepEqual(row.slice(1, 3), ["brak hamulca", 150]);
  const n = (raw, o) => R.normalizeRepairs(raw, { text: "Dirt bike, Bremsen quietschen", photos: 5, ...o });
  let r = n(["hamulec_brak", { id: "opony", zrodlo: "zdjecie" }], { noBrake: "zdjecie" }); assert.deepEqual(r.items.map(i => [i.id, i.zl, i.zrodlo]), [["opony", 420, "zdjecie"], ["hamulec_brak", 150, "zdjecie"]]); assert.deepEqual(r.skipped, []);
  assert.deepEqual(n(["hamulec_brak", { id: "hamulce", zrodlo: "opis" }], { noBrake: "opis" }).items.map(i => i.id), ["hamulce"]);
  r = n(["hamulec_brak"], {}); assert.deepEqual([r.items, r.skipped], [[], ["brak hamulca"]]); assert.deepEqual(n([], { noBrake: "opis" }).items.map(i => i.zrodlo), ["opis"]);
  assert.equal(n([], { noBrake: "zdjecie", table: R.repairTable({ rows: { hamulec_brak: [220, 1] } }) }).items[0].zl, 220, "kwota z Ustawień");
  const p = R.repairPrompt(R.repairTable()); assert.match(p, /^hamulec_brak — TYLKO dirt: rower nie ma żadnego hamulca/m); assert.ok(!/150/.test(p));
});

// ── 3. Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || ""), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6870000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const YEAR = (rocznik, zakres, zrodlo = "oszacowany") => ({ rocznik, rocznik_zrodlo: zrodlo, rocznik_zakres: zakres, e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true });
const dirt = (sale, widelec, o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "tak", cena_zakupu_eur: 250, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - 320, fakty: YEAR(2021, "2019–2023"), dirt: { marka: "znana", wyglada_staro: false }, widelec, usterki: [], ...o }), { imagesAttached: 3 });
const LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a)), { imagesAttached: 3 });
const OLD = (h = NO_BRAKE) => LOOK("przod", "bomber", "Marzocchi", "Bomber", "srebrne", h), MARZ = { model: "Marzocchi (model nieznany)", zrodlo: "napis", lagi: "srebrne" }, CIRCUS = { model: "Manitou Circus Sport", zrodlo: "napis", lagi: "srebrne" };
const DESC = "Verkaufe mein Dirtbike, wurde kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const run = async ({ title = "Dirtbike 26 Zoll lila", price = 250, desc = DESC, ai, cfg = {} }, check) => {
  const C = { id: "6870000011", title, price }; let phase = 1;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: 3 }), groq: () => groqResp("dirt"), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("stare Marzocchi bez hamulca: weryfikacja dostaje gotowy wynik; rocznik do 2014 → odrzucone; nowszy szacunek → „niepewne” z powodem", async () => {
  await run({ ai: (b) => isFork(b) ? OLD() : isVer(b) ? dirt(575, MARZ, { fakty: YEAR(2012, "2010–2014") }) : dirt(575, MARZ) }, async (app, r, reqs) => {
    assert.deepEqual(reqs.map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : "analiza"), ["analiza", "widelec", "weryfikacja"]); const p = promptOf(reqs[2]);
    assert.match(p, /7c\. WIDELEC ZE ZDJĘĆ[^\n]*Marzocchi \(stare, srebrne lagi\), napis „bomber” na zdj\. 3, lagi srebrne[^\n]*sprzedawano ok\. 2005–2014/); assert.match(p, /6a\. HAMULEC W DIRCIE — osobne sprawdzenie zdjęć mówi, że rower nie ma hamulca\. Wpisz "hamulec_brak"/);
    assert.match(p, /STARE MARZOCCHI \(v6\.87/); assert.match(p, /Stalowa rama \(CrMo\), koła 26" i hamulec tylko z tyłu nie świadczą o wieku/); assert.ok(!/stalowa rama starego typu/.test(p));
    assert.equal(r.decyzja, "nie"); assert.equal(r.odrzucenie, "dirt_stary_rok"); assert.equal(r.bez_wartosci, true); assert.equal(deals(app.st).length, 0); await app.waitLog(/🔩 Hamulca na zdjęciach nie ma \(klamka: nie, tarcza: nie, zacisk: nie\) — Dirtbike 26 Zoll lila/);
  });
  await run({ ai: (b) => isFork(b) ? OLD() : isVer(b) ? dirt(575, MARZ, { decyzja: "nie", fakty: YEAR(null, "2010–2014") }) : dirt(575, MARZ) }, async (app, r) => { assert.equal(r.odrzucenie, "dirt_stary_rok", "sam zakres lat, bez roku"); assert.equal(r.decyzja, "nie"); assert.deepEqual([r.fakty.rocznik, r.fakty.rocznik_zakres], [2010, "2010–2014"]); });
  await run({ ai: (b) => isFork(b) ? OLD() : dirt(575, MARZ) }, async (app, r) => {
    assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "stary widelec Marzocchi (lagi srebrne), sprzed 2016, a rocznika nikt nie podaje — sprawdź, czy cały rower nie jest tak stary"); assert.equal(r.widelec.model, "Marzocchi (stare, srebrne lagi)"); assert.equal(deals(app.st).length, 0);
    assert.deepEqual([r.naprawy.zl, r.naprawy.items.map(i => i.id)], [150, ["hamulec_brak"]]); assert.equal(r.pytanie, "Auf den Fotos sehe ich keine Bremse. Ist eine dabei?");
  });
});

await test("Marzocchi z czarnymi lagami, ale bez „DJ”: przy nieznanym roczniku „niepewne”; z „BOMBER DJ” albo z nowszą ramą okazja zostaje", async () => {
  const B = { model: "Marzocchi Bomber (bez napisu DJ)", zrodlo: "napis", lagi: "czarne" }, LK = (napis) => LOOK("przod", napis, "Marzocchi", napis, "czarne");
  await run({ ai: (b) => isFork(b) ? LK("BOMBER") : dirt(575, B, { fakty: YEAR(null, null, "brak") }) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "widelec Marzocchi bez napisu „DJ” (takie są zwykle stare), a rocznika nikt nie podaje — sprawdź, czy cały rower nie jest stary"); assert.equal(deals(app.st).length, 0); });
  await run({ ai: (b) => isFork(b) ? LK("BOMBER DJ") : dirt(575, { ...B, model: "Marzocchi Bomber DJ" }, { fakty: YEAR(null, null, "brak") }) }, async (app, r) => { assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); });
  await run({ ai: (b) => isFork(b) ? LK("BOMBER") : dirt(575, B, { fakty: YEAR(2021, "2020–2023") }) }, async (app, r) => { assert.equal(r.decyzja, "tak"); });
  await run({ ai: (b) => isFork(b) ? LK("BOMBER") : dirt(575, B, { fakty: YEAR(2017, "2016–2018") }) }, async (app, r) => { assert.equal(r.decyzja, "niepewne", "Bomber DJ jest dopiero od końca 2020"); });
  await run({ ai: (b) => isFork(b) ? LK("BOMBER DJ 3") : dirt(575, { ...B, model: "Marzocchi Bomber DJ 3" }, { fakty: YEAR(null, null, "brak") }) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^stary widelec Marzocchi, sprzed 2016, a rocznika nikt nie podaje/); assert.equal(r.bez_wartosci, true); });
});

await test("„BOMBER DJ” na jasnych lagach: z rocznikiem 2022 od sprzedawcy to dalej okazja (złe światło), bez rocznika „niepewne”", async () => {
  const W = { model: "Marzocchi Bomber DJ", zrodlo: "napis" }, ai = (fakty) => (b) => isFork(b) ? LOOK("przod", "BOMBER DJ", "Marzocchi", "Bomber DJ", "srebrne") : dirt(575, W, { fakty });
  await run({ desc: `${DESC} Baujahr 2022.`, ai: ai(YEAR(2022, null, "podany")) }, async (app, r) => { assert.equal(r.decyzja, "tak"); assert.notEqual(r.bez_wartosci, true); assert.match(r.ostrzezenia, /lagi: srebrne — nowy Bomber DJ ma czarne/); });
  await run({ ai: ai(YEAR(null, null, "brak")) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^widelec Marzocchi z napisem „DJ”, ale na jasnych lagach \(srebrne\), a rocznika nikt nie podaje/); });
});

await test("stare Marzocchi, a sprzedawca podaje rocznik 2019: okazja zostaje, z odjętym hamulcem i pytaniem o niego w alercie", async () => {
  await run({ desc: `${DESC} Baujahr 2019.`, ai: (b) => isFork(b) ? OLD() : dirt(575, MARZ, { fakty: YEAR(2019, null, "podany") }) }, async (app, r) => {
    assert.equal(r.decyzja, "tak"); assert.equal(r.naprawy.eur, 34); assert.equal(r.szacowana_sprzedaz_eur, 541); assert.equal(r.przewidywany_zysk, 221); const t = JSON.stringify(deals(app.st)[0].payload);
    assert.match(t, /brak hamulca 150 zł \(widać na zdjęciu\)/); assert.match(t, /Auf den Fotos sehe ich keine Bremse/);
  });
});

await test("Manitou ze srebrnymi lagami i z hamulcem: nic się nie zmienia, a „brak hamulca” od weryfikacji nie przechodzi, gdy osobne pytanie go widzi", async () => {
  await run({ ai: (b) => isFork(b) ? LOOK("tyl", "MANITOU CIRCUS", "Manitou", "Circus Sport", "srebrne") : dirt(575, CIRCUS, { usterki: [{ id: "hamulec_brak", zrodlo: "zdjecie" }] }) }, async (app, r, reqs) => {
    assert.equal(r.decyzja, "tak"); assert.equal(r.naprawy, null); assert.equal(r.szacowana_sprzedaz_eur, 575); assert.equal(deals(app.st).length, 1); assert.ok(!/hamulc/.test(r.ostrzezenia || ""), r.ostrzezenia); assert.match(promptOf(reqs.find(isVer)), /6a\. HAMULEC W DIRCIE — osobne sprawdzenie zdjęć go widzi/);
  });
});

await test("sprzedawca pisze o hamulcu, a na zdjęciach go nie widać: nic nie odejmujemy, ale alert ostrzega i pyta", async () => {
  await run({ desc: `${DESC} Bremse: Shimano hinten.`, ai: (b) => isFork(b) ? LOOK("tyl", "MANITOU CIRCUS", "Manitou", "Circus", "czarne", NO_BRAKE) : dirt(575, CIRCUS) }, async (app, r, reqs) => {
    assert.equal(r.decyzja, "tak"); assert.equal(r.naprawy, null); assert.match(r.ostrzezenia, /na zdjęciach nie widać hamulca, a sprzedawca o nim pisze — zapytaj/); assert.equal(r.pytanie, "Auf den Fotos sehe ich keine Bremse. Ist eine dabei?"); assert.match(promptOf(reqs.find(isVer)), /6a\. HAMULEC W DIRCIE — osobne sprawdzenie zdjęć go nie widzi, a sprzedawca o nim pisze/);
  });
});

await test("sprzedawca pisze „ohne Bremse”: odejmujemy już w pierwszej analizie, weryfikacja o tym wie, a zwykłe pytanie nie jest o hamulec; „liegt bei” = nic nie odejmujemy", async () => {
  await run({ desc: `${DESC} Verkauf ohne Bremse.`, ai: (b) => isFork(b) ? LOOK("tyl", "MANITOU CIRCUS", "Manitou", "Circus", "czarne", NO_BRAKE) : dirt(575, CIRCUS) }, async (app, r, reqs) => {
    assert.match(promptOf(reqs.find(isVer)), /już po odjęciu części za 34€: brak hamulca/); assert.match(promptOf(reqs.find(isVer)), /6a\. HAMULEC W DIRCIE — sprzedawca pisze, że rower go nie ma\. Wpisz "hamulec_brak"/); assert.equal(r.decyzja, "tak"); assert.deepEqual(r.naprawy.items.map(i => [i.id, i.zrodlo]), [["hamulec_brak", "opis"]]); assert.ok(!/Bremse/.test(r.pytanie), r.pytanie);
  });
  await run({ desc: `${DESC} Bremse nicht montiert, liegt aber bei.`, ai: (b) => isFork(b) ? LOOK("tyl", "MANITOU CIRCUS", "Manitou", "Circus", "czarne", NO_BRAKE) : dirt(575, CIRCUS, { usterki: [{ id: "hamulec_brak", zrodlo: "opis" }] }) }, async (app, r, reqs) => { assert.match(promptOf(reqs.find(isVer)), /6a\. HAMULEC W DIRCIE — sprzedawca dodaje go do roweru/); assert.equal(r.naprawy, null); assert.ok(!/hamulc/.test(r.ostrzezenia || ""), r.ostrzezenia); });
});

await test("bez osobnego pytania (brak klucza CheapDev): hamulec odejmuje weryfikacja, a pierwsza analiza tylko ostrzega", async () => {
  const claim = { usterki: [{ id: "hamulec_brak", zrodlo: "zdjecie" }] };
  await run({ cfg: { cheapdevKey: "" }, ai: () => dirt(575, CIRCUS, claim) }, async (app, r, reqs) => { assert.equal(reqs.length, 2); assert.match(promptOf(reqs[1]), /6a\. HAMULEC W DIRCIE — sprawdź na zdjęciach klamkę, tarczę i zacisk/); assert.match(promptOf(reqs[1]), /już po odjęciu|OKAZJĘ/); assert.equal(r.decyzja, "tak"); assert.deepEqual(r.naprawy.items.map(i => i.zrodlo), ["zdjecie"]); });
  await run({ cfg: { cheapdevKey: "" }, ai: () => dirt(400, CIRCUS, { ...claim, decyzja: "nie" }) }, async (app, r, reqs) => { assert.equal(reqs.length, 1); assert.equal(r.naprawy, null); assert.match(r.ostrzezenia, /na zdjęciach może nie być hamulca — sprawdź/); });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
