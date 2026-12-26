import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { homeText } from "../lib/scanner-interactions.mjs";
// v6.86 (decyzje właściciela 25.12.2026): e-MTB bez podanego silnika i baterii nie idzie już do „niepewnych” — silnik i bateria są czytane z opisu,
// ze zdjęć i z modelu, a gdy dalej nie wiadomo, decydują liczby, jest ostrzeżenie i pytanie do sprzedawcy. Gemini 4 Helium do wyboru w weryfikacji
// (zapas: Qwen), ale ustawiony zostaje Qwen. Dane w testach są zmyślone.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const block = (n) => src.slice(src.indexOf(`// ==${n}_START==`), src.indexOf(`// ==${n}_END==`));
const S = new Function(`${block("SELLER")}\nreturn { normalizeEmtbDrive, driveText, emtbDriveWarn, driveOnlyDoubt, driveAdTrouble, sellerQuestion };`)();
const KB = JSON.parse(block("KB").replace(/^[\s\S]*?const KB = /, "").replace(/;\s*$/, ""));
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const hop = (b) => `${b.relay || (b.provider === "cheapdev-openai" ? "cheapdev" : "anthropic")}:${b.model}`;
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const fieldsOf = (d) => Object.fromEntries(d.payload.embeds[0].fields.map(x => [x.name, x.value]));
const QWEN = "qwen3.8-max", SOL = "gpt-6.2-sol", DS = "deepseek-v4.1-flash", HEL = "gemini-4-helium";
const A = { id: "6000000001", title: "Canyon Torque AL alt", price: 1000 };
const RM = (ver = QWEN) => ({ apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "", ver: "" } });
const RELAY = { geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test", cheapdevKey: "cd-test", relayModels: RM(), relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"] };
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const twoPhase = async ({ cards, cfg = {}, world = {}, testCfg }, check) => {
  let phase = 1;
  const NO = geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
  const app = await openApp({ cfg: { ...RELAY, groqClassifierKey: "gsk_x", excludeElektryk: false, nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], nearWebhook: "https://discord.com/api/webhooks/3/z", ...cfg },
    world: { ...world, ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO : world.ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); }
  finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const resOf = async (app, id) => {
  await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === id), 40000, "wynik analizy");
  await app.waitQueueEmpty();
  return JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === id).analysis;
};
const EF = { rocznik: 2019, rocznik_zrodlo: "oszacowany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const DESC = "Verkaufe mein E-Bike Fully, Größe L, Bremse hinten muss entlüftet werden, sonst fährt es gut. Ladegerät ist dabei. Abholung in Berlin.";
const H = { id: "6000000086", title: "Haibike AllMtn 6.0 Torque Test", price: 700 };
const SHOCK = { jest: "tak", gdzie: "zdj. 1: pod rurą górną" };
const NIC = { silnik: "nieznany", bateria_wh: null, zrodlo: "nieznane" }, YAM = { silnik: "Yamaha PW-X, 80 Nm", bateria_wh: 500, zrodlo: "model" };
const eb = (o = {}) => geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", hardtail: false, cena_zakupu_eur: 700, szacowana_sprzedaz_eur: 1290, przewidywany_zysk: 520, fakty: EF, tylny_amortyzator: SHOCK, naped_e: YAM, ...o }));
const WHY = "Baza: AllMtn 2019 [słabe dopasowanie] dolna; brak silnika i baterii w opisie → reguła e-MTB: niepewne.";
const DOUBT = { decyzja: "niepewne", niepewne_kategoria: "za_malo_opisu", powod_decyzji: WHY };
const world = (ai) => ({ detail: () => ({ desc: DESC, images: 6 }), groq: () => groqResp("elektryk_gorski"), ai });

// ── 1. Funkcje ──
await test("silnik i bateria z odpowiedzi AI: nazwa bez momentu, pojemność także z ogłoszenia, „nieznany” i bzdury → brak", () => {
  const n = (d, t) => S.normalizeEmtbDrive(d, t);
  assert.deepEqual(n(YAM), { silnik: "Yamaha PW-X", bateria_wh: 500, zrodlo: "model" });
  assert.equal(S.driveText(n(YAM)), "Yamaha PW-X, 500 Wh (z modelu)");
  assert.equal(S.driveText(n({ silnik: "Bosch Performance CX gen.4 (BES2), 75/85 Nm", bateria_wh: "625 Wh", zrodlo: "zdjecie" })), "Bosch Performance CX gen.4 (BES2), 625 Wh (ze zdjęć)");
  assert.deepEqual(n(NIC), { silnik: null, bateria_wh: null, zrodlo: null }); assert.equal(S.driveText(n(NIC)), "");
  assert.deepEqual(n(NIC, "Akku 625Wh, top"), { silnik: null, bateria_wh: 625, zrodlo: "opis" }, "pojemność z ogłoszenia nie może wyjść jako nieznana");
  assert.equal(n({ silnik: "Yamaha XDURO (PW-X/PW-X2/PW-X3, model nieczytelny)", zrodlo: "zdjecie" }).silnik, "Yamaha XDURO", "długi dopisek nie idzie do alertu");
  assert.equal(S.driveText(n({ silnik: "Yamaha PW-X (szacowany z modelu)", bateria_wh: 500, zrodlo: "model" })), "Yamaha PW-X, 500 Wh (z modelu)"); assert.equal(n({ silnik: "Bosch CX (gen. 4)" }).silnik, "Bosch CX (gen. 4)");
  assert.equal(n({ silnik: "Bosch Performance Line CX Gen 4 Smart System" }).silnik, "Bosch Performance Line CX Gen 4 Smart");
  assert.equal(n({ silnik: "Bosch", bateria_wh: "500–625 Wh" }).bateria_wh, null, "zakres to nie pojemność"); assert.equal(n({ silnik: "Bosch" }, "500 Wh oder 625 Wh").bateria_wh, null); assert.equal(n({ silnik: "Bosch" }, "625Wh Akku, 625 Wh").bateria_wh, 625);
  for (const x of ["brak", "Brak danych", "nie podano", "null", "?", "", null]) assert.equal(n({ silnik: x, bateria_wh: 90 }).silnik, null, String(x));
  for (const x of [null, undefined, "Bosch", 5, ["Bosch"]]) assert.equal(n(x, "500 Wh"), null);
  assert.equal(S.emtbDriveWarn(n(YAM)), null); assert.equal(S.emtbDriveWarn(null), null, "starsza odpowiedź bez pola niczego nie zmienia");
  assert.equal(S.emtbDriveWarn(n(NIC)), "nieznany silnik i bateria, zapytaj sprzedawcę");
  assert.equal(S.emtbDriveWarn(n({ silnik: "Bosch" })), "nieznana pojemność baterii, zapytaj sprzedawcę"); assert.equal(S.emtbDriveWarn(n({ bateria_wh: 500 })), "nieznany silnik, zapytaj sprzedawcę");
});

await test("wątpliwość tylko o silnik albo baterię — tak; usterka, brak baterii i każdy inny powód zostają „niepewne”", () => {
  for (const t of [WHY, "Baza: AllMtn 2019 [słabe dopasowanie], nie podano silnika", "e-MTB: nieznana pojemność baterii i stan silnika, skąpy opis, cena niewiarygodnie niska", "Nieznany silnik i pojemność baterii",
    "Sprzedawca nie podaje silnika ani baterii", "brak danych o silniku, baterii i przebiegu", "Brak informacji o modelu silnika i pojemności baterii", "bateria nieznana, wycena od dolnej granicy", "nieznana bateria (500 czy 625 Wh)",
    "Nie podano pojemności baterii, stan baterii nieznany", "nieznany model silnika i baterii", "brak modelu silnika i pojemności baterii", "Silnik i bateria nie są podane w opisie", "Nie da się ustalić silnika ani baterii",
    "nieznany silnik i bateria, możliwe uszkodzenie lub kradzież", "Silnik nie został podany, cena podejrzanie niska", "Brak informacji o silniku i baterii, rocznik oszacowany", "brak rocznika, brak danych o silniku i baterii", "brak silnika, baterii i przebiegu w opisie"])
    assert.equal(S.driveOnlyDoubt(t, DESC, null), true, t);
  for (const t of ["brak baterii", "nieznany silnik, brak baterii", "nieznany silnik i brak akumulatora", "na zdjęciu brak baterii", "nieznany silnik, na zdjęciu brak akumulatora", "na zdjęciach brak silnika, nie podano baterii",
    "silnik nie działa, nie podano kodu", "nieznany silnik, błąd silnika", "nieznany silnik, uszkodzenie silnika", "nieznany silnik, bateria nie trzyma", "nieznany silnik, bateria padła", "nieznany silnik, niesprawne wspomaganie", "silnik nietestowany, nie podano modelu", "bateria do wymiany, nieznana pojemność",
    "nie wiadomo, czy bateria jest w zestawie", "nie wiadomo, czy to e-bike czy zwykły rower, brak danych o silniku", "nie wiadomo, czy rower ma silnik",
    "nieznany model roweru, brak danych o silniku", "Brak danych o modelu roweru i silniku", "nieznany silnik; nie rozpoznano modelu roweru", "nieznana marka, brak danych o baterii", "Baza: nieznany model; brak silnika i baterii w opisie", "Baza: blisko progu; brak silnika i baterii w opisie",
    "brak danych o silniku i stanie roweru", "nieznany silnik; brak informacji o stanie technicznym silnika i roweru", "nieznany silnik; brak informacji o stanie napędu i ramy", "brak danych o osprzęcie i silniku", "opis nie mówi nic o stanie/wyposażeniu",
    "zysk blisko progu, nieznana bateria", "możliwy hardtail, nieznany silnik", "nieznany silnik, brak tylnego amortyzatora", "nieznany silnik, brak też baterii", "nieznany silnik, brak ładowarki i baterii", "brak baterii i nie podano silnika w opisie", "nieznany silnik, kondycja baterii 40%", "nieznany silnik, możliwe uszkodzenie silnika", "Baza: pęknięta rama, brak danych o silniku",
    "Baza: możliwy hardtail; brak danych o silniku i baterii", "Baza: nie rozpoznano modelu; brak danych o silniku", "Baza: na granicy opłacalności; nie podano silnika", "pęknięta rama, nieznany silnik", "nieznany silnik, pękła rama", "nieznany silnik; widoczne uszkodzenie ramy", "niejasny rok produkcji", "niepewne", "", null])
    assert.equal(S.driveOnlyDoubt(t, DESC, null), false, String(t));
});

await test("sprzedawca pisze, że nie ma baterii albo silnik nie działa, a AI tego nie policzyła → zostaje „niepewne”; policzona naprawa musi dotyczyć tej części", () => {
  const R = (...ids) => ({ items: ids.map(id => ({ id })) });
  for (const t of ["E-Bike ohne Akku", "ohne 500Wh Akku", "ohne Bosch-Akku", "ohne Rahmenakku", "Akku: fehlt", "Akku ist leider nicht mehr dabei", "Akku tiefentladen", "defekter Akku", "kein Akku vorhanden", "Akku lädt nicht mehr", "Akku, leider defekt", "Akku hält nicht lange", "ohne den originalen Bosch 500 Wh Akku", "Motor läuft nicht", "Motor ungetestet", "Motor wurde nicht getestet", "Mittelmotor defekt"]) {
    assert.equal(S.driveAdTrouble(t, null), true, t); assert.equal(S.driveOnlyDoubt(WHY, t, R("opony")), false, t);
  }
  for (const t of [DESC, "Akku 500 Wh top, Motor läuft super", "kein Motorschaden, Akku top", "Akku wurde 2023 erneuert", "Motor und Akku einwandfrei", "Akku hält noch 80 km, Bremse defekt", "Akku voll funktionsfähig", "ohne Mängel, Motor leise", "Kein Defekt am Motor", "Keine Mängel am Akku", "Defekte Bremse und Akku top",
    "Motor läuft super, wird nicht mehr genutzt.", "Akku ist super, nicht mit Hochdruckreiniger gewaschen.", "Akku ist nicht kaputt", "Akku nie tiefentladen", "Akku top, Ladegerät fehlt", "Akku 500 Wh, Reifen leer"]) assert.equal(S.driveAdTrouble(t, null), false, t);
  assert.equal(S.driveOnlyDoubt(WHY, "E-Bike ohne Akku", R("bateria_stara")), true);
  assert.equal(S.driveAdTrouble("Motor defekt und ohne Akku", R("silnik_nie_dziala")), true, "bateria nie jest policzona"); assert.equal(S.driveAdTrouble("Motor defekt und ohne Akku", R("silnik_nie_dziala", "bateria_stara")), false);
});

await test("pytanie do sprzedawcy: o to, czego nie wiadomo, bez pytania o stan baterii, gdy sam go opisuje; reszta jak dotąd", () => {
  const q = (drive, text = DESC, o = {}) => S.sellerQuestion({ text, typ: "elektryk_gorski", drive: drive && S.normalizeEmtbDrive(drive, text), ...o });
  assert.equal(q(NIC), "Welcher Motor und welcher Akku sind verbaut, und wie gut hält der Akku noch?"); assert.equal(q(NIC, "Haibike, Akku top"), "Welcher Motor und welcher Akku sind verbaut?");
  assert.equal(q({ silnik: "Bosch CX" }), "Wie viel Wh hat der Akku, und wie gut hält er noch?"); assert.equal(q({ silnik: "Bosch CX" }, "Akku top, 2000 km gelaufen"), "Wie viel Wh hat der Akku?");
  assert.equal(q({ bateria_wh: 500 }), "Welcher Motor ist verbaut, und wie gut hält der Akku noch?"); assert.equal(q({ bateria_wh: 500 }, "Akku vor 2 Monaten neu, SoH 98%, schafft 90 km."), "Welcher Motor ist verbaut?");
  const usual = "Wie viele Kilometer hat das Rad, und wie gut hält der Akku?";
  assert.equal(q(YAM), usual); assert.equal(q(null), usual); assert.equal(q(undefined), usual);
  for (const t of ["E-Bike ohne Akku", "ohne 500Wh Akku", "Akku ist leider nicht mehr dabei"]) assert.ok(!/Welcher|Wie viel Wh/.test(q(NIC, t)), t);
  assert.ok(!/Welcher|Wie viel Wh/.test(q(NIC, DESC, { naprawy: { items: [{ id: "bateria_stara", zrodlo: "opis" }] } })));
  assert.match(q(NIC, DESC, { naprawy: { items: [{ id: "silnik_nie_dziala" }] } }), /Fehlercode/, "niesprawny silnik ma swoje pytanie");
  assert.equal(S.sellerQuestion({ text: "Rad", typ: "full", id: "1", drive: S.normalizeEmtbDrive(NIC) }), S.sellerQuestion({ text: "Rad", typ: "full", id: "1" }), "tylko e-MTB");
});

await test("baza: przy nieznanym silniku nie ma już „oznacz niepewne”, ceny bez zmian; reszta zasad e-MTB została", () => {
  const line = KB.core.split("\n").find(l => /^- E-MTB: /.test(l));
  assert.match(line, /z opisu, ze zdjęć i z modelu/); assert.match(line, /NIE jest powodem do "niepewne" ani "nie": decydują liczby/); assert.match(line, /wyceń od dolnej granicy pasma/);
  assert.match(line, /Przebieg licznika nie zastępuje raportu stanu baterii; nie łącz baterii 500 \/ 625 \/ 750 Wh w jednej cenie\.$/);
  const all = [KB.core, ...Object.values(KB.chunks).map(c => c.text)].join("\n");
  assert.ok(!/(?:silnik|bateri)[^.\n]{0,80}oznacz (?:jako )?niepewne/i.test(all));
  assert.equal(KB.version, "12.2026-3", "numer zmienia dopiero zmiana cen (ostatnia: v6.88)");
});

// ── 2. Skaner ──
await test("weryfikacja pisze „niepewne” tylko dlatego, że nie podano silnika → okazja z silnikiem w opisie; polecenia każą czytać go ze zdjęć i z modelu", async () => {
  await twoPhase({ cards: [H], world: world((b) => eb(isVer(b) ? DOUBT : {})) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const r = await resOf(app, H.id), g = genReqs(app.st).filter(b => ofTitle(b, H.title)), first = promptOf(g.find(b => !isVer(b))), ver = promptOf(g.find(isVer));
    assert.equal(r.decyzja, "tak"); assert.equal(r.przewidywany_zysk, 520);
    assert.match(r.krotki_opis, /rocznik 2019[^·]*· silnik Yamaha PW-X, 500 Wh \(z modelu\)\. \(sprzedawca nie podaje silnika albo baterii, zdecydowały liczby\)/);
    assert.match(JSON.stringify(deals(app.st)[0].payload), /silnik Yamaha PW-X, 500 Wh \(z modelu\)/);
    assert.ok(!/silnik|bateri/.test(fieldsOf(deals(app.st)[0])["⚠️ Do sprawdzenia"] || ""), "znany z modelu — bez ostrzeżenia");
    await app.waitLog(/ℹ️ Qwen: "niepewne" tylko dlatego, że nie podano silnika albo baterii \(„Baza: AllMtn 2019 .*”\) — decyduję z liczb: "tak"/);
    for (const p of [first, ver]) {
      assert.ok(p.includes("• w e-MTB ustalić silnik i baterię: napis albo logo na osłonie silnika przy korbie (Yamaha, Bosch, Shimano, Brose, TQ, Fazua) i na baterii"), "zdjęcia");
      assert.ok(p.includes('- NIEZNANY SILNIK ALBO BATERIA w e-MTB — NIE jest powodem do "niepewne" ani "nie"'), "zasada");
      assert.ok(p.includes('"naped_e": TYLKO dla typu "elektryk_gorski"'), "pole");
      assert.ok(!/bez znanego silnika i pojemności baterii wyceniaj/.test(p));
    }
    assert.ok(ver.includes('To e-MTB: silnik i baterię ustal też ze zdjęć i z modelu („naped_e”). To, że sprzedawca ich nie podaje, NIE obala okazji i nie jest powodem do "niepewne".'));
    assert.deepEqual(app.st.errors, []);
  });
});

await test("nieznany silnik w obu analizach → okazja z ostrzeżeniem i pytaniem do sprzedawcy, ostrzeżenia od AI zostają; starsza odpowiedź bez pola też przechodzi", async () => {
  await twoPhase({ cards: [H], world: world(() => eb({ ...DOUBT, naped_e: NIC, ostrzezenia: "cena podejrzanie niska, brak danych o silniku i baterii" })) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const r = await resOf(app, H.id);
    assert.match(r.ostrzezenia, /^nieznany silnik i bateria, zapytaj sprzedawcę; cena podejrzanie niska, brak danych o silniku i baterii$/);
    assert.match(fieldsOf(deals(app.st)[0])["⚠️ Do sprawdzenia"], /nieznany silnik i bateria, zapytaj sprzedawcę/);
    assert.equal(r.pytanie, "Welcher Motor und welcher Akku sind verbaut, und wie gut hält der Akku noch?"); assert.ok(!/ · silnik| · bateria/.test(r.krotki_opis));
    assert.equal(await app.countLogs(/"niepewne" tylko dlatego, że nie podano silnika albo baterii/), 2, "pierwsza analiza i weryfikacja");
  });
  // weryfikator może też napisać „nie” z tego samego powodu — liczby dalej decydują, a inne „nie” przy dobrym zysku ogląda człowiek
  for (const [why, want] of [[WHY, "tak"], ["rama wygląda na starszą, brak silnika w opisie", "niepewne"]]) await twoPhase({ cards: [H], world: world((b) => eb(isVer(b) ? { decyzja: "nie", powod_decyzji: why } : {})) }, async (app) => {
    assert.equal((await resOf(app, H.id)).decyzja, want, why);
  });
  await twoPhase({ cards: [H], world: world(() => eb({ ...DOUBT, naped_e: undefined })) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.match((await resOf(app, H.id)).ostrzezenia, /^sprzedawca nie podaje silnika albo baterii, zapytaj/);
  });
});

await test("liczby poniżej progu → „nie”, a inne wątpliwości i brak baterii opisany przez sprzedawcę dalej idą do „niepewnych”", async () => {
  const run = (o, want, detail) => twoPhase({ cards: [H], world: { ...world(() => eb(o)), ...(detail ? { detail } : {}) } }, async (app) => {
    const r = await resOf(app, H.id); assert.equal(r.decyzja, want, `${o.powod_decyzji} → ${r.krotki_opis}`); assert.equal(deals(app.st).length, 0);
  });
  await run({ ...DOUBT, szacowana_sprzedaz_eur: 800, przewidywany_zysk: 30 }, "nie");
  await run({ ...DOUBT, powod_decyzji: "opis nie mówi nic o stanie/wyposażeniu ani o silniku" }, "niepewne");
  await run({ ...DOUBT, niepewne_kategoria: "nieznany_model", powod_decyzji: "nierozpoznawalny model, brak danych o silniku" }, "niepewne");
  await run(DOUBT, "niepewne", () => ({ desc: DESC.replace("Ladegerät ist dabei", "Akku ist leider nicht dabei"), images: 6 }));
});

await test("rower bez silnika: bez wskazówki o silniku przy zdjęciach, pole „naped_e” i ostrzeżenie go nie dotyczą", async () => {
  const F = { id: "6000000087", title: "Canyon Torque CF Test", price: 900 };
  await twoPhase({ cards: [F], world: { groq: () => groqResp("full"), detail: () => ({ desc: "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Größe L. Abholung in Berlin.", images: 3 }), ai: () => geminiResp(analysisJson({ naped_e: NIC })) } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const r = await resOf(app, F.id), g = genReqs(app.st).filter(b => ofTitle(b, F.title));
    assert.equal(r.naped_e, null); assert.ok(!/silnik/.test(r.ostrzezenia || "")); assert.ok(!/Akku/.test(r.pytanie));
    assert.ok(g.every(b => !promptOf(b).includes("• w e-MTB ustalić silnik i baterię"))); assert.ok(!promptOf(g.find(isVer)).includes("To e-MTB: silnik i baterię ustal"));
  });
});

// ── 3. Helium do wyboru, Qwen zostaje ──
await test("Ustawienia: Qwen zostaje ustawiony, Helium jest do wyboru tylko w weryfikacji przez CheapDev (zapas Qwen); wybrany ręcznie zostaje po odświeżeniu", async () => {
  for (const before of [QWEN, HEL, SOL]) {
    const app = await openApp({ cfg: { ...RELAY, relayModels: RM(before) }, world: { search: () => [], ai: () => ({}) } });
    try {
      assert.equal(await app.countLogs(/⚙️ Ustawienia po aktualizacji/), 0);
      await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
      const sel = app.page.getByLabel("CheapDev — weryfikacja"), opts = await sel.locator("option").allInnerTexts();
      assert.equal(await sel.inputValue(), before);
      assert.ok(opts.includes("Gemini 4 Helium · zapas Qwen") && opts.includes("Qwen3.8 Max · zapas Sol") && opts.includes("GPT-6.2 Sol"), opts.join("|"));
      assert.ok(!(await app.page.getByLabel("CheapDev — analiza").locator("option").allInnerTexts()).some(x => /Helium/.test(x)), "nie w analizie");
      for (const p of ["ApiDuck", "Klucz Anthropic", "Freemodel"]) for (const role of ["analiza", "weryfikacja"]) assert.ok(!(await app.page.getByLabel(`${p} — ${role}`).locator("option").allInnerTexts()).some(x => /Helium/.test(x)), p);
    } finally { await app.close(); }
  }
  // zapisane w analizie (np. ręcznie w pamięci) nie przechodzi
  const app = await openApp({ cfg: { ...RELAY, relayModels: { ...RM(), cheapdev: { an: HEL, ver: QWEN } } }, world: { search: () => [], ai: () => ({}) } });
  try { await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click(); assert.notEqual(await app.page.getByLabel("CheapDev — analiza").inputValue(), HEL); } finally { await app.close(); }
});

await test("bez zmiany ustawień weryfikuje Qwen; po wybraniu Helium — Helium na „high”, a gdy milczy, Qwen przez CheapDev", async () => {
  await twoPhase({ cards: [H], world: world(() => eb()) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.ok(genReqs(app.st).filter(isVer).every(b => hop(b) === `cheapdev:${QWEN}`));
  });
  await twoPhase({ cards: [H], cfg: { relayModels: RM(HEL) }, world: world(() => eb()) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const v = genReqs(app.st).filter(isVer);
    assert.deepEqual(v.map(hop), [`cheapdev:${HEL}`]); assert.equal(v[0].provider, "cheapdev-openai");
    assert.equal(v[0].generationConfig.reasoningEffort, "high"); assert.equal(v[0].generationConfig.maxOutputTokens, 32000);
    assert.ok(genReqs(app.st).filter(b => ofTitle(b, H.title) && !isVer(b)).every(b => b.model === DS), "analiza dalej DeepSeekiem");
    await app.waitLog(/⏱ Weryfikacja: Gemini 4 Helium przez CheapDev — odpowiedź po \d+ s/);
  });
  await twoPhase({ cards: [H], cfg: { relayModels: RM(HEL) }, testCfg: { aiTimeoutMs: 1200 }, world: world((b) => b.model === HEL && isVer(b) ? { __delay: 2500, __json: eb() } : eb()) }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), [`cheapdev:${HEL}`, `cheapdev:${QWEN}`]);
    await app.waitLog(/⏱ Weryfikacja: Qwen3\.8 Max przez CheapDev/);
  });
});

await test("/skaner na Discordzie pokazuje krótką nazwę Helium", () => {
  const t = homeText({ now: 1e12, stateAt: 1e12, holder: { kind: "tlo", since: 1e12 }, logs: [], state: { app: "v6.86", status: {}, ai: [], relays: [{ name: "CheapDev", has: true, paused: false, an: DS, ver: HEL }] } });
  assert.match(t, /🟢 CheapDev \(DeepSeek \/ Helium\)/);
});

console.log(results.join("\n"));
await closeBrowser();
if (results.some(r => r.startsWith("❌"))) process.exit(1);
