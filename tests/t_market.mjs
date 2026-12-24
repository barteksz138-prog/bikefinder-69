// v6.72: monitor OLX (lib/market.mjs, lib/market-text.mjs, /rynek). Strony i ogłoszenia są wymyślone; opisy ułożył ChatGPT, pary Gemini.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asBike, createMarket, lowered, numbers, pageUrl, parsePage, similar, toRecord } from "../lib/market.mjs";
import { marketInteraction, modelMessage, MARKET_COMMAND } from "../lib/market-interactions.mjs";
import { groupOf, hasMotor, isDirt, nameOf, notBike, sameBike, sizeOf, yearOf } from "../lib/market-text.mjs";
import { randomMarket } from "./market-sim.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname), read = (f) => JSON.parse(fs.readFileSync(path.join(HERE, "dane", f), "utf8"));
const results = []; const test = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } };
const DAY = 24 * 3600 * 1000, HOUR = 3600 * 1000, T0 = Date.parse("2026-12-24T08:00:00+01:00"), iso = (t) => new Date(t).toISOString();
// Wymyślony rynek → strony wyników takie jak na OLX (40 na stronę, najwyżej 25 stron, filtr ceny i kategorii z adresu)
let nextId = 700000000;
const bike = (o = {}) => ({ id: nextId++, cat: "rowery-gorskie", title: "Canyon Spectral AL 6 2021", desc: "Sprawny, rozmiar M.", price: 6000, created: T0 - 10 * DAY, until: T0 + 25 * DAY, user: nextId, params: { state: "used", brand: "canyon", colorfashion: "black" }, ...o });
const LABEL = { black: "Czarny", red: "Czerwony", multicolor: "Wielokolorowy" };
const adJson = (b) => ({ id: b.id, title: b.title, description: b.desc, isBusiness: b.firm === true, url: `https://www.olx.pl/d/oferta/rower-ID${b.id}.html`, createdTime: iso(b.created), lastRefreshTime: iso(b.created), validToTime: iso(b.until), status: "active", params: Object.entries({ ...b.params, ...(b.cat === "inne" ? {} : { amortisation: "front-and-back" }) }).map(([key, normalizedValue]) => ({ key, value: LABEL[normalizedValue] || normalizedValue, normalizedValue })), price: { regularPrice: { value: b.price, currencyCode: "PLN", negotiable: true } }, user: { id: b.user, name: "Jan Testowy" }, contact: { name: "Jan Testowy" } });
const pageOf = (all, url) => {
  const u = new URL(url), cat = u.pathname.split("/")[3], from = Number(u.searchParams.get("search[filter_float_price:from]")), to = Number(u.searchParams.get("search[filter_float_price:to]")), page = Number(u.searchParams.get("page") || 1);
  const hit = all.filter((b) => (cat === "q-dirt" ? /dirt/i.test(b.title + b.desc) : b.cat === cat) && b.price >= from && b.price <= to).sort((a, b) => b.created - a.created), shown = hit.slice(0, 1000);
  const state = JSON.stringify({ listing: { listing: { ads: shown.slice((page - 1) * 40, page * 40).map(adJson), totalElements: shown.length, visibleElements: hit.length, totalPages: Math.max(1, Math.ceil(shown.length / 40)) } } });
  return `<html><script>window.__CFG = {"x":"\\"y"};\n window.__PRERENDERED_STATE__= ${JSON.stringify(state)};\n window.__INNE__= "z";</script></html>`;
};
// Stan pliku na dysku i zapis zmienionego stanu (np. żeby sprawdzić, co zrobi po starcie)
const disk = (w, name) => { const f = path.join(w.dir, "rynek", `${name}.json`); return { file: f, get: () => JSON.parse(fs.readFileSync(f, "utf8")), set: (x) => fs.writeFileSync(f, JSON.stringify(x)) }; };
const world = (all, o = {}) => {
  const w = { t: T0, all, urls: [], notes: [], dir: o.dir || fs.mkdtempSync(path.join(os.tmpdir(), "ddf-rynek-")), answer: null };
  w.make = () => (w.m = createMarket({ dataDir: w.dir, now: () => w.t, rand: o.rand || (() => 0.5), notify: async (x) => { w.notes.push(x); }, fetchImpl: async (url, opt) => { w.urls.push(url); w.ua = opt.headers["User-Agent"]; const a = w.answer?.(url, w.urls.length); if (a?.throw) throw new Error("brak sieci"); return a ? { ok: a.status === 200, status: a.status, text: async () => a.body || "" } : { ok: true, status: 200, text: async () => pageOf(w.all, url) }; } }));
  w.run = async (hours) => { for (const end = w.t + hours * HOUR; w.t < end; w.t += 60000) await w.m.tick(); };
  w.toPass = async (n, minutes = 1) => { for (let i = 0; i < (40 * 24 * 60) / minutes && w.m.status().passes < n; i++) { await w.m.tick(); w.t += minutes * 60000; } assert.equal(w.m.status().passes, n, "pełny spis"); };
  w.sold = () => { const { active, gone } = w.m.dump(); return numbers(active, gone, w.t).sold; };
  w.make(); return w;
};

await test("Tekst: rocznik, sama rama / części / zamiana / uszkodzony i silnik na 56 wymyślonych opisach; jedyna pomyłka jest w ostrożną stronę", () => {
  const wrong = []; for (const x of read("olx-opisy.json")) {
    const want = x.co !== "rower" ? x.co : x.uszkodzony ? "uszkodzony" : null; if (["rower", "zamiana"].includes(x.co) && yearOf(x.tytul, x.opis, T0) !== x.rocznik) wrong.push(`rocznik ${x.tytul}`);
    if (notBike(x.tytul, x.opis) !== want) wrong.push(`rodzaj ${x.tytul}`); if (x.co === "rower" && hasMotor(x.tytul, x.opis) !== x.silnik) wrong.push(`silnik ${x.tytul}`);
  } assert.deepEqual(wrong, ["rodzaj Santa Cruz Tallboy C 2021"]); // „coś jak pęknięcie (…) pękł tylko lakier” — taki rower po prostu nie wchodzi do średniej
  for (const [t, d, y] of [["Trek Slash 2021/2022", "", null], ["Trek Slash rocznik 2021 kupiony 2022", "", 2021], ["Rower 2 500 zł Giant 2029", "", null], ["Giant Reign", "Rok produkcji: 2019", 2019], ["Giant Reign", "model 2020 lub 2021", null], ["Giant Reign gwarancja do 2027", "", null]]) assert.equal(yearOf(t, d, T0), y, t);
});

await test("Ten sam rower wystawiony ponownie: 20 par, w tym różne rozmiary, roczniki, kolory, wersje i wypożyczalnia", () => {
  const rec = (a) => asBike(toRecord(adJson(bike({ title: a.tytul, desc: a.opis, price: a.cena, params: {} })), { cat: "rowery-gorskie", salt: "s", now: T0 })); // tak samo jak monitor
  assert.deepEqual(read("olx-pary.json").filter((p) => sameBike(rec(p.a), rec(p.b)) !== p.ten_sam).map((p) => p.a.tytul), []);
  assert.deepEqual([...nameOf("Specialized Enduro Expert 2020 enduro").words], ["specialized", "enduro", "expert"]); assert.deepEqual([...nameOf('Rower MTB Trek Fuel EX7 2021 rozm. M 18" OKAZJA').words], ["trek", "fuel", "ex"]);
});

