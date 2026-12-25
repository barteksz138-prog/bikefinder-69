import { openApp, closeBrowser, analysisJson, geminiResp, groqResp, contentKeyOf } from "./harness.mjs";
import { createNetCheck, NET_HOSTS } from "../lib/net-check.mjs";
import { openLaptop } from "./laptop.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// v6.84: brak internetu (25.12.2026, 3:07–10:15) — skaner czeka i niczego nie traci; rowery, których AI nie oceniła, wracają raz; po długiej przerwie ocena nie stoi do końca przeglądu
const KB_VERSION = readFileSync(new URL("../public/index.html", import.meta.url), "utf8").match(/"version": "([^"]+)"/)[1];
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 600)}`); } }
const DESC = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "6840000001", title: "Canyon Torque AL alt", price: 1000 }, B = { id: "6840000002", title: "Canyon Torque CF 8", price: 900, loc: "20115 Ort2" };
const NO = (o = {}) => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, ...o })), YES = (o = {}) => geminiResp(analysisJson(o));
const promptOf = (b) => (b.messages || []).flatMap(m => m.parts || []).map(p => p.text || "").join("\n"), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const isVer = (b) => /ADWOKAT DIABŁA/.test(promptOf(b)), isShock = (b) => /TYLNY AMORTYZATOR/.test(promptOf(b)) && !/Tytuł: /.test(promptOf(b));
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const DOWN = { __status: 502, __json: { error: { message: "fetch failed" } } }, STATUS = "https://discord.com/api/webhooks/7/status";
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
const FAST = { netPollMs: 30, netNoteMs: 100 };
// Świat z internetem, który można wyłączyć: bez niego zawodzi wszystko naraz (Kleinanzeigen, AI, Discord), a serwer na laptopie odpowiada net: false
const world = (net, { search, ai, detail, groq, ...rest } = {}) => ({
  net: () => net.up, search: (...a) => net.up ? search(...a) : { status: 500 }, detail: (id, st) => net.up ? (detail ? detail(id, st) : { desc: DESC, images: 2 }) : { status: 500 },
  ai: async (b, st) => net.up ? ai(b, st) : DOWN, groq: (b, st) => net.up ? (groq ? groq(b, st) : groqResp("full")) : { error: { message: "fetch failed" } },
  discord: (b) => net.up ? { ok: true, status: 204 } : { ok: false, status: 0, error: "fetch failed" }, ...rest });
const CFG = { cheapdevKey: "cd-test", freemodelKey: "fm-test", groqClassifierKey: "gsk_test", nightCheckEnabled: false, excludeElektryk: false, profitTiers: [35, 35, 35, 35], statusWebhook: STATUS };
const jobs = async (app) => JSON.parse(await app.ls("ddf_pending") || "[]"), resOf = async (app, id) => JSON.parse(await app.ls("ddf_results") || "[]").filter(x => x.listing?.listingId === id);

await test("sprawdzenie internetu: wystarczy jeden serwer; kilka pytań naraz = jedno sprawdzenie; odpowiedź ważna 3 s", async () => {
  let t = 1000, n = 0, up = ["discord.com"];
  const ask = createNetCheck({ now: () => t, connect: async (h) => { n++; await new Promise(r => setTimeout(r, 5)); if (!up.includes(h)) throw new Error("x"); return true; } });
  assert.equal(NET_HOSTS.length, 3); assert.deepEqual(await Promise.all([ask(), ask(), ask()]), [true, true, true]); assert.equal(n, 3);
  up = []; assert.equal(await ask(), true); assert.equal(n, 3); t += 3000; assert.equal(await ask(), false); assert.equal(n, 6); t += 3000; up = NET_HOSTS; assert.equal(await ask(), true);
});

await test("internet pada w trakcie oceny: jedno zapytanie zamiast całej kolejki dostawców, próba się nie liczy, po powrocie okazja i jeden komunikat", async () => {
  const net = { up: true }; let phase = 1, cut = false;
  const app = await openApp({ cfg: CFG, test: FAST, world: world(net, { search: (k) => k === "torque" ? (phase >= 2 ? [A, B] : [A]) : [],
    ai: (b) => { if (b.action) return {}; if (isShock(b)) return geminiResp('{"jest":"tak","gdzie":"zdj. 1"}'); if (!ofTitle(b, B.title)) return NO(); if (!cut) { cut = true; net.up = false; return DOWN; } return YES(); } }) });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitLog(/🔌 Brak internetu — wyszukiwania, oceny i nocne sprawdzanie cen czekają/, 30000); await app.waitLog(/🔌 Internet padł w trakcie oceny — oferta zostaje w kolejce: Canyon Torque CF 8/);
    const seen = () => [app.st.aiReqs.length, Object.values(app.st.searchCalls).reduce((a, x) => a + x, 0), app.st.detailCalls.length, app.st.discord.length, app.st.groqReqs.length].join();
    await app.page.waitForTimeout(400); const before = seen(); await app.page.waitForTimeout(700); assert.equal(seen(), before, "bez internetu żadnych zapytań poza pytaniem o internet"); assert.ok(app.st.netAsks > 5);
    assert.match(await app.page.locator("[data-testid=scan-status]").innerText(), /Brak internetu od \d\d:\d\d — czekam, ruszę sam/);
    assert.equal(app.st.aiReqs.filter(b => !b.action && ofTitle(b, B.title)).length, 1, "bez pytania zapasowych dostawców"); assert.equal(await app.countLogs(/ma awarię — przez/), 0, "bez przerwy dla dostawcy");
    const j = (await jobs(app)).find(x => x.listing.listingId === B.id); assert.ok(j, "oferta w kolejce"); assert.equal(j.attempts || 0, 0); assert.equal(j.detailsMissingSince, undefined);
    net.up = true; await app.waitLog(/🔌 Internet wrócił po .* — skanuję dalej/); await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja po powrocie");
    await app.waitLog(/✅ Problem minął: połączenie z internetem/); const msgs = app.st.discord.filter(d => d.webhookUrl === STATUS).map(d => d.payload.content);
    assert.equal(msgs.length, 1, msgs.join("|")); assert.match(msgs[0], /działa znowu[\s\S]*połączenie z internetem — problem trwał/);
  } finally { await close(app); }
});

await test("internet pada przed weryfikacją: pierwsza ocena zostaje zapisana, po powrocie idzie sama weryfikacja, a okazja nie trafia do „niepewnych”", async () => {
  const net = { up: true }; let phase = 1, cut = false; const kinds = [];
  const app = await openApp({ cfg: CFG, test: FAST, world: world(net, { search: (k) => k === "torque" ? (phase >= 2 ? [A, B] : [A]) : [],
    ai: (b) => { if (b.action) return {}; if (isShock(b)) return geminiResp('{"jest":"tak","gdzie":"zdj. 1"}'); if (!ofTitle(b, B.title)) return NO(); kinds.push(isVer(b) ? "wer" : "ocena"); if (isVer(b) && !cut) { cut = true; net.up = false; return DOWN; } return YES(); } }) });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await app.waitLog(/🔌 Internet padł w trakcie oceny — oferta zostaje w kolejce, dokończę od miejsca przerwania/, 30000);
    net.up = true; await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja"); assert.deepEqual(kinds, ["ocena", "wer", "wer"]); assert.equal((await resOf(app, B.id)).filter(r => r.analysis.decyzja === "niepewne").length, 0);
  } finally { await close(app); }
});

await test("brak internetu wykryty przez wyszukiwanie, gdy ocena miała się zacząć: żadnego zapytania do AI i żadnej zużytej próby", async () => {
  const net = { up: true }; let phase = 1, cut = false;
  const app = await openApp({ cfg: { ...CFG, selectedBikes: ["canyon_torque", "canyon_spectral", "canyon_strive", "trek_slash"] }, test: FAST, world: { ...world(net, { search: (k) => k === "torque" ? (phase >= 2 ? [A, B] : [A]) : [], ai: (b) => b.action ? {} : isShock(b) ? geminiResp('{"jest":"tak","gdzie":"zdj. 1"}') : ofTitle(b, B.title) ? YES() : NO() }),
    detail: async (id) => { if (id === B.id && !cut) { cut = true; net.up = false; await new Promise(r => setTimeout(r, 1500)); return { desc: DESC, images: 2 }; } return net.up ? { desc: DESC, images: 2 } : { status: 500 }; } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await app.waitLog(/🔌 Brak internetu/, 30000); await app.waitLog(/📄 Pełny opis .*Canyon Torque CF 8/, 10000); await app.page.waitForTimeout(600);
    assert.equal(app.st.aiReqs.filter(b => !b.action && ofTitle(b, B.title)).length, 0); assert.equal((await jobs(app)).find(x => x.listing.listingId === B.id)?.attempts || 0, 0); net.up = true; await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
  } finally { await close(app); }
});

await test("internet pada przy wyszukiwaniu i przy Groqu: bez lawiny błędów, przegląd od początku po powrocie, oferta nie idzie dalej bez typu", async () => {
  const net = { up: false }; let phase = 1;
  const app = await openApp({ cfg: { ...CFG, selectedBikes: ["canyon_torque", "canyon_spectral", "canyon_strive", "trek_slash"] }, test: FAST, world: world(net, { search: (k) => k === "torque" ? (phase >= 2 ? [A, B] : [A]) : [], ai: (b) => b.action ? {} : NO(),
    groq: (b) => { if (phase === 2 && JSON.stringify(b.messages).includes(B.title)) { phase = 3; net.up = false; return { error: { message: "fetch failed" } }; } return groqResp("full"); } }) });
  const calls = () => Object.values(app.st.searchCalls).reduce((a, x) => a + x, 0);
  try {
    await app.start(); await app.waitLog(/🔌 Brak internetu/); await app.page.waitForTimeout(500);
    assert.equal(await app.countLogs(/błąd scraping|Brak połączenia z internetem|Cykl #1 zakończony/), 0); net.up = true; await app.waitLog(/Cykl #1 zakończony/, 30000); phase = 2;
    await app.waitUntil(() => phase === 3, 30000, "Groq bez internetu"); await app.waitUntil(async () => (await app.countLogs(/🔌 Brak internetu/)) === 2, 10000, "drugi brak internetu");
    await app.page.waitForTimeout(300); assert.equal((await jobs(app)).find(x => x.listing.listingId === B.id)?.stage, "new", "oferta czeka na etapie 1"); const n = calls(); await app.page.waitForTimeout(400); assert.equal(calls(), n);
    net.up = true; await app.waitUntil(async () => (await resOf(app, B.id)).length === 1, 30000, "ocena"); assert.equal(await app.countLogs(/klasyfikator niedostępny/), 0);
  } finally { await close(app); }
});

await test("nocne sprawdzanie cen: internet pada po drugim ogłoszeniu → po powrocie ciąg dalszy od trzeciego, żadne nie przechodzi na pusto", async () => {
  const net = { up: true }, ids = [1, 2, 3, 4, 5].map(n => `684000020${n}`), opened = []; let cut = false;
  const seen = ids.map((id, i) => ({ id, price: 1000, lowest: 1000, watchSale: 1000, watchT: 70, kv: KB_VERSION, lastSeenAt: Date.now() - (30 - i) * 864e5 / 2, type: "full" }));
  const app = await openApp({ cfg: { ...CFG, nightCheckEnabled: true, nightCheckHour: new Date().getHours(), nightOverMaxCap: 1400 }, test: FAST, ls: { ddf_seen: seen }, world: world(net, { search: () => [], ai: (b) => b.action ? {} : NO(),
    detail: (id) => { if (opened.length === 2 && !cut) { cut = true; net.up = false; return { status: 500 }; } opened.push(id); return { desc: DESC, price: 990, title: `Canyon Torque ${id}` }; } }) });
  try {
    await app.start(); await app.waitLog(/🔌 Brak internetu/, 30000); await app.page.waitForTimeout(500); assert.equal(opened.length, 2); net.up = true;
    await app.waitLog(/🌙 Nocne sprawdzanie cen zakończone: sprawdzono 5\/5 · obniżek 5/, 40000); assert.deepEqual([...new Set(opened)].length, 5); assert.equal(opened.length, 5);
  } finally { await close(app); }
});

await test("zaległa okazja bez internetu nie idzie do „niepewnych”, choć strony nie da się sprawdzić; po powrocie jest wysłana", async () => {
  const net = { up: false }, title = "Canyon Torque zaległy", id = "6840000301";
  const item = { id: "o1", kind: "deal", addedAt: Date.now() - 5 * 3600e3, refreshFailedSince: Date.now() - 3 * 3600e3, tries: 1, contentKey: contentKeyOf({ title, desc: DESC }), listing: { listingId: id, title, price: 900, href: `https://www.kleinanzeigen.de/s-anzeige/x/${id}-217-1234` }, analysis: JSON.parse(analysisJson({ transport_eur: 70 })) };
  const app = await openApp({ cfg: CFG, test: FAST, ls: { ddf_outbox: [item] }, world: world(net, { search: () => [A], detail: () => ({ desc: DESC, price: 900, title }), ai: (b) => b.action ? {} : NO() }) });
  try {
    await app.start(); await app.waitLog(/🔌 Brak internetu/); await app.page.waitForTimeout(400); assert.equal(await app.countLogs(/Zaległa okazja → do niepewnych/), 0); assert.equal(JSON.parse(await app.ls("ddf_outbox")).length, 1);
    net.up = true; await app.waitUntil(() => deals(app.st).length === 1, 30000, "zaległa okazja wysłana");
  } finally { await close(app); }
});

