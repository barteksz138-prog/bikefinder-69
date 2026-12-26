import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.88 (właściciel 26.12.2026 po próbie na czterech dirtach): RockShox w Canyonie Stitched 360 to Pike DJ, choć na goleniach widać tylko markę,
// i trzy ceny od właściciela. Ogłoszenia w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { dirtBrandFork, dirtStockFork, withBrandFork, normalizeForkAsk, mergeForkAsk, forkAskVerdict, fmtForkAsk, forkAskNote, withSeenFork, fmtFork, forkNeedsCheck, dirtForkDoubt, normalizeFork, isHighDirtFork };`)();
const KB = new Function(`${cut("// ==KB_START==", "// ==KB_END==")}\nreturn KB;`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const BRAKE = { klamka: "tak", tarcza: "tak", zacisk: "tak" };
const SEEN = (luk, napis, marka, model, lagi = "czarne", skad = napis ? "napis" : "ksztalt") => ({ zdjecia: [{ nr: 1, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? 2 : null, marka, model, skad, lagi, hamulce: BRAKE });
const bf = F.dirtBrandFork("Canyon Stitched 360", ""), T = "Canyon Stitched 360 Dirt Bike";
const ask = (a, ad = T, b = bf) => F.withBrandFork(F.normalizeForkAsk(SEEN(...a)), b, ad);

await test("który rower: Stitched 360 z tytułu (także z literówką i bez liczby) albo z opisu; nie 180, 720, zamiana ani inny dirt", () => {
  for (const [t, d, want] of [["Canyon Stitched 360 Dirt Jump", "", 1], ["Canyon Stitched 360 Pro 2020", "", 1], ["Canyon Stitched 360 L Sondermodell CLLCTV", "", 1], ["Stitched360 Dirtbike", "", 1], ["Canyon Stitched", "", 1], ["Canyon stiched 360", "", 1], ["Canyon Stichted 360°", "", 1], ["Canyon stirched 360pro", "", 1], ["Canyon Stitch 360", "", 1],
    ["Canyon Stitched 720", "", 0], ["Canyon Stitched 180", "", 0], ["Canyon Stitched180°", "", 0], ["Dirtbike 26 Zoll", "Ich verkaufe mein Canyon Stitched 360 in Größe L", 1], ["Dirtbike 26 Zoll", "Tausch gegen Canyon Stitched 360 möglich", 0], ["Dirtbike 26 Zoll", "Canyon Stitched 720, wie neu", 0],
    ["NS Zircus", "fährt sich besser als ein Canyon Stitched 360", 0], ["NS Decade, Tausch gegen Canyon Stitched 360", "", 0], ["Rose The Bruce 1 – fährt wie Stitched 360", "", 0], ["Canyon Stitched 360 mit Dartmoor Felgen", "", 1], ["Canyon Stitched 360, Tausch gegen NS Decade", "", 1], ["Trek Ticket S", "", 0], ["Rad im Stich gelassen", "", 0], ["Dirtbike", "Canyon Spectral", 0]]) assert.equal(!!F.dirtBrandFork(t, d), !!want, `${t} | ${d}`);
  assert.equal(F.dirtStockFork("Canyon Stitched 360", ""), null, "sam model dalej nie znaczy drogiego widelca");
});

await test("werdykt: sama marka RockShox = Pike DJ; inna nazwa, jasne lagi, łuk z tyłu, wymieniony widelec albo inny rower = jak dawniej", () => {
  const v = (...a) => { const r = F.forkAskVerdict(ask(...a)); return r.model ? `${r.rodzaj}: ${r.model} (${r.zrodlo})` : r.rodzaj; }, PIKE = "drogi: RockShox Pike DJ (marka)";
  for (const a of [["przod", "ROCKSHOX", "RockShox", null], ["przod", "ROCKSHOX", "RockShox", "Pike DJ"], ["przod", "ROCK SHOX, ROCKSHOX", "RockShox", null], ["przod", "RockShox Solo Air", "RockShox", null], ["nie_widac", "ROCKSHOX", null, null, "nie_widac"], ["przod", "ROCKSHOX DJ", "RockShox", null]]) assert.equal(v(a), PIKE, JSON.stringify(a));
  assert.equal(v(["przod", "ROCKSHOX 35", "RockShox", "35"]), "nie_wiem"); assert.equal(v(["przod", "ROCKSHOX LYRIK", "RockShox", "Lyrik"]), "nie_wiem"); assert.equal(v(["przod", "ROCKSHOX RECON", "RockShox", "Recon"]), "slabszy: RockShox Recon (napis)"); assert.equal(v(["przod", "ROCKSHOX ARGYLE", "RockShox", "Argyle"]), "slabszy: RockShox Argyle (napis)");
  assert.equal(v(["przod", "ROCKSHOX", "RockShox", null, "srebrne"]), "nie_wiem", "Pike DJ ma czarne lagi"); assert.equal(v(["tyl", "ROCKSHOX", "RockShox", null]), "nie_wiem"); assert.equal(v(["tyl", "CIRCUS", "Manitou", "Circus", "srebrne"]), "slabszy: Manitou Circus (napis)");
  assert.equal(v(["przod", "PIKE DJ", "RockShox", "Pike DJ"]), "drogi: RockShox Pike DJ (napis)"); assert.equal(v(["przod", "BOMBER DJ", "Marzocchi", "Bomber DJ"]), "drogi: Marzocchi Bomber DJ (napis)");
  assert.equal(v(["przod", null, "RockShox", null]), "nie_wiem", "marka z samego kształtu"); assert.equal(v(["przod", "ROCKSHOX", "RockShox", null], T, null), "nie_wiem", "inny model roweru");
  for (const ad of ["Gabel: RockShox", "Rock Shox Federgabel, Bremse SRAM", "Rockshock Gabel", "Rock Shocks vorne"]) assert.equal(v(["przod", null, null, null], `${T}\n${ad}`), PIKE, ad);
  for (const ad of ["keine RockShox Gabel", "Gabel wurde getauscht, RockShox", "neue Gabel von RockShox", "Gabel RockShox Recon"]) assert.equal(v(["przod", null, null, null], `${T}\n${ad}`), "nie_wiem", ad);
  assert.equal(v(["przod", "ROCKSHOX", "RockShox", null], `${T}\nneue Gabel verbaut`), "nie_wiem"); assert.equal(v(["przod", "ROCKSHOX", "RockShox", null], `${T}\nGabel: Rock Shox Judy`), "nie_wiem");
  const two = F.mergeForkAsk(F.normalizeForkAsk(SEEN("przod", "ROCKSHOX", "RockShox", null)), F.normalizeForkAsk(SEEN("tyl", null, null, null))); assert.equal(F.forkAskVerdict(F.withBrandFork(two, bf, T)).rodzaj, "nie_wiem", "zdjęcia się nie zgadzają");
  assert.equal(F.withBrandFork(null, bf, T), null);
});

await test("opis wyniku, dopisek dla weryfikacji i alert mówią, skąd to wiadomo", () => {
  const a = ask(["przod", "ROCKSHOX", "RockShox", null]), P = F.normalizeFork({ model: "RockShox Pike DJ", zrodlo: "seryjny" });
  assert.equal(F.fmtForkAsk(a), "RockShox bez nazwy modelu, a Canyon Stitched 360 z RockShoxem ma Pike DJ, napis „ROCKSHOX” na zdj. 2, lagi czarne, łuk goleni z przodu (zdj. 1: poprzeczka nad oponą)");
  assert.match(F.forkAskNote(a), /To pasmo „Pike DJ \/ Bomber DJ”: wpisz w "widelec" model RockShox Pike DJ z "zrodlo": "seryjny"\. Canyon nie montował w tym modelu innego RockShoxa, [^\n]* nie zamieniaj go na RockShoxa 35, Recon ani Judy/);
  const w = F.withSeenFork(F.normalizeFork({ model: "RockShox 35", zrodlo: "napis" }), a); assert.deepEqual([w.model, w.zrodlo, w.lagi, w.luk], ["RockShox Pike DJ", "marka", "czarne", "przod"]);
  assert.equal(F.fmtFork(w), "RockShox Pike DJ (wiadomo, że to RockShox, a w tym modelu był tylko Pike DJ)"); assert.equal(F.forkNeedsCheck(w), "sprawdź widelec (wiadomo tylko, że to RockShox; w tym modelu to Pike DJ)");
  assert.equal(F.dirtForkDoubt(P, { ask: a, adText: T }), null, "to jest dowód"); assert.ok(F.dirtForkDoubt(P, { ask: ask(["przod", null, null, null]), adText: T }), "bez marki dowodu nie ma");
  assert.equal(F.normalizeFork({ model: "RockShox Pike DJ", zrodlo: "marka" }).zrodlo, "wyglad", "tego źródła nie wpisze sobie model");
});

await test("ceny właściciela: Stitched z Pike'em 3700 zł, CLLCTV 4200 zł, Airdrop Fade 5000–5500 zł; nowy numer bazy", () => {
  const t = Object.values(KB.chunks).find(c => /Dirtówki i slopestyle/.test(c.text)).text, line = (re) => t.split("\n").find(l => re.test(l)) || "";
  assert.equal(KB.version, "12.2026-3");
  assert.match(line(/^- Canyon Stitched 360 z RockShoxem ma Pike DJ/), /tylko napis „ROCKSHOX” \| bez drogich części ok\. 3700 zł \(≈850 €\), również bez podanego rocznika i z rysami od używania — MOJA CENA/);
  assert.match(line(/^- Canyon Stitched 360 w malowaniu CLLCTV/), /ok\. 4200 zł \(≈965 €\), również z rysami od używania i bez pedałów \(nie odejmuj za nie\)\. TYLKO gdy „CLLCTV” pisze sprzedawca[^\n]* — MOJA CENA/); assert.match(line(/^- Airdrop Fade/), /5000–5500 zł \(≈1150–1260 €\)/); assert.match(line(/^Półka średnia/), /YT Dirt Love, Airdrop Fade:$/);
  assert.ok(Math.abs(3700 / 4.35 - 850) < 2 && Math.abs(4200 / 4.35 - 965) < 2 && Math.abs(5000 / 4.35 - 1150) < 2 && Math.abs(5500 / 4.35 - 1260) < 6);
  assert.match(line(/^- Pike DJ \/ Bomber DJ, reszta podstawowa \| sprzedaż PL 3500/), /3500–4000 zł/, "zwykłe pasmo bez zmian");
});

// ── Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || ""), isRedo = (b) => promptOf(b).includes("WIDELEC ZE ZDJĘĆ — SPRAWDZONY OSOBNO"), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6880000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const dirt = (sale, model, zrodlo = "napis", o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: (sale - 570) / 500 >= 0.45 ? "tak" : "nie", cena_zakupu_eur: 500, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - 570, fakty: { rocznik: 2019, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2018–2021", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true },
  dirt: { marka: "znana", wyglada_staro: false }, widelec: { model, zrodlo, lagi: "czarne", luk: "przod" }, usterki: [], ...o }), { imagesAttached: 3 });
const LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a)), { imagesAttached: 3 });
const DESC = "Verkaufe mein Canyon Stitched 360, wurde nur auf dem Pumptrack gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const run = async ({ title = "Canyon Stitched 360 Dirt Bike blau", price = 500, desc = DESC, ai, cfg = {} }, check) => {
  const C = { id: "6880000011", title, price }; let phase = 1;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: 3 }), groq: () => groqResp("dirt"), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const BRAND = () => LOOK("przod", "ROCKSHOX", "RockShox", null), kinds = (reqs) => reqs.map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza");

await test("na zdjęciach samo „ROCKSHOX”, a pierwsza analiza policzyła słabszy: powtórka z Pike'em, weryfikacja o tym wie, okazja z pytaniem o widelec", async () => {
  await run({ ai: (b) => isFork(b) ? BRAND() : isVer(b) || isRedo(b) ? dirt(850, "RockShox Pike DJ", "seryjny") : dirt(530, "RockShox (model nieczytelny)") }, async (app, r, reqs) => {
    assert.deepEqual(kinds(reqs), ["analiza", "widelec", "powtórka", "weryfikacja"]); await app.waitLog(/🔧 Nazwy widelca nie widać, ale Canyon Stitched 360 z RockShoxem miał z fabryki tylko Pike DJ — liczę RockShox Pike DJ/);
    assert.match(promptOf(reqs[0]), /CANYON STITCHED 360 BEZ „PRO” W OGŁOSZENIU \(v6\.88\)/); assert.match(promptOf(reqs[0]), /Canyon Stitched 360 z RockShoxem ma Pike DJ[^\n]*3700 zł/);
    for (const i of [2, 3]) assert.match(promptOf(reqs[i]), /nie zamieniaj go na RockShoxa 35, Recon ani Judy/, String(i)); assert.match(promptOf(reqs[3]), /7c\. WIDELEC ZE ZDJĘĆ[^\n]*RockShox bez nazwy modelu, a Canyon Stitched 360 z RockShoxem ma Pike DJ/);
    assert.equal(r.decyzja, "tak"); assert.equal(r.widelec.model, "RockShox Pike DJ"); assert.equal(r.widelec.zrodlo, "marka"); assert.equal(r.pytanie, "Ist die Gabel eine RockShox Pike DJ?"); assert.match(r.ostrzezenia, /wiadomo tylko, że to RockShox; w tym modelu to Pike DJ/);
    const t = JSON.stringify(deals(app.st)[0].payload); assert.match(t, /RockShox Pike DJ \(wiadomo, że to RockShox, a w tym modelu był tylko Pike DJ\)/); assert.match(t, /Ist die Gabel eine RockShox Pike DJ\?/);
  });
});

