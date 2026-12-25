import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.83 (właściciel, 24.12.2026): o widelec pyta najpierw Helium, w razie błędu Hydrogen (testy w tests6820.mjs), a gdy ogłoszenie ma ponad 8 zdjęć i na pierwszych
// nie da się rozpoznać widelca, idzie drugie pytanie z kolejnymi zdjęciami („dodaj”). Dane w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const F = new Function(`${cut("// ==FORK_START==", "// ==FORK_END==")}\nreturn { normalizeForkAsk, mergeForkAsk, forkAskVerdict, fmtForkAsk, forkMaybePro, forkBrandOf, forkReadBrand, forkSelfClash, isHighDirtFork };`)();
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const SEEN = (luk, napis = null, marka = null, model = null, nr = 2) => ({ zdjecia: luk === "nie_widac" ? [] : [{ nr, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? nr : null, marka, model, skad: napis ? "napis" : "nie_wiem" });

await test("numery zdjęć jak w ogłoszeniu, choć model liczy każdą porcję od 1", async () => {
  const a = F.normalizeForkAsk(SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ", 8), [1, 2, 3, 4, 5, 6, 7, 12]); assert.equal(a.napisZdj, 12); assert.equal(a.gdzie, "zdj. 12: poprzeczka nad oponą");
  assert.equal(F.normalizeForkAsk(SEEN("przod", "PIKE DJ", null, null, 9), [8, 9]).napisZdj, null, "numer spoza porcji"); assert.equal(F.normalizeForkAsk(SEEN("przod", "PIKE DJ", null, null, 3)).napisZdj, 3);
});

await test("dwie porcje zdjęć: łuk z jednej, napis z drugiej; sprzeczne strony albo marki → nie wiadomo", async () => {
  const n = F.normalizeForkAsk, v = (a, b) => { const r = F.forkAskVerdict(F.mergeForkAsk(n(a, [1, 2, 3, 4, 5, 6, 7, 12]), n(b, [8, 9, 10, 11]))); return r.model ? `${r.rodzaj}: ${r.model}` : r.rodzaj; };
  assert.equal(v(SEEN("przod"), SEEN("nie_widac", "PIKE DJ", "RockShox", "Pike DJ")), "drogi: RockShox Pike DJ"); assert.equal(v(SEEN("przod", "ROCKSHOX", "RockShox"), SEEN("przod", "RECON", "RockShox", "Recon")), "slabszy: RockShox Recon");
  assert.equal(v(SEEN("nie_widac"), SEEN("tyl", null, "Manitou")), "slabszy: Manitou Circus"); assert.equal(v(SEEN("nie_widac"), SEEN("nie_widac")), "nie_wiem");
  assert.equal(v(SEEN("przod"), SEEN("tyl", null, "Manitou")), "nie_wiem", "łuk raz z przodu, raz z tyłu"); assert.equal(v(SEEN("nie_widac", "MARZOCCHI", "Marzocchi"), SEEN("nie_widac", "PIKE DJ", "RockShox", "Pike DJ")), "nie_wiem", "dwie marki");
  const m = F.mergeForkAsk(n(SEEN("przod", "ROCKSHOX", "RockShox")), n(SEEN("przod", "rockshox", "RockShox", null, 1), [9])); assert.equal(m.napis, "rockshox", "ten sam napis raz"); assert.equal(m.zdjec, 2); assert.equal(m.napisZdj, 9);
  assert.match(F.fmtForkAsk(F.mergeForkAsk(n(SEEN("przod")), n(SEEN("tyl")))), /^zdjęcia się nie zgadzają/);
  // przegląd (Gemini, 24.12.2026): „CIRCUS” to Manitou, więc nie pasuje do Pike; nazwa z napisu, a nie z domysłu; sprzeczny łuk w jednej porcji to nie dowód
  assert.equal(v(SEEN("nie_widac", "CIRCUS"), SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ")), "nie_wiem"); assert.equal(v(SEEN("przod", "ROCKSHOX", "RockShox", "Pike DJ"), SEEN("przod", "RECON", "RockShox")), "slabszy: RockShox RECON");
  const split = { zdjecia: [{ nr: 1, luk: "przod" }, { nr: 2, luk: "tyl" }], luk: "nie_widac" }; assert.equal(n(split).lukSprzeczny, true); assert.equal(v(split, SEEN("tyl", null, "Manitou")), "nie_wiem"); assert.equal(v(split, SEEN("tyl")), "nie_wiem"); assert.equal(v(split, SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ")), "drogi: RockShox Pike DJ", "napis zostaje dowodem");
  const two = F.mergeForkAsk(n(SEEN("przod", "ROCKSHOX", "RockShox")), n(SEEN("nie_widac", "PIKE DJ", "RockShox", "Pike DJ", 3), [8, 9, 10])); assert.equal(two.napis, "ROCKSHOX, PIKE DJ"); assert.equal(two.napisZdj, null, "dwa napisy z różnych zdjęć — bez numeru");
  // marka bez napisu to domysł: ustępuje napisowi z dalszych zdjęć i nie podważa łuku z tyłu
  assert.equal(v(SEEN("przod", null, "RockShox"), SEEN("nie_widac", "BOMBER DJ", "Marzocchi", "Bomber DJ")), "drogi: Marzocchi Bomber DJ"); assert.equal(v(SEEN("nie_widac", null, "Manitou", "Circus Pro"), SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ")), "drogi: RockShox Pike DJ");
  assert.equal(v(SEEN("tyl"), SEEN("nie_widac", null, "RockShox", "Recon")), "slabszy: Manitou Circus"); assert.equal(v(SEEN("tyl", null, "Manitou"), SEEN("nie_widac", "ROCKSHOX", "RockShox")), "nie_wiem", "łuk z tyłu, a napis RockShox"); assert.equal(v(SEEN("nie_widac", "831"), SEEN("nie_widac", "FOX 36", "Fox")), "drogi: Fox 36 831");
  // łuk przeczy napisowi w tej samej porcji → dalsze zdjęcia tego nie zmienią; „AIR” nie mówi, jaka to marka
  const askOf = (...a) => n(SEEN(...a)); assert.deepEqual([askOf("tyl", "PIKE DJ", "RockShox"), askOf("przod", "MANITOU CIRCUS PRO", "Manitou"), askOf("tyl", "MANITOU"), askOf("przod", "PIKE DJ"), askOf("przod", null, "Manitou"), askOf("nie_widac", "PIKE DJ", "Suntour"), askOf("nie_widac", "831", "Fox")].map(F.forkSelfClash), [true, true, false, false, false, true, false]);
  assert.equal(v(SEEN("tyl", "PIKE DJ", "RockShox", "Pike DJ"), split), "nie_wiem"); assert.equal(v(split, SEEN("przod", "MANITOU CIRCUS PRO", "Manitou", "Circus Pro")), "nie_wiem");
  assert.equal(v({ ...SEEN("przod", "AIR", "RockShox"), skad: "ksztalt" }, SEEN("przod", "FOX 36 831", "Fox", "36 831")), "drogi: Fox 36 831"); assert.equal(v(SEEN("przod", "15x110, Q-LOC", "Suntour"), SEEN("przod", "PIKE DJ", "RockShox", "Pike DJ")), "nie_wiem");
  assert.equal(n(SEEN("przod", null, "RockShox")).domysl, true); assert.equal(n(SEEN("przod", "RECON", "RockShox")).domysl, undefined); assert.equal(F.mergeForkAsk(askOf("przod", null, "RockShox"), askOf("nie_widac")).domysl, true); assert.equal(v(SEEN("przod", "MARZOCCHI BOMBER", "Marzocchi", "Bomber DJ"), SEEN("przod", "DJ 3", "Marzocchi")), "slabszy: Marzocchi DJ 3");
  assert.match(F.fmtForkAsk(n(split)), /łuk goleni raz z przodu, raz z tyłu$/); assert.match(F.fmtForkAsk(askOf("tyl", "PIKE DJ", "RockShox")), /^napis nie pasuje do łuku albo marki, napis „PIKE DJ”/);
});

await test("„CIRCUS” bez marki, model zgadnięty z kształtu i Manitou bez wersji", async () => {
  const v = (...a) => { const r = F.forkAskVerdict(F.normalizeForkAsk(SEEN(...a))); return r.model ? `${r.rodzaj}: ${r.model}` : r.rodzaj; };
  assert.equal(v("przod", "CIRCUS PRO", null, "Circus Pro"), "nie_wiem"); assert.equal(v("przod", "CIRCUS PRO", "RockShox"), "nie_wiem"); assert.equal(v("nie_widac", "CIRCUSPRO"), "drogi: Manitou Circus Pro"); assert.equal(v("nie_widac", "CIRCUS"), "slabszy: Manitou Circus");
  assert.equal(v("przod", "RECON", "RockShox", "Pike DJ"), "slabszy: RockShox RECON"); assert.equal(v("tyl", null, null, "Pike DJ"), "slabszy: Manitou Circus"); assert.equal(v("tyl", "MANITOU", "Manitou", "Circus Expert"), "slabszy: Manitou Circus", "„Expert” nikt nie przeczytał"); assert.equal(v("tyl", "MANITOU", "Manitou", "CircusPro"), "slabszy: Manitou Circus (bez napisu PRO)");
  // drugi przegląd (Gemini, 24.12.2026): nazwa słabszego widelca nigdy nie brzmi jak drogi, bo trafia do polecenia i do wyceny
  assert.equal(v("przod", "MARZOCCHI BOMBER, DJ 3", "Marzocchi", "Bomber DJ"), "slabszy: Marzocchi DJ 3"); assert.equal(v("przod", "PIKE 409", "RockShox", "Pike DJ"), "slabszy: RockShox Pike 409 (stary, nie Pike DJ)"); assert.equal(v("przod", "SR SUNTOUR", "Suntour", "Raidon"), "slabszy: Suntour"); assert.equal(v("przod", "SUNTOUR RAIDON", "Suntour", "Raidon"), "slabszy: Suntour Raidon"); assert.equal(v("przod", "RAIDON", "Suntour", "Raidon"), "slabszy: Suntour Raidon"); const from = (skad, ...a) => F.forkAskVerdict(F.normalizeForkAsk({ ...SEEN(...a), skad })); assert.equal(from("ksztalt", "przod", "AIR", "Suntour").rodzaj, "nie_wiem", "marka zgadnięta, a „AIR” jej nie potwierdza"); assert.equal(from("napis", "przod", "15x110, Q-LOC", "Suntour").model, "Suntour", "prawdziwa odpowiedź z próby: Q-LOC to oś Suntoura"); assert.equal(v("przod", "DIRT JUMPER 1"), "slabszy: Marzocchi DIRT JUMPER 1");
  for (const n of ["RockShox Pike 409 (stary, nie Pike DJ)", "Marzocchi DJ 3", "Manitou Circus (bez napisu PRO)"]) assert.equal(F.isHighDirtFork(n), false, n);
  assert.equal(v("tyl", "FLYING CIRCUS"), "slabszy: Manitou Circus"); assert.equal(v("tyl", "CUBE FLYING CIRCUS PRO"), "slabszy: Manitou Circus", "napis z ramy Cube to nie Circus Pro"); assert.equal(v("nie_widac", "FLYING CIRCUS", "Manitou"), "nie_wiem");
  assert.deepEqual(["PIKE DJ", "RECON", "BOMBER DJ", "FOX 36", "CIRCUS", "AIR", "831", "100 MM", null].map(F.forkReadBrand), ["RockShox", "RockShox", "Marzocchi", "Fox", "Manitou", null, null, null, null]);
  assert.deepEqual(["FLYING CIRCUS", "Flying-Circus", "CIRCUS EXPERT", "manitou"].map(F.forkBrandOf), [null, null, "Manitou", "Manitou"]);
  const p = (...a) => F.forkMaybePro(F.normalizeForkAsk(SEEN(...a))); assert.deepEqual([p("tyl"), p("tyl", "MANITOU", "Manitou"), p("tyl", "CIRCUS", "Manitou"), p("tyl", "CIRCUS EXPERT", "Manitou"), p("tyl", "SP, manitou, CIRCUS", "Manitou"), p("tyl", "CIRCUS PRO", "Manitou"), p("przod", "RECON", "RockShox"), p("przod")], [true, true, true, false, false, false, false, false]);
});

// ── Aplikacja ──
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || ""), isRedo = (b) => promptOf(b).includes("WIDELEC ZE ZDJĘĆ — SPRAWDZONY OSOBNO");
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`), nrs = (b) => b.imageUrls.map(u => Number(u.match(/1234567(\d+)-/)[1]));
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const A = { id: "6830000001", title: "Canyon Torque AL alt", price: 1000 };
const FAKTY = { rocznik: 2021, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2020–2022", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const PIKE = { model: "RockShox Pike DJ", zrodlo: "wyglad", luk: "przod" };
const dirt = (price, sale, widelec, o = {}) => geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "tak", cena_zakupu_eur: price, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - price - 70, fakty: FAKTY, dirt: { marka: "znana", wyglada_staro: false }, widelec, ...o }));
const LOOK = (...a) => geminiResp(JSON.stringify(SEEN(...a)), { imagesAttached: "wszystkie" });
const att = (b, r) => r?.imagesAttached === "wszystkie" ? { ...r, imagesAttached: b.imageUrls.length } : r; // serwer podaje, ile zdjęć naprawdę dołączył
const DESC = "Verkaufe mein Dirtbike, wurde kaum gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const run = async ({ title = "NS Decade 26 Dirt", price = 500, images = 12, desc = DESC, fork, ai = () => dirt(500, 980, PIKE) }, check) => {
  const C = { id: "6830000011", title, price }; let phase = 1, f = 0;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], groqClassifierKey: "gsk_test" },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: id === C.id ? images : 2 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
      ai: (b) => b.action ? {} : ofTitle(b, A.title) ? geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 })) : isFork(b) ? att(b, fork(++f, b)) : ai(b) } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty();
    await check(app, JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === C.id).analysis, app.st.aiReqs.filter(isFork), app.st.aiReqs.filter(b => !b.action && !isFork(b) && !ofTitle(b, A.title)));
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("12 zdjęć, nazwy nie widać na pierwszych: drugie pytanie z czterema pozostałymi, napis z dziesiątego zdjęcia potwierdza Pike", async () => {
  await run({ fork: (n) => n === 1 ? LOOK("przod") : LOOK("nie_widac", "PIKE DJ", "RockShox", "Pike DJ", 3) }, async (app, r, q, rest) => {
    assert.deepEqual(q.map(nrs), [[1, 2, 3, 4, 5, 6, 7, 12], [8, 9, 10, 11]]); assert.match(promptOf(q[1]), /^Na zdjęciach \(4\) jest rower/);
    assert.equal(r.decyzja, "tak"); assert.deepEqual([r.widelec.model, r.widelec.zrodlo], ["RockShox Pike DJ", "napis"]); assert.equal(deals(app.st).length, 1);
    assert.match(promptOf(rest.find(isVer)), /7c\. WIDELEC ZE ZDJĘĆ[^\n]*RockShox Pike DJ, napis „PIKE DJ” na zdj\. 10, łuk goleni z przodu \(zdj\. 2:/);
    await app.waitLog(/🔩 Widelca nie da się rozpoznać na 8 zdjęciach — pytam o kolejne \(4\) — NS Decade 26 Dirt/);
  });
});

await test("20 zdjęć i nigdzie nie widać: trzy pytania (8 + 8 + 4) i „niepewne”; na dalszych zdjęciach Manitou → liczony słabszy", async () => {
  await run({ images: 20, fork: () => LOOK("przod") }, async (app, r, q) => {
    assert.deepEqual(q.map(b => b.imageUrls.length), [8, 8, 4]); assert.equal(new Set(q.flatMap(nrs)).size, 20, "każde zdjęcie raz"); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /a na zdjęciach nie widać nazwy/);
  });
  await run({ fork: (n) => n === 1 ? LOOK("nie_widac") : LOOK("tyl", null, "Manitou"), ai: (b) => isRedo(b) ? dirt(500, 640, { model: "Manitou Circus", zrodlo: "wyglad" }, { decyzja: "nie" }) : dirt(500, 980, PIKE) }, async (app, r, q, rest) => {
    assert.equal(q.length, 2); assert.ok(rest.some(isRedo) && !rest.some(isVer)); assert.equal(r.decyzja, "nie"); assert.equal(r.widelec.model, "Manitou Circus"); assert.equal(deals(app.st).length, 0);
  });
});

await test("Manitou bez wersji na pierwszych zdjęciach, „CIRCUS PRO” na dziesiątym: drogi widelec; model z seryjnym Expertem nie pyta dalej", async () => {
  await run({ fork: (n) => n === 1 ? LOOK("tyl", "MANITOU", "Manitou") : LOOK("tyl", "CIRCUS PRO", "Manitou", "Circus Pro", 3), ai: () => dirt(500, 980, { model: "Manitou Circus Pro", zrodlo: "wyglad", luk: "tyl" }) }, async (app, r, q) => {
    assert.equal(q.length, 2); assert.equal(r.decyzja, "tak"); assert.equal(r.widelec.model, "Manitou Circus Pro"); assert.equal(deals(app.st).length, 1); await app.waitLog(/🔩 Wersji Manitou nie widać na 8 zdjęciach — pytam o kolejne \(4\)/);
  });
  await run({ title: "Rose The Bruce 1 silber", desc: `${DESC} Gabel wurde getauscht gegen eine bessere.`, fork: () => LOOK("tyl", "MANITOU", "Manitou"), ai: (b) => isRedo(b) ? dirt(500, 640, { model: "Manitou Circus", zrodlo: "wyglad" }, { decyzja: "nie" }) : dirt(300, 980, PIKE), price: 300 }, async (app, r, q) => { assert.equal(q.length, 2, "wymieniony widelec: fabryczny Expert nic nie znaczy"); });
  await run({ title: "Rose The Bruce 1 silber", fork: () => LOOK("tyl", "MANITOU", "Manitou"), ai: (b) => isRedo(b) ? dirt(500, 640, { model: "Manitou Circus", zrodlo: "wyglad" }, { decyzja: "nie" }) : dirt(300, 980, PIKE) , price: 300 }, async (app, r, q) => { assert.equal(q.length, 1); });
});

await test("powtórna analiza się nie udaje: „nie” z drogim widelcem na zdjęciach idzie do „niepewnych”, a nie znika", async () => {
  await run({ price: 450, images: 3, fork: () => LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ"), ai: (b) => isRedo(b) ? { __status: 500, __json: { error: { message: "Internal error" } } } : dirt(450, 560, { model: "nieznany", zrodlo: "nieznany" }, { decyzja: "nie" }) }, async (app, r) => {
    assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /^na zdjęciach jest RockShox Pike DJ, a wycena liczyła słabszy widelec$/); assert.equal(r.widelec.model, "RockShox Pike DJ"); assert.equal(deals(app.st).length, 0);
  });
});

await test("STOP w trakcie drugiego pytania: po wznowieniu tylko dalsze zdjęcia, pierwsze pytanie nie idzie drugi raz", async () => {
  const C = { id: "6830000031", title: "NS Decade 26 Dirt", price: 500 }; let phase = 1, held = true;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], groqClassifierKey: "gsk_test" }, world: { detail: (id) => ({ desc: DESC, images: id === C.id ? 12 : 2 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
    ai: (b) => b.action ? {} : ofTitle(b, A.title) ? geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 })) : !isFork(b) ? dirt(500, 980, PIKE) : att(b, b.imageUrls.length === 8 ? LOOK("przod") : held ? { ...LOOK("przod"), __delay: 20000 } : LOOK("nie_widac", "PIKE DJ", "RockShox", "Pike DJ", 3)) } });
  try {
    const forks = () => app.st.aiReqs.filter(isFork).map(b => b.imageUrls.length); await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => forks().length === 2, 30000, "drugie pytanie w toku"); await app.stop(); await app.waitStopped(); held = false; await app.start(); await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja po wznowieniu");
    assert.deepEqual(forks(), [8, 4, 4]); assert.equal(app.st.aiReqs.filter(b => !b.action && !isFork(b) && !isVer(b) && !ofTitle(b, A.title)).length, 1, "pierwsza analiza raz");
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("STOP po pierwszej porcji, a CheapDev dostał przerwę przez inny rower: po wznowieniu liczy się to, co już odczytane", async () => {
  const B = { id: "6830000041", title: "NS Decade 26 Dirt", price: 500, loc: "11115 Ort1" }, C = { id: "6830000042", title: "Dartmoor Two6Player", price: 520, loc: "12115 Ort2" }; let phase = 1;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], groqClassifierKey: "gsk_test" },
    world: { detail: (id) => ({ desc: `${DESC} Eigene Beschreibung zu Rad ${id}.`, seller: id.slice(-6), imgSet: id === B.id ? "a1" : "b2", images: id === B.id ? 12 : 3 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? (phase >= 2 ? [A, B, C] : [A]) : [],
      ai: (b) => b.action ? {} : ofTitle(b, A.title) ? geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 })) : isRedo(b) ? dirt(500, 640, { model: "Manitou Circus", zrodlo: "wyglad" }, { decyzja: "nie" }) : !isFork(b) ? dirt(500, 980, PIKE)
        : b.imageUrls.length === 8 ? att(b, LOOK("tyl", "MANITOU", "Manitou")) : b.imageUrls.length === 4 ? { ...att(b, LOOK("tyl")), __delay: 25000 } : { __delay: 1500, __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } } } });
  try {
    const forks = () => app.st.aiReqs.filter(isFork).map(b => b.imageUrls.length).sort().join(); await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitLog(/⏸ Widelec ze zdjęć: CheapDev nie odpowiada/, 40000); assert.equal(forks(), "3,3,4,8"); await app.stop(); await app.waitStopped(); await app.start();
    await app.waitLog(/ℹ️ Widelec ze zdjęć: CheapDev ma przerwę — oceniam z tym, co widać na pierwszych zdjęciach — NS Decade 26 Dirt/, 40000);
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === B.id), 40000, "wynik"); const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === B.id).analysis;
    assert.equal(r.decyzja, "nie"); assert.equal(r.widelec.model, "Manitou Circus"); assert.equal(forks(), "3,3,4,8", "bez nowego pytania");
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("jedno pytanie wystarcza: widelec rozpoznany od razu, sprzedawca podaje Pike, model ma go z fabryki albo zdjęć jest najwyżej 8", async () => {
  const one = (o) => run({ fork: () => LOOK("przod"), ...o }, async (app, r, q) => { assert.equal(q.length, 1, JSON.stringify(o)); assert.equal(await app.countLogs(/pytam o kolejne/), 0); assert.equal(r.decyzja, o.want || "tak"); });
  await one({ fork: () => LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ") }); await one({ desc: `${DESC} Gabel: RockShox Pike DJ.`, ai: () => dirt(500, 980, { model: "RockShox Pike DJ", zrodlo: "opis" }) }); await one({ title: "Rose The Bruce 2" }); await one({ images: 8, want: "niepewne" });
});

await test("CheapDev pobrał tylko część zdjęć: napis się liczy, ale bez numeru zdjęcia, bo nie wiadomo, które to były", async () => {
  await run({ images: 8, fork: () => ({ ...LOOK("przod", "PIKE DJ", "RockShox", "Pike DJ", 3), imagesAttached: 4 }) }, async (app, r, q, rest) => {
    assert.equal(q.length, 1); assert.equal(r.decyzja, "tak"); const v = promptOf(rest.find(isVer)).match(/7c\. WIDELEC ZE ZDJĘĆ[^\n]*/)[0]; assert.match(v, /RockShox Pike DJ, napis „PIKE DJ”/); assert.doesNotMatch(v, /zdj\. \d/);
  });
});

await test("drugie pytanie bez odpowiedzi: zostaje wynik z pierwszych zdjęć, a rower idzie do „niepewnych”", async () => {
  await run({ fork: (n) => n === 1 ? LOOK("przod") : { __status: 502, __json: { error: { message: "fetch failed" } } } }, async (app, r, q) => {
    assert.deepEqual(q.map(b => b.model), ["gemini-4-helium", "gemini-4-helium", "gemini-4-hydrogen"]); assert.equal(r.decyzja, "niepewne"); assert.match(r.powod_decyzji, /a na zdjęciach nie widać nazwy/);
  });
});

await test("„nie” z nierozpoznanym widelcem: „BOMBER DJ” dopiero na dalszych zdjęciach też daje okazję", async () => {
  await run({ price: 450, fork: (n) => n === 1 ? LOOK("nie_widac") : LOOK("przod", "BOMBER DJ", "Marzocchi", "Bomber DJ", 1), ai: (b) => isRedo(b) || isVer(b) ? dirt(450, 900, { model: "Marzocchi Bomber DJ", zrodlo: "napis" }) : dirt(450, 560, { model: "nieznany", zrodlo: "nieznany" }, { decyzja: "nie" }) }, async (app, r, q) => {
    assert.equal(q.length, 2); assert.equal(r.decyzja, "tak"); assert.equal(deals(app.st).length, 1); await app.waitLog(/🔩 Widelec ze zdjęć \(Gemini 4 Helium\): Marzocchi Bomber DJ, napis „BOMBER DJ” na zdj\. 8/);
  });
});

await test("CheapDev nie działa: po błędzie obu modeli następny dirt nie czeka na pytanie; zwykła wycena i weryfikacja idą dalej", async () => {
  const D = [{ id: "6830000021", title: "NS Decade 26 Dirt rot", price: 500 }, { id: "6830000022", title: "NS Decade 26 Dirt blau", price: 510 }]; let phase = 1;
  const app = await openApp({ cfg: { cheapdevKey: "cd-test", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [45, 35, 35, 35], groqClassifierKey: "gsk_test", aiParallel: 1 },
    world: { detail: () => ({ desc: DESC, images: 3 }), groq: () => groqResp("dirt"), search: (k) => k === "torque" ? [A, ...D.slice(0, phase - 1)] : [],
      ai: (b) => b.action ? {} : ofTitle(b, A.title) ? geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 })) : isFork(b) ? { __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } } : dirt(500, 980, PIKE) } });
  try {
    const got = (id) => app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === id), 40000, `wynik ${id}`), forks = () => app.st.aiReqs.filter(isFork).length;
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await got(D[0].id); assert.equal(forks(), 2); await app.waitLog(/⏸ Widelec ze zdjęć: CheapDev nie odpowiada — przez 10 min oceniam dirty bez tego pytania/);
    phase = 3; await got(D[1].id); await app.waitQueueEmpty(); assert.equal(forks(), 2, "drugi rower bez pytania"); await app.waitLog(/ℹ️ Widelec ze zdjęć: CheapDev ma przerwę — oceniam bez tego pytania — NS Decade 26 Dirt blau/);
    for (const d of D) { const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === d.id).analysis; assert.equal(r.decyzja, "niepewne", d.title); assert.match(r.powod_decyzji, /^obejrzyj widelec: „RockShox Pike DJ” rozpoznała AI, ale sprzedawca go nie podaje/); }
    assert.equal(app.st.aiReqs.filter(isVer).length, 2, "weryfikacja obu rowerów");
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
