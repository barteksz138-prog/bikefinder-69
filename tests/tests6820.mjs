import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.82 (właściciel, 24.12.2026: „pomyśl, jak zrobić, aby jednak dobrze rozpoznawał, może inny model do weryfikacji, zobacz, co ma CheapDev, i zrób testy”):
// osobne pytanie o widelec dirta do modelu Gemini przez CheapDev (v6.83: najpierw Helium, w razie błędu Hydrogen). Dane w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { FORK_ASK, forkQuestion, normalizeForkAsk, forkAskVerdict, fmtForkAsk, forkAskNote, forkNamedAny, forkNamedIn, forkBrandOf, withSeenFork, normalizeFork, dirtForkDoubt, dirtWeakStockFork, dirtStockFork, forkNeedsCheck, fmtFork };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
// Odpowiedź modelu na pytanie o widelec
const SEEN = (luk, napis = null, marka = null, model = null, widac = "poprzeczka nad oponą") => ({ zdjecia: luk === "nie_widac" ? [] : [{ nr: 2, aparat: "z boku", widac, luk }], luk, napis, napis_zdj: napis ? 3 : null, marka, model, skad: napis ? "napis" : "nie_wiem" });
const ask = (...a) => F.normalizeForkAsk(SEEN(...a));

// ── 1. Pytanie i odczyt odpowiedzi ──
await test("treść pytania jest dokładnie ta sprawdzona na prawdziwych rowerach (v6.87: 26 dirtów, v6.89 z kołami: 22); model i myślenie jak w próbie; bez nazwy roweru i bez oceny", async () => {
  assert.equal(crypto.createHash("sha256").update(F.forkQuestion(8)).digest("hex").slice(0, 16), "6b74ed39a6ec8971", "zmiana pytania wymaga nowej próby na prawdziwych zdjęciach (POST /api/proba)");
  assert.deepEqual(F.FORK_ASK, { models: ["gemini-4-helium", "gemini-4-hydrogen"], level: "medium", timeoutMs: 90000 });
  assert.match(F.forkQuestion(1), /^Na zdjęciu jest rower/); assert.match(F.forkQuestion(3), /^Na zdjęciach \(3\) jest rower/); assert.ok(!/okazj|dirt|cen[aęy]\b/i.test(F.forkQuestion(3)));
});

await test("odczyt: pisownia z ogonkami, „brak” i „nie widać” = nic, łuk bez zdjęcia albo przy sprzecznych zdjęciach = nie widać", async () => {
  const n = F.normalizeForkAsk, none = { luk: "nie_widac", gdzie: null, zdjec: 0, napis: null, napisZdj: null, marka: null, model: null };
  assert.deepEqual(n({ luk: "tył", zdjecia: [{ nr: 2, widac: "goła opona,  łuk za nią", luk: "tył" }, { nr: 5, luk: "tyl" }], napis: "manitou  CIRCUS", napis_zdj: 4, marka: "Manitou", model: "Circus" }), { luk: "tyl", gdzie: "zdj. 2: goła opona, łuk za nią", zdjec: 2, napis: "manitou CIRCUS", napisZdj: 4, marka: "Manitou", model: "Circus" });
  for (const v of [{ luk: "przod" }, { luk: "tyl", zdjecia: [{ nr: 1, luk: "przod" }] }, { luk: "przod", zdjecia: "zdj. 1" }, { luk: "przod", zdjecia: [null, 7], napis: "null", marka: "null", model: "brak napisu" }, { napis: "nie widać", marka: "inna", model: "nie_wiem" }, "bzdura", null]) assert.deepEqual(n(v), none, JSON.stringify(v));
  assert.deepEqual(n({ luk: "przod", zdjecia: [{ nr: 1, luk: "przod" }, { nr: 2, luk: "tyl" }] }), { ...none, lukSprzeczny: true }, "v6.83: sprzeczność zostaje zapisana");
  for (const [t, m] of [["Rock Shox", "RockShox"], ["SR Suntour", "Suntour"], ["X Fusion", "X-Fusion"], ["FOX", "Fox"], ["DVO", null], ["nie RockShox, RST", null]]) assert.equal(n({ marka: t }).marka, m, t);
  assert.equal(n({ napis: ["PIKE", "DJ"] }).napis, "PIKE DJ"); assert.equal(n({ napis: 831 }).napis, "831"); assert.equal(n({ napis: { a: 1 } }).napis, null);
  for (const t of ["nieczytelny", "napis nieczytelny", "nieznany", "niewidoczny", "unknown", "nie da się odczytać", "-", "?"]) assert.deepEqual([n({ napis: t }).napis, n({ model: t }).model], [null, null], t);
});

