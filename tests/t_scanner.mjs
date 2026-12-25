// v6.75: jedno skanujące okno na cały laptop i stan skanera do wglądu (lib/scanner.mjs), /skaner na Discordzie (lib/scanner-interactions.mjs)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LEASE_MS, createScanner, hideSecrets } from "../lib/scanner.mjs";
import { homeText, logPage, scannerInteraction } from "../lib/scanner-interactions.mjs";
import { alertKey, createSent } from "../lib/sent.mjs";
import { createHours } from "../lib/hours.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const MIN = 60000, T0 = Date.UTC(2026, 11, 24, 12, 0);
const A = { id: "okno-aaaaaaaa", profile: "profil-1111", kind: "karta", browser: "Chrome", webLock: true }, B = { id: "okno-bbbbbbbb", profile: "profil-2222", kind: "karta", browser: "Edge", webLock: true };
const mk = (dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-sk-"))) => {
  const w = { t: T0, dir, said: [] };
  w.open = () => { w.s?.stop(); w.s = createScanner({ dataDir: dir, logDir: dir, log: (m) => w.said.push(m), now: () => w.t }); return w.s; };
  w.pass = (ms, each = () => {}) => { for (const end = w.t + ms; w.t < end;) { w.t = Math.min(end, w.t + 10000); w.s.beat(); each(); } }; // zwykły czas: serwer sprawdza zegar co 10 s
  w.open(); return w;
};

await test("Tylko jedno okno: drugie dostaje odmowę z tym, kto skanuje; po oddaniu może wejść", () => {
  const { s } = mk(); assert.equal(s.take(A).ok, true); assert.equal(s.take(A).ok, true, "to samo okno po odświeżeniu");
  const no = s.take(B); assert.equal(no.ok, false); assert.deepEqual([no.holder.browser, no.holder.kind, no.holder.id], ["Chrome", "karta", undefined], "bez numeru cudzego okna");
  assert.equal(s.allows(A.id), true); assert.equal(s.allows(B.id), false); assert.equal(s.free(B).held, false, "cudzej blokady nie da się oddać"); assert.equal(s.take(B).ok, false);
  assert.equal(s.free(A).held, true); assert.equal(s.allows(A.id), true, "nikt nie skanuje: pojedyncza wysyłka dozwolona"); assert.equal(s.take(B).ok, true); assert.equal(s.keep(A).ok, false);
  for (const bad of [undefined, {}, { id: "x" }, { id: "../../etc/passwd" }]) { assert.equal(s.take(bad).ok, false); assert.equal(s.keep(bad).ok, false); }
});

await test("Blokada wygasa po 3 min bez odnowienia; odnawiana co minutę trwa; spóźnione okno dowiaduje się, że ma przestać", () => {
  const w = mk(); w.s.take(A); w.pass(30 * MIN, () => { if ((w.t - T0) % MIN === 0) assert.equal(w.s.keep(A).ok, true); }); assert.equal(w.s.take(B).ok, false, "odnawiana");
  w.pass(LEASE_MS - 20000); assert.equal(w.s.take(B).ok, false, "jeszcze ważna"); w.pass(20000); assert.equal(w.s.holder(), null); assert.equal(w.s.take(B).ok, true);
  const late = w.s.keep(A); assert.equal(late.ok, false); assert.equal(late.holder.browser, "Edge"); assert.equal(w.s.allows(A.id), false, "spóźnione okno nie wyśle alertu");
  w.s.free(B); assert.deepEqual(w.s.keep(A), { ok: false, replaced: true, holder: null }, "po B nikt nie skanuje, ale A ma nieaktualną pamięć"); assert.equal(w.s.allows(A.id), false); assert.equal(w.s.take(A).ok, true, "świadomy Start w A działa"); assert.equal(w.s.keep(A).ok, true); assert.equal(w.s.allows(A.id), true);
});

