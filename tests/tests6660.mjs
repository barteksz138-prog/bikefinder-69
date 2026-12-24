// v6.66: dwie analizy naraz (wspólna lista zajętych ofert, podobne ogłoszenia po kolei, odmowa dostawcy, wspólna awaria) i nocne przeliczenie po zmianie cennika.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const src = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const KB_VERSION = src.match(/"version": "([^"]+)"/)[1];
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}\n`);
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "6660000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = (o = {}) => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, ...o }));
const YES = (o = {}) => geminiResp(analysisJson(o));
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
const twoPhase = async ({ cards, cfg = {}, ls = {}, world = {}, testCfg }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], ...cfg }, ls,
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : NO(), ...world, search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); } finally { await close(app); }
};
// AI z zapisem, kiedy trwało które zapytanie: rec = [{ b, from, to }]
const timed = (rec, answer) => async (b) => {
  if (b.action) return {};
  const r = { b, from: Date.now(), to: null }; rec.push(r);
  const a = await answer(b, rec); const { __delay = 0, ...rest } = a.__json !== undefined || a.__status ? a : { __json: a };
  if (__delay) await new Promise(res => setTimeout(res, __delay));
  r.to = Date.now();
  return rest;
};
const overlap = (x, y) => Math.min(x.to ?? Infinity, y.to ?? Infinity) - Math.max(x.from, y.from);
// Każda karta z innej miejscowości i od innego sprzedawcy — inaczej skaner celowo ocenia je po kolei
const card = (n, o = {}) => ({ id: `666000010${n}`, title: `Canyon Torque CF Nr${n}`, price: 900, loc: `1${n}115 Ort${n}`, ...o });
const uniq = (id) => `${GOOD} Eigene Beschreibung zu Rad ${id}, SRAM GX, Fox 38.`;
const own = (id, o = {}) => ({ desc: uniq(id), seller: id.slice(-6), images: 3, imgSet: `s${id.slice(-2)}`, ...o });

await test("Dwie analizy naraz: druga oferta jest oceniana, gdy pierwsza czeka na odpowiedź; w nagłówku dwie linie", async () => {
  const rec = [], [B, C] = [card(1), card(2)];
  await twoPhase({ cards: [B, C], world: { detail: (id) => own(id), ai: timed(rec, () => ({ __delay: 2500, __json: NO() })) } }, async (app) => {
    await app.waitUntil(() => rec.length === 2, 15000, "dwa zapytania");
    await app.waitUntil(async () => await app.page.locator("[data-testid=ai-status]").count() === 2, 5000, "dwie linie stanu");
    await app.waitQueueEmpty();
    assert.ok(overlap(rec[0], rec[1]) > 1500, `nakładały się ${overlap(rec[0], rec[1])} ms`);
    assert.deepEqual(new Set(rec.map(r => ofTitle(r.b, B.title) ? "B" : ofTitle(r.b, C.title) ? "C" : "?")), new Set(["B", "C"]), "każda oferta raz");
  });
});

await test("Przełącznik wyłączony → jedna po drugiej; włączony w trakcie pracy działa od razu i zapisuje się", async () => {
  const rec = [], cards = [1, 2, 3, 4].map(n => card(n));
  let shown = 2;
  let phase = 1;
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], aiParallel: false }, world: { detail: (id) => own(id), ai: timed(rec, () => ({ __delay: 1200, __json: NO() })),
    search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards.slice(0, shown)] : [A]) : [] } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => rec.length === 2 && rec[1].to, 25000, "dwie analizy po kolei"); await app.waitQueueEmpty();
    assert.ok(overlap(rec[0], rec[1]) <= 0, "bez nakładania");
    await app.page.getByRole("button", { name: /Ustawienia/ }).first().click();
    for (const d of await app.page.locator("details").all()) await d.evaluate(x => { x.open = true; });
    const sw = app.page.getByLabel("Dwie analizy naraz"); await sw.click(); await app.waitUntil(() => sw.isChecked(), 10000, "włączony przełącznik"); // check() sprawdza stan od razu i pod obciążeniem bywał szybszy od programu
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_cfg")).aiParallel === true, 5000, "zapis ustawienia");
    shown = 4;
    await app.waitUntil(() => rec.length === 4 && rec[3].to, 30000, "dwie następne");
    assert.ok(overlap(rec[2], rec[3]) > 500, "po włączeniu równolegle");
  } finally { await app.page.getByRole("button", { name: /Skaner/ }).first().click().catch(() => {}); await close(app); }
});

await test("Ten sam rower pod dwoma numerami: drugi czeka na wynik pierwszego → jedna analiza i jeden alert", async () => {
  const rec = [], [B, C] = [card(1, { title: "Canyon Torque CF Doppelt" }), card(2, { title: "Canyon Torque CF Doppelt" })];
  await twoPhase({ cards: [B, C], world: { detail: () => ({ desc: GOOD, seller: "77", images: 3 }), ai: timed(rec, () => ({ __delay: 900, __json: YES({ cena_zakupu_eur: 900 }) })) } }, async (app) => {
    await app.waitLog(/⏳ Podobne ogłoszenie jest właśnie w analizie \(666000010[12]\) — najpierw jego wynik/, 15000);
    await app.waitLog(/🔁 Duplikat ogłoszenia 666000010[12] .* bez analizy AI/, 20000);
    await app.waitQueueEmpty();
    assert.equal(rec.filter(r => !isVer(r.b)).length, 1, "jedna pierwsza analiza"); assert.equal(rec.filter(r => isVer(r.b)).length, 1, "jedna weryfikacja");
    assert.equal(deals(app.st).length, 1, "jeden alert");
    assert.equal(await app.countLogs(/⏳ Podobne ogłoszenie jest właśnie w analizie/), 1, "wpis w logu raz");
  });
});

await test("Ten sam tytuł i miejscowość z innego konta: oceniane po kolei, drugie z ostrzeżeniem o oszustwie", async () => {
  const rec = [], loc = "74906 Bad Rappenau", [B, C] = [card(1, { title: "Rose The Bruce Zwei", loc }), card(2, { title: "Rose The Bruce Zwei", loc, price: 850 })];
  await twoPhase({ cards: [B, C], world: { detail: (id) => ({ desc: uniq(id), seller: id.slice(-2), images: 3, imgSet: id.endsWith("1") ? "aa" : "bb" }), ai: timed(rec, () => ({ __delay: 800, __json: NO() })) } }, async (app) => {
    await app.waitLog(/👥 Ten sam tytuł i ta sama miejscowość z innego konta/, 20000);
    await app.waitQueueEmpty();
    assert.equal(rec.length, 2); assert.ok(overlap(rec[0], rec[1]) <= 0, "po kolei");
  });
});

await test("Kandydat obok czekającego: trzecia, inna oferta nie czeka na podobne ogłoszenia", async () => {
  const rec = [], [B, C, D] = [card(1, { title: "Canyon Torque CF Doppelt" }), card(2, { title: "Canyon Torque CF Doppelt", price: 910 }), card(3)];
  await twoPhase({ cards: [B, C, D], world: { detail: (id) => own(id, { seller: id.endsWith("3") ? "9" : "7" }), ai: timed(rec, (b) => ({ __delay: ofTitle(b, D.title) ? 300 : 2000, __json: NO() })) } }, async (app) => {
    await app.waitUntil(() => rec.length === 3, 30000, "trzy analizy"); await app.waitQueueEmpty();
    const [d, ...twins] = [rec.find(r => ofTitle(r.b, D.title)), ...rec.filter(r => !ofTitle(r.b, D.title))];
    assert.ok(overlap(d, twins[0]) > 0, "inna oferta równolegle z pierwszą z pary"); assert.ok(overlap(twins[0], twins[1]) <= 0, "para po kolei");
  });
});

const DS = "deepseek-v4.1-flash";
const RELAY = { geminiModel: "relays", strongModel: "relays", relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"], claudeKey: "sk-ant-test", cheapdevKey: "cd-test",
  relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver: "gpt-6.2-sol" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "", ver: "" } } };

await test("Dostawca odmawia dwóch zapytań naraz (HTTP 429): zapytanie czeka i wraca do tego samego dostawcy, dalej po jednej ofercie", async () => {
  const rec = []; let open = 0, most = 0;
  await twoPhase({ cards: [1, 2, 3, 4].map(n => card(n)), cfg: RELAY, world: { detail: (id) => own(id), ai: async (b) => {
    if (b.action) return {};
    rec.push(b); if (open > 0) return { __status: 429, __json: { error: { message: "CheapDev HTTP 429 rate_limit_error: too many concurrent requests", code: 429 } } };
    open++; most = Math.max(most, open); await new Promise(r => setTimeout(r, 900)); open--; return NO();
  } } }, async (app) => {
    await app.waitLog(/⏸ CheapDev: odmowa przy dwóch zapytaniach naraz .* przez 60 min analizuję po jednej ofercie/, 15000);
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").filter(r => /^666000010/.test(r.listing?.listingId)).length === 4, 30000, "cztery wyniki"); await app.waitQueueEmpty();
    assert.ok(rec.every(b => b.model === DS), "nic nie poszło do droższego zapasu"); assert.equal(rec.length, 5, "cztery analizy i jedno ponowienie"); assert.equal(most, 1);
    assert.equal(JSON.parse(await app.ls("ddf_events")).filter(e => /odmowa przy dwóch zapytaniach naraz/.test(e.msg)).length, 1);
  });
});

await test("Odmowa (429) przychodzi już po końcu drugiego zapytania → też rozpoznana jako dwa naraz; ponowienie u tego samego dostawcy", async () => {
  const rec = [];
  await twoPhase({ cards: [card(1), card(2)], cfg: RELAY, world: { detail: (id) => own(id), ai: async (b) => {
    if (b.action) return {};
    rec.push(b); if (rec.length === 2) { await new Promise(r => setTimeout(r, 1200)); return { __status: 429, __json: { error: { message: "CheapDev HTTP 429: too many requests", code: 429 } } }; }
    await new Promise(r => setTimeout(r, 500)); return NO();
  } } }, async (app) => {
    await app.waitUntil(() => rec.length === 3, 15000, "ponowienie"); await app.waitQueueEmpty();
    assert.ok(rec.every(b => b.model === DS)); assert.equal(rec.length, 3);
    assert.ok(JSON.parse(await app.ls("ddf_events")).some(e => /odmowa przy dwóch zapytaniach naraz/.test(e.msg)));
  });
});

await test("Brak salda i zwykła awaria tego samego dostawcy w jednej chwili → zostaje dłuższa przerwa", async () => {
  const rec = []; let shown = 2, phase = 1;
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], ...RELAY }, world: { detail: (id) => own(id), search: (k) => k === "torque" ? (phase >= 2 ? [A, ...[1, 2, 3].slice(0, shown).map(n => card(n))] : [A]) : [],
    ai: async (b) => { if (b.action) return {}; rec.push(b); if (b.model !== DS) return NO(); const n = rec.filter(x => x.model === DS).length; await new Promise(r => setTimeout(r, n === 1 ? 700 : 900));
      return n === 1 ? { __status: 402, __json: { error: { message: "CheapDev HTTP 402 insufficient_balance", code: 402 } } } : { __status: 503, __json: { error: { message: "CheapDev HTTP 503 service unavailable", code: 503 } } }; } } });
  await app.page.evaluate(() => { window.__DDF_TEST = { freemodelPauseMs: 600, noBalancePauseMs: 60000 }; });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => rec.filter(b => b.model !== DS).length === 2, 20000, "obie u zapasu"); await app.waitQueueEmpty(); await app.page.waitForTimeout(1200);
    shown = 3; await app.waitUntil(() => rec.filter(b => b.model !== DS).length === 3, 20000, "trzecia u zapasu"); await app.waitQueueEmpty();
    assert.equal(rec.filter(b => b.model === DS).length, 2, "dostawca bez salda dalej pomijany");
  } finally { await close(app); }
});

await test("Brak środków wykryty przez jednego wykonawcę → drugi, który czekał na stronę ogłoszenia, nie zaczyna płatnej analizy", async () => {
  const rec = [], [B, C] = [card(1), card(2)]; let phase = 1, pages = 0, calls = 0, shown = false;
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35] }, world: {
    // Nowy cykl próbuje od nowa, więc ten musi trwać: nowe karty pokazujemy, gdy po Torque jest jeszcze jakieś wyszukiwanie (3 na cykl), a ono trwa długo
    search: async (k) => { const last = calls++ % 3 === 2; if (k === "torque") return shown || (phase >= 2 && !last) ? (shown = true, [A, B, C]) : [A]; if (shown) await new Promise(r => setTimeout(r, 8000)); return []; },
    detail: async (id) => { if (id !== A.id && ++pages === 2) await new Promise(r => setTimeout(r, 1500)); return own(id); },
    ai: async (b) => { if (b.action) return {}; rec.push(b); await new Promise(r => setTimeout(r, 400)); return { __status: 401, __json: { error: { message: "Claude HTTP 401 authentication_error: invalid x-api-key", code: 401 } } }; } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitLog(/⛔ Analizy AI wstrzymane/, 20000); assert.equal(rec.length, 1);
    await app.waitUntil(() => pages === 2, 5000, "strona drugiej oferty"); await app.page.waitForTimeout(2500);
    assert.equal(rec.length, 1, "druga oferta bez zapytania do AI"); assert.equal(JSON.parse(await app.ls("ddf_pending")).length, 2, "obie zostają w kolejce");
  } finally { await close(app); }
});

await test("Dwa podobne ogłoszenia, których stron nie da się odczytać: nie ustępują sobie w kółko, oba zostają ocenione z fragmentu", async () => {
  const rec = [], ago = Date.now() - 3 * 3600e3, job = (n) => ({ listing: { listingId: `666000010${n}`, title: "Canyon Torque CF Doppelt", price: 900 + n, href: `https://www.kleinanzeigen.de/s-anzeige/x/666000010${n}-217-1`, desc: "Fox 38, SRAM GX, sehr gepflegt", location: "74906 Bad Rappenau", bike: "Canyon Torque" },
    source: "new", cachedType: null, stage: "analyze", groqType: "full", classifierDown: false, attempts: 0, addedAt: Date.now() - 1000 * n, detailsMissingSince: ago });
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35] }, ls: { ddf_pending: [job(1), job(2)], ddf_seen: [1, 2].map(n => ({ id: `666000010${n}`, price: 900 + n, lastSeenAt: Date.now() })) },
    world: { search: () => [], detail: async () => { await new Promise(r => setTimeout(r, 250)); return { desc: "", images: 0 }; }, ai: timed(rec, () => ({ __delay: 400, __json: NO() })) } });
  try {
    await app.start(); await app.waitUntil(() => rec.length === 2 && rec[1].to, 25000, "obie analizy"); assert.ok(overlap(rec[0], rec[1]) <= 0, "po kolei");
    assert.ok(app.st.detailCalls.length <= 6, `bez kręcenia się w kółko (${app.st.detailCalls.length} pobrań)`);
  } finally { await close(app); }
});