await test("werdykt: drogi tylko z napisu; słabszy z napisu innego modelu albo z łuku z tyłu; sam kształt, sama marka i sprzeczności = nie wiadomo", async () => {
  const v = (...a) => { const r = F.forkAskVerdict(ask(...a)); return r.model ? `${r.rodzaj}: ${r.model} (${r.zrodlo})` : r.rodzaj; };
  for (const [a, want] of [
    [["przod", "ROCKSHOX PIKE DJ", "RockShox", "Pike DJ"], "drogi: RockShox Pike DJ (napis)"], [["przod", "ROCK SHOX PIKE", "RockShox", "Pike DJ"], "drogi: RockShox Pike DJ (napis)"], [["przod", "ROCK SHOX PIKE", "RockShox", "Pike"], "drogi: RockShox Pike (napis)"],
    [["nie_widac", "PIKE DJ"], "drogi: RockShox Pike DJ (napis)"], [["przod", "marzocchi BOMBER DJ", "Marzocchi", "Bomber DJ"], "drogi: Marzocchi Bomber DJ (napis)"], [["przod", "FOX 36 FACTORY KASHIMA", "Fox", "36 Factory"], "drogi: Fox 36 (napis)"], [["przod", "FOX 36 831", "Fox", "36 831"], "drogi: Fox 36 831 (napis)"],
    [["przod", "PIKEDJ", "RockShox", "Pike DJ"], "drogi: RockShox Pike DJ (napis)"], [["przod", "BOMBERDJ", "Marzocchi", "Bomber DJ"], "drogi: Marzocchi Bomber DJ (napis)"], [["przod", "FOX36", null, null], "drogi: Fox 36 (napis)"], [["tyl", "CIRCUSPRO", "Manitou", "Circus Pro"], "drogi: Manitou Circus Pro (napis)"], [["tyl", "MANITOU CIRCUS (bez Pro)", "Manitou", "Circus"], "slabszy: Manitou Circus (napis)"], [["przod", "RST DIRT", null, null], "slabszy: RST (napis)"],
    [["tyl", "CIRCUS PRO", "Manitou", "Circus Pro"], "drogi: Manitou Circus Pro (napis)"], [["tyl", null, "Manitou", "Circus Pro"], "slabszy: Manitou Circus (bez napisu PRO) (luk)"],
    [["tyl", null, "Manitou", null], "slabszy: Manitou Circus (luk)"], [["tyl"], "slabszy: Manitou Circus (luk)"], [["tyl", "ABS+", "Manitou", null], "slabszy: Manitou Circus (luk)"], [["tyl", "SP, manitou, CIRCUS", "Manitou", "Circus Sport"], "slabszy: Manitou Circus Sport (napis)"], [["nie_widac", "MANITOU", "Manitou", null], "slabszy: Manitou Circus (napis)"],
    [["przod", "ROCK SHOX PIKE DJ U-TURN", "RockShox", "Pike DJ"], "slabszy: RockShox U-Turn (stary, nie Pike DJ) (napis)"], [["przod", "ROCKSHOX RECON", "RockShox", "Recon"], "slabszy: RockShox Recon (napis)"], [["przod", "FOX 34 TALAS", "Fox", "34 Talas"], "slabszy: Fox 34 Talas (napis)"],
    [["przod", "RAIDON", "Suntour", "Raidon"], "slabszy: Suntour Raidon (napis)"], [["przod", "X FUSION", "X-Fusion", null], "slabszy: X-Fusion (napis)"], [["przod", "BOMBER Z2", "Marzocchi", "Bomber Z2"], "slabszy: Marzocchi Bomber Z2 (napis)"], [["przod", "DIRT JUMPER 3", "Marzocchi", "Dirt Jumper 3"], "slabszy: Marzocchi Dirt Jumper 3 (napis)"],
    [["przod", "ROCK SHOX PIKE 454", "RockShox", "Pike 454"], "slabszy: RockShox Pike 454 (napis)"], [["przod", "ROCKSHOX RECON", "RockShox", null], "slabszy: RockShox RECON (napis)"], [["przod", "Rock Shox XC 32", "RockShox", "XC 32"], "slabszy: RockShox XC 32 (napis)"], [["przod", "marzocchi 4X", "Marzocchi", "4X"], "slabszy: Marzocchi 4X (napis)"],
  ]) assert.equal(v(...a), want, JSON.stringify(a));
  for (const a of [["przod"], ["nie_widac"], ["przod", null, "RockShox", "Pike DJ"], ["przod", "ROCKSHOX", "RockShox", null], ["przod", "ROCKSHOX", "RockShox", "Pike DJ"], ["przod", "BOMBER", "Marzocchi", "Bomber"], ["przod", "marzocchi", "Marzocchi", "Bomber DJ"], ["przod", "FOX", "Fox", "36"], ["tyl", "ROCKSHOX", "RockShox", null], ["tyl", "PIKE"], ["przod", "MANITOU", "Manitou", null], ["przod", "LYRIK", "RockShox", "Lyrik"], ["przod", "DVO", "inna", "Diamond"],
    ["przod", "ROCKSHOX CHARGER", "RockShox", "Charger"], ["przod", "ROCKSHOX MAXLE", "RockShox", "Maxle"], ["przod", "FOX FLOAT FACTORY", "Fox", "Float Factory"], ["przod", "SOLO AIR", null, "Solo Air"],
    ["przod", "FOX 831", "Fox", "831"], ["przod", "marzocchi DJ", "Marzocchi", "DJ"], ["tyl", "ROCKSHOX PIKE DJ", "Manitou", "Pike DJ"], ["nie_widac", "ROCKSHOX PIKE DJ", "Manitou", "Pike DJ"], ["tyl", "LYRIK", null, "Lyrik"], ["tyl", "PIKEDJ", null, "Pike DJ"], ["tyl", "U-TURN", "Manitou", null], ["nie_widac", null, "Manitou", "Circus Expert"], ["nie_widac", "ABS+", "Manitou", null], ["tyl", "MANITOU MATTOC PRO", "Manitou", "Mattoc Pro"]]) assert.equal(v(...a), "nie_wiem", JSON.stringify(a)); // nazwa tłumika albo osi nie mówi, jaki to widelec
  assert.equal(F.forkAskVerdict(null).rodzaj, "nie_wiem");
});

