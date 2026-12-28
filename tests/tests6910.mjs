import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.91 (właściciel 28.12.2026, Rose Bruce 2 za 600 €, której skaner nie widział): dział „Sport & Camping” (230, rodzaj „Radsport”) na listach,
// a raz na początku także starsze ogłoszenia z tego działu, szukane frazami zaznaczonych wyszukiwań i słowami drugiej sieci.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const now = Date.now();
const base = (ids) => ({ searches: Object.fromEntries(ids.map(id => [id, { baselineAt: now - 3600e3, lastScanAt: now - 120e3, lastNewAt: now, urlVersion: 4, priceRange: "200:1400" }])) });
const DONE = { queued: 0, done: 1 };
const LANE = (o = {}) => ({ last: { mtb: ["1"], dirt: ["1"], ebike: ["1"], road: ["1"], sport: ["1"] }, lastFullAt: 9e15, gaps: 0, sportAt: 0, sportOld: DONE, ...o });
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const analyzed = (st, t) => genReqs(st).some(b => promptOf(b).includes(t));
const ok = (b) => b.action ? {} : geminiResp(analysisJson());
const lane = async (app) => JSON.parse(await app.ls("ddf_fast_lane"));
const BRUCE = { id: "6910000001", title: "ROSE The Bruce 2 – Dirtbike 26 Zoll", price: 600, cat: 230 };
const TORQUE = { id: "6910000002", title: "CANYON Torque 5 AL aus 2021", price: 999, cat: 230 };
const TENT = { id: "6910000003", title: "Coleman Familienzelt 5 Personen", price: 360, cat: 230 };
const cfg = (o = {}) => ({ fastLane: true, nightCheckEnabled: false, maxBuyPrice: 1400, selectedBikes: ["canyon_torque", "rose_bruce"], ...o });
const T = { sportEveryMs: 1 };

await test("Lista działu „Sport & Camping”: pasujący rower idzie do analizy, namiot nie; adres z rodzajem „Radsport”", async () => {
  const urls = [];
  const feed = (k, n, st, url) => { if (k === "feedsport") urls.push(url); return k === "feedsport" && n > 1 ? [BRUCE, TENT] : []; };
  const app = await openApp({ cfg: cfg(), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE() }, world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => analyzed(app.st, BRUCE.title), 60000, "analiza Rose Bruce z działu 230");
    await app.waitLog(/⚡ Listy kategorii: 1 nowych ofert do analizy \(Rose The Bruce\) · Sport & Camping: \d+ str\., 2 nowych kart, do analizy 1/, 20000);
    assert.match(urls[0], /^https:\/\/www\.kleinanzeigen\.de\/s-sport-camping\/anzeige:angebote\/preis:200:1400\/c230\+sport_camping\.art_s:radsport$/);
    assert.ok(!(await app.ls("ddf_seen")).includes(TENT.id), "karta spoza sita nie jest zapamiętywana");
    assert.ok((await lane(app)).sportAt >= now, "zapisana pora ostatniego czytania listy");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Lista tego działu jest czytana co 5 minut, a pozostałe przy każdym przeglądzie", async () => {
  const app = await openApp({ cfg: cfg(), ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE() }, world: { feed: () => [], search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => (app.st.searchCalls.feed || 0) >= 4, 30000, "kilka przeglądów list");
    assert.equal(app.st.searchCalls.feedsport, 1);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Po dłuższej przerwie lista tego działu sięga dalej niż 3 strony, a na co dzień nie", async () => {
  const page = (n) => Array.from({ length: 3 }, (_, i) => ({ id: String(6910100000 + n * 10 + i), title: `Wahoo Kickr ${n}-${i}`, price: 400, cat: 230 }));
  const run = async (sportAt) => {
    const app = await openApp({ cfg: cfg(), ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ sportAt }) },
      world: { feed: (k, n) => k === "feedsport" ? page(n) : [], search: () => [], ai: ok } });
    try {
      await app.start();
      await app.waitUntil(() => (app.st.searchCalls.feed || 0) >= 3, 30000, "przeglądy list");
      await app.stop(); await app.waitStopped();
      return app.st.searchCalls.feedsport;
    } finally { await app.close(); }
  };
  assert.equal(await run(now - 8 * 3600e3), 12);
  assert.equal(await run(now - 10 * 60e3), 3);
});