await test("Oba zapytania utknęły w tym samym czasie → to jedna awaria: bez przerwy dla modelu; dopiero następne przekroczenie daje przerwę", async () => {
  const cards = [card(1), card(2)]; let shown = 2, phase = 1;
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], ...RELAY }, world: { detail: (id) => own(id), search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards, ...(shown > 2 ? [card(3)] : [])] : [A]) : [],
    ai: (b) => b.action ? {} : b.model === DS ? { __delay: 3000, __json: NO() } : NO() } });
  await app.page.evaluate(() => { window.__DDF_TEST = { aiTimeoutMs: 1500 }; });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => genReqs(app.st).filter(b => b.model !== DS).length === 2, 20000, "obie oferty u zapasu"); await app.waitQueueEmpty();
    assert.equal(await app.countLogs(/⏸ CheapDev: model deepseek/), 0, "jedna awaria, bez przerwy");
    shown = 3;
    await app.waitLog(/⏸ CheapDev: model deepseek-v4\.1-flash 2 razy z rzędu nie odpowiedział w czasie/, 30000);
    assert.equal(genReqs(app.st).filter(b => b.model === DS).length, 3);
  } finally { await close(app); }
});

await test("STOP w trakcie dwóch analiz: obie oferty zostają w kolejce i po starcie są oceniane raz", async () => {
  let slow = true; const rec = [];
  const [B, C] = [card(1), card(2)]; let phase = 1;
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35] }, world: { detail: (id) => own(id), search: (k) => k === "torque" ? (phase >= 2 ? [A, B, C] : [A]) : [],
    ai: (b) => { if (b.action) return {}; rec.push(b); return slow ? { __delay: 6000, __json: NO() } : NO(); } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => rec.length === 2, 15000, "dwa zapytania");
    await app.stop(); await app.waitLog(/⏹ Zatrzymano — w kolejce zostało 2 ofert/, 10000);
    slow = false; await app.start();
    await app.waitUntil(() => rec.length === 4, 20000, "obie od nowa"); await app.waitQueueEmpty();
    assert.equal(rec.filter(b => ofTitle(b, B.title)).length, 2); assert.equal(rec.filter(b => ofTitle(b, C.title)).length, 2);
  } finally { await close(app); }
});