await test("dowód na drogi widelec: napis ze zdjęć wystarcza; inny napis albo łuk z tyłu = słabszy; sprzeczność z opisem i „nie wiadomo” obejrzy człowiek", async () => {
  const weak = F.dirtWeakStockFork("Rose The Bruce 1"), stock = F.dirtStockFork("Rose The Bruce 2", ""), P = "RockShox Pike DJ";
  const w = (model, zrodlo, luk) => F.normalizeFork({ model, zrodlo, luk }), d = (fork, o = {}) => { const r = F.dirtForkDoubt(fork, o); return r ? `${r.id}${r.cut ? "!" : "?"}` : null; };
  const pike = { ask: ask("przod", "PIKE DJ", "RockShox", "Pike DJ") }, tyl = { ask: ask("tyl", null, "Manitou") }, recon = { ask: ask("przod", "ROCKSHOX RECON", "RockShox", "Recon") }, front = { ask: ask("przod") }, dark = { ask: ask("nie_widac") };
  for (const z of ["wyglad", "napis", "opis", "seryjny"]) { assert.equal(d(w(P, z), pike), null, z); assert.equal(d(w(P, z), tyl), "zdjecia!", z); assert.equal(d(w(P, z), recon), "zdjecia!", z); assert.equal(d(w(P, z, "tyl"), front), "niepewny?", z); assert.equal(d(w(P, z), dark), "niepewny?", z); }
  let r = F.dirtForkDoubt(w(P, "wyglad"), tyl); assert.deepEqual([r.model, r.zrodlo, r.why], ["Manitou Circus", "luk", "łuk goleni jest z tyłu, a tak ma tylko Manitou"]);
  r = F.dirtForkDoubt(w(P, "napis"), recon); assert.deepEqual([r.model, r.zrodlo, r.why], ["RockShox Recon", "napis", "na zdjęciu widać napis „ROCKSHOX RECON”"]);
  assert.match(F.dirtForkDoubt(w(P, "wyglad"), front).why, /^sprzedawca go nie podaje, a na zdjęciach nie widać nazwy$/); assert.match(F.dirtForkDoubt(w(P, "wyglad"), dark).why, /ani nazwy, ani łuku goleni/);
  // sprzedawca pisze „Pike DJ”
  const adText = "Dirtbike mit Pike DJ"; assert.equal(d(w(P, "opis"), { ...pike, adText }), null); assert.equal(d(w(P, "opis"), { ...front, adText }), null); r = F.dirtForkDoubt(w(P, "opis"), { ...recon, adText });
  assert.equal(r.cut, false); assert.equal(r.note, "sprzedawca podaje „RockShox Pike DJ”, ale na zdjęciu widać napis „ROCKSHOX RECON”");
  // seryjny Circus i seryjny Pike
  assert.equal(d(w(P, "wyglad"), { weak, ...pike }), null, "wymieniony na prawdziwego Pike"); assert.equal(d(w(P, "wyglad"), { weak, ...tyl }), "zdjecia!"); assert.equal(d(w(P, "wyglad"), { weak, ...front }), "niepewny?"); assert.equal(d(w(P, "wyglad"), { weak, ...dark }), "seryjny!");
  assert.equal(d(w(P, "seryjny"), { stock, ...front }), null); assert.equal(d(w(P, "seryjny"), { stock, ...dark }), null); assert.equal(d(w(P, "seryjny"), { stock, ...tyl }), "zdjecia!"); assert.equal(d(w(P, "seryjny", "tyl"), { stock, ...front }), null, "osobne pytanie wygrywa z polem z wyceny");
  // Bomber Z1 z wyceny, a na goleni „BOMBER DJ”; Circus Pro
  assert.equal(d(w("Marzocchi Bomber Z1", "wyglad"), { ask: ask("przod", "BOMBER DJ", "Marzocchi", "Bomber DJ") }), null); assert.equal(d(w("Marzocchi Bomber Z1", "wyglad"), front), "z1!");
  assert.equal(d(w("Manitou Circus Pro", "napis"), { ask: ask("tyl", "CIRCUS PRO", "Manitou", "Circus Pro") }), null); assert.equal(d(w("Manitou Circus Pro", "napis"), { ask: ask("tyl", "CIRCUS", "Manitou", "Circus") }), "zdjecia!");
  assert.equal(d(w("Manitou Circus Expert", "wyglad"), pike), null, "policzony tanio — nic do obcięcia");
});

