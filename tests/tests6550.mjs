import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.55 (przegląd całego skanera 21.12.2026, zlecone przez właściciela 22.12.2026): usunięte ogłoszenia, kolejność nocnego sprawdzania cen,
// stary RockShox z naklejką Pike DJ, przerwy po przekroczonym czasie, pamięć duplikatów, zmieniony tytuł, pedały HT, fałszywa blokada,
// słowa „bulls” / „pedelec”, Cube z silnikiem sprzed 2020, ostrzeżenie o drugim koncie, pisownia w sicie, codzienna kopia pamięci.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const routeOf = (b) => b.relay || (b.provider === "cheapdev-openai" ? "cheapdev" : b.provider === "freemodel-gpt" ? "freemodel" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const fieldsOf = (d) => Object.fromEntries(d.payload.embeds[0].fields.map(f => [f.name, f.value]));
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "5500000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = (o = {}) => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, ...o }));
const DAY = 24 * 3600e3;
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
// Cykl 1 zapamiętuje A, potem pojawiają się nowe karty
const twoPhase = async ({ cards, cfg = {}, ls = {}, world = {}, testCfg }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], ...cfg }, ls,
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : NO(), ...world, search: (k, n) => k === "torque" || !cfg.selectedBikes?.includes("canyon_torque") ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); } finally { await close(app); }
};
const resOf = async (app, id) => (JSON.parse(await app.ls("ddf_results") || "[]")).find(x => x.listing?.listingId === id);

// ── 1. Usunięte ogłoszenia ──
await test("Usunięte ogłoszenie (showDeletedVeil: true) przed analizą → pomijane bez AI; aktywne (false) → analiza", async () => {
  const D = { id: "5500000011", title: "Canyon Torque CF weg", price: 900 }, L = { id: "5500000012", title: "Canyon Torque CF da", price: 900 };
  await twoPhase({ cards: [D, L], world: { detail: (id) => ({ desc: GOOD, deleted: id === D.id }) } }, async (app) => {
    await app.waitLog(/🗑 Ogłoszenie już usunięte — pomijam: Canyon Torque CF weg/, 20000);
    await app.waitUntil(() => genReqs(app.st).some(b => ofTitle(b, L.title)), 20000, "analiza aktywnego");
    assert.ok(!genReqs(app.st).some(b => ofTitle(b, D.title)), "usunięte bez zapytania do AI");
  });
});

await test("Zaległa okazja (> 30 min) — ogłoszenie z napisem „Gelöscht” nie jest wysyłane", async () => {
  const id = "5500000013", href = `https://www.kleinanzeigen.de/s-anzeige/x/${id}-217-1234`;
  const item = { id: "o1", kind: "deal", addedAt: Date.now() - 40 * 60e3, tries: 1, contentKey: "x", listing: { listingId: id, title: "Canyon Torque zaległy", price: 900, href, desc: "", bike: "Canyon Torque" },
    analysis: { typ_roweru: "full", decyzja: "tak", przewidywany_zysk: 500, szacowana_sprzedaz_eur: 1500, transport_eur: 70, krotki_opis: "x", fakty: { rocznik: 2021, rocznik_zrodlo: "podany" } } };
  const app = await openApp({ cfg: { nightCheckEnabled: false }, ls: { ddf_outbox: [item] }, world: { search: () => [A], detail: () => ({ desc: GOOD, price: 900, title: "Canyon Torque zaległy", deleted: true }), ai: (b) => b.action ? {} : NO() } });
  try {
    await app.start();
    await app.waitLog(/🗑 Zaległa okazja nie wysłana — ogłoszenie zostało usunięte/, 20000);
    assert.equal(deals(app.st).length, 0);
  } finally { await close(app); }
});

// ── 2. Nocne sprawdzanie cen ──
const night = async ({ seen, detail, cfg = {} }, check) => {
  const app = await openApp({ cfg: { nightCheckHour: new Date().getHours(), nightOverMaxCap: 1400, profitTiers: [60, 40, 30, 20], ...cfg }, ls: { ddf_seen: seen },
    world: { search: () => [A], detail: detail || ((id) => ({ desc: GOOD, price: seen.find(e => e.id === id)?.price })), ai: (b) => b.action ? {} : NO() } });
  try { await app.start(); await app.waitLog(/Nocne sprawdzanie cen zakończone/, 30000); await check(app); } finally { await close(app); }
};
// nightOverMaxCap 1400 = bez nocnego szukania „za drogich” (szybciej); pulę overMax sprawdza osobny test niżej
await test("Noc: usunięte („Gelöscht”) wypadają z pamięci i są liczone, aktywne zostają", async () => {
  const old = Date.now() - 3 * DAY;
  const seen = [1, 2, 3].map(n => ({ id: `550000002${n}`, price: 460, lowest: 460, type: "full", lastSeenAt: old, watchSale: 770, watchT: 70 }));
  await night({ seen, detail: (id) => ({ desc: GOOD, price: 460, deleted: id !== "5500000022" }) }, async (app) => {
    await app.waitLog(/sprawdzono 3\/3 .* usuniętych z Kleinanzeigen 2 /, 5000);
    const ids = JSON.parse(await app.ls("ddf_seen")).map(e => e.id);
    assert.ok(ids.includes("5500000022") && !ids.includes("5500000021") && !ids.includes("5500000023"));
  });
});