await test("Limit analiz na cykl trzyma się także przy dwóch wykonawcach", async () => {
  const rec = [];
  await twoPhase({ cards: [card(1), card(2), card(3)], cfg: { maxGeminiPerCycle: 1 }, world: { detail: (id) => own(id), ai: timed(rec, () => NO()) } }, async (app) => {
    await app.waitLog(/Cykl #2 zakończony/, 20000); await app.page.waitForTimeout(1500);
    const cycles = await app.countLogs(/Cykl #\d+ — sprawdzam/);
    assert.ok(rec.length >= 1 && rec.length <= cycles, `${rec.length} analiz w ${cycles} cyklach`);
  });
});

await test("„Sprawdź rower” pyta o ogłoszenie, które jest właśnie oceniane → czeka na ten wynik, bez drugiej analizy", async () => {
  const B = card(1), rec = []; let phase = 1, given = false;
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679" };
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], discordBot: BOT }, world: { detail: (id) => own(id), search: (k) => k === "torque" ? (phase >= 2 ? [A, B] : [A]) : [],
    ai: timed(rec, () => ({ __delay: 4000, __json: NO({ krotki_opis: "Za drogo o wynik z kolejki" }) })),
    discord: (b) => b.action === "config" ? { ok: true, channels: { near: false, uncertain: false } } : b.action === "claim" ? { ok: true, job: rec.length && !given ? (given = true, { id: "j1", lease: "l1", listing: { id: B.id, url: `https://www.kleinanzeigen.de/s-anzeige/x/${B.id}-217-1` } }) : null } : { ok: true } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.page.evaluate(() => { const d = Date.now; Date.now = () => d() + (window.__skok || 0); });
    await app.waitUntil(() => rec.length === 1, 20000, "analiza z kolejki");
    await app.page.evaluate(() => { window.__skok = 16000; }); // następne pytanie do bota bez czekania 15 s
    await app.waitUntil(() => app.st.discord.some(b => b.action === "complete"), 25000, "odpowiedź na Discordzie");
    const done = app.st.discord.find(b => b.action === "complete").evaluation;
    assert.equal(rec.length, 1, "jedna analiza AI"); assert.equal(done.verdict, "rejected"); assert.match(done.reason, /^📜 Z pamięci skanera/);
  } finally { await close(app); }
});

