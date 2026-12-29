// v6.76: skaner w ukrytym oknie (lib/background.mjs) — przeniesienie, pilnowanie, powrót. Chrome jest tu atrapą; z prawdziwym: tests6760.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { cleanMemory, createBackground } from "../lib/background.mjs";
import { findChrome, profileDir } from "../lib/hidden-chrome.mjs";
import { homeText, scannerInteraction } from "../lib/scanner-interactions.mjs";
import { createScanner } from "../lib/scanner.mjs";
import { interactionResponse } from "../lib/discord-interactions.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const MIN = 60000, KEY = "sk-ant-api03-" + "Zz9".repeat(8), memory = () => ({ ddf_cfg: JSON.stringify({ claudeKey: KEY, x: 1 }), ddf_seen: '[{"id":"1"}]', ddf_autorun: "" });
const TAB = { id: "karta-aaaaaaaa", profile: "profil-1111", kind: "karta", browser: "Chrome", webLock: true };
const wait = async (fn, label, ms = 3000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await fn()) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error("czekam na: " + label); };

// Atrapa przeglądarki: pamięć strony leży w „profilu” (przeżywa zamknięcie), strona skanera wstaje od razu i bierze blokadę jak prawdziwa
class Storage { constructor(o = {}) { Object.assign(this, o); Object.defineProperties(this, { setItem: { value: (k, v) => { this[k] = String(v); } }, clear: { value: () => { for (const k of Object.keys(this)) delete this[k]; } }, getItem: { value: (k) => (Object.hasOwn(this, k) ? this[k] : null) } }); } }
const mk = ({ dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-tlo-")), how = {}, ms = {} } = {}) => {
  const w = { t: Date.UTC(2026, 11, 24, 20, 0), dir, how, wins: [], said: [], sent: [], n: 0, profile: path.join(dir, "okno") };
  const disk = path.join(w.profile, "pamiec.json");
  w.memory = () => (fs.existsSync(disk) ? JSON.parse(fs.readFileSync(disk, "utf8")) : null);
  w.open = async ({ exe, profile }) => {
    if (how.noStart) throw new Error("nie da się uruchomić Chrome (ENOENT)");
    fs.mkdirSync(profile, { recursive: true });
    let gone = null, done; const exited = new Promise((r) => { done = r; }), id = `tlo-okno-${++w.n}`, store = new Storage(w.memory() || {}), flush = () => fs.writeFileSync(disk, JSON.stringify(store));
    const win = { id, exe, page: null, urls: [], store, exited, gone: () => gone, crashed: () => win.dead === true, closed: 0, die(code = 1) { gone = "Chrome się zamknął"; done({ code }); }, pageUp() {
      const api = { p: { app: "v6.76", running: false, starting: false, closing: false, autorun: store.ddf_autorun === "1", waiting: 0, activityAt: w.t, said: how.said || "" },
        ping: () => ({ ...api.p }), start: () => { api.p.autorun = true; api.p.running = w.scanner.take({ id, profile: "profil-tlo", kind: "tlo", browser: "Chrome", webLock: true }).ok; return true; },
        stop: () => { api.p.autorun = api.p.running = false; store.ddf_autorun = ""; w.scanner.free({ id }); return true; }, give: () => { if (how.noGive) throw new Error("okno wisi"); const was = api.p.running; api.stop(); return JSON.stringify({ ...store, ...(was ? { ddf_autorun: "1" } : {}) }); }, settings: (text) => { if (text == null) return JSON.stringify({ ddf_cfg: store.ddf_cfg, ddf_price_knowledge: null }); const n = JSON.parse(text); if (n.ddf_cfg === store.ddf_cfg) return "same"; store.ddf_cfg = n.ddf_cfg; return api.p.running ? "later" : "now"; }, pause: () => { win.paused = true; w.scanner.free({ id }); return true; }, ...(how.oldPage ? {} : { clear: () => { const n = how.pending || 0; how.pending = 0; return { n, left: how.rated || 0 }; } }) };
      win.page = api; if (store.ddf_autorun === "1" && !how.noScan) api.start();
    },
    async onEveryPage(src) { win.mark = src; }, async goto(url) { if (gone) throw new Error(gone); win.urls.push(new URL(url).pathname); win.page = null; if (new URL(url).pathname === "/" && !how.noPage) win.pageUp(); },
    async eval(src) { if (gone) throw new Error(gone); if (win.hang || (how.hang && win.page)) throw new Error("Chrome nie odpowiada (Runtime.evaluate)"); return vm.runInNewContext(src, { window: win.page ? { __DDF_TLO_API: win.page } : {}, localStorage: store, JSON, Object }); },
    async close() { if (gone) return; win.closed++; if (win.page?.p.running) w.scanner.free({ id }); flush(); win.die(0); } };
    w.wins.push(win); return win;
  };
  w.start = () => {
    w.scanner?.stop(); w.scanner = createScanner({ dataDir: dir, now: () => w.t });
    w.bg = createBackground({ dataDir: dir, port: 1234, scanner: w.scanner, log: (m) => w.said.push(m), notify: async (m) => { w.sent.push(m); }, now: () => w.t, profile: w.profile, open: w.open, find: () => (how.noChrome ? null : "chrome.exe"), tickMs: 0, ms: { poll: 2, start: 120, give: 100, after: [10, 20, 30, 40, 50], ...ms } });
    return w.bg;
  };
  w.last = () => w.wins.at(-1); w.up = (n, label = `okno nr ${n}`) => wait(() => w.wins.length >= n && w.bg.status().phase === "on", label);
  w.pass = async (time, step = 30000) => { for (const end = w.t + time; w.t < end;) { w.t = Math.min(end, w.t + step); const p = w.last()?.page?.p; if (p && !w.idle) p.activityAt = w.t; if (p?.running) w.scanner.keep({ id: w.last().id }); await w.bg.check(); await w.bg.idle(); } };
  w.start(); return w;
};

await test("Przeniesienie: cała pamięć w ukrytym oknie, zanim ruszy strona; karta nie wejdzie obok; na dysku programu nie ma klucza", async () => {
  const w = mk(); assert.deepEqual(w.bg.status(), { on: false, left: false, since: null, phase: "off", error: null, chrome: true, restarts: 0, app: null, running: false, stopped: false });
  assert.deepEqual(await w.bg.start(memory()), { ok: true }); const a = w.last(); assert.equal(a.mark, "window.__DDF_TLO = 1"); assert.deepEqual(a.urls, ["/api/tlo/pusta", "/"], "pamięć wchodzi na pustej stronie");
  assert.equal(a.store.ddf_cfg, memory().ddf_cfg); assert.equal(a.store.ddf_autorun, "1"); const s = w.bg.status(); assert.deepEqual([s.on, s.phase, s.running, s.stopped, s.app], [true, "on", true, false, "v6.76"]);
  const no = w.scanner.take(TAB); assert.equal(no.ok, false); assert.equal(no.holder.kind, "tlo"); assert.equal((await w.bg.start(memory())).ok, false, "drugi raz");
  const disk = fs.readdirSync(w.dir).filter((f) => f !== "okno").map((f) => fs.readFileSync(path.join(w.dir, f), "utf8")).join("\n"); assert.ok(disk.includes('"on":true')); assert.ok(!disk.includes(KEY) && !w.said.join("\n").includes(KEY));
});

await test("Nieudane przeniesienie sprząta po sobie i karta może skanować dalej: brak Chrome, skaner nie rusza, strona nie wstaje, Chrome pada, zła pamięć", async () => {
  for (const [how, why] of [[{ noChrome: true }, /Chrome ani Edge/], [{ noStart: true }, /ENOENT/], [{ noScan: true, said: "❌ Brak ustawień Discord" }, /skanowanie nie ruszyło: ❌ Brak ustawień Discord/], [{ noPage: true }, /strona skanera się nie uruchomiła/], [{ hang: true }, /nie uruchomiła/]]) {
    const w = mk({ how }), r = await w.bg.start(memory()); assert.equal(r.ok, false); assert.match(r.error, why); assert.deepEqual([w.bg.status().on, w.bg.status().phase, fs.existsSync(w.profile)], [false, "off", false], "profil z kluczami skasowany"); assert.equal(w.scanner.take(TAB).ok, true, "karta znowu może skanować");
  }
  const w = mk({ how: { noScan: true } }), p = w.bg.start(memory()); await wait(() => w.last()?.page, "strona"); w.last().die(3); assert.match((await p).error, /zamknął/); await new Promise((r) => setTimeout(r, 60)); assert.equal(w.wins.length, 1, "nie próbuje dalej sam");
  for (const bad of [null, [], {}, { ddf_seen: "[]" }, { ddf_cfg: "{" }, { ddf_cfg: "[]" }, { ddf_cfg: 5 }]) assert.equal((await mk().bg.start(bad)).ok, false); assert.deepEqual(cleanMemory({ ddf_cfg: "{}", okno_profil: "x", "ddf_a b": "1", ddf_n: 5 }), { ddf_cfg: "{}" });
  const busy = mk(); busy.scanner.take(TAB); assert.match((await busy.bg.start(memory())).error, /jeszcze się nie zakończyło/); assert.equal(busy.wins.length, 0);
});

await test("Pilnowanie: zamknięte, zawieszone i padnięte okno wstaje samo z tą samą pamięcią; jedna zgubiona odpowiedź to jeszcze nie awaria", async () => {
  const w = mk(); await w.bg.start(memory()); await w.pass(5 * MIN); assert.equal(w.wins.length, 1);
  w.last().die(1); await w.up(2); assert.equal(w.last().store.ddf_seen, undefined, "zabite okno nic nie dopisało — w atrapie profil jest pusty"); // prawdziwy Chrome ma pamięć na dysku (tests6760)
  w.last().store.ddf_autorun = "1"; w.last().store.ddf_cfg = "{}"; w.last().pageUp(); await w.pass(MIN); assert.equal(w.bg.status().running, true);
  w.last().hang = true; await w.pass(MIN); assert.equal(w.wins.length, 2, "dwie zgubione odpowiedzi"); w.last().hang = false; await w.pass(MIN); w.last().hang = true; await w.pass(90000); await w.up(3); assert.equal(w.last().store.ddf_cfg, "{}", "pamięć z profilu"); assert.match(w.said.join("\n"), /okno nie odpowiada/);
  w.last().dead = w.last().hang = true; await w.pass(30000); await w.up(4); assert.match(w.said.at(-2), /strona skanera padła/);
});

await test("Pilnowanie: skaner bezczynny od kwadransa, strona bez startu i zgubione wznowienie → nowe okno; zatrzymany i czekający na wznowienie zostają", async () => {
  const w = mk(); await w.bg.start(memory()); w.idle = true; await w.pass(14 * MIN); assert.equal(w.wins.length, 1); await w.pass(2 * MIN); await w.up(2); assert.match(w.said.join("\n"), /nic nie robi od kwadransa/); w.idle = false; await w.pass(MIN);
  w.idle = true; w.t += 8 * 60 * MIN; w.scanner.keep({ id: w.last().id }); await w.pass(10 * MIN); assert.equal(w.wins.length, 2, "po nocnym uśpieniu laptopa okno dostaje pełny kwadrans"); w.idle = false; await w.pass(MIN);
  w.last().page.p.running = false; w.last().page.p.waiting = 5; await w.pass(10 * MIN); assert.equal(w.wins.length, 2, "czeka na powrót serwera Discorda"); w.last().page.p.waiting = 0; await w.pass(4 * MIN); await w.up(3); assert.match(w.said.join("\n"), /nie wznowił pracy/);
  const api = w.last().page; for (let i = 0; i < 3; i++) { w.last().page = null; await w.pass(90000); w.last().page = api; await w.pass(MIN); } assert.equal(w.wins.length, 3, "strona sama się odświeża na nową wersję"); w.last().page = null; await w.pass(2 * MIN); assert.equal(w.wins.length, 3); await w.pass(MIN); await w.up(4); assert.match(w.said.join("\n"), /strona skanera się nie uruchomiła/);
  assert.deepEqual(await w.bg.run(false), { ok: true }); assert.equal(w.bg.status().stopped, true); await w.pass(60 * MIN); assert.equal(w.wins.length, 4, "świadomy STOP"); assert.equal(w.scanner.take(TAB).ok, false, "miejsce dalej należy do tła"); assert.deepEqual(await w.bg.run(true), { ok: true }); assert.equal(w.bg.status().running, true);
});

await test("Okno, które ciągle pada: coraz dłuższe przerwy, jedna wiadomość na Discorda i jedna, gdy znowu działa", async () => {
  const w = mk(); await w.bg.start(memory()); const waits = () => w.said.map((m) => /uruchomię ponownie/.test(m)).filter(Boolean).length;
  for (let n = 1; n <= 5; n++) { w.t += MIN; w.last().die(1); await w.up(n + 1); } assert.equal(waits(), 5); assert.equal(w.sent.length, 1, JSON.stringify(w.sent)); assert.match(w.sent[0], /nie chce działać/); assert.match(w.sent[0], /localhost:1234/);
  w.last().store.ddf_autorun = "1"; w.last().pageUp(); await w.pass(MIN); assert.equal(w.sent.length, 2); assert.match(w.sent[1], /znowu działa/); await w.pass(40 * MIN); w.last().die(1); await w.up(7); assert.equal(w.sent.length, 2, "po spokojnej pół godzinie liczymy od nowa");
});

await test("Powrót: okno oddaje pamięć, profil znika dopiero po potwierdzeniu; bez potwierdzenia pamięć jest do odzyskania także po restarcie serwera", async () => {
  const w = mk(); await w.bg.start(memory()); const r = await w.bg.stop(); assert.equal(r.ok, true); assert.equal(r.memory.ddf_cfg, memory().ddf_cfg); assert.equal(r.memory.ddf_autorun, "1", "skanował, więc karta rusza sama"); assert.deepEqual([w.bg.status().on, w.bg.status().left], [false, true]); assert.equal(w.scanner.take(TAB).ok, true); w.scanner.free(TAB);
  w.start(); assert.equal(w.bg.status().left, true); assert.equal(w.bg.resume(), false); const again = await w.bg.stop(); assert.equal(again.memory.ddf_cfg, memory().ddf_cfg); assert.equal(w.last().urls.join(), "/api/tlo/pusta", "bez uruchamiania skanera");
  assert.deepEqual(await w.bg.received(), { ok: true }); assert.equal(fs.existsSync(w.profile), false); assert.equal(w.bg.status().left, false); assert.equal((await w.bg.stop()).ok, false); assert.equal((await w.bg.undo()).ok, false);
  fs.mkdirSync(w.profile); w.bg.resume(); await w.bg.idle(); assert.equal(fs.existsSync(w.profile), false, "resztka po przerwanym przenoszeniu znika przy starcie serwera"); const u = mk(); await u.bg.start(memory()); await u.bg.stop(); assert.equal((await u.bg.undo()).ok, true); assert.equal(u.bg.isOn(), true); assert.equal(u.scanner.take(TAB).ok, false); assert.deepEqual(await u.bg.received(), { ok: false }, "spóźnione potwierdzenie nie kasuje działającego okna"); assert.equal(fs.existsSync(u.profile), true);
});

await test("Powrót z zawieszonego okna: pamięć prosto z profilu; gdy i to się nie uda, skaner zostaje w tle i rusza dalej", async () => {
  const w = mk({ how: { noGive: true } }); await w.bg.start(memory()); const r = await w.bg.stop(); assert.equal(r.ok, true, r.error); assert.equal(r.memory.ddf_cfg, memory().ddf_cfg); assert.equal(r.memory.ddf_autorun, "1"); assert.match(w.said.join("\n"), /czytam ją z profilu/);
  const x = mk({ how: { noGive: true } }); await x.bg.start(memory()); x.how.noStart = true; const n = await x.bg.stop(); assert.equal(n.ok, false); assert.match(n.error, /Skaner w tle rusza dalej/); assert.equal(x.bg.isOn(), true); x.how.noStart = false; await x.up(2); assert.equal(x.last().store.ddf_cfg, memory().ddf_cfg);
});

await test("Restart serwera i laptopa: okno zapisuje się i zamyka przed wyjściem, a potem wstaje samo, zanim wejdzie karta z autostartem", async () => {
  const w = mk(); await w.bg.start(memory()); const a = w.last(); await w.bg.shutdown(1000); assert.deepEqual([a.paused, a.closed], [true, 1]); await new Promise((r) => setTimeout(r, 60)); assert.equal(w.wins.length, 1, "zamykany serwer nie otwiera okna"); assert.equal(await w.bg.check(), undefined);
  w.start(); assert.equal(w.scanner.take(TAB).ok, false, "karta czeka, choć okno jeszcze nie wstało"); assert.equal(w.bg.status().phase, "off"); assert.equal(w.bg.resume(), true); assert.equal(w.bg.status().phase, "starting"); await w.up(2); assert.equal(w.last().store.ddf_cfg, memory().ddf_cfg); await w.pass(MIN); assert.equal(w.bg.status().running, true); assert.equal(w.sent.length, 0);
});

await test("Kilka kliknięć naraz nie miesza się: przeniesienie i powrót idą po kolei", async () => {
  const w = mk(), [a, b, c, d] = await Promise.all([w.bg.start(memory()), w.bg.start(memory()), w.bg.stop(), w.bg.stop()]); assert.deepEqual([a.ok, b.ok, c.ok, d.ok], [true, false, true, true]); assert.equal(d.memory.ddf_cfg, memory().ddf_cfg, "drugi powrót przed potwierdzeniem dostaje tę samą pamięć"); assert.equal(w.bg.isOn(), false);
});

await test("Chrome na Windowsie: najpierw Chrome, potem Edge, własna ścieżka z DDF_CHROME; profil poza folderem skanera", () => {
  const env = { PROGRAMFILES: "C:\\Program Files", "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\jan\\AppData\\Local" }, has = (...f) => (x) => f.includes(x);
  const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", own = "C:\\Users\\jan\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe", edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  assert.equal(findChrome({ env, platform: "win32", exists: has(edge, own, chrome) }), chrome); assert.equal(findChrome({ env, platform: "win32", exists: has(edge, own) }), own); assert.equal(findChrome({ env, platform: "win32", exists: has(edge) }), edge); assert.equal(findChrome({ env, platform: "win32", exists: () => false }), null);
  assert.equal(findChrome({ env: { ...env, DDF_CHROME: "D:\\x.exe" }, platform: "win32", exists: has("D:\\x.exe", chrome) }), "D:\\x.exe"); assert.match(profileDir({ LOCALAPPDATA: "/dane" }), /DirtDealFinder.okno$/);
});

await test("/skaner przy skanerze w tle: stan, „Zatrzymaj” i „Uruchom” z telefonu; przy zwykłej karcie tych przycisków nie ma", async () => {
  const w = mk(), ids = (r) => (r.data || r).components.flatMap((x) => x.components.map((c) => c.custom_id)), ask = (custom_id, o = {}) => { let work = null; const r = scannerInteraction({ type: 3, data: { custom_id }, message: { flags: 64 } }, { scanner: w.scanner, background: w.bg, manager: true, defer: (f) => { work = f; return { type: 5 }; }, ...o }); return work ? work() : r; };
  assert.ok(!ids(ask("skan:stan")).some((x) => /start|stop/.test(x))); assert.match(ask("skan:stop").data.content, /nie działa teraz w tle/); await w.bg.start(memory()); assert.match(ask("skan:stan").data.content, /Skaner działa.*okno w tle/); assert.ok(ids(ask("skan:stan")).includes("skan:stop"));
  const off = await ask("skan:stop"); assert.match(off.content, /Skaner w tle jest zatrzymany/); assert.ok(ids(off).includes("skan:start")); assert.equal(w.bg.status().stopped, true); const on = await ask("skan:start"); assert.match(on.content, /Skaner działa/); assert.ok(ids(on).includes("skan:stop"));
  assert.match(ask("skan:stop", { manager: false }).data.content, /tylko osoba zarządzająca/); assert.equal(w.bg.status().running, true);
  w.how.noStart = true; w.last().die(1); await wait(() => w.bg.status().phase === "waiting", "czekanie"); const t = homeText(w.scanner.view(), w.bg.status()); assert.match(t, /Skaner w tle się uruchamia/); assert.match(t, /Powód: Chrome się zamknął|Powód: nie da się uruchomić/); assert.match((await ask("skan:stop")).content, /właśnie się uruchamia/);
  const env = { DISCORD_GUILD_ID: "g" }, member = { user: { id: "1" }, permissions: "32" }; let work = null; const r = interactionResponse({ type: 3, guild_id: "g", member, data: { custom_id: "skan:stop" }, message: {} }, { env, scanner: w.scanner, background: w.bg, defer: (f) => { work = f; return { type: 5 }; } }); assert.equal(r.type, 5); assert.equal(typeof work, "function");
});

await test("v6.77: ustawienia z karty: odczyt, zmiana, bez zmian; gdy okno nie działa, karta dowiaduje się, że ma poczekać", async () => {
  const w = mk(); assert.match((await w.bg.settings()).error, /nie działa w tle/); await w.bg.start(memory()); assert.deepEqual(await w.bg.settings(), { ok: true, data: { ddf_cfg: memory().ddf_cfg, ddf_price_knowledge: null } });
  const next = { ddf_cfg: JSON.stringify({ claudeKey: KEY, x: 2, s: `cudzysłów " i 'apostrof' \\ \u2028` }), ddf_seen: "[]" }; assert.deepEqual(await w.bg.settings(next), { ok: true, how: "later" }); assert.equal(w.last().store.ddf_cfg, next.ddf_cfg); assert.deepEqual(await w.bg.settings(next), { ok: true, how: "same" });
  for (const bad of [{}, { ddf_cfg: "[]" }, { ddf_price_knowledge: "[]" }, "x"]) assert.equal((await w.bg.settings(bad)).ok, false); await w.bg.run(false); assert.equal((await w.bg.settings(memory())).how, "now"); assert.ok(!w.said.join("\n").includes(KEY));
  w.last().hang = true; assert.match((await w.bg.settings()).error, /nie odpowiada/); w.how.noStart = true; w.last().hang = false; w.last().die(1); await wait(() => w.bg.status().phase === "waiting", "okno padło"); assert.match((await w.bg.settings(next)).error, /właśnie się uruchamia/);
});

await test("v6.95: „Wyczyść kolejkę” z podglądu: ile ofert usunięto; przy oknie, które nie działa, wstaje, wisi albo ma starą stronę, karta dostaje powód", async () => {
  const w = mk(); assert.match((await w.bg.clear()).error, /nie działa w tle/); await w.bg.start(memory()); Object.assign(w.how, { pending: 298, rated: 2 }); assert.deepEqual(await w.bg.clear(), { ok: true, n: 298, left: 2 }); w.how.rated = 0; assert.deepEqual(await w.bg.clear(), { ok: true, n: 0, left: 0 }, "pusta kolejka to nie błąd");
  assert.equal(w.bg.status().running, true, "skaner działa dalej"); assert.equal(w.last().store.ddf_seen, memory().ddf_seen, "pamięć widzianych ogłoszeń zostaje");
  await w.bg.run(false); w.how.pending = 2; assert.deepEqual(await w.bg.clear(), { ok: true, n: 2, left: 0 }, "także przy zatrzymanym skanerze");
  w.last().hang = true; assert.match((await w.bg.clear()).error, /nie odpowiada/); w.how.noStart = true; w.last().hang = false; w.last().die(1); await wait(() => w.bg.status().phase === "waiting", "okno padło"); assert.match((await w.bg.clear()).error, /właśnie się uruchamia/);
  const old = mk({ how: { oldPage: true } }); await old.bg.start(memory()); assert.match((await old.bg.clear()).error, /poprzednią wersję/);
});

console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