await test("Wygasła blokada znika na dobre: ani uśpienie, ani restart serwera nie ożywiają okna, którego dawno nie ma", () => {
  const w = mk(); w.s.take(A); w.pass(LEASE_MS + 10000); assert.equal(w.s.holder(), null); const end = w.s.view().endedAt; assert.equal(end, T0); w.t += 60 * MIN; assert.equal(w.s.holder(), null, "po uśpieniu"); w.open(); assert.equal(w.s.holder(), null, "po restarcie"); assert.equal(w.s.view().endedAt, end); assert.ok(w.said.some((m) => /nie daje znaku życia, blokada wolna/.test(m)));
  assert.deepEqual(w.s.keep(A), { ok: false, ended: true }, "obudzone okno musi poprosić od nowa"); assert.equal(w.s.take(A).ok, true); w.pass(LEASE_MS - 30000); w.t += 60 * MIN; assert.equal(w.s.take(B).ok, false, "uśpienie przedłuża tylko ważną"); assert.equal(w.s.view().holder.doubt, true, "czekamy na znak życia"); w.s.keep(A); assert.equal(w.s.view().holder.doubt, false);
});

await test("Spóźnione „oddaję” i „odnawiam” sprzed odświeżenia nic nie psują; nieudany zapis na dysk jest ponawiany", () => {
  const w = mk(), A2 = { ...A, id: "okno-aaaa-po-odswiezeniu" }; w.s.take(A); assert.equal(w.s.take(A2).ok, true, "ta sama przeglądarka po odświeżeniu"); assert.equal(w.s.free(A).held, false); assert.equal(w.s.keep(A).replaced, true); assert.equal(w.s.keep(A2).ok, true); assert.equal(w.s.take(B).ok, false);
  w.s.free(A2); w.open(); assert.equal(w.s.keep(A2).ended, true, "odnowienie po STOP i restarcie serwera nie zajmuje blokady"); assert.equal(w.s.take(B).ok, true); w.s.free(B);
  fs.mkdirSync(path.join(w.dir, "skaner.json.nowy")); assert.equal(w.s.take(A2).ok, true); assert.ok(w.said.some((m) => /zapis blokady/.test(m))); const n = w.said.length; w.s.keep(A2); assert.equal(w.said.length, n, "jeden wpis w logu"); fs.rmdirSync(path.join(w.dir, "skaner.json.nowy")); w.s.keep(A2); w.open(); assert.equal(w.s.take(B).ok, false, "zapisana przy następnym odnowieniu");
});

await test("Uśpienie laptopa i restart serwera nie odbierają blokady: okno dostaje pełne 3 min od przebudzenia", () => {
  const w = mk(); w.s.take(A); w.pass(MIN); w.t += 8 * 60 * MIN; // noc: zegar skacze, serwer nic nie robił
  assert.equal(w.s.take(B).ok, false, "zaraz po przebudzeniu"); w.pass(LEASE_MS - 20000); assert.equal(w.s.take(B).ok, false); assert.equal(w.s.keep(A).ok, true); w.pass(LEASE_MS + 10000); assert.equal(w.s.take(B).ok, true, "naprawdę zniknęło");
  w.pass(MIN); w.t += 20 * MIN; w.open(); assert.equal(w.s.take(A).ok, false, "po restarcie serwera skanuje dalej okno B"); assert.equal(w.s.keep(B).ok, true); assert.equal(w.s.view({ id: B.id }).holder.mine, true);
  w.s.free(B); const end = w.t; w.t += MIN; w.open(); assert.equal(w.s.holder(), null); assert.equal(w.s.view().endedAt, end, "od kiedy nikt nie skanuje");
});

await test("Ta sama przeglądarka po zawieszeniu Chrome nie czeka 3 min; inny profil i okno bez blokady przeglądarki czekają", () => {
  const { s } = mk(); s.take(A); const again = { ...A, id: "okno-cccccccc" };
  assert.equal(s.take({ ...again, webLock: false }).ok, false, "bez Web Locks nie wiadomo, czy poprzednie okno nie działa"); assert.equal(s.take({ ...again, profile: null }).ok, false); assert.equal(s.take(again).ok, true); assert.equal(s.keep(A).ok, false);
});

await test("STOP: spóźnione odnowienie nie zajmuje blokady z powrotem; po utracie zapisu okno, które dalej skanuje, bierze ją od nowa", () => {
  const w = mk(); w.s.take(A); w.s.free(A); assert.deepEqual(w.s.keep(A), { ok: false, ended: true }); assert.equal(w.s.holder(), null); assert.equal(w.s.take(A).ok, true); assert.equal(w.s.keep(A).ok, true);
  fs.rmSync(path.join(w.dir, "skaner.json")); w.open(); assert.equal(w.s.keep(A).ended, true); assert.equal(w.s.take(A).ok, true); assert.equal(w.s.holder().browser, "Chrome"); assert.equal(w.s.take(B).ok, false);
  fs.writeFileSync(path.join(w.dir, "skaner.json"), "{zepsuty"); w.open(); assert.equal(w.s.holder(), null); assert.equal(w.s.take(B).ok, true);
});