await test("widelec w alercie: ze zdjęć, bez „sprawdź”; dopisek do polecenia mówi, które to pasmo; czy sprzedawca podaje widelec", async () => {
  const seen = F.withSeenFork(F.normalizeFork({ model: "RockShox (model nieznany)", zrodlo: "wyglad", lagi: "czarne" }), ask("przod", "PIKE DJ", "RockShox", "Pike DJ"));
  assert.deepEqual(seen, { model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false, lagi: "czarne", luk: "przod" }); assert.equal(F.forkNeedsCheck(seen), null); assert.equal(F.fmtFork(seen), "RockShox Pike DJ (napis na zdjęciu)");
  const tyl = F.withSeenFork(F.normalizeFork(null), ask("tyl")); assert.equal(F.forkNeedsCheck(tyl), null); assert.equal(F.fmtFork(tyl), "Manitou Circus (łuk goleni z tyłu, jak w Manitou)");
  const w0 = F.normalizeFork({ model: "RockShox", zrodlo: "napis" }); assert.equal(F.withSeenFork(w0, ask("przod")), w0, "nie wiadomo → zostaje wpis z wyceny");
  assert.match(F.forkAskNote(ask("przod", "PIKE DJ", "RockShox", "Pike DJ")), /^RockShox Pike DJ, napis „PIKE DJ” na zdj\. 3, łuk goleni z przodu \(zdj\. 2: poprzeczka nad oponą\)\. To pasmo „Pike DJ \/ Bomber DJ”: wpisz w "widelec" model RockShox Pike DJ z "zrodlo": "napis"$/);
  assert.match(F.forkAskNote(ask("tyl")), /To pasmo „słabszy widelec”, a nie „Pike DJ \/ Bomber DJ”: wpisz w "widelec" model Manitou Circus$/); assert.match(F.forkAskNote(ask("przod")), /^nazwy nie widać, .*nie wpisuj drogiego widelca tylko z wyglądu$/);
  assert.match(F.forkAskNote(ask("przod", "ROCKSHOX RECON", "RockShox", "Recon"), "RockShox Pike DJ"), /Sprzedawca pisze jednak „RockShox Pike DJ”: rozstrzygnij na zdjęciach/);
  for (const t of ["Gabel Manitou Circus Expert", "Pike DJ", "PikeDJ", "Marzocchi Bomber DJ", "Marzocchi Bomber Z1", "Bomber 55", "Fox 32", "Suntour Duro", "RST Dirt", "X-Fusion", "Rock Shox Recon", "Marzocchi Dirt Jumper 3", "Circus Comp"]) assert.equal(F.forkNamedAny(t), true, t);
  for (const [m, t] of [["Manitou Circus Pro", "Manitou Circus Expert, Pro Taper Lenker"], ["Manitou Circus Pro", "Manitou Circus Pro Taper Lenker"], ["Marzocchi Bomber DJ", "Marzocchi Bomber Dirt Jumper 3"], ["Fox 36 831", "Fox 32 (nicht wie 831)"], ["Fox 36 831", "Fox Griffe und keine 36 Speichen"]]) assert.equal(F.forkNamedIn(m, t), false, t);
  assert.equal(F.forkNamedIn("Fox 36 831", "Fox 36 831 Gabel"), true); assert.equal(F.forkNamedIn("Manitou Circus Pro", "Circus Comp Pro"), true);
  for (const t of ["keine billige Suntour oder RST Gabel", "nicht mehr die originale Manitou Circus Expert", "Cube Flying Circus", "Cube Flying Circus Pro", "RockShox Gabel", "Marzocchi Gabel", "Marzocchi Bomber Gabel", "Fox Griffe", "Dirtbike Gabel top", "", null]) assert.equal(F.forkNamedAny(t), false, String(t));
});