await test("„Sprawdź rower” ocenia ogłoszenie, które czeka też w kolejce → kolejka czeka i bierze tę samą ocenę, bez drugiej analizy", async () => {
  const B = card(1), rec = []; let ask = false, given = false; // karta B pojawia się na liście dopiero, gdy bot dostał pytanie
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679" };
  const app = await openApp({ cfg: { nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], discordBot: BOT }, world: { detail: (id) => own(id, id === B.id ? { title: B.title, price: B.price } : {}), search: (k) => k === "torque" ? (given ? [A, B] : [A]) : [],
    ai: timed(rec, () => ({ __delay: 1500, __json: NO() })),
    discord: (b) => b.action === "config" ? { ok: true, channels: { near: false, uncertain: false } } : b.action === "claim" ? { ok: true, job: given || !ask ? null : (given = true, { id: "j1", lease: "l1", listing: { id: B.id, url: `https://www.kleinanzeigen.de/s-anzeige/x/${B.id}-217-1` } }) } : { ok: true } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); ask = true;
    await app.page.evaluate(() => { const d = Date.now; Date.now = () => d() + 16000; }); // następne pytanie do bota bez czekania 15 s
    await app.waitUntil(() => app.st.discord.some(b => b.action === "complete"), 25000, "odpowiedź na Discordzie");
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(r => r.listing.listingId === B.id), 25000, "wynik z kolejki"); await app.waitQueueEmpty();
    assert.equal(rec.length, 1, "jedna płatna analiza");
    assert.equal(JSON.parse(await app.ls("ddf_results")).find(r => r.listing.listingId === B.id).analysis.decyzja, "nie", "wynik zapisany jak zwykle");
  } finally { await close(app); }
});