const line = (n, msg, type = "info") => ({ n, at: T0 + n, type, msg });
await test("Stan: dziennik bez powtórzeń, wyniki tylko po zmianie, podgląd bez przesyłania tego samego", () => {
  const w = mk(); assert.equal(w.s.take(A).need, true); let r = w.s.keep({ ...A, state: { cycle: 3, stats: { scanned: 5 } }, log: [line(1, "raz"), line(2, "dwa", "error")], results: [{ id: 1, listing: { title: "Canyon" } }], resRev: 77 });
  assert.deepEqual([r.need, r.resRev, r.watched], [false, 77, false]); w.s.keep({ ...A, log: [line(2, "dwa", "error"), line(3, "trzy")] }); // odpowiedź na poprzednie zapytanie zginęła, więc okno wysyła linię drugi raz
  const v = w.s.view({ id: B.id, profile: B.profile, watch: true }); assert.deepEqual(v.logs.map((l) => l.msg), ["raz", "dwa", "trzy"]); assert.equal(v.state.cycle, 3); assert.equal(v.state.results[0].listing.title, "Canyon"); assert.deepEqual([v.holder.mine, v.holder.sameBrowser], [false, false]);
  assert.equal(w.s.view({ profile: A.profile }).holder.sameBrowser, true); assert.equal("state" in w.s.view({ have: v.rev }), false); assert.equal(w.s.keep(A).watched, true, "ktoś patrzy"); w.pass(MIN); assert.equal(w.s.keep(A).watched, false);
  const file = fs.readFileSync(path.join(w.dir, "skaner.log"), "utf8").trim().split("\n"); assert.equal(file.length, 3); assert.match(file[1], /^2026-12-24T12:00:00\.002Z BŁĄD dwa$/);
  w.s.free(A); w.s.take(A); w.s.keep({ ...A, log: [line(1, "raz"), line(3, "trzy"), line(4, "cztery")] }); assert.equal(w.s.view().logs.length, 4, "START po STOP nie powtarza starych linii");
  w.open(); assert.equal(w.s.view().state, null, "po restarcie stan przyjdzie od nowa"); assert.deepEqual(w.s.view().logs.map((l) => l.msg), ["raz", "dwa", "trzy", "cztery"], "a dziennik jest od razu, z pliku"); assert.equal(w.s.keep(A).need, true); w.s.keep({ ...A, state: { cycle: 4 }, log: [line(5, "pięć")] }); assert.deepEqual(w.s.view().logs.map((l) => l.msg), ["raz", "dwa", "trzy", "cztery", "pięć"], "dziennik sprzed restartu z pliku");
});

await test("Klucze, webhooki i token nie trafiają do stanu ani do pliku; dziwne dane nie psują modułu", () => {
  const w = mk(), hook = `https://discord.com/api/webhooks/123456789012345678/${"aB3_".repeat(16)}`, key = `sk-ant-api03-${"Zz9_".repeat(8)}`, groq = `gsk_${"q".repeat(40)}`, token = `${"M".repeat(24)}.${"abcdef"}.${"x".repeat(38)}`; w.s.take(A);
  w.s.keep({ ...A, state: { status: { label: `x ${hook}` }, a: [key, { b: groq }], c: `Bearer ${"t".repeat(20)}` }, log: [line(1, `błąd ${key} i ${token}\ndruga linia`, "error")] });
  const all = JSON.stringify(w.s.view()) + fs.readFileSync(path.join(w.dir, "skaner.log"), "utf8") + fs.readFileSync(path.join(w.dir, "skaner.json"), "utf8"); for (const x of [hook, key, groq, token, "t".repeat(20)]) assert.ok(!all.includes(x), x.slice(0, 12));
  assert.match(all, /\[webhook\]/); assert.match(all, /BŁĄD błąd \[klucz\] i \[token\] ⏎ druga linia/); assert.equal(hideSecrets("Canyon Torque sk-1 za 900 €, 12:30"), "Canyon Torque sk-1 za 900 €, 12:30");
  for (const st of [null, 5, "x", [1], { deep: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }, n: Infinity, f: "y".repeat(5000) }]) assert.equal(w.s.keep({ ...A, state: st, log: "nie lista", results: { a: 1 } }).ok, true);
  assert.equal(w.s.view().state.f.length, 1500); w.s.keep({ ...A, log: [null, { n: "x", msg: "a" }, { n: 9e15, msg: 5 }, line(2, "dobra")] }); assert.equal(w.s.view().logs.at(-1).msg, "dobra");
});