// ── 2. Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || ""), isRedo = (b) => promptOf(b).includes("WIDELEC ZE ZDJĘĆ — SPRAWDZONY OSOBNO");
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title)), nears = (st) => st.discord.filter(d => d.payload?.embeds && /granicy/i.test(JSON.stringify(d.payload.embeds[0])));
const A = { id: "6820000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const FAKTY = { rocznik: 2021, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2020–2022", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const PIKE = { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: "przod" }, CIRCUS = { model: "Manitou Circus", zrodlo: "wyglad" };
const dirt = (price, sale, widelec, o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "tak", cena_zakupu_eur: price, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - price - 70, fakty: FAKTY, dirt: { marka: "znana", wyglada_staro: false }, widelec, ...o }));
const LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a)), { imagesAttached: 3 });
const DESC = "Verkaufe mein Dirtbike, wurde kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const REDO_DJ = (price) => dirt(price, 900, { model: "Marzocchi Bomber DJ", zrodlo: "napis" });
// Jeden dirt w drugim przeglądzie; ai(b, n) dostaje kolejne zapytania o ten rower (n od 1)
const run = async ({ title, price, desc = DESC, ai, cfg = {}, test: t }, check) => {
  const C = { id: "6820000011", title, price }; let phase = 1, n = 0;
  const app = await openApp({ test: t, cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], nearWebhook: "https://discord.com/api/webhooks/3/z", groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: 3 }), groq: () => groqResp("dirt"), ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : ai(b, ++n), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("okazja z „Pike DJ” z wyglądu, na goleni czytelne „PIKE DJ”: jedno pytanie do Gemini, wynik w poleceniu weryfikacji, alert bez „sprawdź widelec”", async () => {
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ") : dirt(500, 980, PIKE) }, async (app, r, reqs) => {
    assert.deepEqual(reqs.map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : "analiza"), ["analiza", "widelec", "weryfikacja"]);
    const q = reqs[1]; assert.equal(q.provider, "cheapdev-openai"); assert.equal(q.apiKey, "cd-test"); assert.equal(q.generationConfig.reasoningEffort, "medium"); assert.equal(q.generationConfig.maxOutputTokens, 16000); assert.equal(q.imageUrls.length, 3); assert.equal(promptOf(q), F.forkQuestion(3)); assert.ok(!promptOf(q).includes("NS Decade"), "pytanie bez nazwy roweru");
    assert.match(promptOf(reqs[2]), /7c\. WIDELEC ZE ZDJĘĆ — sprawdzony osobno przez model, który czyta zdjęcia pewniej od Ciebie: RockShox Pike DJ, napis „PIKE DJ” na zdj\. 3, łuk goleni z przodu[^\n]*Przyjmij ten wynik przy wycenie\./);
    assert.equal(r.decyzja, "tak"); assert.deepEqual([r.widelec.model, r.widelec.zrodlo], ["RockShox Pike DJ", "napis"]); assert.ok(!/widel/.test(r.ostrzezenia || ""), r.ostrzezenia); assert.equal(deals(app.st).length, 1); assert.match(JSON.stringify(deals(app.st)[0].payload), /RockShox Pike DJ \(napis na zdjęciu\)/);
    await app.waitLog(/🔩 Widelec ze zdjęć \(Gemini 4 Helium\): RockShox Pike DJ, napis „PIKE DJ” na zdj\. 3, łuk goleni z przodu \(zdj\. 2: poprzeczka nad oponą\) — NS Decade 26 Dirt/); await app.waitLog(/💲 gemini-4-helium przez CheapDev \[widelec\]: wejście 9000 tok/);
  });
});