await test("Starsze ogłoszenia: raz, frazami wyszukiwań i słowami drugiej sieci, ze stronami; potem już nie wraca", async () => {
  const asked = [];
  const old = (i, title, price = 900) => ({ id: String(6910200000 + i), title, price, cat: 230, date: "12.03.2026" });
  const torques = Array.from({ length: 25 }, (_, i) => old(i, `Canyon Torque Teile Nr ${i}`, 210));
  const feed = (k, n, st, url) => {
    if (k === "feedsport") return [TENT];
    if (k !== "sportold") return [];
    const [, page, lo, q] = url.match(/(?:seite:(\d+)\/)?preis:(\d+):\d+\/([^/]+)\/k0c230/);
    asked.push(`${q} ${page || 1} od ${lo}`);
    if (q === "canyon torque") return page === "2" ? [TORQUE] : [...torques.slice(1), old(0, "Canyon Torque Rahmen", 210)];
    if (q === "enduro") return [old(90, "Mondraker Foxy Enduro", 1100), old(91, "Ghost Kato Enduro", 650), old(92, "Zelt Enduro")];
    return [];
  };
  const app = await openApp({ cfg: cfg({ filterKeywords: "Teile, Rahmen" }), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ last: { mtb: ["1"], dirt: ["1"], ebike: ["1"] }, sportOld: undefined }) },
    world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitLog(/🏕 Starsze ogłoszenia z działu „Sport & Camping” przejrzane: 13 fraz, do analizy trafiło \d+/, 90000); // dwa zaznaczone wyszukiwania, dwa ogólne dirtów (program zaznacza je sam) i 9 słów drugiej sieci
    assert.deepEqual(asked.slice(0, 3), ["canyon torque 1 od 200", "canyon torque 2 od 200", "rose the bruce 1 od 200"]);
    assert.ok(asked.includes("fully 1 od 700") && asked.includes("e-mtb 1 od 700"), "słowa drugiej sieci od 700 €: " + asked.join(", "));
    assert.ok(asked.includes("dirt 1 od 250") && asked.includes("dirtbike 1 od 200"), "wyszukiwania ogólne z własną ceną minimalną");
    assert.equal(asked.length, 14, "każda strona raz: " + asked.join(", "));
    await app.waitUntil(() => analyzed(app.st, TORQUE.title) && analyzed(app.st, "Mondraker Foxy Enduro"), 60000, "analiza starszych rowerów");
    assert.ok(!analyzed(app.st, "Ghost Kato"), "poniżej 700 € i spoza wyszukiwań");
    const n = asked.length, f = app.st.searchCalls.feedsport;
    await app.waitUntil(() => app.st.searchCalls.feedsport >= f + 2, 30000, "kolejne przeglądy");
    assert.equal(asked.length, n, "drugi raz już nie szuka");
    const so = (await lane(app)).sportOld;
    assert.ok(so.done > 0 && !so.seen.length && !so.ids.length, "po skończeniu w pamięci zostaje tylko data");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Starsze ogłoszenia: po restarcie od miejsca, w którym stanął, także po zmianie zaznaczonych wyszukiwań i limitu ceny; chwilowy błąd nie gubi frazy, a stały nie zatrzymuje przeglądu", async () => {
  const run = async (sportOld, reply, check, o = {}) => {
    const asked = [];
    const feed = (k, n, st, url) => {
      if (k === "feedsport") return [TENT];
      if (k !== "sportold") return [];
      const [, page, q] = url.match(/(?:seite:(\d+)\/)?preis:\d+:\d+\/([^/]+)\/k0c230/);
      asked.push(`${q} ${page || 1}`);
      return reply(q, asked.filter(x => x === asked.at(-1)).length, page) || [];
    };
    const app = await openApp({ cfg: cfg(o), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ last: { mtb: ["1"], sport: ["1"] }, sportOld }) }, world: { feed, search: () => [], ai: ok } });
    try { await app.start(); await app.waitLog(/działu „Sport & Camping” przejrzane/, 90000); await check(app, asked); await app.stop(); await app.waitStopped(); } finally { await app.close(); }
  };
  // „enduro” nie odpowiada nigdy, „fully” dopiero za trzecim razem
  await run({ seen: ["canyon torque 200-1400", "rose the bruce 200-1400", "dirt 250-1400"], q: "dirtbike 200-1400", page: 3, ids: ["1"], queued: 7 }, (q, n) => q === "enduro" || (q === "fully" && n < 3) ? { status: 500 } : [], async (app, asked) => {
    assert.equal(asked[0], "dirtbike 3", "ta sama strona co przed restartem"); assert.ok(!asked.some(x => /canyon torque|rose the bruce|dirt 1/.test(x)));
    assert.equal(asked.filter(x => x === "fully 1").length, 3); assert.equal(asked.filter(x => x === "enduro 1").length, 6); assert.ok(asked.indexOf("downhill 1") < asked.lastIndexOf("fully 1"), "nieudana fraza czeka na następny przegląd: " + asked.join(", "));
    await app.waitLog(/fraza „enduro” 6 razy bez odpowiedzi \(HTTP 500\) — pomijam ją/); await app.waitLog(/przejrzane: 13 fraz, do analizy trafiło 7\./);
  });
  // właściciel odznaczył w trakcie jedno wyszukiwanie: pozostałe nie przepadają
  await run({ seen: ["canyon torque 200-1400"], q: "rose the bruce 200-1400", page: 1, queued: 0 }, () => [], async (app, asked) => assert.equal(asked[0], "rose the bruce 1"), { selectedBikes: ["rose_bruce"] });
  // szosy włączone: starszych szos nie szuka (na żywo to kilkaset ogłoszeń), choć zwykła lista tego działu je czyta
  await run({ seen: ["canyon torque 200-1400"], queued: 0 }, () => [], async (app, asked) => { await app.waitLog(/przejrzane: 13 fraz/); assert.ok(!asked.some(x => /rennrad|gravel|endurace|cyclocross/.test(x)), asked.join(", ")); }, { roadEnabled: true });
  // podniósł limit ceny: frazy idą jeszcze raz, od pierwszej strony, bo droższych ofert wcześniej nie było na stronach
  await run({ seen: ["canyon torque 200-1200"], q: "rose the bruce 200-1200", page: 2, ids: ["1"], queued: 0 }, () => [], async (app, asked) => assert.deepEqual(asked.slice(0, 2), ["canyon torque 1", "rose the bruce 1"]));
  // pięć błędów pierwszej strony i jeden drugiej to nie sześć pod rząd
  const many = Array.from({ length: 25 }, (_, i) => ({ id: String(6910500000 + i), title: `Mondraker nr ${i}`, price: 300, cat: 230 }));
  await run({ seen: ["canyon torque 200-1400", "rose the bruce 200-1400", "dirt 250-1400", "dirtbike 200-1400"], q: "fully 700-1400", page: 1, queued: 0, fails: { "fully 700-1400": 5 } }, (q, nr, page) => q !== "fully" ? [] : !page ? many : nr === 1 ? { status: 500 } : [], async (app, asked) => {
    assert.ok(asked.filter(x => x === "fully 2").length === 2, "druga strona po błędzie jeszcze raz: " + asked.join(", ")); assert.equal(await app.countLogs(/fraza „fully” 6 razy/), 0);
  });
});

