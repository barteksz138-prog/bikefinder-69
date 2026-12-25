// v6.39: serwer lokalny (server.mjs) — strona, handlery api/*.js w stylu Vercela, przeniesienie pamięci, samoaktualizacja (tar).
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-srv-"));
process.env.DDF_DATA_DIR = path.join(TMP, "data");
process.env.DDF_LOG_DIR = path.join(TMP, "logs");
process.env.DDF_QUIET = "1";
const { server, untar, applyFiles, scrapePage, loadBot, restartWait } = await import(path.join(ROOT, "server.mjs"));
await new Promise(r => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;
const VERCEL = "https://bikefinder-69.vercel.app";

// 1. Strona
let r = await fetch(`${BASE}/`);
assert.equal(r.status, 200);
assert.ok((await r.text()).includes("DirtDealFinder"), "index.html");
r = await fetch(`${BASE}/ustawienia/cokolwiek`);
assert.equal(r.status, 200, "inne ścieżki → index.html (jak rewrite na Vercelu)");
r = await fetch(`${BASE}/..%2f..%2fserver.mjs`);
assert.ok(!(await r.text()).includes("createServer"), "bez wychodzenia poza public/");

// 2. Handlery api/*.js (ładowane jak na Vercelu)
r = await fetch(`${BASE}/api/discord`);
assert.equal(r.status, 405, "discord: tylko POST");
r = await fetch(`${BASE}/api/discord`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ webhookUrl: "https://evil.example/x", payload: { content: "x" } }) });
assert.equal(r.status, 400); assert.match((await r.json()).error, /Discorda/);
r = await fetch(`${BASE}/api/discord`, { method: "POST", body: "{zly json" });
assert.equal(r.status, 400, "zły JSON → 400");
r = await fetch(`${BASE}/api/scrape?url=${encodeURIComponent("https://evil.example/")}`);
assert.equal(r.status, 400); assert.match((await r.json()).error, /kleinanzeigen/);
r = await fetch(`${BASE}/api/gemini`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "anthropic", model: "claude-haiku-5-5" }) });
assert.equal(r.status, 400); assert.match((await r.json()).error, /apiKey/);
r = await fetch(`${BASE}/api/nieznane`);
assert.equal(r.status, 404);
r = await fetch(`${BASE}/api/version`);
{ // v6.70: wersja strony, którą serwer poda — karta skanera porównuje ją ze swoją
  const v = await r.json(), page = await (await fetch(`${BASE}/`)).text(); assert.equal(v.local, true); assert.equal(v.restarting, false);
  assert.match(v.app, /^v\d+\.\d+ \(\d{4}-\d\d-\d\d\)$/); assert.ok(page.includes(`APP_VERSION = "${v.app}"`), "ta sama wersja co w podawanej stronie");
  // v6.71: karta tuż przed odświeżeniem prosi, żeby serwer przez chwilę się nie restartował; zwykłe pytanie o wersję niczego nie wstrzymuje
  assert.equal(restartWait(), 0); assert.equal((await (await fetch(`${BASE}/api/version?odswiezam=1`)).json()).app, v.app); assert.ok(restartWait() > 10000 && restartWait() <= 15000);
}
r = await fetch(`${BASE}/api/log?lines=5`);
assert.equal(r.status, 200); assert.match(await r.text(), /\/api\/(discord|scrape|gemini) \d{3}/, "log zapytań");