await test("Noc: kolejność według potrzebnej obniżki i czasu od sprawdzenia, limit nocy, powyżej 40% pomijane", async () => {
  const now = Date.now(), W = (id, price, extra) => ({ id, price, lowest: price, type: "full", watchSale: 770, watchT: 70, lastSeenAt: now - 10 * DAY, ...extra }); // progi 60/40% → opłaca się do 500 €
  const seen = [
    W("5500000031", 900),                                     // potrzebna obniżka > 40% → pomijane (dawniej wysoko, bo „z wyceną”)
    W("5500000032", 600, { lastNightAt: now - 1 * DAY }),     // 17% → rytm 2 noce, sprawdzane wczoraj → ostatnie
    W("5500000033", 460, { lastNightAt: now - 1 * DAY }),     // < 1% → rytm 1 noc, sprawdzane wczoraj
    W("5500000034", 520),                                     // 4% → rytm 1 noc, cena sprzed 10 dni → najbardziej zaległe
    { id: "5500000035", price: 1390, lowest: 1500, overMax: true, lastSeenAt: now - 6 * DAY }, // „za drogie” tuż nad limitem, cena sprzed 6 dni
  ];
  await night({ seen, cfg: { nightCheckMax: 3, maxBuyPrice: 1380, nightOverMaxCap: 1400 } }, async (app) => {
    const order = app.st.detailCalls.filter(id => seen.some(e => e.id === id)); // bez ogłoszenia ze zwykłego wyszukiwania
    assert.deepEqual(order, ["5500000034", "5500000035", "5500000033"], order.join(","));
    assert.ok(!order.includes("5500000031"), "za daleko od progu — nie otwierane");
    assert.ok(!order.includes("5500000032"), "ponad limitem nocy");
    await app.waitLog(/Nocne sprawdzanie cen: 3 ogłoszeń .*1 ponad limit nocy — w kolejne noce · 1 pominiętych, bo cena musiałaby spaść o ponad 40%/, 5000);
  });
});

await test("Pamięć: ogłoszenie potwierdzone w nocy jako aktywne nie wypada po 30 dniach od widzenia w wynikach; niepotwierdzone wypada", async () => {
  const now = Date.now();
  const app = await openApp({ cfg: { nightCheckEnabled: false }, ls: { ddf_seen: [
    { id: "5500000041", price: 700, lowest: 700, lastSeenAt: now - 40 * DAY, lastNightAt: now - 2 * DAY, watchSale: 770, watchT: 70 },
    { id: "5500000042", price: 700, lowest: 700, lastSeenAt: now - 40 * DAY, watchSale: 770, watchT: 70 }] }, world: { search: () => [A], ai: () => ({}) } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/);
    const ids = JSON.parse(await app.ls("ddf_seen")).map(e => e.id);
    assert.ok(ids.includes("5500000041")); assert.ok(!ids.includes("5500000042"));
  } finally { await close(app); }
});

// ── 3. Stary RockShox z naklejką Pike DJ ──
const DIRT = { id: "5500000051", title: "Giant dirtbike 27,5zoll", price: 350 };
const dirtAi = (widelec, o = {}) => (b) => b.action ? {} : !ofTitle(b, DIRT.title) ? NO() : geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "tak", cena_zakupu_eur: 350, szacowana_sprzedaz_eur: 805, przewidywany_zysk: 385,
  fakty: { rocznik: 2017, rocznik_zrodlo: "oszacowany", rocznik_zakres: "2017–2019", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true },
  dirt: { marka: "znana", wyglada_staro: false }, bez_wartosci: false, widelec, zdjecia: "Kompletny dirt Giant, rama alu", ...o }));
const dirtRun = (ai, check, detail) => twoPhase({ cards: [DIRT], cfg: { nearWebhook: "https://discord.com/api/webhooks/3/near" }, world: { ai, groq: (b) => groqResp(/dirtbike/i.test(JSON.stringify(b)) ? "dirt" : "full"), ...(detail ? { detail } : {}) } }, check);

