import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { cleanDetails } from "../lib/discord-bot.mjs";
// v6.91 (właściciel 28.12.2026 o YT za 950 €: „dlaczego ten rower wycenił na tylko 930? Z 6/7 k warty”): gdy ogłoszenie nie nazywa wycenianego modelu, AI widzi na ramie
// inną markę albo dirt odpada jako stary lub inny rower, model ustala osobne pytanie o zdjęcia (Gemini 4 Helium). Ogłoszenia w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const F = new Function(`${cut("const KB_BRAND_PATTERNS = {", "// v6.4: modele marek")}\n${cut("const KB_EMTB_ONLY_PATTERNS = {", "// v6.4: sygnały e-MTB")}\n${cut("// ==FORK_START==", "// ==FORK_END==")}\n${cut("// ==MODELASK_START==", "// ==MODELASK_END==")}
return { MODEL_ASK, modelQuestion, modelWords, modelInText, sameModel, foreignFrameBrand, normalizeModelAsk, modelAskNote, fmtModelAsk, modelZdjText, modelZdjField };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 600)}`); } }
const R = (marka, model) => ({ marka, model });

// ── 1. Czy ogłoszenie nazywa wyceniany model ──
await test("słowa modelu: bez marki, materiału, wersji osprzętu, kół i typu roweru", () => {
  for (const [m, want] of [["Capra AL Base 29", "capra"], ["Fuel EX 8", "fuel"], ["P.3", "p.3"], ["V10 CC", "v10"], ["Capra CF Pro X01 29er", "capra"], ["Torque GX Eagle 625Wh", "torque"], ["Gen 3", ""], ["The Bruce 2", "bruce"], ["XDURO AllMtn 6.0", "xduro allmtn"], ["Jam² 6.7", "jam2"], ["Stereo ONE44", "stereo one44"], ["5010 CC", "5010"], ["301", "301"], ["Enduro Comp", ""], ["Fully 27,5 Zoll", ""], [null, ""]]) assert.equal(F.modelWords(m).join(" "), want, String(m));
});
await test("model w ogłoszeniu: także z łącznikiem, pisany razem albo z numerem wersji; null, gdy AI modelu nie podała", () => {
  for (const [r, ad, want] of [[R("YT", "Capra AL Base"), "YT Industries Fully Mountainbike", false], [R("YT", "Tues"), "YT Tues 2.0", true], [R("Trek", "Fuel EX 8"), "Trek FuelEX8", true], [R("Haibike", "XDURO AllMtn"), "Haibike X-Duro All Mtn", true], [R("Haibike", "All Mtn"), "Haibike AllMtn", true],
    [R("Focus", "Jam² 6.7"), "Focus Jam2", true], [R("Specialized", "P.3"), "Specialized P3 Dirt", true], [R("Specialized", "P.3"), "Top 35 km gefahren", false], [R("Specialized", "Enduro Comp"), "Specialized Enduro 2018", true], [R("Specialized", "Enduro"), "Enduro von Specialized", false], [R("YT", "Tues"), "Statues zu verkaufen", false], [R("Cube", "AMS 120"), "Cube Fully, Abholung am S-Bahnhof", false], [R("Cube", "AMS 120"), "Cube AMS", true], [R("Scott", "Genius"), "Scott Genius940", true], [R("YT", "Capra CF Pro X01"), "YT Fully 29er mit SRAM X01", false], [R("Canyon", "Stitched 360"), "Canyon Stitched 720", false], [R("Canyon", "Stitched 360 Pro"), "Canyon Stitched 360, 26 Zoll", true], [R("Rose", "The Bruce 1"), "Rose The Bruce 2 in L", false], [R("Rose", "The Bruce 2"), "Rose Bruce, Baujahr 2021", true], [R("Trek", "Remedy 8 27.5"), "Trek remedy 8, 27,5 aus 2020", true], [R("Canyon", "Torque AL 6.0"), "Canyon Torque 5 AL", true], [R("Ghost", "E-ASX"), "Ghost E ASX 160", true], [R("YT", null), "YT Fully", null], [null, "YT Fully", null]])
    assert.equal(F.modelInText(r, ad), want, `${r?.model} | ${ad}`);
});
await test("inna marka na ramie niż w ogłoszeniu; ten sam model w dwóch odpowiedziach", () => {
  assert.equal(F.foreignFrameBrand("Na ramie napis COMMENCAL, stan dobry", "Specialized Stumpjumper"), "commencal"); assert.equal(F.foreignFrameBrand("Canyon Spectral, zgodne z opisem", "Canyon Spectral"), null); assert.equal(F.foreignFrameBrand("napis YT", "Fully 27,5"), null, "ogłoszenie bez marki");
  for (const [a, b, want] of [[R("YT", "Tues"), R("YT", "Capra AL Base"), false], [R("YT", "Capra"), R("YT", "Capra AL Base"), true], [R("YT", null), R("YT", "Capra"), true], [R("Canyon", null), R("YT", "Capra"), false], [R("YT", "Tues"), R("YT", null), false], [R("Trek", "FuelEX"), R("Trek", "Fuel EX 8"), true], [R("Rose", "The Bruce 1"), R("Rose", "The Bruce 2"), false], [R("Rose", "The Bruce"), R("Rose", "The Bruce 2"), true], [R("Canyon", "Stitched 360 Pro"), R("Canyon", "Stitched 720"), false], [R("Cube", "Stereo ONE44"), R("Cube", "Stereo ONE55"), false], [R("Canyon", "Stitched720"), R("Canyon", "Stitched 360"), false], [R("Focus", "Jam2"), R("Focus", "Jam² 6.7"), true], [R("Trek", "Fuel EX8"), R("Trek", "Fuel EX 8"), true], [R("YT", "Capra29"), R("YT", "Capra 27"), true], [R("Specialized", "Status (140 lub 160)"), R("Specialized", "Status 160"), true], [R("Canyon", "Torque 29 2021"), R("Canyon", "Torque AL 6.0"), true], [R("YT", "Tues"), null, false], [R("Cube", "Stereo 140"), R("Cube", "Stereo 120 HPA"), false], [R("Cube", "Stereo 140"), R("Cube", "Stereo"), true]])
    assert.equal(F.sameModel(a, b), want, `${a.model} | ${b?.model}`);
});

// ── 2. Pytanie i odpowiedź ──
await test("pytanie: rodzaj roweru, bez nazwy z ogłoszenia; dirt ma własny punkt o rodzaju, full i e-MTB o półkach widelca", () => {
  assert.deepEqual(F.MODEL_ASK.models, ["gemini-4-helium", "gemini-4-hydrogen"]);
  const full = F.modelQuestion(5, "full"), dirt = F.modelQuestion(1, "dirt"), emtb = F.modelQuestion(3, "elektryk_gorski");
  assert.match(full, /^Na zdjęciach \(5\) jest rower z ogłoszenia, full \(pełne zawieszenie\)\. Modelu ani rocznika nie znamy\./); assert.match(full, /"polki" = 1, gdy lagi wchodzą tylko w koronę/); assert.ok(!/"rodzaj"/.test(full));
  assert.match(dirt, /^Na zdjęciu jest rower z ogłoszenia, prawdopodobnie dirt/); assert.match(dirt, /2\. Rodzaj roweru: "dirt"/); assert.ok(!/polki|spoiny/.test(dirt)); assert.match(emtb, /na silniku przy korbie, na baterii/); assert.match(emtb, /"napisy_silnik": "\.\.\."/);
});
await test("odpowiedzi z próby na żywo: model bez materiału ramy, lata, pewność; „nie wiem” i mała pewność to brak odpowiedzi", () => {
  const n = (o) => F.normalizeModelAsk(o);
  assert.deepEqual(n({ napisy_rama: "dolna rura: YT | TUES", napisy_widelec: "ROCKSHOX BoXXer Select", polki: 2, spoiny: "nie", marka: "YT", model: "Tues CF", lata: "2018-2021", pewnosc: 95 }), { marka: "YT", model: "Tues", lata: [2018, 2021], pewnosc: 95, polki: 2, rama: "dolna rura: YT | TUES", widelec: "ROCKSHOX BoXXer Select" });
  for (const [m, want] of [["Spectral:ON (AL, 1. gen.)", "Spectral:ON (1. gen.)"], ["Stereo 140 HPC (C:62)", "Stereo 140"], ["Nomad CC", "Nomad"], ["YT Capra", "Capra"], ["Strive CF 8.0", "Strive 8.0"], ["Clash", "Clash"], ["Cube Stereo", "Cube Stereo"]]) assert.equal(n({ marka: "YT", model: m, pewnosc: 80 }).model, want, m);
  const now = new Date().getFullYear(); for (const [l, want] of [["ok. 2010-2013", [2010, 2013]], ["od 2020", [2020, now]], ["2017", [2017, 2017]], [["2016", "2018"], [2016, 2018]], [null, null], ["nie wiadomo", null], ["26 cali", null]]) assert.deepEqual(n({ marka: "Rose", model: "The Bruce", lata: l, pewnosc: 75 }).lata, want, String(l));
  for (const [p, want] of [[0.9, 90], ["90%", 90], ["ok 0", undefined], ["92,5", 93], [1, undefined], ["1%", undefined], ["0,5%", undefined], [100, 100]]) assert.equal(n({ marka: "Rose", model: "The Bruce", pewnosc: p })?.pewnosc, want, String(p)); assert.equal(n({ marka: "Rose", model: null, pewnosc: 70 }).model, null);
  for (const v of [null, {}, { marka: null, model: null, pewnosc: 0 }, { marka: "nieznana", model: "nie wiem", pewnosc: 90 }, { marka: "YT", model: "Capra", pewnosc: 45 }]) assert.equal(n(v), null, JSON.stringify(v));
  assert.deepEqual(n({ marka: null, model: null, rodzaj: "dirt", pewnosc: 15 }), { nieznany: true, rodzaj: "dirt" }, "sam rodzaj też coś mówi");
  const brandOnly = F.modelAskNote(n({ marka: "Canyon", model: null, lata: "2019", pewnosc: 80 })); assert.match(brandOnly, /: Canyon, rama mniej więcej z 2019 r\., pewność 80%\. Przyjmij tę markę; modelu nie widać, więc go nie zgaduj/);
  const m = n({ marka: "Rose", model: "The Bruce", rodzaj: "dirt", napisy_rama: { gorna: "THE BRUCE", dolna: "ROSE" }, lata: "2019-2022", pewnosc: 92 }); assert.equal(m.rodzaj, "dirt"); assert.equal(m.rama, "THE BRUCE, ROSE"); assert.equal(F.fmtModelAsk(m), "Rose The Bruce, rama z lat 2019–2022 (92% pewności), na ramie „THE BRUCE, ROSE”");
  const note = F.modelAskNote(m, { unnamed: true }); assert.match(note, /^=== MODEL ZE ZDJĘĆ — SPRAWDZONY OSOBNO ===\nSprzedawca nie podał modelu\. Zdjęcia obejrzał model, który czyta je pewniej od Ciebie: Rose The Bruce \(dirt\), rama mniej więcej z lat 2019–2022, pewność 92%\.[^\n]* Lata to tylko wskazówka: rocznik i wersję ustal sam/); assert.match(note, /Materiału ramy nikt tu nie sprawdzał/); assert.ok(!/Sprzedawca nie podał/.test(F.modelAskNote(m)));
  assert.equal(F.modelZdjText({ modelZdj: m }), "Rose The Bruce (rama z lat 2019–2022)"); assert.equal(F.modelZdjText({ modelZdj: { ...m, wOgloszeniu: true } }), null); assert.deepEqual(F.modelZdjField({}), []); assert.equal(cleanDetails({ wyceniony_jako: "YT Tues", model_ze_zdjec: "YT Tues" }).model_ze_zdjec, "YT Tues");
});

// ── 3. Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isRedo = (b) => promptOf(b).includes("=== MODEL ZE ZDJĘĆ"), isFork = (b) => promptOf(b).includes("PRZEDNI WIDELEC"), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6911000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ rower: R("Canyon", "Torque"), decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const YEAR = (o = {}) => ({ rocznik: 2020, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2018–2021", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true, ...o });
const PRICE = 950, bike = (rower, sale, o = {}) => geminiResp(analysisJson({ rower, typ_roweru: "full", decyzja: (sale - PRICE - 70) / PRICE >= 0.35 ? "tak" : "nie", cena_zakupu_eur: PRICE, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - PRICE - 70, fakty: YEAR(), usterki: [], ...o }), { imagesAttached: 3 });
const DESC = "Verkaufe mein Bike, wurde regelmäßig gewartet, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Größe L, Abholung in Berlin, kein Versand.";
const LOOK = (o) => (b) => geminiResp(JSON.stringify({ napisy_rama: "YT | TUES", napisy_widelec: "BoXXer", polki: 2, marka: "YT", model: "Tues CF", lata: "2018-2021", pewnosc: 95, ...o }), { imagesAttached: b.imageUrls.length });
const CFG = { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test" };
const none = () => { throw new Error("nie miało być pytania o model"); };
const run = async ({ title = "YT Industries Fully Mountainbike", desc = DESC, images = 3, typ = "full", model = none, ai, cfg = {}, price = PRICE, more = [] }, check) => {
  const C = { id: "6911000011", title, price }; let phase = 1;
  const app = await openApp({ cfg: { ...CFG, ...cfg },
    world: { detail: (id) => ({ desc: id === A.id ? DESC : desc, images: id === A.id ? 2 : images }), groq: (b) => groqResp(/Torque AL alt/.test(JSON.stringify(b)) ? "full" : typ), model, ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, C, ...more] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").filter(x => x.listing?.listingId !== A.id).length >= 1 + more.length, 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)), app.st.modelReqs || []);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const kinds = (reqs) => reqs.map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza").join(" ");
const CAPRA = R("YT", "Capra AL Base"), TUES = R("YT", "Tues");

await test("sprzedawca nie podał modelu, AI wzięła Tuesa za Caprę: pytanie o zdjęcia, powtórna analiza z właściwym modelem, weryfikacja i okazja", async () => {
  await run({ images: 9, model: LOOK(), ai: (b) => isVer(b) ? bike(TUES, 1430) : isRedo(b) ? bike(TUES, 1450) : bike(CAPRA, 930) }, async (app, r, reqs, asks) => {
    assert.equal(kinds(reqs), "analiza powtórka weryfikacja"); assert.equal(asks.length, 1); assert.equal(asks[0].model, "gemini-4-helium"); assert.equal(asks[0].imageUrls.length, 8);
    await app.waitLog(/🏷 Model ze zdjęć \(Gemini 4 Helium\): YT Tues, rama z lat 2018–2021 \(95% pewności\), na ramie „YT \| TUES” — YT Industries Fully Mountainbike/); await app.waitLog(/🏷 Na zdjęciach jest YT Tues, a wycena liczyła „YT Capra AL Base” — powtarzam analizę/);
    const p = promptOf(reqs[1]); assert.match(p, /=== MODEL ZE ZDJĘĆ — SPRAWDZONY OSOBNO ===\nSprzedawca nie podał modelu\. [^\n]*: YT Tues, rama mniej więcej z lat 2018–2021, pewność 95%\. Napisy na ramie: YT \| TUES\. Widelec: dwie półki \(zjazdowy\), napisy: BoXXer\./); assert.ok(p.indexOf("=== MODEL ZE ZDJĘĆ") < p.indexOf("=== ZDJĘCIA Z OGŁOSZENIA ===")); assert.ok(!/Tues CF/.test(p), "bez materiału ramy");
    assert.match(promptOf(reqs[2]), /=== MODEL ZE ZDJĘĆ — SPRAWDZONY OSOBNO ===/, "weryfikacja też go dostaje");
    assert.equal(r.decyzja, "tak"); assert.deepEqual(r.modelZdj.lata, [2018, 2021]); assert.match(r.krotki_opis, /🏷 Model ze zdjęć: YT Tues \(rama z lat 2018–2021\)/);
    assert.equal(deals(app.st)[0].payload.embeds[0].fields.find(x => x.name === "🏷️ Model ze zdjęć").value, "YT Tues (rama z lat 2018–2021), napisy na ramie: YT | TUES");
  });
});

await test("zdjęcia potwierdzają model: jedna analiza, nazwa na karcie; model w ogłoszeniu: bez pytania, także gdy AI nie wpisała nazwy", async () => {
  await run({ model: LOOK({ model: "Capra", napisy_rama: "CAPRA", polki: 1 }), ai: () => bike(CAPRA, 930) }, async (app, r, reqs, asks) => { assert.equal(kinds(reqs), "analiza"); assert.equal(asks.length, 1); assert.equal(r.decyzja, "nie"); assert.equal((r.krotki_opis.match(/🏷 Model ze zdjęć: YT Capra/g) || []).length, 1); });
  await run({ title: "YT Capra Fully", ai: () => bike(CAPRA, 930) }, async (app, r, reqs) => { assert.equal(kinds(reqs), "analiza"); assert.equal(r.modelZdj, undefined); assert.ok(!/🏷/.test(r.krotki_opis)); });
  await run({ title: "YT Capra Fully", ai: () => bike(undefined, 930) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza"));
  await run({ desc: `${DESC} Es ist ein YT Capra.`, ai: () => bike(CAPRA, 930) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza"));
});

await test("ogłoszenie bez marki: powtórna analiza dostaje wpis bazy marki ze zdjęć, choć AI zgadła ten sam model", async () => {
  await run({ title: "Fully 27,5 Zoll Mountainbike", model: LOOK({ model: "Jeffsy", napisy_rama: "JEFFSY", polki: 1 }), ai: (b) => bike(R("YT", "Jeffsy"), isRedo(b) ? 1000 : 930) }, async (app, r, reqs) => {
    assert.equal(kinds(reqs), "analiza powtórka"); const kb = (b) => (promptOf(b).match(/dobrane automatycznie po marce \/ typie: ([^)]*)\)/) || [])[1]; assert.ok(!/YT/.test(kb(reqs[0])), kb(reqs[0])); assert.match(kb(reqs[1]), /YT/); assert.equal(r.szacowana_sprzedaz_eur, 1000);
  });
});

await test("AI czyta na ramie inną markę niż w ogłoszeniu: pytanie rozstrzyga; sama uwaga o napisie bez zmiany modelu nie powtarza analizy", async () => {
  const S = { title: "Specialized Stumpjumper Fully", model: LOOK({ marka: "Specialized", model: "Stumpjumper Comp", napisy_rama: "SPECIALIZED", polki: 1, lata: "2019-2020" }) };
  await run({ ...S, ai: (b) => isRedo(b) ? bike(R("Specialized", "Stumpjumper"), 1000) : bike(R("Commencal", "Meta AM"), 800) }, async (app, r, reqs, asks) => { assert.equal(kinds(reqs), "analiza powtórka"); assert.equal(asks.length, 1); assert.ok(!/Sprzedawca nie podał modelu/.test(promptOf(reqs[1]))); assert.equal(r.szacowana_sprzedaz_eur, 1000); assert.ok(!/🏷/.test(r.krotki_opis), "sprzedawca sam nazywa ten model"); });
  await run({ ...S, ai: () => bike(R("Specialized", "Stumpjumper"), 1000, { zdjecia: "Na ramie napis COMMENCAL" }) }, async (app, r, reqs, asks) => { assert.equal(kinds(reqs), "analiza"); assert.equal(asks.length, 1); assert.match(r.krotki_opis, /🏷 Osobne sprawdzenie zdjęć: na ramie „SPECIALIZED”, czyli Specialized Stumpjumper Comp$/); });
  // w tytule jest Capra, a AI i osobne pytanie widzą Tuesa: bez powtórki, ale dopisek nie twierdzi, że sprzedawca milczy
  await run({ title: "YT Capra Fully", model: LOOK(), ai: () => bike(TUES, 1450) }, async (app, r, reqs) => { assert.equal(kinds(reqs), "analiza weryfikacja"); assert.match(promptOf(reqs[1]), /=== MODEL ZE ZDJĘĆ — SPRAWDZONY OSOBNO ===\nZdjęcia obejrzał model/); assert.match(r.krotki_opis, /🏷 Model ze zdjęć: YT Tues/); });
});

const old = (o = {}) => bike(R("nieznana", null), 400, { typ_roweru: "dirt", decyzja: "nie", cena_zakupu_eur: PRICE, fakty: YEAR({ rocznik: 2012, rocznik_zakres: "2010–2013" }), dirt: { marka: "znana", wyglada_staro: true }, widelec: { model: "nieznany", zrodlo: "nieznany" }, ...o });
const BRUCE = { title: "Dirtbike 26 Zoll", typ: "dirt", price: 600 }, bruce = (sale) => bike(R("Rose", "The Bruce"), sale, { typ_roweru: "dirt", cena_zakupu_eur: 600, decyzja: "nie", dirt: { marka: "znana", wyglada_staro: false }, widelec: { model: "nieznany", zrodlo: "nieznany" } });
await test("dirt odrzucony jako stary: gdy na zdjęciach jest nowsza rama, wycena od nowa; gdy stara, zostaje odrzucony", async () => {
  await run({ ...BRUCE, model: LOOK({ marka: "Rose", model: "The Bruce", rodzaj: "dirt", lata: "2019-2022", napisy_rama: "THE BRUCE" }), ai: (b) => isRedo(b) ? bruce(640) : old() }, async (app, r, reqs, asks) => {
    assert.match(kinds(reqs), /^analiza powtórka/); assert.match(promptOf(asks[0]), /prawdopodobnie dirt/); await app.waitLog(/🏷 Na zdjęciach jest Rose The Bruce, rama z lat 2019–2022[^\n]*, a wycena odrzuciła rower/); assert.equal(r.szacowana_sprzedaz_eur, 640); assert.ok(!/Stary dirt/.test(r.krotki_opis));
  });
  await run({ ...BRUCE, model: LOOK({ marka: "Yeti", model: "DJ", rodzaj: "dirt", lata: "2009-2011", napisy_rama: "YETI" }), ai: () => old() }, async (app, r, reqs, asks) => { assert.equal(kinds(reqs), "analiza"); assert.equal(asks.length, 1); assert.match(r.krotki_opis, /Stary dirt — oszacowany rocznik .* — odrzucone\..* 🏷 Model ze zdjęć: Yeti DJ \(rama z lat 2009–2011\)$/); });
  await run({ ...BRUCE, ai: () => old({ fakty: YEAR({ rocznik: 2012, rocznik_zrodlo: "podany", rocznik_zakres: null }) }) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza", "rocznik podany przez sprzedawcę"));
});

await test("dirt uznany za inny rower: wraca do wyceny tylko wtedy, gdy na zdjęciach naprawdę jest dirt", async () => {
  const other = () => bike(null, 300, { typ_roweru: "inny", decyzja: "nie" });
  await run({ ...BRUCE, model: LOOK({ marka: "NS Bikes", model: "Movement", rodzaj: "dirt", lata: null }), ai: (b) => isRedo(b) ? bruce(650) : other() }, async (app, r, reqs) => { assert.match(kinds(reqs), /^analiza powtórka/); assert.equal(r.typ_roweru, "dirt"); });
  await run({ ...BRUCE, model: LOOK({ marka: "Cube", model: "Aim", rodzaj: "hardtail", lata: "2016" }), ai: other }, async (app, r, reqs, asks) => { assert.equal(kinds(reqs), "analiza"); assert.equal(asks.length, 1); assert.equal(r.typ_roweru, "inny"); });
  await run({ title: "Mountainbike 27,5", ai: other }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza", "to nie miał być dirt"));
});

await test("dirt bez napisów na ramie: sam rodzaj ze zdjęć wystarcza, żeby odrzucony jako inny rower wrócił do wyceny", async () => {
  await run({ ...BRUCE, model: LOOK({ marka: null, model: null, rodzaj: "dirt", lata: null, pewnosc: 10, napisy_rama: null }), ai: (b) => /RODZAJ ROWERU ZE ZDJĘĆ/.test(promptOf(b)) ? bruce(650) : bike(null, 300, { typ_roweru: "inny", decyzja: "nie" }) }, async (app, r, reqs) => {
    assert.equal(reqs.filter(b => !isFork(b)).length, 2); await app.waitLog(/🏷 Model ze zdjęć \(Gemini 4 Helium\): nie da się rozpoznać \(rodzaj: dirt\)/); await app.waitLog(/🏷 Na zdjęciach jest dirt, marki i modelu nie widać, a wycena odrzuciła rower/); assert.equal(r.typ_roweru, "dirt"); assert.equal(r.modelZdj, undefined);
  });
});

await test("dirt rozpoznany dopiero przez AI: zawsze jedna powtórka, ze ściągą widelców i wszystkimi zdjęciami, także gdy zdjęcia tylko potwierdzają model", async () => {
  const D = { title: "Fahrrad 26 Zoll, schwarz", typ: "full", price: 600, images: 9 }, dirt = (rower, o = {}) => bike(rower, 650, { typ_roweru: "dirt", cena_zakupu_eur: 600, decyzja: "nie", dirt: { marka: "znana" }, widelec: { model: "nieznany", zrodlo: "nieznany" }, ...o });
  const redone = (reqs) => { const an = reqs.filter(b => !isFork(b)); assert.equal(an.length, 2, "jedna powtórka"); assert.ok(!/=== WIDELEC W DIRCIE/.test(promptOf(an[0]))); assert.match(promptOf(an[1]), /=== WIDELEC W DIRCIE/); assert.match(promptOf(an[1]), /=== MODEL ZE ZDJĘĆ/); assert.equal(an[1].imageUrls.length, 9); };
  // model spoza bazy, potwierdzony: powtórkę robi zwykły krok dla dirtów
  await run({ ...D, model: LOOK({ marka: "Da Bomb", model: "Trigger", rodzaj: "dirt", lata: null }), ai: () => dirt(R("DaBomb", "Trigger")) }, async (app, r, reqs) => { await app.waitLog(/🔧 Rozpoznano dirta — powtarzam analizę/); redone(reqs); assert.equal(r.modelZdj.model, "Trigger"); });
  // model z bazy, potwierdzony: wpis bazy przychodzi od razu razem ze ściągą
  await run({ ...D, model: LOOK({ marka: "Rose", model: "The Bruce", rodzaj: "dirt", lata: null }), ai: () => bruce(650) }, async (app, r, reqs) => { await app.waitLog(/🏷 Na zdjęciach jest Rose The Bruce, a wycena nie miała jego wpisu z bazy cen — powtarzam analizę/); redone(reqs); assert.equal(await app.countLogs(/🔧 Rozpoznano dirta — powtarzam/), 0); });
  // inny model niż w wycenie
  await run({ ...D, model: LOOK({ marka: "Rose", model: "The Bruce", rodzaj: "dirt", lata: null }), ai: (b) => isRedo(b) ? bruce(650) : dirt(R("NS Bikes", "Decade")) }, async (app, r, reqs) => { await app.waitLog(/a wycena liczyła „NS Bikes Decade” — powtarzam analizę/); redone(reqs); assert.equal(await app.countLogs(/🔧 Rozpoznano dirta — powtarzam/), 0); });
});

await test("odpowiedź tylko z rodzajem roweru, bez pól marki i modelu: to też odpowiedź, bez drugiego płatnego pytania", async () => {
  await run({ ...BRUCE, model: () => geminiResp(JSON.stringify({ rodzaj: "dirt", pewnosc: 95 }), { imagesAttached: 3 }), ai: (b) => /RODZAJ ROWERU ZE ZDJĘĆ/.test(promptOf(b)) ? bruce(650) : bike(null, 300, { typ_roweru: "inny", decyzja: "nie" }) }, async (app, r, reqs, asked) => { assert.equal(asked.length, 1); assert.equal(r.typ_roweru, "dirt"); });
});

await test("widelec seryjny z opisu dotyczy innego roweru (zamiana): po rozpoznaniu modelu wycena już go nie zakłada", async () => {
  await run({ title: "Dirtbike 26 Zoll", typ: "dirt", price: 600, desc: `${DESC} Tausche gegen Rose The Bruce 2.`, model: LOOK({ marka: "NS Bikes", model: "Movement", rodzaj: "dirt", lata: null }), ai: () => bike(R("NS Bikes", "Movement"), 650, { typ_roweru: "dirt", cena_zakupu_eur: 600, decyzja: "nie", fakty: YEAR({ rocznik: 2012, rocznik_zakres: "2010–2013" }), dirt: { marka: "znana" }, widelec: { model: "nieznany", zrodlo: "nieznany" } }) }, async (app, r, reqs) => {
    assert.match(promptOf(reqs[0]), /=== WIDELEC SERYJNY TEGO MODELU ===/, "przed pytaniem"); for (const b of reqs.slice(1).filter(b => !isFork(b))) assert.ok(!/=== WIDELEC SERYJNY TEGO MODELU ===/.test(promptOf(b)));
  });
});

await test("STOP w trakcie powtórnej analizy (inny model, dirt rozpoznany przez AI): po starcie nie płacimy drugi raz ani za pierwszą analizę, ani za pytanie o zdjęcia", async () => {
  const go = async ({ C, typ, model, first, second, log, check }) => {
    let phase = 1, hold = true, asked = 0;
    const app = await openApp({ cfg: CFG, world: { detail: (id) => ({ desc: DESC, images: 3 }), groq: (b) => groqResp(/Torque AL alt/.test(JSON.stringify(b)) ? "full" : typ), model, search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
      ai: async (b) => { if (b.action) return {}; if (ofTitle(b, A.title)) return NO(); if (isVer(b)) return second(); if (++asked === 1) return first(); if (hold) await new Promise(res => setTimeout(res, 4000)); return second(); } } });
    try {
      await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
      await app.waitLog(log, 40000); await app.stop(); await app.waitStopped(); hold = false;
      const mine = () => app.st.aiReqs.filter(b => !b.action && !isVer(b) && ofTitle(b, C.title)), n = mine().length;
      const q = JSON.parse(await app.ls("ddf_pending")).find(j => j.listing.listingId === C.id); assert.equal(q.firstResult._modelStep.ans.pewnosc, 95);
      await app.start(); await app.waitLog(/⏩ Wznawiam od modelu ze zdjęć/, 40000);
      await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik po wznowieniu");
      assert.equal(mine().slice(n).length, 1, "po starcie tylko powtórna analiza"); assert.ok(isRedo(mine()[n])); assert.equal(app.st.modelReqs.length, 1);
      const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis; assert.ok(!("_modelStep" in r)); await check(r);
    } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
  };
  await go({ C: { id: "6911000021", title: "YT Industries Fully Mountainbike", price: PRICE }, typ: "full", model: LOOK(), first: () => bike(CAPRA, 930), second: () => bike(TUES, 1000), log: /a wycena liczyła „YT Capra AL Base” — powtarzam analizę/,
    check: (r) => { assert.equal(r.szacowana_sprzedaz_eur, 1000); assert.equal(r.modelZdj.model, "Tues"); } });
  const trigger = () => bike(R("Da Bomb", "Trigger"), 650, { typ_roweru: "dirt", cena_zakupu_eur: 600, decyzja: "nie", dirt: { marka: "znana" }, widelec: { model: "nieznany", zrodlo: "nieznany" } });
  await go({ C: { id: "6911000022", title: "Fahrrad 26 Zoll, schwarz", price: 600 }, typ: "full", model: LOOK({ marka: "Da Bomb", model: "Trigger", rodzaj: "dirt", lata: null }), first: trigger, second: trigger, log: /🔧 Rozpoznano dirta — powtarzam analizę/,
    check: (r) => { assert.equal(r.typ_roweru, "dirt"); assert.equal(r.modelZdj.model, "Trigger"); assert.equal((r.krotki_opis.match(/Model ze zdjęć/g) || []).length, 1); } });
});

await test("bez pytania: rower za drogi nawet przy dwa razy wyższej wycenie, brak zdjęć, brak klucza CheapDev", async () => {
  await run({ ai: () => bike(CAPRA, 600) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza"));
  await run({ images: 0, ai: () => bike(CAPRA, 930) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza"));
  await run({ cfg: { cheapdevKey: "", claudeKey: "sk-ant-test" }, ai: () => bike(CAPRA, 930) }, async (app, r, reqs) => assert.equal(kinds(reqs), "analiza"));
});

const down = { __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } };
await test("Helium nie odpowiada: pyta Hydrogen; gdy oba milczą, ocena jak dotąd i 10 minut przerwy bez pytania przy następnym rowerze", async () => {
  await run({ model: (b) => b.model === "gemini-4-helium" ? down : LOOK()(b), ai: (b) => bike(isRedo(b) ? TUES : CAPRA, 930) }, async (app, r, reqs, asks) => { assert.deepEqual(asks.map(b => b.model), ["gemini-4-helium", "gemini-4-hydrogen"]); await app.waitLog(/⚠️ Model ze zdjęć \(Gemini 4 Helium\): [^\n]* — pytam Gemini 4 Hydrogen/); await app.waitLog(/🏷 Model ze zdjęć \(Gemini 4 Hydrogen\): YT Tues/); assert.equal(kinds(reqs), "analiza powtórka"); });
  await run({ cfg: { aiParallel: false }, more: [{ id: "6911000012", title: "Propain Fully Enduro", price: PRICE }], model: () => down, ai: () => bike(CAPRA, 930) }, async (app, r, reqs, asks) => { assert.equal(asks.length, 2, "tylko pierwszy rower"); assert.equal(kinds(reqs), "analiza analiza"); await app.waitLog(/⏸ Model ze zdjęć: CheapDev nie odpowiada — przez 10 min oceniam rowery bez tego pytania/); await app.waitLog(/ℹ️ Model ze zdjęć: CheapDev ma przerwę — oceniam bez tego pytania/); assert.equal(r.decyzja, "nie"); });
});

await test("nie da się rozpoznać albo mała pewność: wycena bez zmian; powtórna analiza się nie udaje: „niepewne” z powodem", async () => {
  await run({ model: LOOK({ pewnosc: 40 }), ai: () => bike(CAPRA, 930) }, async (app, r, reqs) => { assert.equal(kinds(reqs), "analiza"); await app.waitLog(/🏷 Model ze zdjęć \(Gemini 4 Helium\): nie da się rozpoznać/); assert.equal(r.modelZdj, undefined); });
  await run({ model: LOOK(), ai: (b) => isRedo(b) ? down : bike(CAPRA, 930) }, async (app, r) => { assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "na zdjęciach jest YT Tues, a wycena liczyła „YT Capra AL Base”"); assert.equal(deals(app.st).length, 0); });
});

await test("marka ze zdjęć ma własny minimalny rocznik (Cube od 2020), a weryfikacja dostaje jej ściągę generacji", async () => {
  const cube = LOOK({ marka: "Cube", model: "Stereo 140 HPC", napisy_rama: "CUBE STEREO", polki: 1, lata: "2017-2019" }), Q = { title: "Fully 27,5 Zoll Mountainbike", model: cube };
  await run({ ...Q, ai: (b) => bike(R("Cube", "Stereo 140"), 1500, { fakty: YEAR({ rocznik: 2018, rocznik_zakres: "2017–2019" }) }) }, async (app, r, reqs) => { assert.equal(kinds(reqs), "analiza powtórka"); assert.match(promptOf(reqs[1]), /Minimalny rocznik dla marki Cube: 2020/); assert.equal(r.decyzja, "nie"); assert.match(r.krotki_opis, /rocznik .*2020 dla Cube/); });
  await run({ title: "Fully 27,5 Zoll Mountainbike", model: LOOK({ marka: "Canyon", model: "Spectral", napisy_rama: "CANYON", polki: 1, lata: "2018-2020" }), ai: () => bike(R("Canyon", "Spectral"), 1450) }, async (app, r, reqs) => assert.match(promptOf(reqs.find(isVer)), /ŚCIĄGA GENERACJI — [^\n]*Spectral/));
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