await test("weryfikacja mimo to wpisuje „RockShox 35” i słabszą cenę: „niepewne” z powodem, a nie ciche „nie”; gdy i z Pike'em nie ma zysku, zostaje „nie”", async () => {
  const ai = (b) => isFork(b) ? BRAND() : isVer(b) ? dirt(550, "RockShox 35") : dirt(850, "RockShox Pike DJ", "seryjny");
  await run({ ai }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "ze zdjęć wynika RockShox Pike DJ, a wycena liczyła „RockShox 35”; z właściwym widelcem zysk ok. 325€"); assert.equal(deals(app.st).length, 0); });
  await run({ price: 640, ai: (b) => isFork(b) ? BRAND() : isVer(b) ? dirt(550, "RockShox 35") : dirt(1010, "RockShox Pike DJ", "seryjny") }, async (app, r) => { assert.equal(r.decyzja, "nie"); });
});

await test("powtórka też liczy słabszy: „niepewne” bez płatnej weryfikacji; to samo z napisem PIKE DJ na innym rowerze", async () => {
  await run({ ai: (b) => isFork(b) ? BRAND() : dirt(530, "RockShox (model nieczytelny)") }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec", "powtórka"]); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^ze zdjęć wynika RockShox Pike DJ, a wycena liczyła „RockShox”; z właściwym widelcem zysk ok\. 305€/); });
  await run({ title: "Dirtbike 26 Zoll lila", desc: "Verkaufe mein Dirtbike, kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top.", ai: (b) => isFork(b) ? LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ") : dirt(530, "RockShox (model nieczytelny)") }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^ze zdjęć wynika RockShox Pike DJ/); });
});

await test("bez zmian: samo „ROCKSHOX” na innym dircie, Stitched z Manitou, Stitched ze zwykłą ceną Pike'a poniżej progu", async () => {
  await run({ title: "Dirtbike 26 Zoll lila", desc: "Verkaufe mein Dirtbike, kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top.", ai: (b) => isFork(b) ? BRAND() : dirt(530, "RockShox (model nieczytelny)") }, async (app, r, reqs) => { assert.deepEqual(kinds(reqs), ["analiza", "widelec"]); assert.equal(r.decyzja, "nie"); assert.notEqual(r.widelec.zrodlo, "marka"); assert.ok(!/Pike/.test(r.pytanie), r.pytanie); });
  await run({ ai: (b) => isFork(b) ? LOOK("tyl", "CIRCUS", "Manitou", "Circus", "srebrne") : dirt(610, "Manitou Circus") }, async (app, r, reqs) => { assert.equal(r.decyzja, "nie"); assert.equal(r.widelec.model, "Manitou Circus"); assert.ok(!kinds(reqs).includes("weryfikacja")); });
  await run({ price: 780, ai: (b) => isFork(b) ? BRAND() : dirt(850, "RockShox Pike DJ", "seryjny") }, async (app, r) => { assert.equal(r.decyzja, "nie"); assert.equal(deals(app.st).length, 0); });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