await test("Strona OLX: dane z napisu w środku strony (także z cudzysłowami w opisie); bez danych i ucięta = null. Zapis bez opisu, nazwy i numeru sprzedawcy", () => {
  const b = bike({ title: 'Canyon "Spectral" \\ 2021', desc: 'Rocznik 2021, tel. 600 100 200 "super"', price: 6400 }), html = pageOf([b], pageUrl({ cat: "rowery-gorskie", from: 1500, to: 10000, page: 1 })), p = parsePage(html);
  assert.equal(p.ads.length, 1); assert.equal(p.ads[0].title, b.title); assert.equal(parsePage("<html>captcha</html>"), null); assert.equal(parsePage(html.slice(0, 900)), null);
  const r = toRecord(p.ads[0], { cat: "rowery-gorskie", salt: "sól", now: T0 }), text = JSON.stringify(r); assert.equal(r.p, 6400); assert.equal(r.y, 2021); assert.equal(r.b, "canyon"); assert.equal(r.c, b.created);
  for (const secret of ["600 100", "Testowy", String(b.user), "super"]) assert.ok(!text.includes(secret), secret); assert.equal(toRecord({ ...p.ads[0], isBusiness: true }, { cat: "x", salt: "s", now: T0 }), null); assert.equal(toRecord({ ...p.ads[0], price: null }, { cat: "x", salt: "s", now: T0 }), null);
});

await test("Wyłączony nie pyta OLX; włączony czyta stronę co 3–8 minut, tylko w dzień, dzieli zakres cen powyżej 1000 ogłoszeń i robi jeden spis na dobę", async () => {
  const all = [...Array.from({ length: 1700 }, (_, i) => bike({ price: 1600 + (i * 5) % 8300, title: `Canyon Spectral ${i} 2021`, created: T0 - i * HOUR })), ...Array.from({ length: 90 }, (_, i) => bike({ cat: "rowery-elektryczne", price: 3000 + i * 50, title: "Trek Rail 7 2022" }))], w = world(all);
  await w.run(3); assert.equal(w.urls.length, 0, "wyłączony"); w.m.turn(true, w.t); const start = w.t; await w.toPass(1); assert.equal(w.m.status().active, 1790); assert.equal(new Set(w.urls).size, w.urls.length, "żadnej strony dwa razy"); assert.ok(w.urls.length >= 45 && w.urls.length <= 60, String(w.urls.length));
  const gap = (w.t - start) / w.urls.length / 60000; assert.ok(gap >= 2.9 && gap <= 20, `średnio ${gap} min`); assert.match(w.ua, /bikefinder/); assert.ok(w.urls.every((u) => /^https:\/\/www\.olx\.pl\/sport-hobby\/rowery\/(?:rowery-(?:gorskie|elektryczne)|q-dirt)\/\?/.test(u) && u.includes("private_business%5D=private") && !/[?&]q=/.test(u)));
  const n = w.urls.length; await w.run(3); assert.equal(w.urls.length, n, "tego dnia już nic"); w.t = Date.parse("2026-12-25T02:00:00+01:00"); await w.run(3); assert.equal(w.urls.length, n, "w nocy nic"); while (w.urls.length === n) { await w.m.tick(); w.t += 60000; } const second = w.t; await w.toPass(2); assert.ok((w.t - second) / (w.urls.length - n) / 60000 >= 5, "drugi spis już spokojniej"); assert.equal(w.m.status().active, 1790);
});

await test("Dirtówki: szukanie „dirt” zostawia tylko rowery rozpoznane po tytule; nowy rodzaj szukania dochodzi do starego zapisu", async () => {
  for (const [t, ok] of [["NS Bikes Metropolis 3", 1], ["Dirt rose the bruce 2", 1], ["rower dartmoortwo6pleyer", 1], ["Kellys whip 50", 1], ["Bergamont kiez, cena do świąt", 1], ["Rower elektryczny MTB marka Giant", 0], ["Autro Patriot Evo team 2018 enduro", 0], ["Canyon Spectral 2021", 0]]) assert.equal(isDirt(t), Boolean(ok), t);
  const dirt = bike({ cat: "inne", title: "NS Bikes Zircus dirt 2020", price: 1200 }), loose = bike({ cat: "inne", title: "Rower górski Kross", desc: "Nadaje się też na dirt.", price: 1300 }), w = world([dirt, loose]);
  w.m.turn(true, w.t); await w.toPass(1); assert.deepEqual(w.m.dump().active.map((r) => r.id), [dirt.id]); const st = disk(w, "spis").get(); st.bands = st.bands.filter((b) => b[0] !== "q-dirt"); disk(w, "spis").set(st); w.make(); w.urls.length = 0; await w.toPass(2); assert.ok(w.urls.some((u) => u.includes("/q-dirt/")));
});

await test("Zniknięcia: dopiero po dwóch spisach bez ogłoszenia; przed terminem = schodzi, widoczne do końca = wygasło, przy krawędzi cen albo gdy termin wypadł w przerwie nie wiadomo; restart nic nie gubi", async () => {
  const sold = bike({ created: T0 - 20 * DAY, price: 5900 }), ended = bike({ title: "Trek Slash 8 2020", until: T0 + 0.6 * DAY }), unsure = bike({ title: "Trek Slash 8 2019", until: T0 + 1.2 * DAY }), edge = bike({ title: "Trek Slash 7 2017", price: 1550 }), stays = bike({ title: "Trek Slash 9 2021", price: 9000 }), blink = bike({ title: "Trek Slash 9.8 2022", price: 8000 });
  const w = world([sold, ended, unsure, edge, stays, blink]); w.m.turn(true, w.t); await w.toPass(1); w.all = [stays]; stays.price = 8500; await w.toPass(2); assert.equal(w.m.status().active, 6, "jedno nieobecne przejście to za mało"); w.all = [stays, blink]; w.make(); await w.toPass(3); assert.equal(w.m.status().active, 2); w.make();
  const { gone, active } = w.m.dump(), why = Object.fromEntries(gone.map((g) => [g.id, g.a])); assert.deepEqual(why, { [sold.id]: "schodzi", [ended.id]: "wygaslo", [unsure.id]: "nie wiadomo", [edge.id]: "nie wiadomo" });
  const g = gone.find((x) => x.id === sold.id); assert.ok(Math.abs(g.g - (T0 + 0.5 * DAY)) < DAY, "zniknął między pierwszym a drugim spisem"); assert.deepEqual(active.find((a) => a.id === stays.id).h.map((x) => x[1]), [9000]); assert.ok(gone.every((x) => x.q === undefined));
  const n = numbers([], gone, w.t); assert.equal(n.sold, 1); assert.equal(n.soldMed, 5900); assert.ok(n.soldDays >= 20 && n.soldDays <= 22, String(n.soldDays)); assert.equal(n.expired, 1);
});