await test("okazja z „Pike DJ”, a łuk goleni z tyłu: powtórna analiza z Manitou, „nie”, bez weryfikacji i bez alertu", async () => {
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? LOOK("tyl", null, "Manitou", null, "goła opona, łuk za nią") : isRedo(b) ? dirt(500, 640, { model: "Manitou Circus", zrodlo: "wyglad" }, { decyzja: "nie" }) : dirt(500, 980, PIKE) }, async (app, r, reqs) => {
    assert.equal(reqs.length, 3); assert.ok(isRedo(reqs[2]) && !reqs.some(isVer)); assert.match(promptOf(reqs[2]), /Manitou Circus, łuk goleni z tyłu, jak w Manitou \(zdj\. 2: goła opona, łuk za nią\)\. To pasmo „słabszy widelec”/);
    assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 640); assert.deepEqual([r.widelec.model, r.widelec.zrodlo], ["Manitou Circus", "luk"]); assert.equal(deals(app.st).length, 0);
    await app.waitLog(/🔧 Na zdjęciach jest Manitou Circus, a wycena liczyła „RockShox Pike DJ” — powtarzam analizę z tym widelcem/);
  });
  // uparty model wyceny: program i tak liczy słabszy widelec
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? LOOK("tyl", "CIRCUS", "Manitou", "Circus") : dirt(500, 980, PIKE) }, async (app, r, reqs) => {
    assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 635); assert.ok(!reqs.some(isVer)); assert.match(r.ostrzezenia, /^widelec policzony jako słabszy: na zdjęciu widać napis „CIRCUS”/); assert.equal(r.widelec.model, "Manitou Circus");
  });
});

await test("„nie” z nierozpoznanym widelcem, a na zdjęciu „BOMBER DJ”: powtórna analiza, weryfikacja i okazja, której dotąd by nie było", async () => {
  await run({ title: "NS Decade 26 Dirt", price: 450, ai: (b) => isFork(b) ? LOOK("przod", "marzocchi BOMBER DJ", "Marzocchi", "Bomber DJ") : isRedo(b) || isVer(b) ? dirt(450, 900, { model: "Marzocchi Bomber DJ", zrodlo: "napis" }) : dirt(450, 560, { model: "nieznany", zrodlo: "nieznany" }, { decyzja: "nie" }) }, async (app, r, reqs) => {
    assert.deepEqual(reqs.map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza"), ["analiza", "widelec", "powtórka", "weryfikacja"]);
    assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); assert.equal(r.widelec.model, "Marzocchi Bomber DJ"); await app.waitLog(/🔧 Na zdjęciach jest Marzocchi Bomber DJ, a wycena liczyła „nierozpoznany widelec”/);
  });
});

await test("„Bomber Z1” z wyglądu albo „Pike DJ” policzony jak słabszy, a „nie”: też pytamy, bo prawdziwy widelec zmienia wycenę", async () => {
  for (const [w, sale] of [[{ model: "Marzocchi Bomber Z1", zrodlo: "wyglad" }, 560], [{ model: "Marzocchi Bomber DJ", zrodlo: "wyglad" }, 600]]) await run({ title: "NS Decade 26 Dirt", price: 450, ai: (b) => isFork(b) ? LOOK("przod", "BOMBERDJ", "Marzocchi", "Bomber DJ") : isRedo(b) || isVer(b) ? REDO_DJ(450) : dirt(450, sale, w, { decyzja: "nie" }) }, async (app, r, reqs) => { assert.equal(reqs.length, 4, w.model); assert.equal(r.decyzja, "tak", w.model); assert.equal(deals(app.st).length, 1); });
});