await test("Dirt: naklejka „Pike DJ”, na ladze „U-TURN” → stary widelec, wycena −1500 zł, bez okazji i bez „na granicy”", async () => {
  await dirtRun(dirtAi({ model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false, lagi: "szare, napis U-TURN" }), async (app) => {
    await app.waitLog(/🔧 Widelec: AI wpisała „RockShox Pike DJ”, ale na ladze \/ w ogłoszeniu jest „U-Turn”/, 20000);
    await app.waitLog(/📐 Stary widelec U-Turn zamiast Pike DJ: szacunek 805€ → 460€/, 5000);
    await app.waitUntil(async () => !!(await resOf(app, DIRT.id)), 20000, "wynik");
    await app.page.waitForTimeout(1500);
    const r = (await resOf(app, DIRT.id)).analysis;
    assert.equal(r.decyzja, "nie"); assert.equal(r.bez_wartosci, true); assert.equal(r.widelec.model, "RockShox U-Turn (stary, nie Pike DJ)");
    assert.equal(app.st.discord.length, 0, "nic na Discordzie");
  });
});

await test("Dirt: „U-Turn” tylko w opisie sprzedawcy → to samo; prawdziwy Pike DJ z czarnymi lagami → okazja bez ostrzeżenia o naklejce", async () => {
  await dirtRun(dirtAi({ model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false, lagi: null }), async (app) => {
    await app.waitLog(/📐 Stary widelec U-Turn zamiast Pike DJ/, 20000);
  }, (id) => ({ desc: id === DIRT.id ? "Giant Dirtbike mit RockShox Pike U-Turn Gabel, alles funktioniert, guter Zustand, Abholung." : GOOD }));
  await dirtRun(dirtAi({ model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false, lagi: "czarne, bez napisu U-TURN" }), async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 20000, "okazja");
    const f = fieldsOf(deals(app.st)[0]);
    assert.equal(f["📈 Szac. sprzedaż PL"], "805€ (≈ 3462 zł)");
    assert.ok(!/naklejk|U-Turn/i.test(f["⚠️ Do sprawdzenia"] || ""), f["⚠️ Do sprawdzenia"]);
  });
});

await test("Dirt: naklejka Pike DJ, lagi szampańskie (bez napisu) → okazja z ostrzeżeniem; polecenie i weryfikacja każą sprawdzić lagi", async () => {
  await dirtRun(dirtAi({ model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false, lagi: "szampańskie, napis nieczytelny" }), async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 20000, "okazja");
    assert.match(fieldsOf(deals(app.st)[0])["⚠️ Do sprawdzenia"], /^naklejka RockShox Pike DJ, a lagi: szampańskie.*Pike DJ ma czarne; sprawdź, czy to nie stary widelec/);
    const reqs = genReqs(app.st), dirt = reqs.filter(b => ofTitle(b, DIRT.title));
    assert.ok(dirt.every(b => promptOf(b).includes("STARY WIDELEC Z NOWĄ NAKLEJKĄ")), "ściąga przy dircie");
    assert.ok(dirt.filter(isVer).every(b => promptOf(b).includes("7b. WIDELEC W DIRCIE")) && dirt.some(isVer), "punkt weryfikacji");
  });
});

await test("Full: polecenie bez ściągi o naklejkach, „Pike” z szarymi lagami nic nie zmienia", async () => {
  const F = { id: "5500000056", title: "Canyon Torque CF Pike", price: 900 };
  await twoPhase({ cards: [F], world: { ai: (b) => b.action ? {} : ofTitle(b, F.title) ? geminiResp(analysisJson({ widelec: { model: "RockShox Pike", zrodlo: "napis", sztywny: false, lagi: "szare, napis U-TURN" } })) : NO() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 20000, "okazja");
    assert.ok(genReqs(app.st).every(b => !promptOf(b).includes("STARY WIDELEC Z NOWĄ NAKLEJKĄ") && !promptOf(b).includes("7b. WIDELEC W DIRCIE")));
    assert.equal(fieldsOf(deals(app.st)[0])["📈 Szac. sprzedaż PL"], "1500€ (≈ 6450 zł)");
  });
});

// ── 4. Przekroczony czas u dostawcy ──
const DS = "deepseek-v4.1-flash";
const RELAY = { geminiModel: "relays", strongModel: "relays", relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"], claudeKey: "sk-ant-test", cheapdevKey: "cd-test",
  relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver: "gpt-6.2-sol" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "", ver: "" } } };
await test("CheapDev: DeepSeek nie odpowiada w czasie → zapas tylko dla tej oferty, weryfikacja dalej Solem; po 2. razie z rzędu przerwa tylko dla DeepSeeka", async () => {
  const T = [1, 2, 3].map(n => ({ id: `550000006${n}`, title: `Canyon Torque CF Zeit${n}`, price: 900 }));
  await twoPhase({ cards: T, cfg: { ...RELAY, profitTiers: [35, 35, 35, 35] }, testCfg: { aiTimeoutMs: 1200 },
    world: { ai: (b) => b.action ? {} : b.model === DS ? { __delay: 2500, __json: geminiResp(analysisJson()) } : geminiResp(analysisJson()) } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 3, 60000, "trzy okazje");
    const reqs = genReqs(app.st);
    assert.equal(reqs.filter(b => b.model === DS).length, 2, "DeepSeek pytany dwa razy, potem przerwa");
    assert.deepEqual(reqs.filter(isVer).map(hop), Array(3).fill("cheapdev:gpt-6.2-sol"), "weryfikacja cały czas Solem");
    assert.equal(await app.countLogs(/⏸ CheapDev: model deepseek-v4\.1-flash 2 razy z rzędu nie odpowiedział w czasie — przez 10 min ten model idzie od razu do zapasu/), 1);
    assert.equal(await app.countLogs(/⏸ CheapDev (nie odpowiada w czasie|ma awarię)/), 0, "bez przerwy dla całego CheapDev");
  });
});