await test("Inne okno nie pokazuje liczb i wyników poprzedniego; ta sama przeglądarka po odświeżeniu nie miga pustym podglądem", () => {
  const w = mk(); w.s.take(A); w.s.keep({ ...A, state: { stats: { scanned: 487 } }, log: [line(1, "raport okna A")], results: [{ id: 1 }], resRev: 5 }); const rev = w.s.view().rev; w.s.take({ ...A, id: "okno-aaaa-2" }); assert.equal(w.s.view().state.stats.scanned, 487); w.s.free({ id: "okno-aaaa-2" });
  const r = w.s.take(B), v = w.s.view({ have: rev }); assert.deepEqual([r.need, r.resRev], [true, null]); assert.equal(v.state, null); assert.equal(v.logs.at(-1).msg, "raport okna A", "dziennik jest wspólny"); w.s.keep({ ...B, state: { stats: { scanned: 1 } }, log: [line(-5, "wcześniejsza linia okna B")] }); assert.deepEqual([w.s.view().state.stats.scanned, w.s.view().state.results.length], [1, 0]);
});

await test("Ten sam alert najwyżej raz: także gdy pierwszy jest jeszcze w drodze i po restarcie serwera; obniżka i inny rodzaj to nowy alert", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-sent-")); let t = T0, sent = createSent({ dataDir: dir, now: () => t }), n = 0; const ok = async () => { await new Promise((r) => setTimeout(r, 30)); n++; return true; }, K = "approved|2000000001|900";
  assert.deepEqual(await Promise.all([sent.once(K, ok), sent.once(K, ok), sent.once(K, ok)]), ["sent", "duplicate", "duplicate"]); assert.equal(n, 1); assert.equal(await sent.once("approved|2000000001|850", ok), "sent"); assert.equal(await sent.once("near|2000000001|900", ok), "sent");
  const bad = "approved|2000000002|700"; let tries = 0; assert.deepEqual(await Promise.all([sent.once(bad, async () => { tries++; return false; }), sent.once(bad, async () => { tries++; return true; })]), ["failed", "sent"], "po odmowie Discorda następny próbuje naprawdę"); await assert.rejects(sent.once("a|1|", async () => { throw new Error("x"); })); assert.equal(await sent.once("a|1|", ok), "sent");
  t += 47 * 60 * MIN; sent = createSent({ dataDir: dir, now: () => t }); assert.equal(await sent.once(K, ok), "duplicate"); t += 2 * 60 * MIN; assert.equal(await sent.once(K, ok), "sent", "po dwóch dobach zapis wygasa"); fs.writeFileSync(path.join(dir, "wyslane.json"), "[zły"); assert.equal(await createSent({ dataDir: dir, now: () => t }).once(K, ok), "sent");
  const L = ["uncertain|3000000001|310", "uncertain|3000000002|320", "uncertain|3000000003|330"]; assert.equal(await sent.once(L.slice(0, 2), ok), "sent"); assert.equal(await sent.once([...L.slice(0, 2)].reverse(), ok), "duplicate", "ta sama lista po odświeżeniu"); assert.equal(await sent.once(L, ok), "sent", "nowa oferta na liście nie może przepaść razem ze starymi"); assert.equal(await sent.once(L[2], ok), "duplicate");
  let k = 0; const slowly = async () => { k++; await new Promise((r) => setTimeout(r, 30)); return k > 1; }; assert.deepEqual(await Promise.all([sent.once(["u|1|", "u|2|"], slowly), sent.once(["u|2|", "u|3|"], slowly)]), ["failed", "sent"], "lista czeka na tę, z którą ma wspólną ofertę"); assert.deepEqual(alertKey(L), L); for (const bad of [[], [...L, 5], [L], Array(101).fill(L[0])]) assert.equal(alertKey(bad), null);
  assert.equal(alertKey("approved|2000000001|900"), "approved|2000000001|900"); assert.equal(alertKey("near|123456|"), "near|123456|"); for (const x of [null, 5, "", "bez kresek", "a|b", `a|${"x".repeat(50)}|1`]) assert.equal(alertKey(x), null);
});