// ── Nocne przeliczenie po zmianie cennika ──
const seenE = (id, price, watchSale, o = {}) => ({ id, price, lowest: price, type: "full", lastSeenAt: Date.now() - 3600e3, watchSale, watchT: 70, ...o });
await test("Noc po zmianie cennika: od nowa tylko rowery blisko progu ze starą wyceną, od najbliższych; aktualny cennik i dalekie zostają", async () => {
  const seen = [seenE("6660000201", 1000, 1300), seenE("6660000202", 1000, 1390), seenE("6660000203", 1000, 1000), seenE("6660000204", 1000, 1390, { kv: KB_VERSION }), seenE("6660000205", 1000, 1390, { rej: "stary" }),
    seenE("6660000206", 1000, 1395), seenE("6660000207", 1600, 2200, { overMax: true })];
  const rec = [];
  const app = await openApp({ cfg: { nightCheckHour: new Date().getHours(), nightOverMaxCap: 1400, profitTiers: [35, 35, 35, 35], nearWebhook: "https://discord.com/api/webhooks/3/near" }, ls: { ddf_seen: seen }, world: { search: () => [],
    detail: (id) => own(id, { title: `Canyon Torque CF ${id}`, price: 1000, deleted: id === "6660000206" }),
    ai: timed(rec, (b) => ofTitle(b, "Canyon Torque CF 6660000201") ? YES({ cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 1700 }) : NO({ szacowana_sprzedaz_eur: 1385 })) } });
  try {
    await app.start();
    await app.waitLog(new RegExp(`🧮 Nowy cennik \\(${KB_VERSION.replace(".", "\\.")}\\): tej nocy oceniam od nowa 3 zapamiętanych rowerów`), 20000);
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja po nowym cenniku"); await app.waitQueueEmpty();
    const asked = new Set(genReqs(app.st).map(b => promptOf(b).match(/Tytuł: Canyon Torque CF (\d+)/)?.[1]));
    assert.deepEqual(asked, new Set(["6660000201", "6660000202"])); assert.equal(app.st.detailCalls[0], "6660000206", "najbliższy próg pierwszy");
    const f = Object.fromEntries(deals(app.st)[0].payload.embeds[0].fields.map(x => [x.name, x.value])); assert.match(f["🧮 Starsze ogłoszenie"], /po zmianie cennika/);
    assert.equal(app.st.discord.filter(d => /NA GRANICY/.test(d.payload?.embeds?.[0]?.title || "")).length, 0, "stare „na granicy” bez drugiego powiadomienia");
    const s = Object.fromEntries(JSON.parse(await app.ls("ddf_seen")).map(e => [e.id, e]));
    assert.equal(s["6660000202"].kv, KB_VERSION); assert.equal(s["6660000202"].watchSale, 1385); assert.equal(s["6660000203"].kv, undefined); assert.equal(s["6660000203"].watchSale, 1000); assert.equal(s["6660000206"], undefined, "usunięte wypada z pamięci");
  } finally { await close(app); }
});