await test("Tempo sprzedaży liczy też rowery, które stoją: 10 zeszło po 10 dniach, 30 dalej wisi po 60 dniach → w 30 dni schodzi ok. 14%, a nie „wszystkie w 10 dni”", () => {
  const f = T0 - 60 * DAY, r = (o) => ({ id: nextId++, t: "Trek Slash 8", p: 7000, c: f, f, l: T0, ...o }), n = numbers(Array.from({ length: 30 }, () => r()), Array.from({ length: 10 }, () => r({ g: f + 10 * DAY, a: "schodzi" })), T0);
  assert.equal(n.soldDays, 10); assert.ok(Math.abs(n.in30 - 0.146) < 0.01, String(n.in30)); assert.equal(numbers([r()], [r({ g: T0, a: "schodzi" })], T0).in30, null, "za mało zniknięć"); assert.equal(numbers([], Array.from({ length: 3 }, () => r({ f: T0 - 31 * DAY, gap: 29 * DAY, g: T0, a: "schodzi" })), T0).in30, null, "kiedy ogłoszenia nie było, to nie dni obserwacji");
});

await test("Nowe ogłoszenia w trakcie spisu spychają najstarsze na dodatkową stronę: jest przeczytana, nikt nie dostaje kreski", async () => {
  const w = world(Array.from({ length: 80 }, (_, i) => bike({ price: 6000, created: T0 - i * DAY }))); w.m.turn(true, w.t); await w.toPass(1); assert.equal(w.m.status().active, 80);
  let pushed = false; w.answer = (url) => { if (!pushed && /rowery-gorskie.*&page=2$/.test(url)) { pushed = true; w.all.push(...Array.from({ length: 5 }, () => bike({ price: 6000, created: w.t }))); } return null; }; // pięć nowych między pierwszą a drugą stroną
  await w.toPass(2); assert.ok(pushed); assert.ok(w.m.dump().active.every((r) => !r.miss)); assert.ok(w.urls.some((u) => /[?&]page=3\b/.test(u)));
});

// Każda operacja na plikach po kolei zawodzi, a serwer zaraz potem wstaje od nowa. W prawdziwym życiu: pełny dysk, antywirus, rozładowana bateria.
await test("Awaria zapisu w dowolnym miejscu i restart: jedna sprzedaż zostaje jedną, przeniesione ogłoszenie nie staje się sprzedażą, historia nie ginie", async () => {
  const names = ["openSync", "writeFileSync", "fsyncSync", "renameSync", "copyFileSync"], real = Object.fromEntries(names.map((n) => [n, fs[n]])), log = console.log; let count = 0, breakAt = 0, broke = false;
  const scene = async (at) => {
    const sold = bike({ user: 1 }), moved = bike({ user: 2, title: "Trek Slash 8 2020 M", price: 7000, created: T0 - 50 * DAY }), stays = bike({ user: 3, title: "Specialized Enduro Expert 2021" }), comes = bike({ cat: "inne", user: 4, title: "NS Zircus dirt 2019", price: 6000 }), late = bike({ user: 5, title: "Radon Slide 8 2020" }), old = { id: 1, t: "Trek Slash 9", p: 9000, c: T0 - 90 * DAY, f: T0 - 60 * DAY, l: T0 - 40 * DAY, g: T0 - 39 * DAY, a: "schodzi" };
    const w = world([sold, moved, stays, comes, late]); fs.writeFileSync(disk(w, "zniknely").file, JSON.stringify([old])); w.make(); count = 0; breakAt = at; broke = false;
    for (const n of names) fs[n] = (...a) => { if (++count === breakAt) { broke = true; throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); } return real[n](...a); };
    const go = async (n) => { for (let i = 0; i < 3000 && w.m.status().passes < n; i++) { await w.m.tick(); if (broke) { broke = false; w.make(); } w.t += 10 * 60000; } assert.equal(w.m.status().passes, n); };
    try {
      if (!w.m.turn(true, w.t)) w.m.turn(true, w.t); broke = false; await go(1); const again = bike({ user: 2, title: "Trek Slash 8 2020 rozm. M", price: 6500, created: w.t }); w.all = [stays, again, late]; await go(2); w.all = [stays, again]; await go(3); w.all = [stays, again, { ...comes, price: 4300 }]; /* wraca na ostatniej stronie spisu, w którym znika „late” */ const end = w.t + 30 * HOUR; await go(4); while (w.t < end) { await w.m.tick(); if (broke) { broke = false; w.make(); } w.t += 10 * 60000; }
      const once = () => assert.deepEqual([...w.m.dump().active, ...w.m.dump().gone].map((r) => r.id).sort(), [1, sold.id, moved.id, stays.id, again.id, comes.id, late.id].sort(), `operacja ${at}: każde ogłoszenie dokładnie raz`); once(); w.make(); once(); const { active } = w.m.dump();
      assert.equal(w.sold(), 3, `operacja ${at}: stara i dwie nowe sprzedaże`); const r = active.find((x) => x.id === again.id); assert.equal(r.c0, moved.created, `operacja ${at}: czas stania przeszedł`); assert.equal(Math.round(lowered(r)), 7); const c = active.find((x) => x.id === comes.id); assert.equal(Math.round(lowered(c)), 28, `operacja ${at}: obniżka po powrocie`); assert.ok(c.gap > DAY, `operacja ${at}: przerwa zapisana`);
      return count;
    } finally { for (const n of names) fs[n] = real[n]; }
  };
  const total = await scene(0); assert.ok(total > 40, String(total)); for (let at = 1; at <= total; at++) await scene(at); console.log = log;
});