const STATE = { app: "v6.75 (2026-12-24)", cycle: 12, stats: { scanned: 132, deals: 2, sent: 2 }, pending: 1, outbox: 0, status: { phase: "feed", label: "MTB" }, ai: [{ phase: "ai", title: "Canyon *Torque* CF" }], activityAt: T0 - 4000, spend: 12.4, budget: 400,
  relays: [{ name: "CheapDev", has: true, paused: false, an: "deepseek-v4.1-flash", ver: "qwen3.8-max" }, { name: "Freemodel", has: true, paused: true, an: "gpt-6.1-terra", ver: null }, { name: "ApiDuck", has: false, an: null, ver: null }],
  jobs: [{ title: "YT Capra", price: 1100, href: "https://www.kleinanzeigen.de/s-anzeige/x/2000000001-217-1" }], waiting: [] };
const go = (s, id, { manager = true, flags = 0, command = false } = {}) => scannerInteraction(command ? { type: 2, data: { name: "skaner" } } : { type: 3, data: { custom_id: id }, message: { flags } }, { scanner: s, manager });

await test("/skaner: stan, dziennik ze stronami, błędy, oceny, kolejka; tylko zarządzający i tylko prywatnie", () => {
  const w = mk(); assert.equal(scannerInteraction({ type: 3, data: { custom_id: "mag:list" } }, { scanner: w.s, manager: true }), null); assert.match(go(w.s, "", { command: true, manager: false }).data.content, /tylko osoba zarządzająca/); assert.match(go(null, "skan:stan").data.content, /nie ma jeszcze modułu/);
  assert.match(go(w.s, "", { command: true }).data.content, /^🔴 \*\*Skaner nie działa\*\*\.\n/); w.s.take(A); assert.match(go(w.s, "", { command: true }).data.content, /Jego stan przyjdzie za kilkanaście sekund/);
  const logs = Array.from({ length: 120 }, (_, i) => line(i + 1, i === 50 ? "❌ Błąd AI: HTTP 503 — https://example.com/x" : `Oferta numer ${i + 1} — https://www.kleinanzeigen.de/s-anzeige/x/${2000000000 + i}`, i === 50 ? "error" : "info"));
  w.s.keep({ ...A, state: STATE, log: logs, results: [{ id: 1, at: T0, listing: { title: "Canyon Torque CF [Top] @everyone", href: "https://www.kleinanzeigen.de/s-anzeige/x/2000000002-217-1", price: 900 }, analysis: { decyzja: "tak", przewidywany_zysk: 620.4 } }, { id: 2, listing: { title: "Zły", href: "javascript:alert(1)", price: null }, analysis: { decyzja: "nie", przewidywany_zysk: 5 } }], resRev: 1 });
  const home = go(w.s, "", { command: true }), c = home.data.content; assert.equal(home.type, 4); assert.equal(home.data.flags, 64); assert.match(c, /🟢 \*\*Skaner działa\*\* od <t:1798113600:f> \(karta w Chrome\), v6\.75/); assert.match(c, /\*\*Teraz:\*\* lista kategorii: MTB · analiza AI: Canyon \\\*Torque\\\* CF, ostatnia czynność <t:\d+:R>/);
  assert.match(c, /132 nowe ogłoszenia, 2 okazje/); assert.match(c, /\*\*Kolejka:\*\* 1 do oceny, 0 do wysłania/); assert.match(c, /12 zł z 400 zł/); assert.match(c, /🟢 CheapDev \(DeepSeek \/ Qwen\) · 🟡 Freemodel \(przerwa po awarii\)/); assert.ok(!c.includes("ApiDuck")); assert.match(c, /\*\*Ostatni błąd\*\* .*HTTP 503/); assert.ok(!c.includes("example.com"));
  const log = go(w.s, "skan:log", { flags: 64 }); assert.equal(log.type, 7, "ta sama wiadomość"); assert.ok(log.data.content.length <= 2000); assert.match(log.data.content, /\(1 z \d+\)/); assert.match(log.data.content, /Oferta numer 120$/); assert.ok(!/https?:/.test(log.data.content)); const older = log.data.components[1].components[0]; assert.equal(older.custom_id, "skan:log:1");
  const p2 = go(w.s, older.custom_id, { flags: 64 }).data.content; assert.ok(!p2.includes("Oferta numer 120")); const seen = new Set(); for (let i = 0; i < 20; i++) for (const m of go(w.s, `skan:log:${i}`).data.content.matchAll(/Oferta numer (\d+)/g)) { assert.ok(!seen.has(m[1]), "bez powtórzeń"); seen.add(m[1]); } assert.equal(seen.size, 119);
  assert.match(go(w.s, "skan:bledy").data.content, /🔴 \\?.?❌? ?Błąd AI|🔴 ❌ Błąd AI: HTTP 503$/); const res = go(w.s, "skan:wyniki").data.content; assert.match(res, /✅ \[Canyon Torque CF \\\[Top\\\] @\u200beveryone\]\(<https:\/\/www\.kleinanzeigen\.de\/s-anzeige\/x\/2000000002-217-1>\): 900 €, zysk ok\. 620 €/); assert.match(res, /❌ Zły$/m); assert.ok(!res.includes("javascript"));
  assert.match(go(w.s, "skan:kolejka").data.content, /Czeka na ocenę \(1\):\*\*\n• \[YT Capra\]\(<.*>\): 1100 €/); w.pass(MIN, () => {}); w.s.keep(A); w.pass(3 * MIN, () => { if ((w.t - T0) % MIN === 0) w.s.keep(A); }); assert.match(go(w.s, "skan:stan").data.content, /⚠️ Ostatni znak <t:\d+:R>/);
  w.s.free(A); assert.match(go(w.s, "skan:stan").data.content, /🔴 \*\*Skaner nie działa\*\* od <t:\d+:f>\.\n.*\nOstatni wpis: Oferta numer 120/);
});