await test("prawdziwy program na laptopie: pytanie o internet, czekanie i powrót; podgląd w drugiej karcie też mówi, na co czeka skaner", async () => {
  let lap = null, tab = null, view = null;
  try {
    lap = await openLaptop({ test: { ...FAST, scannerKeepMs: 250, scannerStateMs: 300, scannerWatchedMs: 200, viewEveryMs: 300 }, world: { search: (k) => !lap?.online() ? { status: 500 } : k === "torque" ? [A] : [], detail: () => ({ desc: DESC }), ai: () => ({}) } });
    tab = await lap.tab({ cfg: CFG }); await tab.start(); await tab.waitLog(/Cykl #1 zakończony/, 30000); await lap.internet(false); await tab.waitLog(/🔌 Brak internetu/, 60000);
    view = await lap.tab(); await view.waitUntil(async () => /Brak internetu od \d\d:\d\d — czekam/.test(await view.text()), 15000, "podgląd"); assert.equal(await tab.countLogs(/błąd scraping/), 0);
    await lap.internet(true); await tab.waitLog(/🔌 Internet wrócił po/, 15000); const n = await tab.countLogs(/Cykl #\d+ zakończony/); await tab.waitUntil(async () => (await tab.countLogs(/Cykl #\d+ zakończony/)) > n, 30000, "skanuje dalej");
  } finally { if (tab) await close(tab); if (view) await view.close(); await lap?.close(); }
});

await test("nowa wersja, a internetu akurat nie ma: karta się nie odświeża (biblioteki są w sieci), a po powrocie sieci przechodzi na nową wersję", async () => {
  const net = { up: true }, NEW = "v9.99 (test)", own = { version: () => ({ local: true, app: ready ? NEW : undefined, restarting: false }), page: (html) => ready ? html.replace(/const APP_VERSION = "[^"]+"/, `const APP_VERSION = "${NEW}"`) : html }; let ready = false;
  const app = await openApp({ cfg: CFG, test: { ...FAST, updateQuietMs: 1, updateEveryMs: 200, autostartRetryMs: 300 }, world: { ...world(net, { search: (k) => k === "torque" ? [A] : [], ai: () => ({}) }), ...own } });
  try {
    await app.page.waitForTimeout(500); net.up = false; ready = true; await app.page.waitForTimeout(1500); assert.equal(app.st.pageLoads, 1, "zatrzymana karta bez internetu"); assert.ok(app.st.netAsks > 0);
    net.up = true; await app.waitUntil(() => app.st.pageLoads === 2, 15000, "odświeżenie po powrocie internetu");
  } finally { await app.close(); }
});

await test("program przestał odpowiadać na pytanie o internet: skaner nie czeka bez końca", async () => {
  const net = { up: true }; let gone = false;
  const app = await openApp({ cfg: CFG, test: { ...FAST, netUnknownMs: 300 }, world: { ...world(net, { search: (k) => k === "torque" ? [A] : [], ai: () => ({}) }), net: () => gone ? null : net.up } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); net.up = false; await app.waitLog(/🔌 Brak internetu/, 30000); await app.page.waitForTimeout(500); assert.equal(await app.countLogs(/próbuję skanować dalej/), 0);
    net.up = gone = true; await app.waitLog(/🔌 Program na laptopie nie odpowiada na pytanie o internet — próbuję skanować dalej/, 10000); const n = await app.countLogs(/Cykl #\d+ zakończony/); await app.waitUntil(async () => (await app.countLogs(/Cykl #\d+ zakończony/)) > n, 30000, "skanuje dalej");
  } finally { await close(app); }
});

await test("internet działa, a Kleinanzeigen nie odpowiada: nazwane po imieniu, skaner nie czeka na sieć", async () => {
  let down = true;
  const app = await openApp({ cfg: { ...CFG, selectedBikes: ["canyon_torque", "canyon_spectral", "canyon_strive", "canyon_neuron", "trek_remedy", "trek_slash"] }, test: FAST, world: { net: () => true, search: (k) => down ? { status: 500 } : k === "torque" ? [A] : [], ai: () => ({}) } });
  try {
    await app.start(); await app.waitLog(/🔌 Kleinanzeigen nie odpowiada \(3 wyszukiwania pod rząd\), choć internet działa/, 30000); down = false; await app.waitLog(/✅ Problem minął: Kleinanzeigen/, 60000);
    assert.equal(await app.countLogs(/Brak internetu|Brak połączenia z internetem/), 0); const m = app.st.discord.filter(d => d.webhookUrl === STATUS).map(d => d.payload.content); assert.ok(m.some(x => /Kleinanzeigen nie odpowiada \(od \d\d:\d\d\), choć internet na laptopie działa/.test(x)), m.join("|"));
  } finally { await close(app); }
});

const failedRow = (n, o = {}, an = {}) => ({ id: n, status: "error", at: Date.now() - 3 * 3600e3, timestamp: "25.12, 05:49:00", listing: { listingId: `684000040${n}`, title: `Canyon Torque Rahmen Nr${n}`.replace("Rahmen ", ""), price: 900 + n, href: `https://www.kleinanzeigen.de/s-anzeige/684000040${n}`, desc: "", location: `1${n}115 Ort`, bike: "Canyon Torque", reprice: true, ...(o.listing || {}) },
  analysis: { typ_roweru: "?", decyzja: "niepewne", krotki_opis: "Analiza AI nie powiodła się 3× — do ręcznego sprawdzenia", ...an }, ...(o.row || {}) });
await test("rowery, których AI nie oceniła, wracają do oceny raz: bez starych, już ponowionych i ocenionych później; po restarcie nie wracają", async () => {
  const rows = [{ ...failedRow(4), id: 40, status: "skip", at: Date.now() - 3600e3, analysis: { typ_roweru: "full", decyzja: "nie", krotki_opis: "oceniony" } }, failedRow(1), failedRow(2, { row: { at: Date.now() - 50 * 3600e3 } }), failedRow(3, {}, { _again: true }), failedRow(4), failedRow(5), failedRow(7, { row: { at: Date.now() - 5 * 60e3 } })];
  const rated = [], app = await openApp({ cfg: CFG, ls: { ddf_results: rows }, world: { search: () => [A], detail: (id) => ({ desc: `${DESC} Rad ${id}.`, images: 2, imgSet: `a${id.slice(-1)}`, seller: id.slice(-6) }), ai: (b) => { if (b.action) return {}; rated.push((promptOf(b).match(/Tytuł: (.*)/) || [])[1]); return NO(); } } });
  try {
    await app.start(); await app.waitLog(/🔁 2 rowery bez oceny, bo AI wcześniej nie odpowiadała — oceniam jeszcze raz/); await app.waitUntil(async () => (await resOf(app, "6840000401")).length === 2 && (await resOf(app, "6840000405")).length === 2, 30000, "oceny");
    assert.deepEqual([...new Set(rated)].sort(), ["Canyon Torque Nr1", "Canyon Torque Nr5"]); assert.equal((await resOf(app, "6840000401"))[0].analysis.decyzja, "nie"); const n = rated.length;
    await app.page.waitForTimeout(1300); await app.page.reload(); await app.waitLog(/Cykl #1 zakończony/, 30000); await app.page.waitForTimeout(500); assert.equal(rated.length, n, "bez drugiego powrotu"); assert.equal(await app.countLogs(/🔁 .* bez oceny/), 0);
  } finally { await close(app); }
});

await test("ponowiony rower znowu bez oceny (AI nie działa, internet jest) → odłożony na stałe, bez kolejnych powrotów", async () => {
  const row = failedRow(6, { listing: { reprice: false } }), job = { listing: { ...row.listing, listingId: "6840000406" }, source: "retry", cachedType: "full", stage: "analyze", groqType: "full", attempts: 2, addedAt: Date.now() - 3600e3 };
  const app = await openApp({ cfg: { ...CFG, cheapdevKey: "", freemodelKey: "" }, ls: { ddf_pending: [job] }, world: { net: () => true, search: () => [A], ai: (b) => b.action ? {} : { __status: 500, __json: { error: { message: "Internal error" } } } } });
  try {
    await app.start(); await app.waitLog(/Analiza nie powiodła się 3× — przenoszę do niepewnych: Canyon Torque Nr6/, 30000); await app.waitUntil(async () => (await resOf(app, "6840000406")).length === 1, 10000, "wynik");
    assert.equal((await resOf(app, "6840000406"))[0].analysis._again, true); assert.equal(app.st.discord.filter(d => d.webhookUrl !== STATUS && /Torque Nr6/.test(JSON.stringify(d))).length, 0, "bez drugiego powiadomienia"); await app.page.waitForTimeout(800); assert.equal(await app.countLogs(/🔁 .* bez oceny/), 0);
  } finally { await close(app); }
});

await test("po długiej przerwie: w jednym długim przeglądzie skaner ocenia więcej niż 15 rowerów, nie czekając na jego koniec", async () => {
  const many = Array.from({ length: 22 }, (_, i) => ({ id: `68400005${10 + i}`, title: `Canyon Torque CF Nr${10 + i}`, price: 900 + i, loc: `${10 + i}115 Ort${i}` })); let phase = 1, served = false, slow = false, atEnd = 0;
  const app = await openApp({ cfg: { ...CFG, selectedBikes: ["canyon_torque", "trek_slash"], maxGeminiPerCycle: 60 }, test: { detailWindowMs: 400 }, world: { detail: (id) => ({ desc: `${DESC} Rad ${id}.`, images: 2, imgSet: `${id.slice(-2)}`, seller: id.slice(-6) }), ai: (b) => b.action ? {} : NO(),
    search: async (k, n, st) => { if (k === "torque") { served = phase >= 2; return served ? [A, ...many] : [A]; } if (served && !slow) { slow = true; const t0 = Date.now(); while (Date.now() - t0 < 20000 && new Set(st.detailCalls).size < 22) await new Promise(r => setTimeout(r, 100)); atEnd = new Set(st.detailCalls).size; phase = 3; } return []; } } });
  try {
    await app.start(); await app.waitLog(/Cykl #2 zakończony/); phase = 2; await app.waitUntil(() => phase === 3, 60000, "koniec długiego wyszukiwania"); // od cyklu 3 po „torque” idzie jeszcze jedno wyszukiwanie
    assert.equal(atEnd, 22, `w trakcie przeglądu otwarte strony: ${atEnd}`);
  } finally { await close(app); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