await test("Dysk nie zapisuje: wyłączenie i przerwa po odmowie OLX nie giną po restarcie w kolejnych pytaniach; włączenie bez zapisu się nie udaje; zablokowana historia to nie pusta historia", async () => {
  const w = world([bike()]), real = fs.openSync; const full = () => { fs.openSync = () => { throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }; };
  try {
    full(); assert.equal(w.m.turn(true, w.t), false); assert.equal(w.m.isOn(), false); await w.run(2); assert.equal(w.urls.length, 0); fs.openSync = real; assert.equal(w.m.turn(true, w.t), true); assert.equal(w.m.error(), null);
    full(); w.answer = () => ({ status: 429 }); await w.run(1); assert.equal(w.urls.length, 1); assert.match(w.m.error(), /zapisać/); for (let i = 0; i < 5; i++) { w.make(); await w.run(1); } assert.equal(w.urls.length, 1, "restart bez zapisu nie pyta OLX od nowa"); assert.equal(w.m.turn(false, w.t), false); w.make(); await w.run(5); assert.equal(w.urls.length, 1);
    const off = marketInteraction({ type: 3, data: { custom_id: "mkt:off" }, message: { flags: 64 } }, { market: w.m, manager: true, now: () => w.t, numbers }); assert.match(off.data.content, /Nie udało się tego zapisać.*może ruszyć znowu/);
  } finally { fs.openSync = real; }
  // dysk znów działa: przerwa, wyłączenie i nieudane włączenie trafiają na niego same
  const y = world([bike()]), show = (id) => marketInteraction({ type: 3, data: { custom_id: id }, message: { flags: 64 } }, { market: y.m, manager: true, now: () => y.t, numbers }).data;
  try {
    full(); show("mkt:on"); assert.match(show("mkt:home").content, /Nie udało się/); fs.openSync = real; assert.equal(show("mkt:home").components[0].components[0].custom_id, "mkt:on", "można włączyć jeszcze raz"); y.m.turn(true, y.t); await y.toPass(1); y.t += DAY; y.t -= (y.t - T0) % DAY;
    y.answer = () => ({ status: 429 }); full(); await y.run(0.5); const n = y.urls.length; fs.openSync = real; await y.run(1); y.make(); await y.run(8); assert.equal(y.urls.length, n, "przerwa zapisana, gdy dysk wrócił"); full(); y.m.turn(false, y.t); fs.openSync = real; await y.run(1); y.make(); assert.equal(y.m.isOn(), false, "wyłączenie zapisane, gdy dysk wrócił");
  } finally { fs.openSync = real; }
  const x = world([bike()]); x.m.turn(true, x.t); await x.toPass(1); const g = disk(x, "zniknely"); fs.rmSync(g.file, { force: true }); fs.mkdirSync(g.file); x.make(); const n = x.urls.length; await x.run(24); assert.equal(x.urls.length, n, "bez historii nie czyta dalej"); assert.match(String(x.m.error()), /nie da się odczytać/);
  fs.rmdirSync(g.file); g.set([{ id: 1, t: "Trek Slash 9", p: 9000, c: T0 - 90 * DAY, f: T0 - 60 * DAY, l: T0 - 40 * DAY, g: T0 - 39 * DAY, a: "schodzi" }]); await x.toPass(2); assert.ok(x.m.dump().gone.some((r) => r.id === 1), "historia została");
});

await test("Ten sam rower w nowym ogłoszeniu: stoi od pierwszego, stare nie liczy się jako sprzedaż; inny rower tej samej osoby zostaje osobny", async () => {
  const a = bike({ user: 55, created: T0 - 50 * DAY, price: 7000, title: "Canyon Spectral AL 6 2021 M" }), other = bike({ user: 55, title: "Trek Slash 8 2020 M", price: 7000 }), w = world([a, other]); w.m.turn(true, w.t); await w.toPass(1);
  const again = bike({ user: 55, created: w.t + HOUR, price: 6500, title: "Canyon Spectral AL6 okazja" }), stranger = bike({ user: 56, created: w.t + HOUR, price: 6500, title: "Canyon Spectral AL 6 2021 M" }); w.all = [other, again, stranger]; await w.toPass(3);
  const { active, gone } = w.m.dump(), r = active.find((x) => x.id === again.id); assert.equal(r.o, a.id); assert.equal(r.c0, a.created); assert.deepEqual(r.h.map((x) => x[1]), [7000]); assert.equal(active.find((x) => x.id === stranger.id).o, undefined); assert.equal(gone.length, 1); assert.equal(gone[0].again, again.id); assert.equal(numbers(active, gone, w.t).sold, 0);
  // nowe ogłoszenie dopiero po tym, jak stare zniknęło
  w.all = [again, stranger]; await w.toPass(5); const late = bike({ user: 55, created: w.t, price: 6900, title: "Trek Slash 8 2020 rozm M" }); w.all = [again, stranger, late]; await w.toPass(6); const l = w.m.dump().active.find((x) => x.id === late.id); assert.equal(l.o, other.id); assert.equal(l.c0, other.created);
});

await test("OLX nie wpuszcza: przerwa do rana i wiadomość, po trzech takich dniach monitor sam się wyłącza; awaria sieci to nie blokada, a spis z dziurą nie liczy zniknięć", async () => {
  const w = world([bike()]); w.m.turn(true, w.t); w.answer = () => ({ status: 403 }); await w.run(12); assert.equal(w.urls.length, 1); assert.equal(w.notes.length, 1); assert.match(w.notes[0], /HTTP 403.*przerwę do jutra/s); await w.run(60); assert.equal(w.urls.length, 3); assert.equal(w.m.isOn(), false); assert.match(w.notes.at(-1), /wyłączyłem/); await w.run(48); assert.equal(w.urls.length, 3, "wyłączony nie próbuje");
  w.m.turn(true, w.t); w.answer = () => ({ status: 200, body: "<html>Potwierdź, że nie jesteś robotem</html>" }); await w.run(24); assert.match(w.notes.at(-1), /nie ma danych ogłoszeń/);
  const x = world([bike(), bike({ title: "Trek Slash 8 2020" })]); x.m.turn(true, x.t); await x.toPass(1); const notes = x.notes.length; x.answer = (url) => (url.includes("rowery-gorskie") ? { throw: true } : null); await x.toPass(3); x.answer = null; assert.equal(x.notes.length, notes); assert.equal(x.m.status().active, 2, "nieprzeczytane strony nie oznaczają zniknięcia"); assert.ok(x.m.status().last.holes >= 1);
});

await test("Próba jednej strony: mówi, czy OLX wpuszcza, i niczego nie zapisuje ani nie włącza", async () => {
  const w = world([bike({ price: 5500 }), bike({ price: 5600, title: "Rama Canyon Spectral" })]); assert.deepEqual(await w.m.probe(), { ok: true, status: 200, size: (await w.m.probe(), pageOf(w.all, w.urls[0]).length), ads: 2, visible: 2, years: 1, skipped: 1, sizes: 2, colours: 2 });
  assert.equal(w.urls.length, 1, "najwyżej raz na minutę"); assert.equal(w.m.status().active, 0); assert.equal(w.m.isOn(), false); w.t += 61000; w.answer = () => ({ status: 403 }); assert.deepEqual(await w.m.probe(), { ok: false, status: 403, size: 0, ads: 0, visible: null, years: 0, skipped: 0, sizes: 0, colours: 0 }); assert.equal(w.notes.length, 0);
});

await test("Podobne: od wersji i rocznika do całego modelu; silnik osobno; sama rama, części i uszkodzone nie psują ceny", () => {
  const rec = (t, p, o = {}) => ({ id: nextId++, t, p, c: T0 - 30 * DAY, y: yearOf(t), ...o }), list = [...[6000, 6200, 6400, 6600, 6800].map((p) => rec("Canyon Spectral AL 6 2021", p)), rec("Canyon Spectral CF 8 2021", 9500), rec("Canyon Spectral AL 6 2018", 4200), rec("Rama Canyon Spectral 2021", 2000, { x: "rama" }), rec("Canyon Spectral ON 2021", 9900, { e: 1 }), rec("Trek Slash 8 2021", 7000)];
  const a = similar(list, "Canyon Spectral 6 2021"); assert.equal(a.level, "ten model, wersja i rocznik"); assert.equal(numbers(a.ads, [], T0).med, 6400); assert.equal(similar(list, "Canyon Spectral 2021", { motor: false }).ads.length, 7); assert.equal(similar(list, "Canyon Spectral 2019").level, "ten model, wszystkie roczniki"); assert.equal(similar(list, "Radon Slide 2020").level, null); assert.equal(similar(list, "rower full okazja").level, null);
  const n = numbers(similar(list, "Canyon Spectral 2021", { motor: false }).ads, [], T0); assert.equal(n.dropped, 1); assert.equal(n.n, 6); assert.equal(n.age, 30);
});