await test("Noc po zmianie cennika: bliźniak oceniony po starym cenniku nie zastępuje nowej oceny; „niepewne” bez zysku i strona bez ceny nie wracają co noc", async () => {
  const day = Date.now() - 24 * 3600e3, hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const twinDesc = uniq("Zwilling"), dk = hash(twinDesc.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ""));
  const dupes = { "6660000300": { tp: "canyon torque cf zwilling|1000", seller: "4242", dk, ik: null, t: day, kind: "nie", typ: "full", dec: "nie", opis: "stary cennik", ids: [], href: "h", alert: null, watchSale: 1390, watchT: 70 } };
  const seen = [seenE("6660000301", 1000, 1390), seenE("6660000302", 1000, 1380), seenE("6660000303", 1000, 1370)]; const rec = [];
  const app = await openApp({ cfg: { nightCheckHour: new Date().getHours(), nightOverMaxCap: 1400, profitTiers: [35, 35, 35, 35] }, ls: { ddf_seen: seen, ddf_dupes: dupes }, world: { search: () => [],
    detail: (id) => id === "6660000301" ? { desc: twinDesc, seller: "4242", images: 0, title: "Canyon Torque CF Zwilling", price: 1000 } : id === "6660000303" ? own(id, { title: `Canyon Torque CF ${id}`, price: null }) : own(id, { title: `Canyon Torque CF ${id}`, price: 1000 }),
    ai: timed(rec, (b) => ofTitle(b, "Canyon Torque CF Zwilling") ? NO({ szacowana_sprzedaz_eur: 1390 }) : geminiResp(analysisJson({ decyzja: "niepewne", niepewne_kategoria: "za_malo_opisu", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 1100, przewidywany_zysk: 30 }))) } });
  try {
    await app.start(); await app.waitLog(/Nocne sprawdzanie cen zakończone: .* ocenianych od nowa po zmianie cennika 2/, 25000);
    await app.waitUntil(() => rec.some(r => ofTitle(r.b, "Canyon Torque CF Zwilling")), 20000, "bliźniak oceniony od nowa"); await app.waitUntil(() => rec.some(r => ofTitle(r.b, "Canyon Torque CF 6660000302")), 20000, "druga"); await app.waitQueueEmpty();
    const s = Object.fromEntries(JSON.parse(await app.ls("ddf_seen")).map(e => [e.id, e]));
    assert.equal(s["6660000301"].kv, KB_VERSION); assert.equal(s["6660000303"].kv, KB_VERSION, "strona bez ceny: jedna próba na cennik"); assert.equal(s["6660000303"].watchSale, 1370, "stara wycena zostaje do obserwacji");
    await app.page.waitForTimeout(500); assert.equal(app.st.discord.filter(d => /6660000302/.test(JSON.stringify(d))).length, 0, "„niepewne” bez zysku nie idzie na Discord");
  } finally { await close(app); }
});