await test("CheapDev 503 (awaria) → jak dotąd przerwa dla całego dostawcy", async () => {
  const T = { id: "5500000065", title: "Canyon Torque CF Ausfall", price: 900 };
  await twoPhase({ cards: [T], cfg: { ...RELAY, verV655: undefined }, world: { ai: (b) => b.action ? {} : routeOf(b) === "cheapdev" ? { __status: 503, __json: { error: { message: "CheapDev HTTP 503 service unavailable", code: 503 } } } : geminiResp(analysisJson()) } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    await app.waitLog(/⏸ CheapDev ma awarię/, 5000);
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["anthropic:claude-sonnet-5-5"], "zapasowa weryfikacja Sonnetem, nie Haiku");
    assert.equal(await app.countLogs(/⚙️ Ustawienia po aktualizacji do v6\.55: weryfikacja przez klucz Anthropic na Sonnecie \(było Haiku\)/), 1);
    assert.equal(JSON.parse(await app.ls("ddf_cfg")).verV655, true);
  });
});

await test("Weryfikacja w wierszu „Klucz Anthropic”: Haiku raz przestawiony na Sonneta; wybrany później Haiku zostaje; analiza bez zmian", async () => {
  for (const [flag, want] of [[undefined, "claude-sonnet-5-5"], [true, "claude-haiku-5-5"]]) {
    const app = await openApp({ cfg: { ...RELAY, verV655: flag }, world: { search: () => [], ai: () => ({}) } });
    try {
      await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
      assert.equal(await app.page.getByLabel("Klucz Anthropic — weryfikacja").inputValue(), want);
      assert.equal(await app.page.getByLabel("Klucz Anthropic — analiza").inputValue(), "claude-haiku-5-5");
    } finally { await app.close(); }
  }
});

// ── 5. Pamięć duplikatów ──
await test("Duplikaty: ponad 600 rekordów z ostatnich 3 dni zostaje; rower sprzed 2 dni pod nowym numerem = duplikat bez AI", async () => {
  const now = Date.now(), dupes = {};
  for (let i = 0; i < 900; i++) dupes[String(5510000000 + i)] = { tp: `rower ${i}|${500 + i}`, seller: "777", dk: `d${i}`, ik: null, t: now - 1000 * i, kind: "nie", typ: "full", dec: "nie", opis: "x", ids: [], href: "h", alert: null };
  const R = { id: "5500000071", title: "Canyon Torque CF wieder da", price: 900 };
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  dupes["5500000070"] = { tp: "canyon torque cf wieder da|900", seller: "4242", dk: hash(GOOD.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "")), ik: null, t: now - 2 * DAY, kind: "nie", typ: "full", dec: "nie", opis: "zysk za mały", ids: [], href: "h", alert: null };
  const X = { id: "5500000072", title: "Canyon Torque CF inny", price: 950 };
  await twoPhase({ cards: [X, R], ls: { ddf_dupes: dupes }, world: { detail: (id) => ({ desc: id === X.id ? "Ganz anderes Rad mit eigener Beschreibung, Fox 38, SRAM GX, top Zustand, Abholung in Köln möglich." : GOOD, seller: id === R.id ? "4242" : "1" }) } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).some(b => ofTitle(b, X.title)), 20000, "analiza innego roweru (zapis rekordu)");
    await app.waitLog(/🔁 Duplikat ogłoszenia 5500000070 .* bez analizy AI/, 20000);
    assert.ok(!genReqs(app.st).some(b => ofTitle(b, R.title)));
    assert.ok(Object.keys(JSON.parse(await app.ls("ddf_dupes"))).length > 900, "bez przycinania do 600");
  });
});