await test("/rynek: tylko zarządzający; najpierw wyjaśnienie i przycisk, potem liczby; „📊 Rynek” przy rowerze z magazynu; wszystko prywatnie", async () => {
  const w = world(Array.from({ length: 8 }, (_, i) => bike({ price: 5000 + i * 300, created: T0 - (10 + i * 10) * DAY })));
  const go = (data, o = {}) => marketInteraction({ type: data.name ? 2 : 3, data, message: o.message }, { market: w.m, stock: { get: (id) => (id === "abc" ? { id, title: "Canyon Spectral AL 6 2021 M" } : null) }, manager: o.manager ?? true, now: () => w.t, numbers });
  assert.equal(marketInteraction({ type: 3, data: { custom_id: "mag:list" } }, { market: w.m, manager: true, numbers }), null); assert.match(go({ name: "rynek" }, { manager: false }).data.content, /tylko osoba zarządzająca/);
  const off = go({ name: "rynek" }); assert.equal(off.data.flags, 64); assert.match(off.data.content, /wyłączony/); assert.match(off.data.content, /Regulamin OLX/); assert.equal(off.data.components[0].components[0].custom_id, "mkt:on"); assert.equal(w.m.isOn(), false, "samo pytanie niczego nie włącza"); assert.equal(go({ custom_id: "mkt:on" }, { manager: false }).data.content.includes("Regulamin"), true); assert.equal(w.m.isOn(), false);
  const on = go({ custom_id: "mkt:on" }, { message: { flags: 64 } }); assert.equal(on.type, 7); assert.equal(w.m.isOn(), true); await w.toPass(1); const home = go({ name: "rynek" }).data.content; assert.match(home, /8 ogłoszeń/); assert.match(home, /Canyon Spectral: 45 dni/); assert.deepEqual(w.m.models().map((m) => [m.label, m.n]), [["Canyon Spectral", 8]], "modele biorą się z ogłoszeń, a nie z listy wyszukiwań");
  const one = go({ name: "rynek", options: [{ name: "rower", value: "Canyon Spectral 2021" }] }).data; assert.match(one.content, /połowa za 5550–6600 zł, środek 6050 zł/); assert.match(one.content, /połowa ponad 4\d dni/); assert.match(one.content, /\(<https:\/\/www\.olx\.pl\/d\/oferta\//); assert.ok(one.content.length <= 2000); assert.match(go({ custom_id: "mkt:bike:abc" }, { message: { flags: 64 } }).data.content, /Canyon Spectral AL 6 2021 M/); assert.match(go({ name: "rynek", options: [{ name: "rower", value: "rower" }] }).data.content, /Wpisz markę/);
  assert.match(modelMessage("Radon Slide", w.m.find("Radon Slide"), numbers([], [], w.t), w.t), /niczego podobnego/); go({ custom_id: "mkt:off" }); assert.equal(w.m.isOn(), false); assert.match(go({ name: "rynek" }).data.content, /Monitor jest wyłączony, pokazuję/); assert.equal(MARKET_COMMAND.default_member_permissions, "32");
});

// ── Przypadki z przeglądu kodu przez ChatGPT (24.12.2026); każdy najpierw odtworzony na starszej wersji ──
await test("Trudne tytuły: zakres lat, miesiąc zakupu, 29er, 1x12, S-Works, M/L, cale z ułamkiem, elektryczne przerzutki, przeczenia", () => {
  for (const [t, y] of [["Trek Slash 8 2021-2022", null], ["Trek Slash 8 2021/22", null], ["Trek Slash 8-2021", 2021], ["Trek Slash kupiony w maju 2023", null], ["Giant Reign 2 2020 serwis maj 2024", 2020], ['Trek Slash 8 2021 - 29"', 2021], ['Trek Slash 2021 - 27,5"', 2021], ['Trek Slash 2026 - 27,5"', 2026], ["Trek Slash 2020/21", null]]) assert.equal(yearOf(t, "", T0), y, t);
  for (const [t, z] of [['Rama 19,5"', "19.5"], ["rozmiar M/L", "m/l"], ["Canyon Torque L/XL", "l/xl"], ["Specialized S-Works Enduro", null], ["Specialized S-Works Enduro L", "l"], ["Trek m.in. po serwisie", null], ["Rozm. S3", "s3"]]) assert.equal(sizeOf(t), z, t); assert.equal(sizeOf("5 l napoju, s i m", false), null, "w opisie sama litera to nie rozmiar");
  for (const [t, w, n] of [["Trek Slash 8 29er 1x12", "trek slash", "8"], ["Specialized S-Works Enduro 2021", "specialized enduro", "s-works"], ["Specialized Stumpjumper Evo enduro", "specialized stumpjumper evo", ""], ["Specialized Enduro FSR 2021", "specialized enduro fsr", ""], ["Canyon Spectral CF 7 29x2.4 160/150 mm", "canyon spectral cf", "7"], ["Dirt Constructor", "dirt constructor", ""]]) { const x = nameOf(t); assert.equal([...x.words].join(" "), w); assert.equal([...x.nums].join(" "), n); }
  for (const [d, e] of [["Rower ma elektryczne przerzutki.", false], ["Przerzutki elektryczne AXS", false], ["Rower elektryczny", true]]) assert.equal(hasMotor("Trek", d), e, d); assert.equal(hasMotor("Trek Rail 7"), true); assert.equal(hasMotor("Canyon Spectral:ON"), true);
  for (const [d, x] of [["Nie sprzedaję na części.", null], ["Rama nigdy nie była spawana.", null], ["Rama spawana po pęknięciu.", "uszkodzony"], ["Sprzedam na części.", "czesci"]]) assert.equal(notBike("Trek Slash 8", d), x, d);
});

await test("Po próbie na prawdziwych ogłoszeniach: marka i model z tytułu (także z literówką i z marką na końcu), rama z dodatkami, dalekie „nie … na części”, wyliczanka po „bez”, „rok 2026”", () => {
  for (const [t, g] of [["Rower Dirt TwoSix Player Dartmoor", "Dartmoor Two6Player"], ["rower dartmoortwo6pleyer", "Dartmoor Two6Player"], ["Rower darthmoor gamer dirt", "Dartmoor Gamer"], ["YT Industries Tues Mk2", "YT Tues"], ["Full Merida One-Sixty 700", "Merida One-Sixty"], ["Rose The Bruce 2", "Rose The Bruce"], ["Trek Fuel EX 8 zadbany", "Trek Fuel EX"], ["Marin Rift Zone 29 2", "Marin Rift Zone"], ["Dartmoor Black Bird", "Dartmoor Blackbird"], ["Specialized Turbo Levo", "Specialized Levo"], ["Santa Cruz Nomad 4", "Santa Cruz Nomad"], ["Rower Trek full", null], ["Cube Trek Bulls trekingowy", null], ["Rockrider ST 530", null], ["Rower full okazja", null]]) assert.equal(groupOf(t), g, t);
  for (const [t, d, x] of [["Kona Stinky 2008 ( Rama oraz dodatki )", "", "rama"], ["Trek Slash", "Nie interesuje mnie zamiana ani sprzedaż roweru na części.", null], ["Trek Slash", "Bez luzów, skrzywień, pęknięć itp.", null], ["Trek Slash", "Zero wgnieceń, zero pęknięć.", null], ["Kona Stinky", "Jest mikro pęknięcie na główce sterowej.", "uszkodzony"]]) assert.equal(notBike(t, d), x, `${t} ${d}`);
  assert.deepEqual(read("rama-zdania.json").filter((c) => (notBike("Trek Slash 8", c.z) === "uszkodzony") !== (c.stan !== "cała")).map((c) => c.z.slice(0, 22)), ["Karbon robiony w serwi", "Nie będę pisał że rama", "Przy myciu wyszło że p"], "60 trudnych zdań o ramie, trzy pomyłki");
  for (const d of ["Rama pęknięta, można wymienić na nową z gwarancji.", "Napęd wymieniony na nowy. Rama pęknięta przy suporcie.", "Dostałem nową baterię z gwarancji, wahacz pęknięty."]) assert.equal(notBike("Trek Slash", d), "uszkodzony", d);
  assert.equal(yearOf("Bulls", "Model MTC 120 rok 2026, napęd centralny", T0), 2026); assert.equal(yearOf("Bulls", "Kupiony rok 2023", T0), null); assert.equal(sameBike(asBike({ t: "Focus Jam 6.8 bardzo dobry stan", p: 5000 }), asBike({ t: "Focus Jam 6.8 gratisy", p: 4800 })), true);
});

await test("OLX zmienia stronę (inne pola, pusta lista, nagle mało ogłoszeń, filtr ceny nie działa): monitor staje i daje znać, a rynek się nie „wyprzedaje”", async () => {
  const change = (f) => (html) => { const p = /window\.__PRERENDERED_STATE__= (".*?[^\\]");\n/s.exec(html), st = JSON.parse(JSON.parse(p[1])); f(st.listing.listing); return html.replace(p[1], () => JSON.stringify(JSON.stringify(st))); };
  for (const [name, f, why] of [["pola", (L) => { for (const a of L.ads) { a.price = { amount: a.price.regularPrice }; } }, /zapisane inaczej/], ["data", (L) => { for (const a of L.ads) a.createdTime = "wczoraj"; }, /zapisane inaczej/], ["pusta", (L) => { L.ads = []; }, /strona OLX jest pusta/], ["mało", (L) => { L.ads = L.ads.slice(0, 2); L.visibleElements = 2; L.totalPages = 1; }, /nagle 2 ogłoszeń zamiast ok\. 30/], ["dużo", (L) => { L.visibleElements = 900; }, /nagle 900 ogłoszeń zamiast ok\. 30/], ["ceny", (L) => { for (const a of L.ads) a.price.regularPrice.value = 400; }, /spoza wybranych cen/], ["waluta", (L) => { for (const a of L.ads) delete a.price.regularPrice.currencyCode; }, /zapisane inaczej/], ["tytuł", (L) => { for (const a of L.ads) { a.name = a.title; delete a.title; } }, /zapisane inaczej/], ["dziura w liście", (L) => { L.ads = L.ads.map(() => null); }, /zapisane inaczej/], ["amortyzator", (L) => { for (const a of L.ads) a.params = a.params.filter((p) => p.key !== "amortisation"); }, /bez tylnego amortyzatora/]]) {
    const w = world(Array.from({ length: 30 }, () => bike())); w.m.turn(true, w.t); await w.toPass(1); const broken = change(f); w.answer = (url) => (url.includes("rowery-gorskie") ? { status: 200, body: broken(pageOf(w.all, url)) } : null); await w.run(100);
    assert.equal(w.m.status().active, 30, name); assert.equal(w.m.status().gone, 0, name); assert.match(w.notes[0], why, name); assert.equal(w.notes.length, 3, name); assert.equal(w.m.isOn(), false, `${name}: po trzech dniach stoi`);
    if (name === "mało") { w.m.turn(true, w.t); await w.run(30); assert.equal(w.notes.length, 3, "włączony przez właściciela przyjmuje nową liczbę"); }
  }
  const nul = world(Array.from({ length: 3 }, () => bike())); nul.m.turn(true, nul.t); nul.answer = (url) => ({ status: 200, body: change((L) => { if (L.ads.length) L.ads.push(null); })(pageOf(nul.all, url)) }); await nul.toPass(1); assert.equal(nul.m.status().active, 3, "jeden pusty wpis nie zatrzymuje spisu");
  const few = world(Array.from({ length: 3 }, () => bike())); few.m.turn(true, few.t); await few.toPass(1); few.answer = (url) => ({ status: 200, body: change((L) => { for (const a of L.ads) delete a.price; })(pageOf(few.all, url)) }); await few.run(60); assert.equal(few.m.status().active, 3); assert.match(few.notes[0], /zapisane inaczej/);
  const one = world([bike({ price: 5000 })]); one.m.turn(true, one.t); one.answer = () => ({ status: 200, body: "" }); await one.run(10); assert.equal(one.urls.length, 1, "pusta odpowiedź to odmowa, nie brak sieci"); assert.match(one.notes[0], /nie ma danych/);
});

await test("Odmowy: część stron dochodzi, ale codziennie 429 → po trzech dniach wyłączony; ponowne „Włącz” nie skraca przerwy", async () => {
  const w = world(Array.from({ length: 200 }, () => bike())); w.m.turn(true, w.t); let n = 0; w.answer = () => (++n % 3 === 0 ? { status: 429 } : null); await w.run(3); assert.equal(w.notes.length, 1); const asked = w.urls.length; w.m.turn(true, w.t); await w.run(2); assert.equal(w.urls.length, asked, "Włącz przy włączonym"); w.m.turn(false, w.t); w.m.turn(true, w.t); await w.run(2); assert.equal(w.urls.length, asked, "wyłączony i włączony"); assert.ok(w.m.status().pausedUntil);
  assert.deepEqual(await w.m.probe(), { ok: false, error: "Przerwa: OLX odpowiedział HTTP 429." }); await w.run(72); assert.equal(w.m.isOn(), false); assert.equal(w.notes.length, 3); assert.match(w.notes[2], /trzeci dzień z rzędu/);
  const x = world([bike()]); x.m.turn(true, x.t); const at = async (iso) => { x.t = Date.parse(iso); x.answer = () => ({ status: 429 }); await x.run(0.3); x.answer = null; }; await at("2026-12-24T22:00:00+01:00"); await x.run(12); await at("2026-12-26T09:00:00+01:00"); await at("2026-12-27T09:00:00+01:00"); assert.equal(x.notes.length, 3); assert.equal(x.m.isOn(), true, "25 grudnia nie było odmowy, więc to nie trzy dni z rzędu");
});

await test("Awaria sieci: strony czekają na koniec kolejki i nic nie ginie; po dobie wiadomość, a /rynek nie udaje pełnego spisu; nieudane próby jednej strony nie przechodzą na następne", async () => {
  const w = world(Array.from({ length: 90 }, () => bike())); w.m.turn(true, w.t); await w.toPass(1); const home = () => marketInteraction({ type: 2, data: { name: "rynek" } }, { market: w.m, manager: true, now: () => w.t, numbers }).data.content; assert.match(home(), /Ostatni pełny spis: 24\.12\.2026/);
  w.answer = () => ({ status: 500 }); await w.run(60); assert.equal(w.notes.length, 1); assert.match(w.notes[0], /od wczoraj nie doszła żadna strona/); assert.match(home(), /⚠️ Od 25\.12.* nie doszła żadna strona OLX/); w.answer = null; await w.toPass(2); assert.equal(w.m.status().last.holes, undefined, "wszystko doczytane"); assert.equal(w.m.status().active, 90); assert.doesNotMatch(home(), /⚠️/);
  const x = world(Array.from({ length: 90 }, () => bike())); let k = 0; x.m.turn(true, x.t); x.answer = (url) => (url.includes("rowery-gorskie") && ((!url.includes("&page=") && ++k <= 3) || (/&page=2$/.test(url) && ++k === 5)) ? { throw: true } : null); await x.toPass(1); assert.equal(x.m.status().active, 90); assert.equal(x.m.status().last.holes, undefined); const order = x.urls.filter((u) => /&page=/.test(u)).map((u) => u.slice(-1)); assert.deepEqual(order, ["2", "2", "3"], "druga strona spróbowana jeszcze raz od razu");
});

await test("Jeden zakres stale nie dochodzi: reszta rynku liczy się dalej, po trzech spisach wiadomość; nieoczekiwany błąd w programie zatrzymuje monitor do rana, a nie pyta OLX w kółko", async () => {
  const sold = bike({ title: "Trek Slash 8 2020" }), dirt = bike({ cat: "inne", title: "NS Zircus dirt", price: 1500 }), w = world([sold, bike(), dirt]); w.m.turn(true, w.t); await w.toPass(1); w.all = w.all.filter((b) => b !== sold && b !== dirt); w.answer = (url) => (url.includes("q-dirt") ? { status: 500 } : null); await w.toPass(4);
  assert.equal(w.sold(), 1, "rower górski sprzedany"); assert.ok(w.m.dump().active.some((r) => r.id === dirt.id), "o dirtówce nic nie wiadomo"); assert.equal(w.notes.length, 1); assert.match(w.notes[0], /trzeci spis z rzędu bez części stron \(dirt 1000–10000 zł\)/); await w.toPass(6); assert.equal(w.notes.length, 1, "jedna wiadomość");
  const x = world([bike()], { rand: () => { throw new Error("coś nowego"); } }); x.m.turn(true, x.t); await x.run(60); assert.equal(x.urls.length, 3, "jedno pytanie dziennie"); assert.match(x.notes[0], /nieoczekiwany błąd \(coś nowego\)/); assert.equal(x.m.isOn(), false);
});

await test("Bez fikcyjnych sprzedaży: ponad 1000 ogłoszeń w jednej cenie, przeskok między stronami dwa dni z rzędu, dziwny tytuł", async () => {
  const same = world(Array.from({ length: 1001 }, (_, i) => bike({ price: 5000, title: `Canyon Spectral ${i}`, created: T0 - i * HOUR }))); same.m.turn(true, same.t); await same.toPass(1); same.all.push(...Array.from({ length: 5 }, () => bike({ price: 5000, created: same.t }))); await same.toPass(4); assert.equal(same.m.status().gone, 0); assert.ok(same.m.status().last.holes);
  const tight = world(Array.from({ length: 1100 }, (_, i) => bike({ price: 5000 + (i % 10), title: `Trek Slash ${i}` }))); tight.m.turn(true, tight.t); await tight.toPass(1); assert.equal(tight.m.status().active, 1100, "wąski zakres dzielony aż do jednej ceny"); assert.equal(tight.m.status().last.holes, undefined);
  const all = Array.from({ length: 41 }, (_, i) => bike({ created: T0 - i * DAY, title: `Trek Slash 8 nr ${i}` })), last = all[40], w = world(all); w.m.turn(true, w.t); await w.toPass(1); 
  // ogłoszenie z końca listy jest przeskoczone w dwóch spisach: strona 2 wraca pusta, bo jedno z wcześniejszych zniknęło
  w.answer = (url) => (w.m.status().passes < 3 && /rowery-gorskie.*&page=2$/.test(url) ? { status: 200, body: pageOf(w.all.filter((b) => b !== last), url) } : null); await w.toPass(3); assert.equal(w.sold(), 1, "przez chwilę wygląda na sprzedaż"); w.answer = null; await w.toPass(4); assert.equal(w.sold(), 0, "wróciło: sprzedaż cofnięta"); assert.equal(w.m.dump().active.find((r) => r.id === last.id).f < T0 + HOUR, true, "z całą historią");
  const odd = world([bike({ user: 9, title: "Dirt Constructor", created: T0 - DAY })]); odd.m.turn(true, odd.t); await odd.toPass(1); odd.all = [bike({ user: 9, title: "Dirt Constructor toString", created: odd.t })]; await odd.toPass(4); assert.equal(odd.m.status().active, 1);
});

await test("Termin ważności: przerwa po odmowie OLX obejmująca koniec ważności i brak daty dają „nie wiadomo”, a raz znana data zostaje", async () => {
  const ends = bike({ until: T0 + 2 * DAY }), never = bike({ title: "Trek Slash 8 2020", until: NaN }), lost = bike({ title: "Trek Slash 9 2021" }), w = world([ends, never, lost]); const page = (url) => pageOf(w.all.map((b) => ({ ...b, until: Number.isFinite(b.until) ? b.until : 0 })), url).replaceAll('\\"validToTime\\":\\"1970-01-01T00:00:00.000Z\\",', "");
  w.answer = (url) => ({ status: 200, body: page(url) }); w.m.turn(true, w.t); await w.toPass(1); assert.equal(w.m.dump().active.find((r) => r.id === never.id).v, undefined); const v = lost.until; lost.until = NaN; await w.toPass(2); assert.equal(w.m.dump().active.find((r) => r.id === lost.id).v, v, "data została");
  w.all = []; let no = 0; w.answer = (url) => (no++ === 0 ? { status: 403 } : { status: 200, body: page(url) }); await w.toPass(4); assert.equal(w.m.status().gone, 0, "dwa spisy tego samego ranka to jeszcze nie dwa dni"); await w.toPass(5); const why = Object.fromEntries(w.m.dump().gone.map((g) => [g.id, g.a])); assert.deepEqual(why, { [ends.id]: "nie wiadomo", [never.id]: "nie wiadomo", [lost.id]: "schodzi" });
});

await test("Rozmiar i kolor z tytułu, Enduro i Stumpjumper to osobne rowery; stare ogłoszenie przywrócone zamiast nowego nie daje sprzedaży, dopóki rower wisi", async () => {
  const plain = { params: { state: "used" }, desc: "Sprawny." }, m = bike({ user: 1, title: "Trek Slash 8 2021 M", ...plain }), red = bike({ user: 2, title: "Giant Reign 2 czerwony", ...plain }), en = bike({ user: 3, title: "Specialized S-Works Enduro 2021", ...plain }), A = bike({ user: 4, title: "Santa Cruz Nomad 2020 L", created: T0 - 40 * DAY, ...plain }), w = world([m, red, en, A]);
  w.m.turn(true, w.t); await w.toPass(1); const t = w.t, B = bike({ user: 4, title: "Santa Cruz Nomad 2020 rozm. L", price: 7500, created: t, ...plain }); w.all = [bike({ user: 1, title: "Trek Slash 8 2021 L", created: t, ...plain }), bike({ user: 2, title: "Giant Reign 2 czarny", created: t, ...plain }), bike({ user: 3, title: "Specialized S-Works Stumpjumper 2021", created: t, ...plain }), B]; await w.toPass(3); assert.equal(w.sold(), 3, "trzy różne rowery sprzedane, czwarty tylko przeniesiony");
  w.all = [A]; await w.toPass(5); assert.equal(w.m.dump().active.length, 1); assert.equal(w.m.dump().gone.find((g) => g.id === B.id).again, A.id); assert.equal(w.sold(), 6, "Nomad dalej wisi"); assert.equal(Math.round(lowered(w.m.dump().active[0])), 20, "najwyższa cena z nowszego ogłoszenia"); w.all = []; await w.toPass(7); assert.equal(w.sold(), 7, "Nomad sprzedany raz");
  // stare ogłoszenie wraca dopiero, gdy nowsze już zniknęło
  const a = bike({ user: 9, title: "Kona Process 153 2019 M", price: 6000 }), b = bike({ user: 9, title: "Kona Process 153 2019 rozm. M", price: 8000, created: T0 + 20 * HOUR }), x = world([a]); x.m.turn(true, x.t); await x.toPass(1); x.all = [b]; await x.toPass(3); x.all = []; await x.toPass(5); assert.equal(x.sold(), 1); x.all = [a]; await x.toPass(6); assert.equal(x.sold(), 0, "rower znów jest do kupienia"); assert.equal(Math.round(lowered(x.m.dump().active[0])), 25, "najwyższa cena z obu ogłoszeń"); x.all = []; await x.toPass(8); assert.equal(x.sold(), 1);
});

await test("Liczby: mediana i próg 60 dni z dokładnego czasu, dla kilku sztuk „od–do” zamiast średniej, obniżka od najwyższej ceny także po powrocie i po wielu zmianach", async () => {
  const r = (age, o = {}) => ({ id: nextId++, t: "Trek Slash 8", p: 5000, c: T0 - age * DAY, f: T0, l: T0, ...o }), n = numbers([r(1.01), r(1.01), r(1.51), r(1.51)], [], T0); assert.ok(Math.abs(n.age - 1.26) < 0.001); assert.match(modelMessage("Trek Slash 8", { level: "x", ads: [] }, n, T0), /połowa ponad 1 dzień/); assert.equal(numbers([r(60.2)], [], T0).old, 1);
  assert.match(modelMessage("Trek Slash 8", { level: "x", ads: [] }, numbers([r(1), r(1), r(100)], [r(30, { g: T0 - 10 * DAY, a: "schodzi" })], T0), T0), /\*\*Jak długo wiszą:\*\* 1–100 dni\n[\s\S]*:\*\* 1, ok\. 5000 zł, po 20 dniach/); assert.equal(numbers([r(5, { p: 4920, h: [[T0, 5000]] })], [], T0).cut, 0, "1,6% to jeszcze nie obniżka");
  const x = bike({ price: 5000 }), y = bike({ price: 6000, title: "Trek Slash 8 2020" }), w = world([x, y]); w.m.turn(true, w.t); await w.toPass(1); w.all = [y]; for (let i = 0; i < 13; i++) { y.price -= 145; await w.toPass(2 + i); } w.all = [y, { ...x, price: 4000 }]; await w.toPass(15); const by = (id) => Math.round(lowered(w.m.dump().active.find((q) => q.id === id))); assert.equal(by(x.id), 20); assert.equal(by(y.id), 31);
});

await test("Silnik: zwykły model i ten sam z silnikiem to osobne liczby; sam elektryk pokazany od razu; bez rocznika w pytaniu nie ma go w dopasowaniu", async () => {
  const w = world([...Array.from({ length: 6 }, (_, i) => bike({ title: "Giant Trance 2 2021", price: 4000 + i * 100 })), ...Array.from({ length: 6 }, (_, i) => bike({ cat: "rowery-elektryczne", title: "Giant Trance E+ 2 2021", price: 9000 + i * 50 })), ...Array.from({ length: 5 }, () => bike({ cat: "rowery-elektryczne", title: "Trek Rail 7", price: 9000 }))]); w.m.turn(true, w.t); await w.toPass(1);
  const ask = (value) => marketInteraction({ type: 2, data: { name: "rynek", options: [{ name: "rower", value }] } }, { market: w.m, manager: true, now: () => w.t, numbers }).data.content;
  assert.match(ask("Giant Trance"), /\*\*Giant Trance\*\* bez silnika[\s\S]*środek 4250 zł[\s\S]*Z silnikiem: 6 ogłoszeń, środek 9150 zł/); assert.match(ask("Giant Trance E+"), /środek 9150 zł/); assert.doesNotMatch(ask("Giant Trance E+"), /4250|bez silnika/i); assert.match(ask("Trek Rail"), /5 ogłoszeń/); assert.match(ask("Giant Trance 2"), /Dopasowanie: ten model i wersja\n/); assert.match(ask("Giant Trance 2 2021"), /ten model, wersja i rocznik/);
});

await test("Losowe rynki (45 dni, 120+ rowerów, awarie dysku i sieci, odmowy, restarty): lista ogłoszeń, sprzedaże i daty zgadzają się z tym, co naprawdę się stało", async () => {
  for (const seed of [1, 2, 3]) { const r = await randomMarket(seed); assert.deepEqual(r.bad, [], `ziarno ${seed}`); assert.ok(r.sold > 100 && r.moved > 50 && r.restarts > 5, JSON.stringify(r)); }
});

console.log(results.join("\n")); const bad = results.filter((r) => r.startsWith("❌")).length; console.log(`\n${results.length - bad}/${results.length} OK`); process.exit(bad ? 1 : 0);