await test("Teksty: przerwa, nocne sprawdzanie, pusty dziennik, jedna długa linia", () => {
  const v = (status) => homeText({ now: T0, stateAt: T0, holder: { kind: "tlo", since: T0 }, state: { ...STATE, status, ai: [] }, logs: [] });
  assert.match(v({ phase: "pause", until: T0 + 5000 }), /okno w tle.*\n\*\*Teraz:\*\* przerwa do następnego przeglądu/); assert.match(v({ phase: "night", i: 3, n: 900 }), /nocne sprawdzanie cen 3 z 900/); assert.match(v({ phase: "offline", since: T0 }), /brak internetu, czekam na jego powrót/); assert.match(v({ phase: "search", i: 2, n: 44, label: "Trek Slash" }), /wyszukiwanie 2 z 44: Trek Slash/); assert.match(v({ phase: "idle" }), /przegląd ogłoszeń/); assert.match(v({}), /\*\*Błędy:\*\* brak/); assert.match(homeText({ now: T0, holder: { kind: "karta", browser: "Edge", since: T0, doubt: true }, state: null, logs: [] }), /🟡 \*\*Czekam na znak od skanera\*\* \(karta w Edge\)/);
  assert.deepEqual(logPage([], 0), { text: "", pages: 0 }); assert.equal(logPage([line(1, "x".repeat(5000))], 0).pages, 1); assert.ok(logPage([line(1, "x".repeat(5000))], 0).text.length < 300);
});

