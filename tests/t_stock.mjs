// v6.67: magazyn (kupione rowery, daty, zysk, przypomnienia, plik CSV w układzie arkusza), wzory okazji, cena sprzedaży w „Popraw ocenę”.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService, STOCK_COMMAND } from "../lib/discord-service.mjs";
import { DEFAULT_RATE, REMIND_MAX, buyPln, costPln, createStock, dayPl, parseDay, parseMoney, parsePln, publicName, result, stockCsv, stockMessage, summary } from "../lib/stock.mjs";
import { jsonFile } from "../lib/json-file.mjs";
import { createPatterns, PATTERNS_MAX, TRIES_MAX } from "../lib/patterns.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-mag-"));
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LID = "3600933629", LINK = `https://www.kleinanzeigen.de/s-anzeige/specialized-enduro/${LID}-217-1234`;
const GUILD = "123456789012345678", DEAL = "223456789012345678", NEAR = "323456789012345678", UNC = "423456789012345678", MSG = "523456789012345678", OTHER = "623456789012345678";
const CFG = { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL, near: NEAR, uncertain: UNC };
const OWNER = { user: { id: "700000000000000001", username: "wlasciciel" }, nick: "Szef", permissions: "32" };
const MATE = { user: { id: "700000000000000002", username: "kolega" }, permissions: "0" };
const T0 = Date.UTC(2026, 11, 23, 11, 0); // środa, 12:00 w Polsce
const text = (custom_id, value) => ({ component: { type: 4, custom_id, value } });
const IMG_ = (n) => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/ab/1234567${n}-1234-1234-1234-123456789abc`;
const adPage = (desc = "Super Zustand, Gabel frisch gewartet.") => `<link rel="canonical" href="${LINK}"/><script>showPausedVeil: false, showDeletedVeil: false</script><h1 id="viewad-title">Specialized Enduro</h1><h2 id="viewad-price">1.200 €</h2><div data-imgsrc="${IMG_(1)}"></div><div data-imgsrc="${IMG_(2)}"></div>${desc ? `<p id="viewad-description-text">${desc}</p>` : ""}`;
const EMBED = { title: "🚲 OKAZJA: Specialized Enduro", url: LINK, color: 0x22c55e, fields: [{ name: "💰 Cena z ogłoszenia", value: "**1200€**", inline: true }] };

// Serwis bota z atrapą Discorda, stron i zegara
async function setup({ t0 = T0, rate } = {}) {
  const w = { t: t0, calls: [], dir: tmp(), page: adPage(), pageStatus: 200, discord: () => null, logs: [] };
  const fetchImpl = async (url, opts = {}) => {
    if (/kleinanzeigen\.de/.test(url)) {
      w.calls.push({ url: String(url), method: "GET" });
      return { ok: w.pageStatus < 300, status: w.pageStatus, headers: new Headers(), text: async () => w.page, arrayBuffer: async () => new Uint8Array(900).fill(7).buffer };
    }
    const c = { url: String(url).replace("https://discord.com/api/v10", ""), method: opts.method, body: typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body };
    w.calls.push(c);
    const r = w.discord(c) || { status: 200, json: c.method === "POST" && /\/messages$/.test(c.url) ? { id: MSG, channel_id: c.url.split("/")[2] } : {} };
    return { ok: r.status < 300, status: r.status, headers: new Headers(), json: async () => r.json ?? {} };
  };
  const make = () => createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: class { send() {} close() {} }, log: (m) => w.logs.push(m), now: () => w.t, statsTickMs: 0, dealsGapMs: 0, scrape: async () => ({ status: 200, text: w.page }) });
  w.svc = make(); w.restart = () => { w.svc.stop(); w.svc = make(); };
  await w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "instant", town: "Testowo", name: "Jan", ...(rate ? { rate } : {}) } });
  w.publish = (deal = {}) => w.svc.bridge({ action: "publish", category: "deal", noticeId: `n${w.calls.length}`, payload: { embeds: [EMBED] }, deal: { location: "74906 Bad Rappenau", ebike: false, est: 7000, ...deal },
    evaluation: { url: LINK, title: "Specialized Enduro 2021", verdict: "approved", model: "m", reason: "r", category: "full", priceEur: 1200 } });
  const run = async (i) => { const n = w.calls.length; await w.svc.handleInteraction({ id: `i${n}`, token: "tok", application_id: "app", guild_id: GUILD, channel_id: DEAL, ...i }); const c = w.calls.slice(n); return { ...c.find((x) => /\/callback$/.test(x.url)).body, more: c.filter((x) => /\/webhooks\//.test(x.url)) }; };
  const from = (priv) => ({ message: { id: MSG, flags: priv ? 64 : 0 } });
  w.click = (custom_id, { member = OWNER, priv = true, values } = {}) => run({ type: 3, member, data: { custom_id, ...(values ? { values } : {}) }, ...from(priv) });
  w.submit = (custom_id, fields, { member = OWNER, priv = true } = {}) => run({ type: 5, member, data: { custom_id, components: Object.entries(fields).map(([k, v]) => text(k, v)) }, ...from(priv) });
  w.command = (name, member = OWNER) => run({ type: 2, member, data: { name } });
  w.bikes = () => w.svc.stock.list(); w.bike = (id) => w.svc.stock.get(id);
  w.sent = () => w.calls.filter((c) => c.method === "POST" && /^\/channels\/\d+\/messages$/.test(c.url));
  w.buy = async (price = "1.100 €", deal) => { await w.publish(deal); await w.click(`deal:bought:${LID}`, { priv: false }); return w.submit(`deal:bought-save:${LID}`, { price }, { priv: false }); };
  return w;
}
const ids = (d) => d.components.map((r) => r.components.map((c) => c.custom_id));
const day = (s) => parseDay(s, T0);

await test("Kwoty i daty wpisane ręką: waluta, tysiące, „od wczoraj”, grudzień wpisany w styczniu, bzdury odrzucone", () => {
  for (const [t, want] of [["900 €", { eur: 900 }], ["3 500 zł", { pln: 3500 }], ["3,5 tys", { pln: 3500 }], ["1.200 eur", { eur: 1200 }], ["900", { eur: 900 }], ["2500", { pln: 2500 }], ["1 250,50 zł", { pln: 1251 }], ["12k", { pln: 12000 }], ["ok. 5 500 zł", { pln: 5500 }], ["za 900", { eur: 900 }], ["~ 3 tys. zł", { pln: 3000 }], ["3 tyś.", { pln: 3000 }], ["€900", { eur: 900 }], ["3\u202f500 zł", { pln: 3500 }], ["900 euro", { eur: 900 }], ["1599", { eur: 1599 }], ["1600", { pln: 1600 }],
    ["", null], ["abc", null], ["0", null], ["9999999", null], ["-200 zł", null], ["2x150", null], ["150 zł + 50 zł", null], ["0,4 zł", null], ["900 € albo 1000", null], ["7700 1.12", null], ["7 70", null], ["1000 20.12", null], ["1 250,50", { eur: 1251 }], ["12 500 zł", { pln: 12500 }], ["1.200,50 €", { eur: 1201 }], ["4k zł", { pln: 4000 }]]) assert.deepEqual(parseMoney(t), want, t);
  assert.equal(parsePln("300+150"), 450); assert.equal(parsePln("300 zł + 20 €", 4), 380); assert.equal(parsePln("300+"), null); assert.equal(parsePln("19,50+19,50"), 39); assert.equal(parsePln("12,50 €", 4.3), 54); assert.equal(parsePln("0+300"), 300); assert.equal(parsePln("100000+120000"), null); assert.equal(parsePln("0"), null); assert.equal(parsePln("300 i 150"), null);
  assert.equal(parsePln("250"), 250); assert.equal(parsePln("200 €", 4), 800); assert.equal(parsePln("200 €"), Math.round(200 * DEFAULT_RATE)); assert.equal(parsePln("nic"), null);
  for (const [t, want] of [["12.12", "2026-12-12"], ["12.12.2026", "2026-12-12"], ["2026-12-12", "2026-12-12"], ["dziś", "2026-12-23"], ["wczoraj", "2026-12-22"], ["", "2026-12-23"], ["20.12.25", "2025-12-20"], ["3/11", "2026-11-03"], ["23.12", "2026-12-23"], ["1 grudnia", "2026-12-01"], ["15 paz 2026", "2026-10-15"], ["3 maja 2026 r.", "2026-05-03"], ["przedwczoraj", "2026-12-21"], ["3 dni temu", "2026-12-20"], ["tydzień temu", "2026-12-16"], ["2 tygodnie temu", "2026-12-09"], ["0 dni temu", "2026-12-23"]]) assert.equal(dayPl(day(t)), want, t);
  for (const t of ["31.02", "kiedyś", "12.13", "1.1.2014", "1.6.2027", "24.12", "28.12", "24.12.2026", "20.12.2", "20.12.20266", "20.120", "5 kotów", "31 lutego", "20.12.0000"]) assert.equal(day(t), null, t);
  assert.equal(dayPl(parseDay("20.12", Date.UTC(2027, 0, 5, 10))), "2026-12-20");
});

await test("„Kupiłem” zakłada wpis: cena, wycena z alertu, usterki; transport dopisuje koszt i „w drodze”; na karcie jest przycisk „Magazyn”", async () => {
  const w = await setup({ rate: 4.4 });
  try {
    const saved = await w.buy("1.100 €", { broken: true });
    assert.ok(ids(saved.data).flat().includes(`mag:open:${LID}`), "przycisk na karcie");
    assert.match(saved.more[0].body.content, /Rower jest już w magazynie/); assert.equal(saved.more[0].body.flags, 64, "podpowiedź tylko dla klikającego");
    const b = w.bike(LID);
    assert.deepEqual([b.title, b.eur, b.rate, b.est, b.broken, b.url, b.by.id, b.channelId, b.waiting, b.costs], ["Specialized Enduro 2021", 1100, 4.4, 7000, true, LINK, OWNER.user.id, DEAL, false, null]);
    assert.equal(dayPl(b.boughtAt), "2026-12-23"); assert.equal(buyPln(b), 4840);
    w.svc.deals.setTransport(LID, { who: "Firma", price: "450 zł" }, { id: OWNER.user.id, name: "Szef" });
    assert.deepEqual([w.bike(LID).costs, w.bike(LID).waiting], [450, true]); assert.equal(costPln(w.bike(LID)), 5290);
    const open = await w.click(`mag:open:${LID}`, { priv: false });
    assert.equal(open.type, 4); assert.equal(open.data.flags, 64); assert.match(open.data.content, /kupiony dziś za 1100 € \+ 450 zł · 🚚 w drodze\nWycena z alertu: 7000 zł/); assert.equal(b.ad, "Specialized Enduro 2021");
    assert.deepEqual(ids(open.data), [[`mag:ready:${LID}`, `mag:ask:${LID}`, `mag:sell:${LID}`, `mag:edit:${LID}`], [`mag:olx:${LID}`, `mkt:bike:${LID}`, `mag:del:${LID}`, "mag:list"]]);
  } finally { w.svc.stop(); }
});

await test("Kupno cofnięte: rower idzie do kosza ze wszystkim, ponowne „Kupiłem” go zabiera; „Przywróć” zostawia go mimo karty; sprzedany zostaje", async () => {
  const w = await setup();
  try {
    await w.buy(); await w.click(`mag:ready:${LID}`); await w.submit(`mag:edit-save:${LID}`, { title: "Enduro", buy: "1100 €", day: "", costs: "200", note: "nowe opony" });
    w.t += HOUR; await w.click(`deal:take:${LID}`, { priv: false }); assert.equal(w.bikes().length, 0); assert.match((await w.command("magazyn")).data.content, /Magazyn jest pusty/);
    w.t += HOUR; const again = await w.submit(`deal:bought-save:${LID}`, { price: "1000" }, { priv: false }); assert.match(again.more[0].body.content, /jest już w magazynie/);
    assert.deepEqual([w.bike(LID).eur, w.bike(LID).costs, w.bike(LID).note, Boolean(w.bike(LID).readyAt), dayPl(w.bike(LID).boughtAt)], [1000, 200, "nowe opony", true, "2026-12-23"], "cena z karty, bo nikt nie wpisał innej; reszta została");
    w.t += HOUR; await w.click(`deal:take:${LID}`, { priv: false }); w.t += 5 * DAY; await w.submit(`deal:bought-save:${LID}`, { price: "950" }, { priv: false }); assert.deepEqual([dayPl(w.bike(LID).boughtAt), w.bike(LID).readyAt, w.bike(LID).note, w.bike(LID).costs], ["2026-12-28", null, "nowe opony", null], "po kilku dniach to nowy zakup");
    w.t += HOUR; await w.click(`deal:take:${LID}`, { priv: false }); await w.click(`mag:back:${LID}`); assert.equal(w.bikes().length, 1); w.svc.deals.setTransport(LID, { who: "F", price: "100 zł" }, { id: "1", name: "x" }); w.restart(); assert.equal(w.bikes().length, 1, "świadomie przywrócony zostaje");
    await w.submit(`mag:sell-save:${LID}`, { sold: "5000", costs: "200" }); w.t += HOUR; await w.click(`deal:replied:${LID}`, { priv: false }); assert.equal(w.bikes().length, 1, "sprzedany to już historia");
    const was = JSON.stringify(w.bike(LID)); await w.submit(`deal:bought-save:${LID}`, { price: "300" }, { priv: false }); assert.equal(JSON.stringify(w.bike(LID)), was, "karta nie zmienia zysku ze sprzedaży");
  } finally { w.svc.stop(); }
});

await test("Ten sam rower kupuje ktoś inny: dostaje czysty wpis, a poprzedni nie widzi jego ceny; kupno cofnięte przy niedostępnym magazynie też się rozliczy", async () => {
  const w = await setup();
  try {
    w.svc.deals.setAllowed(MATE.user.id, true); await w.publish(); await w.submit(`deal:bought-save:${LID}`, { price: "800" }, { member: MATE, priv: false }); await w.submit(`mag:edit-save:${LID}`, { title: "E", buy: "800 €", day: "", costs: "", note: "tajne" }, { member: MATE });
    w.t += HOUR; await w.click(`deal:take:${LID}`, { member: MATE, priv: false }); await w.click(`deal:take:${LID}`, { member: MATE, priv: false }); await w.submit(`deal:bought-save:${LID}`, { price: "500" }, { priv: false });
    assert.deepEqual([w.bike(LID).eur, w.bike(LID).note, w.bike(LID).by.id], [500, undefined, OWNER.user.id]); assert.match((await w.click(`mag:open:${LID}`, { member: MATE, priv: false })).data.content, /kupił ktoś inny/); assert.match((await w.command("magazyn", MATE)).data.content, /pusty/);
    const f = path.join(w.dir, "magazyn.json"), good = fs.readFileSync(f); w.svc.stop(); fs.rmSync(f); fs.mkdirSync(f); w.restart(); w.t += HOUR; await w.click(`deal:replied:${LID}`, { priv: false }); fs.rmdirSync(f); fs.writeFileSync(f, good); assert.equal(w.bikes().length, 0, "cofnięte kupno zauważone po odzyskaniu pliku");
  } finally { w.svc.stop(); }
});

await test("Karta i magazyn: cena i koszt idą za kartą, dopóki ktoś nie wpisze własnych; zmiana samej nazwy niczego nie blokuje; usunięty transport zdejmuje koszt; kurs z dnia kupna", async () => {
  const w = await setup({ rate: 4 }), tr = (t) => w.svc.deals.setTransport(LID, t, { id: "1", name: "x" });
  try {
    await w.buy("800"); await w.click(`mag:ready:${LID}`); await w.submit(`deal:bought-save:${LID}`, { price: "750" }, { priv: false }); assert.equal(w.bike(LID).eur, 750, "„Gotowy” nie blokuje poprawki ceny");
    tr({ who: "F", price: "150 zł" }); await w.submit(`mag:edit-save:${LID}`, { title: "Enduro po serwisie", buy: "750 €", day: "23.12.2026", costs: "150" }); tr({ who: "F", price: "500 zł" }); assert.equal(w.bike(LID).costs, 500); assert.equal(w.bike(LID).ad, "Specialized Enduro 2021", "nazwa na kanał zostaje z ogłoszenia");
    tr(null); assert.equal(w.bike(LID).costs, null); assert.equal(w.bike(LID).waiting, false);
    await w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "instant", rate: 4.6 } }); tr({ who: "F", price: "100 €" }); w.restart(); assert.equal(w.bike(LID).costs, 400); assert.equal(w.svc.stock.rate(), 4.6);
    await w.submit(`mag:edit-save:${LID}`, { title: "E", buy: "3000 zł", day: "", costs: "300+150" }); tr({ who: "F", price: "700 zł" }); await w.submit(`deal:bought-save:${LID}`, { price: "700" }, { priv: false }); assert.deepEqual([w.bike(LID).pln, w.bike(LID).eur, w.bike(LID).costs], [3000, null, 450], "wpisane ręką ma pierwszeństwo");
    fs.rmSync(path.join(w.dir, "magazyn.json")); fs.rmSync(path.join(w.dir, "kopie"), { recursive: true, force: true }); w.restart(); assert.equal(w.bikes().length, 1, "dawne „Kupiłem” dopisane przy starcie"); assert.equal(w.bike(LID).eur, 700);
  } finally { w.svc.stop(); }
});

await test("Cała droga: gotowy → wystawiony → nowa cena → sprzedany; zysk, marża, dni, pomyłka wyceny; cofnięcie sprzedaży", async () => {
  const w = await setup({ rate: 4 });
  try {
    await w.buy("1000"); w.t += 5 * DAY;
    let r = await w.click(`mag:ready:${LID}`); assert.equal(r.type, 7, "zmienia tę samą prywatną wiadomość"); assert.match(r.data.content, /kupiony 5 dni temu za 1000 € · 🔧 gotowy, jeszcze nie wystawiony/); assert.ok(!ids(r.data).flat().includes(`mag:ready:${LID}`));
    r = await w.click(`mag:ask:${LID}`); assert.equal(r.type, 9); assert.equal(r.data.title, "Wystawiony");
    r = await w.submit(`mag:ask-save:${LID}`, { ask: "7 500", day: "" }); assert.match(r.data.content, /📢 wystawiony dziś za 7500 zł · przy tej cenie zysk 3500 zł \(88%\)/);
    w.t += 10 * DAY; r = await w.click(`mag:ask:${LID}`); assert.equal(r.data.title, "Nowa cena"); assert.equal(r.data.components[0].component.value, "7500"); assert.equal(r.data.components[1].component.value, "28.12.2026");
    r = await w.submit(`mag:ask-save:${LID}`, { ask: "7000 zł", day: "28.12.2026" }); assert.match(r.data.content, /wystawiony 10 dni temu za 7000 zł/); assert.deepEqual(w.bike(LID).asks.map((x) => x.zl), [7500]);
    r = await w.click(`mag:sell:${LID}`); assert.deepEqual(r.data.components.map((c) => c.component.custom_id), ["sold", "day", "costs"], "cena kupna jest znana, więc o nią nie pytam");
    r = await w.submit(`mag:sell-save:${LID}`, { sold: "6500", day: "", costs: "500" });
    assert.match(r.data.content, /💰 sprzedany 07\.01\.2027 za 6500 zł · zysk \*\*2000 zł\*\* \(44%\) · 15 dni od kupna\nWycena z alertu: 7000 zł \(8% za wysoka\)\nZysk na dzień: 133 zł/);
    assert.deepEqual({ ...result(w.bike(LID)), off: 0 }, { days: 15, profit: 2000, pct: 44, off: 0 }); assert.deepEqual(ids(r.data), [[`mag:edit:${LID}`, `mag:unsell:${LID}`, "mag:sold"]]);
    r = await w.click("mag:sold"); assert.match(r.data.content, /^💰 \*\*Sprzedane\*\* \(1\)\nW tym miesiącu: 2000 zł zysku \(1\) · w tym roku: 2000 zł zysku \(1\)\nŚrednio 15 dni od kupna do sprzedaży · marża 44%\n• \*\*Specialized Enduro 2021\*\*/);
    r = await w.click("mag:list"); assert.match(r.data.content, /Magazyn jest pusty/);
    r = await w.click(`mag:unsell:${LID}`); assert.match(r.data.content, /wystawiony 10 dni temu za 7000 zł/); assert.equal(w.bike(LID).sold, null);
    await w.submit(`mag:sell-save:${LID}`, { sold: "6000", costs: "500" });
    for (const act of ["ready", "ask", "sell", "del"]) { r = await w.click(`mag:${act}:${LID}`); assert.equal(r.type, 7); assert.match(r.data.content, /^ℹ️ Ten rower jest już sprzedany\.\n/, act); } // przyciski z dawnych wiadomości
    r = await w.submit(`mag:sell-save:${LID}`, { sold: "5500" }); assert.match(r.data.content, /już sprzedany/); r = await w.click(`mag:later:${LID}`, { priv: false }); assert.equal(r.data.content, "📦 **Specialized Enduro 2021**: już sprzedany."); assert.equal(w.bike(LID).sold, 6000);
    assert.match((await w.submit(`mag:edit-save:${LID}`, { title: "E", day: "5.1.2027", costs: "" })).data.content, /Data wystawienia \(28\.12\.2026\) jest wcześniejsza niż data kupna \(05\.01\.2027\)/);
  } finally { w.svc.stop(); }
});

await test("Rower spoza bota: okienko, lista z wyborem, poprawianie, usunięcie i przywrócenie", async () => {
  const w = await setup();
  try {
    let r = await w.command("magazyn"); assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.match(r.data.content, /Magazyn jest pusty/); assert.deepEqual(ids(r.data), [["mag:add", "mag:sold", "mag:csv"]]);
    r = await w.click("mag:add"); assert.deepEqual(r.data.components.map((c) => c.component.custom_id), ["title", "buy", "day", "costs", "listed"]); assert.ok(r.data.components.every((c) => c.label.length <= 45 && (c.component.placeholder || "").length <= 100));
    r = await w.submit("mag:add-save", { title: "Giant Trance E+ *2022*", buy: "400 €", day: "15.10", costs: "2000", listed: "7700 od 1.12" });
    const id = w.bikes()[0].id; assert.equal(r.type, 7); assert.match(r.data.content, /^\*\*Giant Trance E\+ \\\*2022\\\*\*\*\nkupiony 69 dni temu za 400 € \+ 2000 zł · 📢 wystawiony 22 dni temu za 7700 zł · przy tej cenie zysk 3980 zł/);
    for (const [f, msg] of [[{ title: "A", day: "kiedyś" }, /Nie rozumiem daty/], [{ title: "A", buy: "tanio" }, /ceny kupna/], [{ title: "A", costs: "dużo" }, /kosztów/], [{ title: "A", listed: "od jutra" }, /za ile i od kiedy/], [{ title: "A", listed: "7700 od" }, /za ile i od kiedy/], [{ title: "A", listed: "20.12" }, /za ile i od kiedy/], [{ title: "A", listed: "7700 od 20.120" }, /za ile i od kiedy/], [{ title: "A", day: "20.12", listed: "5000 od 1.12" }, /Data wystawienia \(01\.12\.2026\) jest wcześniejsza niż data kupna/], [{ title: "  " }, /nazwę/]]) { r = await w.submit("mag:add-save", f); assert.match(r.data.content, msg); assert.equal(r.data.flags, 64); }
    assert.equal(w.bikes().length, 1, "złe dane nic nie dodają"); assert.equal(w.bike(id).channelId, null, "przypomnienie pójdzie na kanał okazji, a nie tam, gdzie wpisano komendę");
    for (const listed of ["7700 1.12", "1000 20.12"]) assert.match((await w.submit("mag:add-save", { title: "Bez od", listed })).data.content, /za ile i od kiedy/, listed);
    r = await w.submit("mag:add-save", { title: "Sklejony", listed: "7700 od20.12", day: "1.12" }); assert.match(r.data.content, /wystawiony 3 dni temu za 7700 zł/); await w.click(`mag:del:${w.bikes()[1].id}`);
    r = await w.click("mag:list"); assert.match(r.data.content, /^📦 \*\*Magazyn\*\* · 1 rower · włożone ok\. 3720 zł\n• /); assert.equal(r.data.components[0].components[0].options[0].value, id);
    r = await w.click("mag:pick", { values: [id] }); assert.match(r.data.content, /Giant Trance/);
    r = await w.click(`mag:edit:${id}`); assert.deepEqual(r.data.components.map((c) => c.component.value), ["Giant Trance E+ *2022*", "400 €", "15.10.2026", "2000", undefined]);
    assert.match((await w.submit(`mag:edit-save:${id}`, { title: "Giant Trance", buy: "400 €", day: "10.12", costs: "2000" })).data.content, /Data wystawienia \(01\.12\.2026\) jest wcześniejsza niż data kupna \(10\.12\.2026\)/);
    r = await w.submit(`mag:edit-save:${id}`, { title: "Giant Trance", buy: "1800 zł", day: "10.10", costs: "", note: "do pomalowania" }); assert.match(r.data.content, /za 1800 zł · 📢[\s\S]*Uwagi: do pomalowania/); assert.deepEqual([w.bike(id).eur, w.bike(id).pln, w.bike(id).costs], [null, 1800, null]);
    assert.match((await w.submit(`mag:sell-save:${id}`, { sold: "5000", day: "1.10" })).data.content, /Data sprzedaży \(01\.10\.2026\) jest wcześniejsza niż data kupna \(10\.10\.2026\)/);
    assert.match((await w.submit(`mag:sell-save:${id}`, { sold: "5000", day: "15.11" })).data.content, /wcześniejsza niż data wystawienia \(01\.12\.2026\)/); assert.match((await w.submit(`mag:ask-save:${id}`, { ask: "20.12" })).data.content, /Nie rozumiem ceny/);
    w.svc.stock.update(id, { listedAt: null, readyAt: w.t }, null); w.svc.stock.update(id, { soldAt: day("20.12"), sold: 100 }, null); assert.equal(dayPl(w.bike(id).readyAt), "2026-12-20", "„Gotowy” kliknięty po sprzedaży cofa się do jej daty"); w.svc.stock.update(id, { soldAt: null, sold: null }, null);
    r = await w.click(`mag:del:${id}`); assert.match(r.data.content, /usunięty z magazynu/); assert.equal(w.bikes().length, 0); assert.match((await w.click(`mag:ask:${id}`)).data.content, /jest usunięty/);
    r = await w.click(`mag:back:${id}`); assert.match(r.data.content, /Giant Trance/); assert.equal(w.bike(id).note, "do pomalowania");
    assert.match((await w.click("mag:open:m99")).data.content, /nie ma już w magazynie/);
  } finally { w.svc.stop(); }
});

await test("Usunięty rower z karty okazji nie wraca sam: ani po zmianie transportu, ani po restarcie; „Przywróć” oddaje wszystko", async () => {
  const w = await setup();
  try {
    await w.buy(); await w.click(`mag:ready:${LID}`); w.t += MIN; await w.click(`mag:del:${LID}`);
    w.svc.deals.setTransport(LID, { who: "Firma", price: "300 zł" }, { id: "1", name: "x" }); assert.equal(w.bikes().length, 0); w.restart(); assert.equal(w.bikes().length, 0);
    const r = await w.click(`mag:open:${LID}`, { priv: false }); assert.equal(r.type, 4); assert.match(r.data.content, /jest usunięty z magazynu/); assert.deepEqual(ids(r.data), [[`mag:back:${LID}`, "mag:list"]]);
    await w.click(`mag:back:${LID}`); assert.ok(w.bike(LID).readyAt); assert.equal(w.bikes().length, 1); assert.deepEqual([w.bike(LID).costs, w.bike(LID).waiting], [300, true], "przywrócony bierze z karty to, co zmieniło się w międzyczasie");
    await w.click(`mag:del:${LID}`); const f = path.join(w.dir, "magazyn.json"), st = JSON.parse(fs.readFileSync(f, "utf8")); st.trash = {}; fs.writeFileSync(f, JSON.stringify(st)); w.restart(); assert.equal(w.bikes().length, 0, "pełny kosz nie odblokowuje usuniętego");
    w.t += MIN; await w.submit(`deal:bought-save:${LID}`, { price: "900" }, { priv: false }); assert.equal(w.bikes().length, 1, "nowe „Kupiłem” to świadoma decyzja");
  } finally { w.svc.stop(); }
});

await test("Kto widzi: zarządzający wszystko, dodana osoba tylko to, co sama kupiła, reszta dostaje prywatną odmowę bez kwot", async () => {
  const w = await setup();
  try {
    await w.buy(); const secret = (r) => { assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.ok(!/1100|Specialized/.test(JSON.stringify(r.data)), JSON.stringify(r.data)); return r.data.content; };
    const tries = async (m) => [await w.click(`mag:open:${LID}`, { member: m, priv: false }), await w.click(`mag:del:${LID}`, { member: m, priv: false }), await w.click(`mag:later:${LID}`, { member: m, priv: false }), await w.submit(`mag:sell-save:${LID}`, { sold: "1000" }, { member: m, priv: false })];
    for (const r of [await w.command("magazyn", MATE), await w.click("mag:list", { member: MATE, priv: false }), ...await tries(MATE)]) assert.match(secret(r), /prowadzi właściciel/);
    w.svc.deals.setAllowed(MATE.user.id, true); for (const r of await tries(MATE)) assert.match(secret(r), /kupił ktoś inny/); assert.match(secret(await w.command("magazyn", MATE)), /Magazyn jest pusty/); assert.equal(w.bikes().length, 1);
    const own = await w.submit("mag:add-save", { title: "Rower kolegi", buy: "500 €" }, { member: MATE }); assert.ok(!JSON.stringify(own.data.components).includes("mkt:"), "rynek OLX widzi tylko zarządzający"); assert.match((await w.command("magazyn", MATE)).data.content, /1 rower · .*\n• \*\*Rower kolegi\*\*/); assert.match((await w.command("magazyn")).data.content, /2 rowery/);
    const csv = await (await w.click("mag:csv", { member: MATE })).more[0].body.get("files[0]").text(); assert.ok(/Rower kolegi/.test(csv) && !/Specialized/.test(csv));
  } finally { w.svc.stop(); }
});

await test("Przypomnienie „stoi”: po 14 dniach, bez kwot, tylko za dnia, potem co tydzień i najwyżej 4 razy; „Za tydzień” i zapis z kanału", async () => {
  const w = await setup();
  try {
    await w.buy(); const s = w.svc.stock, n0 = w.sent().length, news = () => w.sent().slice(n0);
    w.t = T0 + 13.9 * DAY; await s.tick(); assert.equal(news().length, 0);
    w.t = Date.UTC(2027, 0, 6, 22, 30); await s.tick(); assert.equal(news().length, 0, "23:30 w Polsce"); w.t = Date.UTC(2027, 0, 7, 8, 0); await s.tick(); await s.tick(); assert.equal(news().length, 1);
    const m = news()[0]; assert.equal(m.url, `/channels/${DEAL}/messages`); assert.match(m.body.content, /^📦 <@700000000000000001> \*\*Specialized Enduro 2021\*\* stoi od 15 dni i nie jest wystawiony\.$/); assert.ok(!/€|zł|1100/.test(JSON.stringify(m.body)), "na kanale nie ma kwot");
    assert.deepEqual(m.body.allowed_mentions, { parse: [], users: [OWNER.user.id] }); assert.deepEqual(ids(m.body), [[`mag:ask:${LID}`, `mag:sell:${LID}`, `mag:later:${LID}`]]);
    let r = await w.click(`mag:later:${LID}`, { priv: false }); assert.equal(r.type, 7); assert.equal(r.data.content, "📦 **Specialized Enduro 2021**: przypomnę 14.01.2027."); assert.deepEqual(r.data.components, []);
    const noon = (d) => { w.t = Date.parse(`${dayPl(w.t + d * DAY)}T11:00:00Z`); };
    noon(6); await s.tick(); assert.equal(news().length, 1); for (let i = 0; i < 8; i++) { noon(8); await s.tick(); } assert.equal(news().length, REMIND_MAX);
    await w.click(`mag:later:${LID}`, { priv: false }); noon(8); await s.tick(); await s.tick(); noon(8); await s.tick(); assert.equal(news().length, 5, "„Za tydzień” pod ostatnim daje jeszcze jedno, a nie całą serię"); news().pop();
    r = await w.submit(`mag:ask-save:${LID}`, { ask: "6900", day: "" }, { priv: false }); assert.equal(r.type, 7); assert.equal(r.data.content, "📦 **Specialized Enduro 2021**: wystawiony."); assert.deepEqual(r.data.components, []);
    assert.equal(r.more.length, 1); assert.equal(r.more[0].body.flags, 64); assert.match(r.more[0].body.content, /za 6900 zł/, "kwoty tylko w prywatnej wiadomości");
    await w.click(`mag:olxauto:${LID}`, { priv: false }); const listed = w.t; w.t = listed + 59 * DAY; await s.tick(); assert.equal(news().length, 5); w.t = listed + 60 * DAY; await s.tick(); assert.equal(news().length, 6); assert.match(news()[5].body.content, /wisi od 60 dni\. Może pora zejść z ceny/);
    await w.submit(`mag:ask-save:${LID}`, { ask: "6500" }, { priv: false }); await s.tick(); w.t += 5 * DAY; await w.submit(`mag:edit-save:${LID}`, { title: "Enduro 6500 zł", buy: "1100 €", day: "23.12.2026", costs: "", note: "umyty" }); w.t += 24 * DAY; await s.tick(); assert.equal(news().length, 6, "po obniżce miesiąc spokoju, także po zwykłej poprawce"); w.t += DAY; await s.tick(); assert.equal(news().length, 7); assert.ok(!/zł/.test(news()[6].body.content), "nazwa z ogłoszenia, nie ta wpisana prywatnie");
    await w.submit(`mag:sell-save:${LID}`, { sold: "6400" }); w.t += 90 * DAY; await s.tick(); assert.equal(news().length, 7, "o sprzedanym nie przypominam");
  } finally { w.svc.stop(); }
});

await test("Przypomnienia: rower w drodze czeka na „Dojechał” (najdłużej miesiąc), skasowany kanał → kanał okazji, błąd Discorda → następna próba", async () => {
  const w = await setup();
  try {
    await w.buy(); w.svc.deals.setTransport(LID, { who: "Firma", price: "300 zł" }, { id: "1", name: "x" }); let s = w.svc.stock; const n0 = w.sent().length, news = () => w.sent().slice(n0);
    w.t = T0 + 20 * DAY; await s.tick(); assert.equal(news().length, 0); await w.click(`tr:here:${LID}`, { priv: false }); await w.click(`tr:rate:${LID}:1`); const n1 = news().length; assert.equal(w.bike(LID).waiting, false);
    w.t += 13 * DAY; await s.tick(); assert.equal(news().length, n1, "14 dni liczę od dojazdu"); w.t += 2 * DAY; w.discord = (c) => (c.url === `/channels/${DEAL}/messages` ? { status: 403 } : null); await s.tick(); assert.equal(w.bike(LID).channelId, null); w.restart(); assert.equal(w.bike(LID).channelId, null, "restart nie wraca na kanał, na który bot nie ma wstępu"); w.discord = () => null;
    s = w.svc.stock; const imp = s.importBikes([{ title: "Radon Slush 470 €", bought: "2026-10-15", eur: 470, note: "z arkusza" }]); assert.equal(imp.added.length, 1); const b = w.bike(imp.added[0]); assert.equal(b.channelId, null); b.channelId = OTHER;
    w.t += 8 * DAY; w.discord = (c) => (/messages$/.test(c.url) ? { status: 500 } : null); await s.tick(); assert.equal(b.reminds, 0, "awaria Discorda nie zużywa przypomnienia");
    w.discord = (c) => (c.url === `/channels/${OTHER}/messages` ? { status: 404 } : null); w.bike(LID).reminds = 4; await s.tick(); assert.deepEqual([b.channelId, b.reminds], [null, 0]);
    w.t += DAY; w.discord = () => null; await s.tick(); assert.equal(w.sent().at(-1).url, `/channels/${DEAL}/messages`); assert.match(w.sent().at(-1).body.content, /^📦 \*\*Radon Slush …\*\* stoi od/); assert.equal(b.reminds, 1);
  } finally { w.svc.stop(); }
});

await test("Przypomnienia w trakcie zmian: wpis zmieniony podczas wysyłki ma pierwszeństwo, sprzedany w tym czasie nie dostaje swojego, zła wiadomość nie blokuje reszty", async () => {
  let t = T0, hook = null, answer = () => ({ ok: true, status: 200 }); const sent = [];
  const s = createStock({ dataDir: tmp(), now: () => t, defaultChannel: () => DEAL, rest: async (m, r, b) => { sent.push(b.content); if (hook) { const h = hook; hook = null; h(); } return answer(b); } });
  const [A, B, C] = ["A", "B", "C"].map((x) => s.add({ title: `Rower ${x}`, eur: 500 }, null).bike.id); t += 15 * DAY;
  hook = () => { s.update(A, { listedAt: t, ask: 5000 }, null, "wystawiony"); s.update(B, { sold: 4000, soldAt: t }, null, "sprzedany"); }; await s.tick();
  assert.deepEqual(sent.map((x) => x[11]), ["A", "C"], sent.join("|")); assert.equal(s.dueAt(s.get(A)), t + 60 * DAY, "60 dni od wystawienia, a nie tydzień"); assert.equal(s.get(A).reminds, 0);
  t += 8 * DAY; const D = s.add({ title: "Rower D", boughtAt: t - 30 * DAY }, null).bike.id; t += 7 * DAY; sent.length = 0; answer = (b) => (/Rower C/.test(b.content) ? { ok: false, status: 400 } : { ok: true, status: 200 }); await s.tick(); assert.deepEqual(sent.map((x) => x[11]), ["C", "D"]); await s.tick(); assert.equal(sent.length, 2, "zła wiadomość czeka do jutra"); assert.equal(s.get(C).reminds, 1); assert.equal(s.get(D).reminds, 1);
});

await test("Przypomnienia: awaria przy jednym rowerze nie zatrzymuje reszty, ponowienie ma ten sam nonce, po 21:00 cisza także w środku serii, dojazd i poprawiona data liczą się od nowa", async () => {
  let t = T0, answer = () => ({ ok: true, status: 200 }); const sent = [], s = createStock({ dataDir: tmp(), now: () => t, defaultChannel: () => DEAL, rest: async (m, r, b) => { sent.push(b); return answer(b); } });
  const [A, B] = ["A", "B"].map((x) => s.add({ title: `Rower ${x}`, eur: 500 }, null).bike.id), names = () => sent.splice(0).map((b) => b.content[11]); t += 15 * DAY;
  answer = (b) => { if (/Rower A/.test(b.content)) throw new Error("zerwane"); return { ok: true, status: 200 }; }; await s.tick(); const [first] = sent; assert.deepEqual(names(), ["A"]); assert.equal(s.get(A).reminds, 0); t += MIN; await s.tick(); assert.deepEqual(names(), ["B"], "następny rower nie czeka na pierwszy");
  answer = () => ({ ok: true, status: 200 }); t += 3 * MIN; await s.tick(); const [again] = sent; assert.deepEqual(names(), ["A"]); assert.equal(again.nonce, first.nonce); assert.ok(again.enforce_nonce && again.nonce.length <= 25); assert.equal(s.get(A).reminds, 1);
  t = Date.parse("2027-01-15T19:59:30Z"); answer = () => { t += 90e3; return { ok: true, status: 200 }; }; await s.tick(); assert.equal(names().length, 1, "20:59 → druga wiadomość byłaby już po 21:00"); answer = () => ({ ok: true, status: 200 });
  s.update(A, { listedAt: t, ask: 5000 }, null, "wystawiony"); const listed = t; t = listed + 61 * DAY; s.get(A).last = t; s.update(A, { listedAt: listed + 30 * DAY }, null); assert.equal(s.dueAt(s.get(A)), listed + 91 * DAY, "poprawiona data wystawienia: 91. dzień, bo miesiąc od ostatniego przypomnienia");
  s.update(A, { listedAt: t - DAY }, null); assert.equal(s.dueAt(s.get(A)), t + 59 * DAY); s.update(A, { ask: 4500 }, null); const until = s.dueAt(s.get(A)); s.remove(A, null); s.restore(A, null); assert.equal(s.dueAt(s.get(A)), until, "usunięcie i przywrócenie nie skraca spokoju");
  t += 300 * DAY; await s.tick(); names(); s.snooze(A, null); t -= 300 * DAY; assert.ok(s.dueAt(s.get(A)) <= until, "zegar ustawiony na chwilę w przyszłości nie blokuje przypomnień"); assert.ok(s.get(B));
});

await test("Zapis na dysku się nie udaje: zmiana zostaje w pamięci, wiadomość to mówi, przypomnienia czekają, a zegar zapisuje, gdy się da", async () => {
  const w = await setup();
  try {
    await w.submit("mag:add-save", { title: "Pierwszy", buy: "500 €" }); fs.mkdirSync(path.join(w.dir, "magazyn.json.nowy"));
    const r = await w.submit("mag:add-save", { title: "Drugi", buy: "600 €" }); assert.match(r.data.content, /^⚠️ Zapis na dysku się nie udał, spróbuję za minutę\.\n\*\*Drugi/); assert.equal(w.bikes().length, 2);
    w.t += 15 * DAY; const n = w.sent().length; await w.svc.stock.tick(); assert.equal(w.sent().length, n, "bez zapisu nie wysyłam, bo po restarcie poszłoby drugi raz");
    fs.rmdirSync(path.join(w.dir, "magazyn.json.nowy")); w.svc.stock.flush(); w.restart(); assert.equal(w.bikes().length, 2);
  } finally { w.svc.stop(); }
});

await test("Plik CSV: 11 kolumn jak w arkuszu, daty ISO, średnik i BOM, cudzysłowy, bez formuł; przychodzi jako prywatny załącznik", async () => {
  const w = await setup({ rate: 4 });
  try {
    assert.match((await w.click("mag:csv")).more[0].body.content, /nie ma czego zapisać/);
    await w.buy("1000", { broken: true }); await w.submit(`mag:sell-save:${LID}`, { sold: "6000", costs: "400" });
    await w.submit("mag:add-save", { title: "=HYPERLINK(1); \"x\"", buy: "2000 zł", day: "3.12" });
    const r = await w.click("mag:csv"); assert.equal(r.type, 5); assert.equal(r.data.flags, 64); const form = r.more[0].body, f = form.get("files[0]"); assert.equal(f.name, "magazyn-2026-12-23.csv"); assert.match(f.type, /^text\/csv/);
    const bytes = new Uint8Array(await f.arrayBuffer()); assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]); const rows = new TextDecoder().decode(bytes).trim().split("\r\n");
    assert.equal(rows[0].replace("\ufeff", "").split(";").slice(0, 11).join("|"), "Rower|Koszt (wszystko)|Sprzedaż|Zysk|Marża|Dni do sprzedaży|Status|Rodzaj|Data zakupu|Data sprzedaży|Uwagi");
    assert.equal(rows[1], `"'=HYPERLINK(1); ""x""";2000;;;;20;Na stanie;Czysty;2026-12-03;;;;2000;;;;;;`);
    assert.equal(rows[2], `Specialized Enduro 2021;4400;6000;1600;36%;0;Sprzedany;Zepsuty;2026-12-23;2026-12-23;;1000;4000;400;;;;7000;${LINK}`);
    assert.match(stockCsv([{ title: "Radon (pęknięty, na części)", boughtAt: T0, note: null }], T0).split("\r\n")[1], /;Na stanie;Zepsuty;/);
  } finally { w.svc.stop(); }
});

await test("Długa lista: strony po 25, limity Discorda; podsumowanie liczy miesiąc, rok, marżę, przeciętną pomyłkę wycen i sprzedaże bez ceny kupna", async () => {
  const s = createStock({ dataDir: tmp(), now: () => T0 }); for (let i = 0; i < 60; i++) s.add({ title: `Rower ${i} ${"x".repeat(100)}`, eur: 500, boughtAt: T0 - i * DAY }, { id: "1", name: "a" });
  const m = stockMessage(s.list(), T0), last = stockMessage(s.list(), T0, { page: 9 }); assert.ok(m.content.length <= 2000 && last.content.length <= 2000); assert.match(m.content, /60 rowerów · włożone ok\. 129 000 zł/); assert.match(m.content, /… i \d+ na liście wyboru niżej$/);
  assert.equal(m.components[0].components[0].options.length, 25); assert.match(m.components[0].components[0].options[0].label, /^Rower 59 /, "najdłużej stojące pierwsze"); assert.deepEqual(ids(m)[1], ["mag:list:1"]); assert.match(m.components[1].components[0].label, /\(1 z 3\)/); assert.deepEqual(ids(last)[1], ["mag:list:1"]); assert.equal(last.components[0].components[0].options.length, 10);
  const w = await setup(); try { for (let i = 0; i < 26; i++) w.svc.stock.add({ title: `R${i}`, boughtAt: T0 - i * DAY }, null); const r = await w.click("mag:list:1"); assert.equal(r.type, 7); assert.equal(r.data.components[0].components[0].options[0].label, "R0"); } finally { w.svc.stop(); }
  const sold = [["2026-12-20", 1000, 1500, 750], ["2026-12-01", 1000, 1300, 1300], ["2026-03-01", 2000, 2500, 3750], ["2025-06-01", 1000, 900, null], ["2026-12-02", null, 800, null]].map(([d, buy, got, est], i) => ({ id: `s${i}`, title: "R", boughtAt: Date.parse(d) - 10 * DAY, pln: buy, soldAt: Date.parse(d) + 11 * HOUR, sold: got, est }));
  assert.deepEqual(summary(sold, T0), ["W tym miesiącu: 800 zł zysku (2) · w tym roku: 1300 zł zysku (3) · bez ceny kupna: 1", "Średnio 10 dni od kupna do sprzedaży · marża 24%", "Wyceny z alertów (3): przeciętna pomyłka 33%"], "+50% i −50% to nie są trafione wyceny");
  for (const [t, want] of [["Trek 5 000 zł, kupiony za 900€", "Trek …, kupiony za …"], ["Trek € 1500", "Trek …"], ["Trek 5 tys.", "Trek …"], ["Trek 4k zł", "Trek …"], ["Trek za 5000", "Trek za …"], ["YT Capra 2023 E1700", "YT Capra 2023 E1700"], ["Canyon Stitched 720, 29 cali", "Canyon Stitched 720, 29 cali"], ["Fuel EX 9.8 2021 karbon", "Fuel EX 9.8 2021 karbon"]]) assert.equal(publicName({ title: t }), want); assert.equal(publicName({ title: "Prywatna", ad: "Trek Slash" }), "Trek Slash");
});

await test("Plik magazynu: zepsuty wraca z dziennej kopii, a stary zostaje obok; nieczytelny wstrzymuje zapis zamiast przykryć dane pustym", async () => {
  const dir = tmp(), logs = [], f = path.join(dir, "magazyn.json"); let t = T0; const make = () => createStock({ dataDir: dir, now: () => t, log: (m) => logs.push(m) });
  let s = make(); s.add({ title: "Stary", eur: 400 }, null); t += DAY; s.add({ title: "Nowy", eur: 500 }, null); assert.deepEqual(fs.readdirSync(path.join(dir, "kopie")), ["magazyn-2026-12-24.json"], "kopia stanu sprzed pierwszego zapisu dnia");
  for (const bad of ['{"bikes":{"m1":', '{"bikes":[]}', "\u0000\u0000\u0000"]) { fs.writeFileSync(f, bad); t += 1000; s = make(); assert.deepEqual(s.list().map((b) => b.title), ["Stary"], bad); assert.match(s.warning(), /wczytałem kopię z 2026-12-24/); s.seen(); assert.equal(s.warning(), null); s = make(); assert.deepEqual([s.list().length, s.warning()], [1, null], "odzyskane dane są już z powrotem w pliku"); }
  assert.equal(fs.readdirSync(dir).filter((x) => /uszkodzony/.test(x)).length, 3); fs.rmSync(path.join(dir, "kopie"), { recursive: true }); fs.writeFileSync(f, "zle"); s = make(); assert.deepEqual(s.list(), []); assert.match(s.warning(), /kopii nie było\. Stary leży obok/);
  t += 2 * DAY; s.add({ title: "A" }, null); t += DAY; s.add({ title: "B" }, null); fs.rmSync(f); s = make(); assert.deepEqual(s.list().map((b) => b.title), ["A"], "skasowany plik też wraca z kopii"); assert.match(s.warning(), /Pliku nie było, więc wczytałem kopię/); fs.rmSync(path.join(dir, "kopie"), { recursive: true });
  fs.rmSync(f, { force: true }); fs.mkdirSync(f); s = make(); assert.equal(s.ready(), false); assert.match(s.error(), /Nie mogę teraz odczytać magazynu/); assert.equal(s.add({ title: "X" }, null).ok, false); assert.equal(s.syncDeal({ lid: LID, status: "bought", statusAt: t }), null); s.flush(); await s.tick();
  fs.rmdirSync(f); fs.writeFileSync(f, JSON.stringify({ bikes: { m1: { id: "m1", title: "Wrócił", boughtAt: T0 } }, seq: 1 })); assert.equal(s.ready(), true); assert.equal(s.list()[0].title, "Wrócił"); assert.equal(s.add({ title: "Drugi" }, null).bike.id, "m2");
  fs.writeFileSync(f, JSON.stringify({ bikes: { m7: { id: "m7", title: "Dobry", boughtAt: T0 }, m8: null, m9: { id: "m9", title: 5 } } })); s = make(); assert.deepEqual(s.list().map((b) => b.id), ["m7"], "niepełny wpis nie psuje listy"); assert.equal(s.add({ title: "Nowy" }, null).bike.id, "m8", "numer nie nadpisze istniejącego"); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(f, "utf8")).bad), ["m8", "m9"]);
  const w = await setup(); try { w.svc.stop(); fs.rmSync(path.join(w.dir, "magazyn.json"), { force: true }); fs.mkdirSync(path.join(w.dir, "magazyn.json")); w.restart(); assert.equal(w.svc.stock.get("constructor"), null); assert.match((await w.command("magazyn")).data.content, /Nie mogę teraz odczytać/); const b = await w.buy(); assert.match(b.more[0].body.content, /Nie udało się dopisać roweru do magazynu\. Nie mogę teraz odczytać/); fs.rmdirSync(path.join(w.dir, "magazyn.json")); assert.equal(w.bikes().length, 1, "gdy plik wróci, kupione rowery dopisują się same"); } finally { w.svc.stop(); }
  const j = jsonFile({ file: path.join(dir, "x.json"), valid: Array.isArray, empty: () => [], copies: 2, now: () => t }); for (let i = 0; i < 5; i++) { t += DAY; j.save([i]); } assert.equal(fs.readdirSync(path.join(dir, "kopie")).filter((x) => /^x-/.test(x)).length, 2);
});

await test("Rowery z arkusza: kwoty jako liczba albo tekst, każdy pominięty wraca z powodem, powtórka i kosz nie dublują, za duży import odrzucony", () => {
  const dir = tmp(), s = createStock({ dataDir: dir, now: () => T0 });
  const rows = [{ title: "Giant Trance", bought: "2026-10-15", eur: 400, costs: "2000 zł", listed: "2026-12-01", ask: 7700 }, { title: "giant  trance", bought: "2026-10-15", eur: "400 €", costs: "0" }, { title: "Bez daty" }, { title: "Sprzedany", bought: "2026-08-01", pln: "3300", soldOn: "2026-08-22", sold: 5900 }, { title: "Bez ceny", bought: "2026-08-01", soldOn: "2026-08-22" }, { title: "Zła kwota", bought: "2026-08-01", pln: "dużo" }, { title: "Zła kolejność", bought: "2026-08-10", soldOn: "2026-08-02", sold: 100 }, null];
  const r = s.importBikes(rows); assert.equal(r.added.length, 2); assert.deepEqual(r.skipped.map((x) => x.why.slice(0, 32)), ["już jest w magazynie albo w koszu", "brak daty kupna", "sprzedaż bez daty albo bez ceny", "złe pole: pln", "Data sprzedaży (02.08.2026) jest", "brak nazwy"].map((x) => x.slice(0, 32)));
  assert.deepEqual([s.list()[0].costs, s.list()[1].pln], [2000, 3300]); assert.deepEqual(result(s.list()[1]), { days: 21, profit: 2600, pct: 79 }); s.remove(r.added[0], null); assert.deepEqual(s.importBikes(rows).added, []);
  assert.equal(s.importBikes([{ ...rows[0], eur: 450 }]).added.length, 1, "drugi taki sam model za inną cenę to drugi rower"); assert.equal(s.importBikes(Array.from({ length: 201 }, (_, i) => ({ title: `R${i}`, bought: "2026-10-15" }))).ok, false); assert.equal(createStock({ dataDir: dir, now: () => T0 }).list().length, 2, "zapisane na dysku");
  fs.mkdirSync(path.join(dir, "magazyn.json.nowy")); const bad = s.importBikes([{ title: "Nowy", bought: "2026-10-15" }]); assert.equal(bad.ok, false); assert.match(bad.error, /zapis na dysku się nie udał/); assert.equal(bad.added.length, 1);
  assert.match(stockCsv([{ title: "Trek", note: "bez uszkodzeń", boughtAt: T0 }, { title: "Trek bez pęknięć", boughtAt: T0 }], T0), /;Na stanie;Czysty;[^]*;Na stanie;Czysty;/, "„bez uszkodzeń” to nie zepsuty rower");
  assert.match(stockCsv([{ title: "Strata", boughtAt: T0, pln: 1000, soldAt: T0, sold: 880 }], T0), /Strata;1000;880;-120;-12%;/);
});

await test("Wzory okazji: „Biorę” zapisuje opis i zdjęcia raz, dalszy status tylko dopisuje; blokada → następna próba, najwyżej 3", async () => {
  const w = await setup(), wait = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok()); }, pages = () => w.calls.filter((c) => /s-anzeige/.test(c.url)).length;
  try {
    await w.publish(); assert.equal(w.svc.patterns.list().length, 0); w.pageStatus = 403; await w.click(`deal:take:${LID}`, { priv: false }); await wait(() => w.svc.deals.get(LID).snapTries === 1);
    w.pageStatus = 200; await w.click(`deal:wrote:${LID}`, { priv: false }); await wait(() => w.svc.patterns.list().length === 1);
    const [x] = w.svc.patterns.list(); assert.deepEqual([x.lid, x.status, x.price, x.est, x.listing.desc, x.listing.photos], [LID, "wrote", 1200, 7000, "Super Zustand, Gabel frisch gewartet.", ["01.jpg", "02.jpg"]]); assert.ok(fs.existsSync(path.join(w.dir, "wzorce-zdjecia", LID, "02.jpg")));
    const n = pages(); await w.submit(`deal:bought-save:${LID}`, { price: "1000" }, { priv: false }); await wait(() => w.svc.patterns.list()[0].status === "bought"); assert.equal(pages(), n, "drugi raz nie pobieram"); w.t += MIN; await w.click(`deal:take:${LID}`, { priv: false }); await w.click(`deal:take:${LID}`, { priv: false }); await wait(() => w.svc.patterns.list()[0].status === null);
  } finally { w.svc.stop(); }
  const dir = tmp(), pics = path.join(dir, "wzorce-zdjecia"), marks = {}, deals = { get: () => null, mark: (lid, p) => Object.assign(marks, p) }; let page = () => adPage(""); const fetchImpl = async (u) => ({ ok: true, status: 200, text: async () => page(u), arrayBuffer: async () => new Uint8Array(900).fill(7).buffer }), p = createPatterns({ dataDir: dir, deals, fetchImpl });
  assert.equal(await p.add({ lid: LID, status: "take", url: LINK }), false); assert.equal(marks.snapTries, 1); assert.deepEqual(fs.readdirSync(pics), [], "bez opisu nie zostają same zdjęcia");
  page = () => { throw new Error("sieć"); }; assert.equal(await p.add({ lid: LID, status: "take", url: LINK, snapTries: 1 }), false); assert.equal(marks.snapTries, 2, "wyjątek też jest próbą"); page = () => adPage();
  fs.writeFileSync(path.join(dir, "wzorce.json"), JSON.stringify(Array.from({ length: PATTERNS_MAX }, (_, k) => ({ lid: String(5000000000 + k), status: "take" }))));
  fs.mkdirSync(path.join(pics, "5000000000"), { recursive: true }); fs.mkdirSync(path.join(dir, "wzorce.json.nowy")); assert.equal(await p.add({ lid: LID, status: "take", url: LINK }), false); assert.ok(fs.existsSync(path.join(pics, "5000000000")) && !fs.existsSync(path.join(pics, LID)), "nieudany zapis nie kasuje cudzych zdjęć i nie zostawia swoich");
  fs.rmdirSync(path.join(dir, "wzorce.json.nowy")); assert.equal(await p.add({ lid: LID, status: "take", url: LINK }), true); assert.equal(p.list().length, PATTERNS_MAX); assert.ok(!fs.existsSync(path.join(pics, "5000000000")), "najstarszy wypada razem ze zdjęciami");
  fs.mkdirSync(path.join(dir, "wzorce.json.nowy")); assert.equal(await p.add({ lid: LID, status: "bought", url: LINK }), false, "błąd zapisu nie rzuca wyjątku"); fs.rmdirSync(path.join(dir, "wzorce.json.nowy")); marks.snapTries = 1; assert.equal(await p.add({ lid: LID, status: "take", url: LINK, snapTries: TRIES_MAX }), false); assert.equal(marks.snapTries, 1); assert.equal(await p.add({ lid: LID, status: "lost", url: LINK }), false);
});

await test("„Popraw ocenę” pyta, za ile byś sprzedał, i zapisuje samą liczbę; „/magazyn” jest na liście komend", async () => {
  const w = await setup();
  try {
    const [, r] = await w.publish(); const m = await w.click(`bike:correct:${r.evaluationId || w.svc.deals.get(LID).evaluationId}`, { priv: false });
    const f = m.data.components.map((c) => c.component || c.components[0]); assert.deepEqual(f.map((x) => x.custom_id), ["reason", "expected", "sale"]); assert.equal(f[2].required, false); assert.ok(m.data.components.every((c) => !c.label || c.label.length <= 45));
    await w.submit(m.data.custom_id, { reason: "za wysoka wycena", expected: "", sale: "ok. 5 500 zł" }, { priv: false }); const [c] = await w.svc.store.allCorrections(); assert.equal(c.salePln, 5500);
    await w.submit(m.data.custom_id, { reason: "druga", expected: "", sale: "" }, { priv: false }); assert.ok((await w.svc.store.allCorrections()).some((x) => !("salePln" in x)));
    assert.equal(STOCK_COMMAND.name, "magazyn"); assert.ok(STOCK_COMMAND.description.length <= 100);
  } finally { w.svc.stop(); }
});

console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("❌")).length;
console.log(`\n${results.length - bad}/${results.length} OK`);
process.exitCode = bad ? 1 : 0;