// ── 6. Inny tytuł na stronie ogłoszenia ──
await test("Inny tytuł na stronie niż na liście → ocena w tym samym cyklu, strona pobrana raz", async () => {
  let phase = 1, slow = 0;
  const S = { id: "5500000080", title: "Trek Slash 9 alt", price: 1000 }, T = { id: "5500000081", title: "Trek Slash verkaufe", price: 900 };
  // cykl 2 zaczyna od „Trek Slash” (rotacja), a pozostałe wyszukiwania są powolne — jest czas, żeby ocenić ofertę przed końcem cyklu
  const app = await openApp({ cfg: { nightCheckEnabled: false, selectedBikes: ["canyon_torque", "trek_slash", "commencal", "propain", "norco", "evil"] },
    world: { detail: (id) => ({ desc: GOOD, ...(id === T.id ? { title: "Trek Slash 9.8 2021" } : {}) }), ai: (b) => b.action ? {} : NO(),
      search: async (k) => { if (phase >= 2 && k !== "slash" && slow < 5) { slow++; await new Promise(r => setTimeout(r, 1500)); } return k === "slash" ? (phase >= 2 ? [S, T] : [S]) : k === "torque" ? [A] : []; } } });
  const cycles = async () => (await app.logs()).filter(l => /Cykl #\d+ zakończony/.test(l)).length;
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitLog(/Strona ogłoszenia ma inny tytuł niż lista: „Trek Slash verkaufe” → „Trek Slash 9\.8 2021”/, 30000);
    const before = await cycles();
    await app.waitUntil(() => genReqs(app.st).some(b => ofTitle(b, "Trek Slash 9.8 2021")), 30000, "analiza z tytułem ze strony");
    assert.equal(await cycles(), before, "bez czekania na następny cykl");
    assert.equal(app.st.detailCalls.filter(id => id === T.id).length, 1, "strona pobrana raz");
  } finally { await close(app); }
});

// ── 7. Pedały HT ──
await test("e-MTB full z pedałami HT nie jest hardtailem; „Levo HT” i „hardtail” dalej są", async () => {
  const blk = src.slice(src.indexOf("const EHT_TEXT_RE ="), src.indexOf("const EHT_SALE_CAP_EUR"));
  const f = new Function(`${blk}; return { text: (t) => EHT_TEXT_RE.test(withoutHtPedals(t)), title: (t) => EHT_TITLE_RE.test(withoutHtPedals(t)) };`)();
  for (const t of ["Rama alu, Fox 38, pedały HT, stan dobry", "Bosch CX, pedały platformowe HT T1", "HT X2 i Fox Factory", "czerwone HT Pedale, Code RSC", "pedały (HT ME05)"]) assert.equal(f.text(t), false, t);
  for (const t of ["Specialized Levo HT, brak amortyzatora", "możliwe, że to e-hardtail", "pedały platformowe, rama HT", "rower typu HT"]) assert.equal(f.text(t), true, t);
  assert.equal(f.title("Canyon Spectral:ON CF 8 mit HT Pedalen"), false); assert.equal(f.title("Specialized Turbo Levo HT 2019"), true);
  const E = { id: "5500000091", title: "Canyon Spectral:ON CF 8 625 Wh", price: 1300 };
  await twoPhase({ cards: [E], world: { groq: () => groqResp("elektryk_gorski"), ai: (b) => b.action ? {} : ofTitle(b, E.title) ? geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", hardtail: false, cena_zakupu_eur: 1300, szacowana_sprzedaz_eur: 2200, przewidywany_zysk: 830,
    fakty: { rocznik: 2021, rocznik_zrodlo: "podany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true }, zdjecia: "karbon, Fox 36, amortyzator Fox Float, pedały HT T1" })) : NO() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 20000, "okazja");
    assert.equal(fieldsOf(deals(app.st)[0])["📈 Szac. sprzedaż PL"], "2200€ (≈ 9460 zł)", "bez przycięcia do pasma hardtaili");
  });
});

// ── 8. Fałszywa blokada ──
await test("Skasowane ogłoszenie → strona główna z „Mähroboter” w ofertach: usunięte, bez przerwy; prawdziwa captcha → przerwa", async () => {
  const H = { id: "5500000101", title: "Canyon Torque CF gelöscht", price: 900 }, C = { id: "5500000102", title: "Canyon Torque CF captcha", price: 900 };
  const HOME = `<html><head><link rel="canonical" href="https://www.kleinanzeigen.de/"></head><body><ul><li><a href="/s-anzeige/maehroboter-husqvarna/3600000001-89-1">Mähroboter Husqvarna</a></li><li><a href="/s-anzeige/robot/3600000002-89-1">Robot Spielzeug</a></li></ul><script>var c = "captcha";</script></body></html>`;
  await twoPhase({ cards: [H], world: { detail: () => ({ status: 200, body: HOME }) } }, async (app) => {
    await app.waitLog(/🗑 Ogłoszenie już usunięte — pomijam: Canyon Torque CF gelöscht/, 20000);
    assert.equal(await app.countLogs(/blokuje strony ogłoszeń/), 0);
  });
  // strona serwisu bez linków do ogłoszeń w HTML-u, za to z „captcha” w skrypcie — też tylko usunięte ogłoszenie
  await twoPhase({ cards: [H], world: { detail: () => ({ status: 200, body: HOME.replace(/<ul>.*<\/ul>/, "<p>Mähroboter, Saugroboter</p>") }) } }, async (app) => {
    await app.waitLog(/🗑 Ogłoszenie już usunięte — pomijam: Canyon Torque CF gelöscht/, 20000);
  });
  await twoPhase({ cards: [C], world: { detail: () => ({ status: 200, body: "<html><body>Bitte bestätigen Sie, dass Sie kein Roboter sind</body></html>" }) } }, async (app) => {
    await app.waitLog(/⛔ Kleinanzeigen blokuje strony ogłoszeń \(strona blokady\/captcha\)/, 20000);
  });
});

// ── 9. Słowa „bulls” i „pedelec” ──
await test("Filtr słów: „bulls” i „Pedelec” raz usunięte z zapisanej listy, reszta zostaje; dopisane ponownie — działają", async () => {
  const BULLS = { id: "5500000111", title: "Bulls Wild Edge Team Fully", price: 900 }, PED = { id: "5500000112", title: "Haibike AllMtn 3 Pedelec Fully", price: 950 }, KID = { id: "5500000113", title: "Bulls Kinderfahrrad 20 Zoll", price: 300 };
  const words = "Rennrad, bulls, Kinderfahrrad, Pedelec, Trekkingrad";
  await twoPhase({ cards: [BULLS, PED, KID], cfg: { filterKeywords: words, filterMigratedV56: true, filterV655: undefined, selectedBikes: ["bulls_wild_edge"] } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).some(b => ofTitle(b, BULLS.title)) && genReqs(app.st).some(b => ofTitle(b, PED.title)), 30000, "analiza Bulls i Pedelec");
    await app.waitLog(/🚫 Filtr: odrzucono \(słowo: "kinderfahrrad"\)/, 5000);
    assert.equal(await app.countLogs(/⚙️ Ustawienia po aktualizacji do v6\.55: z odrzucanych słów usunięte „bulls” i „Pedelec”\. Możesz to zmienić/), 1);
    const c = JSON.parse(await app.ls("ddf_cfg"));
    assert.equal(c.filterKeywords, "Rennrad, Kinderfahrrad, Trekkingrad"); assert.equal(c.filterV655, true);
  });
  await twoPhase({ cards: [BULLS], cfg: { filterKeywords: words, filterMigratedV56: true, filterV655: true, selectedBikes: ["bulls_wild_edge"] } }, async (app) => {
    await app.waitLog(/🚫 Filtr: odrzucono \(słowo: "bulls"\) — Bulls Wild Edge/, 20000);
  });
});