// v6.41: bot Discord — akcje skanera tylko z tego komputera, wyłączony bot odpowiada czytelnie (bez łączenia z Discordem)
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ action: "config" }) });
assert.equal(r.status, 403);
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", body: JSON.stringify({ action: "config", setup: { on: false, guild: "123456789012345678" } }) });
assert.equal(r.status, 200); assert.match((await r.json()).error, /wyłączony/);
assert.ok(fs.existsSync(path.join(process.env.DDF_DATA_DIR, "discord-bot.json")), "ustawienia bota w data/");
r = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", body: JSON.stringify({ action: "publish", category: "deal" }) });
assert.match((await r.json()).error, /nie jest skonfigurowany/);
r = await fetch(`${BASE}/api/discord-bridge`);
assert.equal(r.status, 405);
// v6.64: tłumacz rozmowy — karta skanera czeka na zlecenie; zerwane połączenie go nie gubi, a czekanie nie zapełnia logu
r = await fetch(`${BASE}/api/reply-wait`); assert.equal(r.status, 405);
r = await fetch(`${BASE}/api/reply-wait`, { method: "POST", headers: { Origin: "https://evil.example" } }); assert.equal(r.status, 403);
{
  const { replies } = await loadBot(), pause = (ms) => new Promise((res) => setTimeout(res, ms)), wait = (signal) => fetch(`${BASE}/api/reply-wait`, { method: "POST", signal }).then((x) => x.json());
  assert.equal(replies.alive(), false, "żadna karta nie czeka");
  const waiting = wait(); await pause(200); assert.equal(replies.alive(), true);
  const asked = replies.ask({ text: "Weg." }, "a"), { job } = await waiting; assert.equal(job.text, "Weg."); assert.equal(replies.done(job.id, job.lease, { reply: 1 }), true); assert.deepEqual(await asked, { reply: 1 });
  const stop = new AbortController(), dead = wait(stop.signal).catch(() => "zerwane"); await pause(150); stop.abort(); assert.equal(await dead, "zerwane"); await pause(150);
  const asked2 = replies.ask({ text: "Moin" }, "b"), next = await wait(); assert.equal(next.job.text, "Moin", "zlecenie czeka na następną kartę"); replies.done(next.job.id, next.job.lease, { reply: 2 }); assert.deepEqual(await asked2, { reply: 2 });
  r = await fetch(`${BASE}/api/log?lines=100`); assert.ok(!/reply-wait/.test(await r.text()), "czekanie nie trafia do logu");
}
// v6.72: rynek OLX — domyślnie wyłączony, odczyt tylko z tego komputera
{
  const v = await (await fetch(`${BASE}/api/rynek`)).json(); assert.equal(v.ok, true); assert.equal(v.status.on, false); assert.deepEqual(v.models, []); assert.equal((await fetch(`${BASE}/api/rynek`, { headers: { Origin: "https://evil.example" } })).status, 403); assert.equal((await fetch(`${BASE}/api/rynek`, { method: "POST", body: "{}" })).status, 405);
  assert.equal((await (await fetch(`${BASE}/api/rynek?rower=${encodeURIComponent("Canyon Spectral")}`)).json()).level, null);
}
// v6.75: jedno skanujące okno — blokada, podgląd i dziennik tylko z tego komputera; okno bez blokady nie wyśle alertu i nie mówi za skaner
{
  const sk = (body, headers = { Origin: "http://localhost:8069" }) => fetch(`${BASE}/api/skaner`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), get = async (q = "") => (await fetch(`${BASE}/api/skaner${q}`)).json();
  assert.equal((await get()).holder, null); assert.equal((await (await sk({ action: "take", id: "okno-pierwsze", kind: "karta", browser: "Chrome" })).json()).ok, true); const no = await sk({ action: "take", id: "okno-drugie-1" }); assert.equal(no.status, 200); assert.equal((await no.json()).holder.browser, "Chrome");
  await sk({ action: "keep", id: "okno-pierwsze", state: { cycle: 7 }, log: [{ n: 1, at: Date.now(), type: "error", msg: "❌ próbny błąd" }] }); const v = await get("?okno=okno-pierwsze"); assert.equal(v.holder.mine, true); assert.equal(v.state.cycle, 7); assert.equal("state" in await get(`?mam=${v.rev}`), false);
  assert.match(await (await fetch(`${BASE}/api/log?co=skaner&lines=5`)).text(), /BŁĄD ❌ próbny błąd/); assert.ok(!/api\/skaner/.test(await (await fetch(`${BASE}/api/log?lines=50`)).text()), "odnawianie nie zapełnia logu");
  const pub = async (okno) => { const x = await fetch(`${BASE}/api/discord-bridge`, { method: "POST", body: JSON.stringify({ action: "publish", category: "deal", okno }) }); return [x.status, await x.json()]; };
  const [code, lost] = await pub("okno-drugie-1"); assert.deepEqual([code, lost.lost, lost.ok], [409, true, false]); assert.match((await pub("okno-pierwsze"))[1].error, /nie jest skonfigurowany/); assert.match((await pub(undefined))[1].error, /nie jest skonfigurowany/, "starsza karta bez numeru okna wysyła jak dotąd"); // to samo przy webhooku i przy ustawieniach bota
  const via = async (path, body) => { const x = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return [x.status, (await x.json()).lost]; }; assert.deepEqual(await via("/api/discord", { webhookUrl: "https://discord.com/api/webhooks/1/x", payload: { content: "x" }, okno: "okno-drugie-1" }), [409, true]);
  assert.deepEqual(await via("/api/discord-bridge", { action: "config", setup: { on: false, guild: "999999999999999999" }, okno: "okno-drugie-1" }), [409, true]); assert.ok(!fs.readFileSync(path.join(process.env.DDF_DATA_DIR, "discord-bot.json"), "utf8").includes("999999999999999999"), "przegrane okno nie zmienia kanałów");
  const beat = async (okno) => (await fetch(`${BASE}/api/heartbeat`, { method: "POST", body: JSON.stringify({ running: false, webhook: "", okno }) })).json(); assert.deepEqual(await beat("okno-drugie-1"), { ok: true, ignored: true }); assert.deepEqual(await beat("okno-pierwsze"), { ok: true });
  for (const [body, status] of [["{zle", 400], ["null", 400], [{ action: "wymaz" }, 400], [{ action: "free", id: "okno-drugie-1" }, 200]]) assert.equal((await sk(body)).status, status, JSON.stringify(body)); assert.ok((await get()).holder, "cudze okno nie zwalnia blokady");
  assert.equal((await sk({ action: "free", id: "okno-pierwsze" }, { Origin: "https://evil.example" })).status, 403); assert.equal((await fetch(`${BASE}/api/skaner`, { headers: { Origin: "https://evil.example" } })).status, 403); assert.equal((await fetch(`${BASE}/api/skaner`, { method: "DELETE" })).status, 405);
  assert.equal(await new Promise((ok, bad) => http.get({ host: "127.0.0.1", port: PORT, path: "/api/skaner", headers: { Host: "evil.example:8069" } }, (x) => { x.resume(); ok(x.statusCode); }).on("error", bad)), 403, "podstawiona domena");
  assert.equal((await (await sk({ action: "free", id: "okno-pierwsze" })).json()).held, true); assert.equal((await get()).holder, null);
}
// v6.84: czy laptop ma internet — tu „internetem” jest ten sam serwer; pytania co 15 s nie zapełniają logu
process.env.DDF_NET_HOSTS = `127.0.0.1:9,localhost:${PORT}`; // „localhost” idzie przez pytanie o nazwę
r = await fetch(`${BASE}/api/siec`); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, net: true }); assert.ok(!/api\/siec/.test(await (await fetch(`${BASE}/api/log?lines=50`)).text()));
// v6.44: znak życia karty i odczyt uwag / promptów
r = await fetch(`${BASE}/api/heartbeat`, { method: "POST", body: JSON.stringify({ running: false, webhook: "" }) });
assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);
assert.ok(fs.existsSync(path.join(process.env.DDF_DATA_DIR, "watchdog.json")), "stan powiadomień w data/");
r = await fetch(`${BASE}/api/heartbeat`, { method: "POST", headers: { Origin: "https://evil.example" }, body: "{}" });
assert.equal(r.status, 403);
r = await fetch(`${BASE}/api/uwagi`);
assert.equal(r.status, 200); assert.deepEqual((await r.json()).entries, []);
r = await fetch(`${BASE}/api/uwagi`, { method: "POST", body: JSON.stringify({ id: "brak" }) });
assert.equal(r.status, 404);