await test("v6.76: strony, błędy i przerwy na godzinę — do porównania nocy; przeżywają restart serwera, a trwająca przerwa też się liczy", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-godz-")), H = 60 * MIN; let t = new Date(2026, 11, 24, 22, 0).getTime(); const from = t; let h = createHours({ dataDir: dir, now: () => t });
  const work = (min, status = () => 200) => { for (let i = 0; i < min * 2; i++) { t += 30000; h.mark(status(i)); } }; assert.deepEqual(h.sum(from), { n: 0, bad: 0, gap: 0, gapAt: null, since: null });
  work(120, (i) => (i % 40 === 0 ? 503 : i % 40 === 1 ? 404 : 200)); let s = h.sum(from); assert.deepEqual([s.n, s.bad, s.gap], [234, 6, 60000], "404 to zwykłe usunięte ogłoszenie, 503 to błąd"); const stop = t; t += 7 * MIN; h = createHours({ dataDir: dir, now: () => t }); s = h.sum(from); assert.ok(s.gap >= 7 * MIN && s.gap <= 8 * MIN && s.n >= 230, "restart i trwająca przerwa"); work(60); s = h.sum(from); assert.ok(s.gap >= 7 * MIN && s.gap <= 8 * MIN + 30000); assert.ok(Math.abs(s.gapAt - stop) <= MIN + 30000);
  assert.equal(Object.keys(h.rows()).length, 4); assert.ok(h.sum(from, from + 2 * H).gap <= MIN, "poprzednie dwie godziny bez przerwy"); const night = h.sum(from + 3 * H).n; assert.ok(night > 0 && night < 60); t += 10 * 24 * H; h.mark(200); assert.equal(Object.keys(h.rows()).length, 1, "stare godziny znikają"); fs.writeFileSync(path.join(dir, "godziny.json"), "{zły"); assert.equal(createHours({ dataDir: dir, now: () => t }).sum(from).n, 0);
  const day = (o) => homeText({ now: T0, stateAt: T0, holder: { kind: "tlo", since: T0 }, state: { stats: {} }, logs: [] }, { on: true, running: true }, { n: 7012, bad: 3, gap: 42 * MIN, gapAt: T0, since: Date.now() - 24 * H, ...o }); assert.match(day(), /\*\*Ostatnie 24 godziny:\*\* 7012 stron, 3 błędy, najdłuższa przerwa 42 min \(<t:\d+:t>\)/); assert.match(day({ since: Date.now() - 2 * H, bad: 1, gap: MIN, n: 22 }), /\*\*Od <t:\d+:f>:\*\* 22 strony, 1 błąd, bez przerw/); assert.match(day({ gap: 5 * H, bad: 0 }), /0 błędów, najdłuższa przerwa 5 h/); assert.doesNotMatch(day({ n: 0 }), /stron,/);
});

await test("v6.77: godziny sprzed licznika z logu serwera, raz; nowsze zostają takie, jak policzył", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-godz-")), H = 60 * MIN, t0 = new Date(2026, 11, 24, 3, 0).getTime(), line = (t, what) => `${new Date(t).toISOString()} ${what}`, logFile = path.join(dir, "server.log"); let t = t0 + 5 * H;
  fs.writeFileSync(logFile + ".1", [...Array(30)].map((_, i) => line(t0 + i * MIN, "GET /api/scrape 200 412 ms")).join("\n") + "\n"); fs.writeFileSync(logFile, [line(t0 + 40 * MIN, "GET /api/scrape 404 90 ms"), line(t0 + 41 * MIN, "GET /api/scrape 503 90 ms"), line(t0 + 41 * MIN, "GET /api/version 200 1 ms"), "urwana lin", line(t0 + H + 5 * MIN, "GET /api/scrape 200 1 ms"), line(t0 + 4 * H, "GET /api/scrape 200 1 ms")].join("\n"));
  fs.writeFileSync(path.join(dir, "godziny.json"), JSON.stringify({ last: t0 + 4 * H, rows: { [t0 + 4 * H]: { n: 7, bad: 0, gap: 1000, gapAt: t0 + 4 * H } } })); let h = createHours({ dataDir: dir, logFile, now: () => t });
  const s = h.sum(t0, t0 + H); assert.deepEqual([s.n, s.bad, s.gap, s.gapAt], [31, 1, 11 * MIN, t0 + 29 * MIN]); assert.equal(h.sum(t0 + H, t0 + 2 * H).gap, 25 * MIN, "przerwa przechodzi do następnej godziny"); assert.equal(h.sum(t0 + 4 * H, t0 + 5 * H).n, 7, "tej godziny nie liczymy drugi raz"); h.mark(200);
  fs.writeFileSync(logFile, ""); fs.rmSync(logFile + ".1"); h = createHours({ dataDir: dir, logFile, now: () => t }); assert.equal(h.sum(t0, t0 + H).n, 31, "zapisane, log już niepotrzebny"); const none = createHours({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "ddf-godz-")), logFile: "/nie/ma", now: () => t }); assert.equal(none.sum(t0).n, 0);
});

console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