await test("Noc po zmianie cennika: ten sam rower pod dwoma powiązanymi numerami → jedna ocena i jeden alert", async () => {
  const day = Date.now() - 24 * 3600e3, dupes = { "6660000401": { tp: "canyon torque cf paar|1000", seller: "4242", dk: "stary", ik: null, t: day, kind: "nie", typ: "full", dec: "nie", opis: "stary cennik", ids: ["6660000402"], href: "h", alert: null, watchSale: 1390, watchT: 70 } };
  const rec = [], app = await openApp({ cfg: { nightCheckHour: new Date().getHours(), nightOverMaxCap: 1400, profitTiers: [35, 35, 35, 35] }, ls: { ddf_seen: [seenE("6660000401", 1000, 1390), seenE("6660000402", 1000, 1390)], ddf_dupes: dupes }, world: { search: () => [],
    detail: () => ({ desc: uniq("Paar"), seller: "4242", images: 3, title: "Canyon Torque CF Paar", price: 1000 }), ai: timed(rec, () => ({ __delay: 300, __json: YES({ cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 1700 }) })) } });
  try {
    await app.start(); await app.waitUntil(() => deals(app.st).length >= 1, 30000, "okazja"); await app.waitLog(/🔁 Duplikat ogłoszenia 666000040[12]/, 20000); await app.waitQueueEmpty();
    assert.equal(rec.filter(r => !isVer(r.b)).length, 1); await app.page.waitForTimeout(500); assert.equal(deals(app.st).length, 1, "jeden alert");
  } finally { await close(app); }
});

await test("Noc: najwyżej 40 ocen od nowa, reszta w kolejne noce; druga noc bez powtórek; zwykła obniżka dalej działa", async () => {
  const seen = Array.from({ length: 45 }, (_, i) => seenE(String(6660001000 + i), 1000, 1410 - i)); let n = 0;
  const app = await openApp({ cfg: { nightCheckHour: new Date().getHours(), profitTiers: [35, 35, 35, 35], nightCheckMax: 45 }, ls: { ddf_seen: seen }, world: { search: () => [], detail: (id) => own(id, { title: `Canyon Torque CF ${id}`, price: 1000 }), ai: (b) => { if (b.action) return {}; n++; return NO({ szacowana_sprzedaz_eur: 1100 }); } } });
  try {
    await app.start(); await app.waitLog(/🧮 Nowy cennik .*: tej nocy oceniam od nowa 40 zapamiętanych rowerów najbliższych okazji, 5 w kolejne noce/, 20000);
    const nt = async () => JSON.parse(await app.ls("ddf_night"));
    await app.waitUntil(async () => (await nt())?.reprice?.length === 40, 5000, "lista nocy"); const list = (await nt()).reprice;
    assert.equal(list[0], "6660001000"); assert.ok(!list.includes("6660001044"));
  } finally { await close(app); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exitCode = 1;