await test("STOP w trakcie powtórnej analizy: po wznowieniu bez nowej pierwszej analizy i bez drugiego pytania o widelec", async () => {
  const C = { id: "6820000012", title: "NS Decade 26 Dirt", price: 450 }; let phase = 1, held = true;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], groqClassifierKey: "gsk_test" }, world: { detail: () => ({ desc: DESC, images: 3 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
    ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : isFork(b) ? LOOK("przod", "BOMBER DJ", "Marzocchi", "Bomber DJ") : isRedo(b) ? (held ? { ...REDO_DJ(450), __delay: 20000 } : REDO_DJ(450)) : isVer(b) ? REDO_DJ(450) : dirt(450, 560, { model: "nieznany", zrodlo: "nieznany" }, { decyzja: "nie" }) } });
  try {
    const mine = () => app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)); await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => mine().some(isRedo), 30000, "powtórna analiza w toku"); await app.stop(); await app.waitStopped(); held = false; const before = mine().length; assert.equal(before, 3);
    await app.start(); await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja po wznowieniu");
    assert.deepEqual(mine().slice(before).map(b => isFork(b) ? "widelec" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza"), ["powtórka", "weryfikacja"]); await app.waitLog(/⏩ Wznawiam od weryfikacji/);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("bez pytania: sprzedawca podaje widelec (a z drogimi kołami, v6.89, też nie byłoby okazji); nawet z drogim nie byłoby okazji; „nie” mimo drogiego widelca; brak klucza CheapDev", async () => {
  const no = async (o, w, sale, d = "nie") => run({ title: "NS Decade 26 Dirt", ai: (b) => { assert.ok(!isFork(b), "pytanie o widelec"); return dirt(o.price, sale, w, { decyzja: d }); }, ...o }, async (app, r, reqs) => { assert.ok(!reqs.some(isFork)); assert.equal(await app.countLogs(/Widelec ze zdjęć/), 0); });
  await no({ price: 450, desc: `${DESC} Gabel: Manitou Circus Expert.` }, CIRCUS, 430); await no({ price: 800 }, CIRCUS, 600); await no({ price: 800 }, PIKE, 860);
  await run({ title: "NS Decade 26 Dirt", price: 500, cfg: { cheapdevKey: "" }, ai: () => dirt(500, 980, PIKE) }, async (app, r, reqs) => { assert.equal(reqs.length, 2); assert.match(promptOf(reqs[1]), /7c\. ŁUK GOLENI WIDELCA — sprawdź/); assert.equal(r.decyzja, "niepewne", "jak w v6.80"); });
});

await test("nazwy nie widać albo model dwa razy nie odpowiada → „niepewne” z powodem; za drugim razem odpowiada → okazja", async () => {
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? LOOK("przod") : dirt(500, 980, PIKE) }, async (app, r) => {
    assert.equal(r.decyzja, "niepewne"); assert.equal(r.powod_decyzji, "obejrzyj widelec: „RockShox Pike DJ” rozpoznała AI, ale sprzedawca go nie podaje, a na zdjęciach nie widać nazwy; ze słabszym zysk ~65€"); assert.equal(deals(app.st).length, 0);
  });
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? { __status: 502, __json: { error: { message: "fetch failed" } } } : dirt(500, 980, PIKE) }, async (app, r, reqs) => {
    assert.deepEqual(reqs.filter(isFork).map(b => b.model), ["gemini-4-helium", "gemini-4-hydrogen"], "za drugim razem inny model"); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /ale sprzedawca go nie podaje; ze słabszym/); await app.waitLog(/⚠️ Widelec ze zdjęć \(Gemini 4 Helium\): fetch failed — pytam Gemini 4 Hydrogen/); await app.waitLog(/⚠️ Widelec ze zdjęć \(Gemini 4 Hydrogen\): fetch failed — oceniam bez tego pytania/);
  });
  let k = 0;
  // po JSON-ie dopisane zdanie z klamrami czytamy bez powtórki; „{}” i odpowiedź z błędem to brak odpowiedzi
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? geminiResp(`${JSON.stringify(SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ"))}\nUwaga: {brak innych zdjęć}`, { imagesAttached: 3 }) : dirt(500, 980, PIKE) }, async (app, r, reqs) => { assert.equal(reqs.filter(isFork).length, 1); assert.equal(r.decyzja, "tak"); });
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? geminiResp(++k % 2 ? "{}" : '{"error": "nie mogę"}', { imagesAttached: 3 }) : dirt(500, 980, PIKE) }, async (app, r, reqs) => { assert.equal(reqs.filter(isFork).length, 2); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /ale sprzedawca go nie podaje; ze słabszym/); });
  k = 0;
  await run({ title: "NS Decade 26 Dirt", price: 500, ai: (b) => isFork(b) ? (++k === 1 ? geminiResp("nie wiem", { imagesAttached: 3 }) : LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ")) : dirt(500, 980, PIKE) }, async (app, r, reqs) => { assert.equal(k, 2); assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); });
});

await test("sprzedawca pisze „Pike DJ”, a na goleni „RECON”: weryfikacja ma to rozstrzygnąć, a zysk tylko z Pike → „niepewne” z obiema nazwami", async () => {
  await run({ title: "NS Decade 26 Dirt", price: 500, desc: `${DESC} Gabel: RockShox Pike DJ.`, ai: (b) => isFork(b) ? LOOK("przod", "ROCKSHOX RECON", "RockShox", "Recon") : dirt(500, 980, { model: "RockShox Pike DJ", zrodlo: "opis" }) }, async (app, r, reqs) => {
    assert.equal(reqs.length, 3, "bez powtórnej analizy"); assert.match(promptOf(reqs[2]), /7c\. WIDELEC ZE ZDJĘĆ[^\n]*Sprzedawca pisze jednak „RockShox Pike DJ”: rozstrzygnij na zdjęciach/); assert.ok(!/Przyjmij ten wynik przy wycenie/.test(promptOf(reqs[2])));
    assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^obejrzyj widelec: sprzedawca podaje „RockShox Pike DJ”, ale na zdjęciu widać napis „ROCKSHOX RECON”; ze słabszym zysk ~65€$/); assert.match(r.ostrzezenia, /^sprzedawca podaje „RockShox Pike DJ”, ale na zdjęciu widać napis/); assert.equal(deals(app.st).length, 0);
  });
});