// ── 10. Cube: 2020 tylko bez silnika ──
const cubeFakty = (rocznik, e_bike, zrodlo = "podany") => ({ rocznik, rocznik_zrodlo: zrodlo, rocznik_zakres: zrodlo === "oszacowany" ? `${rocznik}–${rocznik}` : null, e_bike, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true });
await test("Cube z silnikiem z 2018: przechodzi filtr roku i analizę (limit 2017); bez silnika 2018 — odrzucony jak dotąd", async () => {
  const E = { id: "5500000121", title: "Cube Stereo Hybrid 120 EXC 500 2018", price: 900 }, N = { id: "5500000122", title: "Cube Stereo 140 HPC 2018", price: 900 }, E16 = { id: "5500000123", title: "Cube Stereo Hybrid 140 2016", price: 900 };
  await twoPhase({ cards: [E, N, E16], cfg: { selectedBikes: ["cube_stereo"] }, world: { groq: () => groqResp("elektryk_gorski"),
    ai: (b) => b.action ? {} : ofTitle(b, E.title) ? geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", hardtail: false, fakty: cubeFakty(2018, true) })) : NO() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja e-Cube");
    assert.match(deals(app.st)[0].payload.embeds[0].title, /Hybrid 120/);
    await app.waitLog(/🚫 Filtr roku: odrzucono \(rok 2018 < 2020 \(Cube\)\) — Cube Stereo 140 HPC 2018/, 5000);
    await app.waitLog(/🚫 Filtr roku: odrzucono \(rok 2016 < 2017\) — Cube Stereo Hybrid 140 2016/, 5000);
    const p = promptOf(genReqs(app.st).find(b => ofTitle(b, E.title)));
    assert.match(p, /Minimalny rocznik 2020 dla marki Cube dotyczy tylko rowerów BEZ silnika — tu obowiązuje ogólny limit 2017/);
    assert.match(p, /Cube BEZ SILNIKA sprzed 2020 — ODRZUCANE/);
  });
});