// v6.61: statusy okazji i przewoźnicy — tylko odczyt i tylko z tego komputera (miejscowości, telefony, ceny zakupu)
r = await fetch(`${BASE}/api/okazje`);
assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, deals: [] });
r = await fetch(`${BASE}/api/przewoznicy`);
const drivers = await r.json(); assert.ok(drivers.carriers.length >= 9 && drivers.carriers.every(c => c.name && (c.phones.length || c.email))); assert.deepEqual(drivers.trips, []);
for (const p of ["/api/okazje", "/api/przewoznicy"]) {
  assert.equal((await fetch(BASE + p, { headers: { Origin: "https://evil.example" } })).status, 403, "obca strona: " + p);
  assert.equal((await fetch(BASE + p, { method: "POST", body: "{}" })).status, 405, "tylko odczyt: " + p);
  assert.equal(await new Promise((ok, no) => http.get({ host: "127.0.0.1", port: PORT, path: p, headers: { Host: "evil.example:8069" } }, (x) => { x.resume(); ok(x.statusCode); }).on("error", no)), 403, "podstawiona domena: " + p);
}

// v6.67: magazyn — odczyt z tego komputera, a wpisanie rowerów z arkusza tylko z karty skanera; wzory okazji tylko do odczytu
r = await fetch(`${BASE}/api/magazyn`); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, rate: 4.3, bikes: [] });
r = await fetch(`${BASE}/api/wzorce`); assert.deepEqual(await r.json(), { ok: true, patterns: [] });
{
  const put = (body, Origin = "http://localhost:8069") => fetch(`${BASE}/api/magazyn`, { method: "POST", headers: Origin ? { Origin } : {}, body });
  const one = JSON.stringify({ bikes: [{ title: "Radon Testowy", bought: "2026-10-15", eur: 470 }] });
  for (const o of ["https://evil.example", null]) assert.equal((await put(one, o)).status, 403, `obcy zapis: ${o}`);
  assert.equal((await put("{zle")).status, 400); assert.equal((await put('{"bikes":5}')).status, 400); assert.equal((await fetch(`${BASE}/api/magazyn`, { method: "DELETE" })).status, 405);
  assert.equal((await fetch(`${BASE}/api/magazyn`, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await fetch(`${BASE}/api/wzorce`, { method: "POST", body: "{}" })).status, 405);
  r = await put(one); assert.equal(r.status, 200); assert.equal((await r.json()).added.length, 1); assert.deepEqual((await (await put(one)).json()).skipped, [{ title: "Radon Testowy", why: "już jest w magazynie albo w koszu" }]); assert.equal((await put(JSON.stringify({ bikes: Array(201).fill({}) }))).status, 400);
  assert.equal((await (await fetch(`${BASE}/api/magazyn`)).json()).bikes[0].eur, 470);
  // v6.68, v6.69: próba ogłoszenia i tłumacza bez Discorda — tylko z karty skanera, ta sama kolejka, nic się nie zapisuje
  const ask = (body, Origin = "http://localhost:8069") => fetch(`${BASE}/api/proba`, { method: "POST", headers: Origin ? { Origin } : {}, body });
  const olx = JSON.stringify({ olx: { title: "Radon Testowy", form: { done: "nowe klocki" } } }), { replies } = await loadBot(), text = "Rower Radon Testowy na leśne ścieżki, po wymianie klocków. Można go obejrzeć i sprawdzić na miejscu.";
  const card = async (result) => { const { job } = await (await fetch(`${BASE}/api/reply-wait`, { method: "POST" })).json(); replies.done(job.id, job.lease, result); return job; };
  let asked = ask(olx), job = await card({ reply: { ad: { tytul: "Radon Testowy, nowe klocki", opis: text }, price: null } }); r = await asked; assert.equal(r.status, 200); assert.deepEqual([job.kind, job.title, job.done], ["olx", "Radon Testowy", "nowe klocki"]); const got = await r.json(); assert.deepEqual([got.ok, got.ad.text, got.ad.source], [true, text, "brak"]);
  asked = ask(olx); await card({ error: "AI nie odpowiedziała." }); r = await asked; assert.equal(r.status, 502); assert.match((await r.json()).error, /AI nie odpowiedziała/);
  asked = ask(JSON.stringify({ rozmowa: { text: "Für 940 € gehört es dir. Tel 0151 23456789", want: "zgoda", title: "Radon", price: 1000, offer: 900 } })); job = await card({ reply: { stan: "inna_cena", cena_eur: 940, sens: "Chce 940 €.", odpowiedz_de: "Danke!", odpowiedz_pl: "Dziękuję!" } }); r = await (await asked).json();
  assert.deepEqual([job.text, job.want, job.deal, job.kind], ["Für 940 € gehört es dir. Tel [telefon 1]", "zgoda", { title: "Radon", price: 1000, offer: 900 }, undefined]); assert.deepEqual([r.ok, r.raw.cena_eur, Boolean(r.res)], [true, 940, true]);
  for (const o of ["https://evil.example", null]) assert.equal((await ask(olx, o)).status, 403, `obca próba: ${o}`); for (const x of ['{"olx":{}}', "{}", '{"olx":5}', '{"rozmowa":{"text":""}}']) { r = await ask(x); assert.equal(r.status, 502, x); assert.match((await r.json()).error, /Podaj rower albo wiadomość/); }
  assert.equal((await ask("null")).status, 400, "samo null nie zostaje bez odpowiedzi"); assert.equal((await ask("{zle")).status, 400); assert.equal((await fetch(`${BASE}/api/proba`)).status, 405); assert.equal((await put(olx)).status, 400, "magazyn przyjmuje tylko listę rowerów");
  assert.ok(!(await (await fetch(`${BASE}/api/magazyn`)).json()).bikes[0].olx);
  // v6.78: krótkie pytanie o amortyzator na zdjęciach z ogłoszenia — tylko adresy zdjęć Kleinanzeigen, najwyżej 8; v6.82: wróciło pytanie „widelec” (Gemini 4 Hydrogen)
  const pic = (n) => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/0${n % 10}/0${n % 10}aa-bb-${n}?rule=$_59.AUTO`, pics = Array.from({ length: 10 }, (_, n) => pic(n)), look = (zdjecia) => ask(JSON.stringify({ zdjecia }));
  asked = look({ pytanie: "amortyzator", images: ["https://evil.example/a.jpg", ...pics] }); job = await card({ reply: { ans: { jest: "tak", gdzie: "zdj. 1" }, model: "qwen3.8-max", zdjec: 8, sekundy: 12 } }); r = await (await asked).json();
  assert.deepEqual([job.kind, job.pytanie, job.images], ["zdjecia", "amortyzator", pics.slice(0, 8)]); assert.deepEqual([r.ok, r.ans.jest, r.model, r.zdjec], [true, "tak", "qwen3.8-max", 8]);
  asked = look({ pytanie: "widelec", images: pics }); job = await card({ reply: { ans: { luk: "tyl" }, werdykt: { rodzaj: "slabszy", model: "Manitou Circus" }, model: "gemini-4-hydrogen" } }); r = await (await asked).json(); assert.deepEqual([job.pytanie, job.images.length, r.ok, r.werdykt.rodzaj], ["widelec", 8, true, "slabszy"]);
  asked = look({ pytanie: "amortyzator", images: [pic(1)] }); await card({ error: "AI nie odpowiedziała." }); assert.equal((await asked).status, 502);
  asked = look({ tekst: " Własne pytanie ", poziom: "high", rola: "an", images: [pic(1)] }); job = await card({ reply: { ans: null, raw: "x" } }); assert.equal((await asked).status, 200); assert.deepEqual([job.pytanie, job.tekst, job.poziom, job.rola, job.images.length], ["próba", "Własne pytanie", "high", "an", 1]);
  // v6.81: do 8 prób naraz wybranymi modelami z katalogu CheapDev, z wycinkami; zły model, adres albo kadr odpada
  const P1 = { images: pics.slice(0, 2), tekst: " Pytanie ", model: "gemini-4-hydrogen", poziom: "xhigh", kadry: [[1, 0, 0, 0.5, 0.5], [3, 0, 0, 1, 1], [2, 0.6, 0, 0.5, 1], [2, 0, 0, 1]], szer: 9000, kolaz: true, format: "inny" };
  asked = look({ proby: [P1, { ...P1, model: "https://evil.example" }, { ...P1, tekst: "" }, { ...P1, images: ["https://evil.example/a.jpg"] }, null, { images: [pic(1)], tekst: "x", model: "claude-opus-5-5", poziom: "high", format: "openai" }] }); job = await card({ reply: { proby: [{ model: "a" }, { model: "b" }] } }); r = await (await asked).json();
  assert.deepEqual(job.proby, [{ images: pics.slice(0, 2), tekst: "Pytanie", model: "gemini-4-hydrogen", poziom: "low", kadry: [[1, 0, 0, 0.5, 0.5]], szer: 1600, kolaz: true }, { images: [pic(1)], tekst: "x", model: "claude-opus-5-5", poziom: "high", format: "openai" }]); assert.deepEqual([r.ok, r.proby.length], [true, 2]);
  assert.equal((await look({ proby: [{ ...P1, model: "llama" }] })).status, 502);
  asked = look({ proby: [{ images: [pic(1)], tekst: "ż".repeat(250000), model: "gemini-4-helium", poziom: "high" }] }); job = await card({ reply: { proby: [{ model: "a" }] } }); assert.equal((await asked).status, 200); assert.equal(job.proby[0].tekst.length, 200000, "v6.85: całe polecenie weryfikacji");
  for (const z of [{ pytanie: "rama", images: pics }, { pytanie: "amortyzator", images: ["https://evil.example/a.jpg", "https://img.kleinanzeigen.de.evil.example/api/v1/prod-ads/images/00/x"] }, { pytanie: "amortyzator" }]) { r = await look(z); assert.equal(r.status, 502, JSON.stringify(z).slice(0, 60)); assert.match((await r.json()).error, /Podaj rower albo wiadomość/); }
}

// v6.62: strona ogłoszenia dla bota — ten sam handler co dla karty (kontrola domeny, status 1:1, przekierowania), bez sieci w teście
{
  const { readAdState } = await import(path.join(ROOT, "lib/ad-state.mjs"));
  const real = globalThis.fetch, page = `<script>showPausedVeil: false, showDeletedVeil: false</script><h1 id="viewad-title">Rower</h1><h2 id="viewad-price">950 € VB</h2><p id="viewad-description-text">Opis</p>`;
  let reply = () => new Response(page, { status: 200, headers: { "Content-Type": "text/html" } }); const asked = [];
  globalThis.fetch = (u, o) => /kleinanzeigen\.de/.test(String(u)) ? (asked.push(String(u)), Promise.resolve(reply(String(u)))) : real(u, o);
  try {
    const ok = await scrapePage("https://www.kleinanzeigen.de/s-anzeige/x/3600933629-217-1234");
    assert.equal(ok.status, 200); assert.deepEqual(readAdState(ok), { state: "live", price: 950 }); assert.equal(asked.length, 1);
    reply = () => new Response("", { status: 403 }); assert.equal(readAdState(await scrapePage("https://www.kleinanzeigen.de/s-anzeige/x/3600933629")).state, "blocked");
    reply = () => { throw new TypeError("fetch failed"); }; assert.equal(readAdState(await scrapePage("https://www.kleinanzeigen.de/s-anzeige/x/3600933629")).state, "unknown");
    const n = asked.length; assert.equal((await scrapePage("https://evil.example/")).status, 400); assert.equal(asked.length, n, "obca domena — bez zapytania");
  } finally { globalThis.fetch = real; }
}

// v6.55: codzienna kopia pamięci skanera — tylko z tego komputera, bez kluczy, webhooków i tokenu bota, 7 ostatnich dni
r = await fetch(`${BASE}/api/backup`);
assert.deepEqual(await r.json(), { ok: true, files: [] });
r = await fetch(`${BASE}/api/backup`, { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ ddf_cfg: "{}" }) });
assert.equal(r.status, 403, "kopia: obca strona");
const viaHost = (host) => new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port: PORT, path: "/api/backup", headers: { Host: host } }, (x) => { x.resume(); resolve(x.statusCode); }).on("error", reject));
assert.equal(await viaHost("evil.example:8069"), 403, "kopia: podstawiona domena"); assert.equal(await viaHost("localhost:8069"), 200);
r = await fetch(`${BASE}/api/backup`, { method: "POST", body: JSON.stringify({ ddf_seen: "[]" }) });
assert.equal(r.status, 400, "kopia bez ddf_cfg");
r = await fetch(`${BASE}/api/backup`, { method: "POST", body: "{zły" });
assert.equal(r.status, 400);
const FULL = { claudeKey: "sk-TAJNE", freemodelKey: "f-TAJNE", apiduckKey: "a-TAJNE", cheapdevKey: "c-TAJNE", groqClassifierKey: "g-TAJNE", discordWebhook: "https://discord.com/api/webhooks/TAJNE", uncertainWebhook: "u-TAJNE", statusWebhook: "s-TAJNE",
  nearWebhook: "n-TAJNE", roadWebhook: "r-TAJNE", discordBot: { on: true, token: "t-TAJNE", guild: "123" }, maxBuyPrice: 1400 };
r = await fetch(`${BASE}/api/backup`, { method: "POST", body: JSON.stringify({ ddf_cfg: JSON.stringify(FULL), ddf_seen: JSON.stringify([{ id: "1" }]), obcy: "x", ddf_zly: 5 }) });
const saved = await r.json();
assert.equal(saved.ok, true); assert.equal(saved.keys, 2); assert.match(saved.name, /^pamiec-\d{4}-\d{2}-\d{2}\.json$/);
r = await fetch(`${BASE}/api/backup`);
assert.deepEqual((await r.json()).files.map(f => f.name), [saved.name]);
r = await fetch(`${BASE}/api/backup?name=${saved.name}`);
const copyText = await r.text(), copy = JSON.parse(copyText);
assert.ok(!copyText.includes("TAJNE"), "kopia bez kluczy"); assert.ok(!("obcy" in copy) && !("ddf_zly" in copy));
assert.deepEqual(JSON.parse(copy.ddf_cfg), { discordBot: { on: false, token: "", guild: "123" }, maxBuyPrice: 1400, kopiaBezKluczy: true });
for (const bad of ["../version.json", "..%2f..%2fserver.mjs", "pamiec-2026-01-01.json"]) assert.equal((await fetch(`${BASE}/api/backup?name=${bad}`)).status, 404, bad);
{ // sprzątanie: 7 najnowszych dni; gdy pamięć nagle zmalała, zostaje też największa starsza
  const { createBackups, SECRET_CFG_KEYS } = await import(path.join(ROOT, "lib/backup.mjs"));
  const dir = path.join(TMP, "kopie-test"); let t = Date.parse("2026-12-01T03:00:00");
  const b = createBackups({ dataDir: dir, now: () => t });
  for (let i = 0; i < 9; i++, t += 864e5) assert.equal(b.save({ ddf_cfg: "{}", ddf_seen: "x".repeat(i === 1 ? 5000 : 4000) }).ok, true);
  assert.deepEqual(b.list().map(f => f.day), ["2026-12-09", "2026-12-08", "2026-12-07", "2026-12-06", "2026-12-05", "2026-12-04", "2026-12-03"]);
  for (let i = 0; i < 9; i++, t += 864e5) b.save({ ddf_cfg: "{}", ddf_seen: "[]" }); // przeglądarka wyczyszczona 10.12 — pamięć zaczyna od zera
  assert.deepEqual(b.list().map(f => f.day).slice(-1), ["2026-12-09"], "ostatnia duża kopia zostaje"); assert.equal(b.list().length, 8);
  const page = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8").match(/const SECRET_CFG_KEYS = (\[[^\]]*\]);/)[1];
  assert.deepEqual(JSON.parse(page), SECRET_CFG_KEYS, "ta sama lista kluczy w karcie i na serwerze");
}

// 3. Przeniesienie pamięci
r = await fetch(`${BASE}/api/migrate`, { method: "OPTIONS", headers: { Origin: VERCEL, "Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true" } });
assert.equal(r.status, 204);
assert.equal(r.headers.get("access-control-allow-origin"), VERCEL);
assert.equal(r.headers.get("access-control-allow-private-network"), "true");
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ ddf_cfg: "{}" }) });
assert.equal(r.status, 403, "obcy adres");
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify({ ddf_seen: "[]" }) });
assert.equal(r.status, 400, "bez ddf_cfg");
r = await fetch(`${BASE}/api/migrate`);
assert.equal(r.status, 404, "nic do wczytania");
const MEM = { ddf_cfg: JSON.stringify({ claudeKey: "sk-ant-x", maxBuyPrice: 1400 }), ddf_seen: JSON.stringify([{ id: "1", price: 900 }]), ddf_autorun: "1", obcy: "x" };
r = await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify(MEM) });
assert.deepEqual(await r.json(), { ok: true, keys: 3 });
r = await fetch(`${BASE}/api/migrate`);
const got = await r.json();
assert.equal(got.ddf_cfg, MEM.ddf_cfg); assert.ok(!("obcy" in got), "tylko klucze ddf_*");

// 3b. Strona na localhost sama wczytuje przeniesioną pamięć (skrypt w <head>, przed aplikacją)
const pw = await import("playwright").then(m => m.default || m).catch(() => import("/opt/npm-tools/node_modules/playwright/index.js").then(m => m.default || m));
const browser = await pw.chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.request().url().startsWith(BASE) ? route.continue() : route.fulfill({ body: "", contentType: "text/javascript" }));
  await page.goto(BASE + "/");
  const ls = await page.evaluate(() => ({ cfg: localStorage.getItem("ddf_cfg"), seen: localStorage.getItem("ddf_seen"), auto: localStorage.getItem("ddf_autorun"), n: window.__DDF_MIGRATED }));
  assert.equal(ls.cfg, MEM.ddf_cfg); assert.equal(ls.seen, MEM.ddf_seen); assert.equal(ls.auto, "1"); assert.equal(ls.n, 3);
  r = await fetch(`${BASE}/api/migrate`);
  assert.equal(r.status, 404, "po wczytaniu plik odłożony — drugi raz się nie wczyta");
  // druga wizyta z istniejącą pamięcią — nic nie nadpisuje
  await fetch(`${BASE}/api/migrate`, { method: "POST", headers: { Origin: VERCEL }, body: JSON.stringify({ ddf_cfg: "{\"inne\":1}" }) });
  await page.reload();
  assert.equal(await page.evaluate(() => localStorage.getItem("ddf_cfg")), MEM.ddf_cfg, "istniejąca pamięć nie jest nadpisywana");
} finally { await browser.close(); }

// 4. Samoaktualizacja: paczka tar.gz w formacie GitHuba (katalog repo-sha/, nagłówki pax)
const SRC = path.join(TMP, "src"), REPO_DIR = path.join(SRC, "bikefinder-69-abc123");
const longDir = "public/" + "d".repeat(60) + "/" + "e".repeat(60);
for (const [f, body] of [["api/x.js", "export default 1"], ["lib/bot.mjs", "export const x = 1"], ["lib/inne.txt", "nie"], ["public/index.html", "<html>nowa</html>"], ["tests/t.mjs", "test"], ["docs/a.md", "a"], ["start.bat", "echo"], [`${longDir}/plik.txt`, "dlugi"]]) {
  fs.mkdirSync(path.dirname(path.join(REPO_DIR, f)), { recursive: true }); fs.writeFileSync(path.join(REPO_DIR, f), body);
}
const tgz = path.join(TMP, "p.tar.gz");
execFileSync("tar", ["--format=pax", "-czf", tgz, "-C", SRC, "bikefinder-69-abc123"]);
const files = untar(zlib.gunzipSync(fs.readFileSync(tgz)));
assert.ok(files.some(f => f.name.endsWith(`${longDir}/plik.txt`)), "długie ścieżki (pax)");
const DEST = path.join(TMP, "inst");
fs.mkdirSync(path.join(DEST, "public"), { recursive: true });
fs.writeFileSync(path.join(DEST, "public/index.html"), "<html>stara</html>");
let changed = applyFiles(files, DEST).sort();
assert.deepEqual(changed, ["api/x.js", "lib/bot.mjs", `${longDir}/plik.txt`, "public/index.html", "start.bat"].sort()); // v6.41: lib/*.mjs (bot Discord)
assert.equal(fs.readFileSync(path.join(DEST, "public/index.html"), "utf8"), "<html>nowa</html>");
assert.ok(!fs.existsSync(path.join(DEST, "tests")), "testy i notatki nie są kopiowane");
changed = applyFiles(files, DEST);
assert.deepEqual(changed, [], "bez zmian przy tej samej wersji");

server.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log("SERVER TESTS OK");