await test("Starsze ogłoszenia: wyróżnione ogłoszenie na każdej stronie nie zatrzymuje czytania; powtórzona ostatnia strona tak", async () => {
  const c = (i, title = `Canyon Torque Teile ${i}`) => ({ id: String(6910400000 + i), title, price: 210, cat: 230 }), top = c(0), page = (a, b) => [top, ...Array.from({ length: b - a + 1 }, (_, i) => c(a + i))], asked = [];
  const feed = (k, n, st, url) => {
    if (k === "feedsport") return [TENT];
    if (k !== "sportold" || !/canyon torque/.test(url)) return [];
    const p = Number((url.match(/seite:(\d+)/) || [])[1] || 1); asked.push(p);
    return p === 1 ? page(1, 24) : [...page(25, 47), TORQUE]; // druga strona ma 25 kart i wraca zamiast trzeciej
  };
  const app = await openApp({ cfg: cfg({ filterKeywords: "Teile" }), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ sportOld: undefined }) }, world: { feed, search: () => [], ai: ok } });
  try {
    await app.start(); await app.waitLog(/działu „Sport & Camping” przejrzane/, 90000);
    assert.deepEqual(asked, [1, 2, 3]); await app.waitUntil(() => analyzed(app.st, TORQUE.title), 30000, "rower z drugiej strony");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Starsze ogłoszenia: czekają, gdy kolejka jest długa, a nowe oferty idą przed nimi", async () => {
  const job = (i, extra = {}) => ({ listing: { listingId: String(6910300000 + i), title: `Canyon Torque nr ${i}`, price: 900, href: `https://www.kleinanzeigen.de/s-anzeige/x/${6910300000 + i}-217-1`, desc: "", bike: "Canyon Torque" }, source: "new", stage: "analyze", groqType: "full", attempts: 0, addedAt: now - i * 1000, ...extra });
  let sport = 0;
  const feed = (k) => { if (k === "sportold") sport++; return k === "feedsport" ? [TENT] : []; };
  // osiem ofert w kolejce, które czekają na ponowną próbę za godzinę → przegląd starszych nie rusza
  const app = await openApp({ cfg: cfg(), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ sportOld: undefined }), ddf_pending: Array.from({ length: 8 }, (_, i) => job(i, { nextAttemptAt: now + 3600e3 })) },
    world: { feed, search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitUntil(() => (app.st.searchCalls.feedsport || 0) >= 4, 30000, "przeglądy list");
    assert.equal(sport, 0);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
  // starsza oferta (late) czeka najdłużej, a mimo to idzie po nowszych
  const app2 = await openApp({ cfg: cfg({ aiParallel: false }), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE(), ddf_pending: [job(1, { late: true, addedAt: now - 3600e3 }), job(2, { addedAt: now - 1800e3 }), job(3, { groqType: "niepewne" })] },
    world: { feed: () => [], search: () => [], ai: ok } });
  try {
    await app2.start();
    await app2.waitUntil(() => [1, 2, 3].every(i => analyzed(app2.st, `Canyon Torque nr ${i}`)), 60000, "wszystkie trzy analizy");
    const order = genReqs(app2.st).map(b => (promptOf(b).match(/Canyon Torque nr (\d)/) || [])[1]).filter((x, i, a) => a.indexOf(x) === i).join("");
    assert.equal(order, "231");
    await app2.stop(); await app2.waitStopped();
  } finally { await app2.close(); }
});

await test("Blokada przy starszych ogłoszeniach → ta sama przerwa co przy listach", async () => {
  const app = await openApp({ cfg: cfg(), test: T, ls: { ddf_scan_state: base(["canyon_torque", "rose_bruce"]), ddf_fast_lane: LANE({ sportOld: undefined }) },
    world: { feed: (k) => k === "sportold" ? { status: 403 } : k === "feedsport" ? [TENT] : [], search: () => [], ai: ok } });
  try {
    await app.start();
    await app.waitLog(/⛔ Kleinanzeigen blokuje listę kategorii \(HTTP 403\) — przerwa 20 min/, 60000);
    const calls = app.st.searchCalls.sportold;
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(app.st.searchCalls.sportold, calls, "w przerwie bez zapytań");
    assert.ok(!(await lane(app)).sportOld.done);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