await test("Cube bez roku w tytule: rozstrzyga odpowiedź AI — silnik (2018) → okazja, bez silnika (2018) → „nie”", async () => {
  const M = { id: "5500000124", title: "Cube Stereo 120 Fully Gr. L", price: 900 }, P = { id: "5500000125", title: "Cube Stereo 160 Fully Gr. M", price: 900 };
  await twoPhase({ cards: [M, P], cfg: { selectedBikes: ["cube_stereo"] }, world: { ai: (b) => b.action ? {}
    : ofTitle(b, M.title) ? geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", hardtail: false, fakty: cubeFakty(2018, true) }))
    : ofTitle(b, P.title) ? geminiResp(analysisJson({ typ_roweru: "full", fakty: cubeFakty(2018, false) })) : NO() } }, async (app) => {
    await app.waitUntil(async () => deals(app.st).length === 1 && !!(await resOf(app, P.id)), 30000, "obie oceny");
    assert.match(deals(app.st)[0].payload.embeds[0].title, /Stereo 120/);
    assert.match((await resOf(app, P.id)).analysis.krotki_opis, /Podany rocznik 2018 \(< 2020 dla Cube\) — odrzucone/);
    assert.match(promptOf(genReqs(app.st).find(b => ofTitle(b, P.title))), /Minimalny rocznik dla marki Cube: 2020 .* tylko dla rowerów BEZ silnika; z silnikiem obowiązuje ogólny limit 2017/);
  });
});

// ── 11. Drugie konto ──
await test("Ten sam tytuł i miejscowość z innego konta → drugi alert z ostrzeżeniem i linkiem; inna miejscowość albo to samo konto → bez", async () => {
  const loc = "25999 Kampen (Sylt)";
  const R1 = { id: "5500000131", title: "Canyon Torque the bruce M", price: 800, loc }, R2 = { id: "5500000132", title: "Canyon Torque the bruce M", price: 820, loc };
  const R3 = { id: "5500000133", title: "Canyon Torque the bruce M", price: 840, loc: "80331 München" }, R4 = { id: "5500000134", title: "Canyon Torque the bruce M", price: 860, loc };
  const seller = { [R1.id]: "111", [R2.id]: "222", [R3.id]: "333", [R4.id]: "222" };
  let phase = 1;
  const steps = [[A], [A, R1], [A, R1, R2], [A, R1, R2, R3]];
  const app = await openApp({ cfg: { nightCheckEnabled: false }, world: { search: (k) => k === "torque" ? steps[Math.min(phase, steps.length) - 1] : [], detail: (id) => ({ desc: `${GOOD} Nr ${id}`, seller: seller[id] || "9" }),
    ai: (b) => b.action ? {} : ofTitle(b, R1.title) ? geminiResp(analysisJson({ ostrzezenia: "cena podejrzanie niska" })) : NO() } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/);
    for (let n = 1; n <= 3; n++) { phase = n + 1; await app.waitUntil(() => deals(app.st).length === n, 30000, `alert ${n}`); }
    const warn = deals(app.st).map(d => fieldsOf(d)["⚠️ Do sprawdzenia"] || "");
    assert.ok(!/innego konta/.test(warn[0]), "pierwszy bez ostrzeżenia");
    assert.match(warn[1], /^ten sam tytuł i ta sama miejscowość z innego konta: https:\/\/www\.kleinanzeigen\.de\/s-anzeige\/5500000131 \(800€, też okazja\) — możliwe oszustwo, sprawdź sprzedawcę; cena podejrzanie niska/);
    assert.ok(!/innego konta/.test(warn[2]), "inna miejscowość");
    await app.waitLog(/👥 Ten sam tytuł i ta sama miejscowość z innego konta \(ogłoszenie 5500000131\)/, 5000);
  } finally { await close(app); }
});

// ── 12. Pisownia w sicie szybkiego toru ──
await test("Sito: odmiany pisowni trafiają do właściwych wyszukiwań, podobne nazwy — nie", async () => {
  const cut = (from, to) => { const i = src.indexOf(from); return src.slice(i, src.indexOf(to, i) + to.length); };
  const code = [cut("const BIKE_MODELS = [", "\n];"), cut("const feedNormText =", ";\n"), cut("const feedTermsOf =", "\n};"), cut("const feedHasWord =", ";\n"), cut("const feedSieve =", "\n};")].join("\n");
  const sieve = new Function(`${code}\nreturn (title, desc = "") => feedSieve({ title, desc, price: null }, BIKE_MODELS.filter(b => !b.isCategory), () => [0, 9e9])?.id || null;`)();
  for (const [title, id] of [["Specialized P3 Dirt", "specialized_p3"], ["Specialized P.3 2019", "specialized_p3"], ["Specialized P 3", "specialized_p3"], ["Rose Bruce 2", "rose_bruce"], ["Rose the bruce 2 M", "rose_bruce"],
    ["NS Zircus", "ns_bikes"], ["NS Decade 26", "ns_bikes"], ["NSbikes Movement", "ns_bikes"], ["Haibike Full Seven LT", "haibike_fullseven"], ["Haibike FullSeven 7", "haibike_fullseven"], ["Haibike SDURO All Mtn 6.0", "haibike_allmtn"],
    ["Merida E-One Sixty 500", "merida_eone"], ["Merida eONE.SIXTY 500", "merida_eone"], ["Merida eOne-Sixty", "merida_eone"], ["Focus Jam² 6.8", "focus_jam2"], ["Focus Jam 2 Bosch", "focus_jam"], ["Trek FuelEX 8", "trek_fuel_ex"], ["Trek Fuel EX9.8", "trek_fuel_ex"],
    ["Canyon Stiched 360", "canyon_stitched"], ["SantaCruz Bronson", "santa_cruz"], ["Turbo Levo Comp", "specialized_levo"], ["Raymon Trail Ray 160E", "raymon_trailray"], ["Bulls Wildedge", "bulls_wild_edge"], ["Cube Two 15", "cube_two15"]]) assert.equal(sieve(title), id, title);
  for (const [title, bad] of [["Focus Jam 29 Zoll", "focus_jam2"], ["Trek Fuel Pump", "trek_fuel_ex"], ["Specialized Rockhopper", "specialized_p3"], ["Canyon Torquemada", "canyon_torque"], ["Merida Big Nine", "merida_eone"], ["Rose Backroad", "rose_bruce"]]) assert.notEqual(sieve(title), bad, title);
});