await test("stary U-Turn pod naklejką Pike DJ, odczytany z lagi: „nie” i rower bez wartości; potwierdzony Pike odblokowuje „na granicy”", async () => {
  await run({ title: "Giant Dirtbike 26", price: 350, ai: (b) => isFork(b) ? LOOK("przod", "PIKE DJ, U-TURN", "RockShox", "Pike DJ") : dirt(350, 800, { model: "RockShox Pike DJ", zrodlo: "napis" }) }, async (app, r, reqs) => {
    assert.ok(!reqs.some(isVer)); assert.equal(r.decyzja, "nie"); assert.equal(r.bez_wartosci, true); assert.match(r.widelec.model, /U-Turn/); assert.equal(deals(app.st).length, 0); assert.equal(nears(app.st).length, 0);
  });
  await run({ title: "NS Decade Dirt schwarz", price: 620, ai: (b) => isFork(b) ? LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ") : dirt(620, 890, PIKE, { decyzja: "nie" }) }, async (app, r, reqs) => {
    assert.equal(reqs.length, 2, "analiza i pytanie, bez powtórki"); assert.equal(r.decyzja, "nie"); assert.equal(r.bez_wartosci, false); await app.waitUntil(() => nears(app.st).length === 1, 20000, "„na granicy”"); assert.match(JSON.stringify(nears(app.st)[0].payload), /RockShox Pike DJ \(napis na zdjęciu\)/);
  });
});

await test("próba z /api/proba: pytanie „widelec” idzie tym samym modelem i wraca z werdyktem, bez zapisywania wyników", async () => {
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" }, images = [1, 2].map(n => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/0${n}/0${n}aa?rule=$_59.AUTO`);
  const bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 }, jobs = [{ id: "11111110-2222-3333-4444-555555555555", lease: "66666666-7777-8888-9999-000000000000", kind: "zdjecia", pytanie: "widelec", images }];
  const app = await openApp({ cfg: { discordBot: BOT, cheapdevKey: "cd-test" }, world: { search: () => [], discord: bridge, replyJob: (n) => jobs[n - 1] || null, ai: () => LOOK("tył", "CIRCUS", "Manitou", "Circus") } });
  try {
    const done = () => app.st.discord.filter(b => b.action === "reply-done"); await app.waitUntil(() => done().length === 1, 20000, "wynik");
    const { reply } = done()[0], q = app.st.aiReqs.filter(b => !b.action)[0]; assert.equal(q.model, "gemini-4-helium"); assert.equal(promptOf(q), F.forkQuestion(2)); assert.deepEqual(q.imageUrls, images);
    assert.deepEqual(reply.werdykt, { rodzaj: "slabszy", model: "Manitou Circus", zrodlo: "napis" }); assert.match(reply.opis, /^Manitou Circus, napis „CIRCUS” na zdj\. 3, łuk goleni z tyłu/); assert.equal(reply.model, "gemini-4-helium"); assert.equal(reply.zdjec, 3); assert.equal(await app.ls("ddf_results"), null);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