// ── 13. Codzienna kopia pamięci ──
await test("Kopia dzienna: raz na dobę, bez kluczy; wczytanie kopii z laptopa zostawia klucze z przeglądarki; błąd widoczny w Ustawieniach", async () => {
  const cfg = { nightCheckEnabled: false, claudeKey: "sk-ant-TAJNE", cheapdevKey: "cd-TAJNE", groqClassifierKey: "gsk_TAJNE", discordBot: { on: false, token: "BOT-TAJNE", guild: "1", deal: "2" }, maxBuyPrice: 1300 };
  const backup = { ddf_cfg: JSON.stringify({ maxBuyPrice: 1111, discordBot: { on: false, token: "", guild: "7", deal: "8" }, kopiaBezKluczy: true, filterV655: true, verV655: true, selectedBikes: ["canyon_torque"] }), ddf_seen: JSON.stringify([{ id: "5599999999", price: 700, lowest: 700, lastSeenAt: Date.now() }]) };
  const app = await openApp({ cfg, world: { search: () => [], ai: () => ({}), backup } });
  try {
    await app.page.addInitScript(() => { window.__DDF_FORCE_BACKUP = true; window.__DDF_TEST = { backupDelayMs: 200 }; });
    await app.page.reload(); await app.page.waitForTimeout(1500);
    assert.equal(app.st.backups?.length, 1, "jedna kopia");
    const sent = JSON.stringify(app.st.backups[0]);
    assert.ok(!/TAJNE|webhooks/.test(sent), "bez kluczy, tokenu i webhooków");
    const c = JSON.parse(app.st.backups[0].ddf_cfg);
    assert.equal(c.maxBuyPrice, 1300); assert.equal(c.discordBot.guild, "1"); assert.equal(c.discordBot.on, false); assert.equal(c.kopiaBezKluczy, true);
    assert.ok(!("ddf_backup" in app.st.backups[0]));
    await app.page.reload(); await app.page.waitForTimeout(1500);
    assert.equal(app.st.backups.length, 1, "druga dopiero następnego dnia");
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; }));
    assert.match(await app.page.getByTestId("auto-backup").innerText(), /ostatnia \d\d\.\d\d, \d\d:\d\d · 2,0 MB/);
    await app.page.getByRole("button", { name: /Wczytaj kopię z laptopa/ }).click();
    await app.page.getByText(/Kopia z laptopa z 2026-12-21: 2 pozycji\. Kluczy API, webhooków i tokenu bota w niej nie ma/).waitFor({ timeout: 5000 });
    await app.page.getByRole("button", { name: /Wczytaj \(zastąpi obecną pamięć\)/ }).click();
    await app.page.waitForTimeout(1500);
    const n = JSON.parse(await app.ls("ddf_cfg"));
    assert.equal(n.maxBuyPrice, 1111); assert.equal(n.claudeKey, "sk-ant-TAJNE"); assert.equal(n.groqClassifierKey, "gsk_TAJNE"); assert.equal(n.discordBot.token, "BOT-TAJNE"); assert.equal(n.discordBot.guild, "7");
    assert.ok(!("kopiaBezKluczy" in n)); assert.ok((await app.ls("ddf_seen")).includes("5599999999"));
  } finally { await app.close(); }
  const bad = await openApp({ cfg: { nightCheckEnabled: false }, world: { search: () => [], ai: () => ({}), backupStatus: 503 } });
  try {
    await bad.page.addInitScript(() => { window.__DDF_FORCE_BACKUP = true; window.__DDF_TEST = { backupDelayMs: 200 }; });
    await bad.page.reload();
    await bad.waitLog(/⚠️ Dzienna kopia pamięci skanera się nie udała \(test\) — ponawiam co 10 min/, 5000);
  } finally { await bad.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
