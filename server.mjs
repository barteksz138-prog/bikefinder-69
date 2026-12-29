// DirtDealFinder — serwer lokalny na laptopie (v6.39, decyzja właściciela 15.12.2026: przeniesienie z Vercela).
// Podaje public/index.html i uruchamia te same pliki api/*.js co Vercel (scrape, gemini, discord) — bez dodatkowych bibliotek.
// Słucha tylko na 127.0.0.1 (z sieci nikt się nie połączy). Start: start.bat (Windows) albo `node server.mjs`.
// Dodatkowo:
//  - /api/migrate — przeniesienie pamięci skanera (localStorage) ze starej strony na Vercelu,
//  - /api/backup — codzienna kopia pamięci skanera w data/kopie (v6.55),
//  - /api/tlo — skaner w ukrytym oknie Chrome: przeniesienie, powrót, start i stop (v6.76),
//  - /api/skaner — które okno skanuje (tylko jedno naraz) i stan skanera do podglądu (v6.75),
//  - samoaktualizacja co 10 min z GitHuba (paczka tar.gz, bez Gita),
//  - log do logs/server.log.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.DDF_PORT) || 8069;
const HOST = "127.0.0.1";
const DATA_DIR = process.env.DDF_DATA_DIR || path.join(ROOT, "data");
const LOG_DIR = process.env.DDF_LOG_DIR || path.join(ROOT, "logs");
const REPO = "barteksz138-prog/bikefinder-69";
const UPDATE_EVERY_MS = 10 * 60 * 1000;
const AUTO_UPDATE = process.env.DDF_NO_UPDATE !== "1";
// Pliki, które aktualizacja nadpisuje (reszta paczki — testy, notatki — nie jest potrzebna do działania)
const UPDATE_PATHS = [/^api\/[^/]+\.js$/, /^lib\/[^/]+\.mjs$/, /^public\/.+/, /^server\.mjs$/, /^[^/]+\.(bat|vbs)$/, /^package\.json$/, /^vercel\.json$/];
// Stara strona na Vercelu może wysłać pamięć skanera (przeniesienie) — tylko z tych adresów
const MIGRATE_ORIGINS = new Set(["https://bikefinder-69.vercel.app", `http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
const MAX_BODY = 10 * 1024 * 1024;
const MAX_MIGRATE_BODY = 60 * 1024 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });

// ── Log ──
const LOG_FILE = path.join(LOG_DIR, "server.log");
export const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}\n`;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 5 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + ".1");
    fs.appendFileSync(LOG_FILE, line);
  } catch {}
  if (process.env.DDF_QUIET !== "1") process.stdout.write(line);
};

// ── Wersja (sha z GitHuba) ──
const VERSION_FILE = path.join(DATA_DIR, "version.json");
const readVersion = () => { try { return JSON.parse(fs.readFileSync(VERSION_FILE, "utf8")); } catch { return {}; } };
// v6.70: wersja strony, którą ten serwer teraz poda (APP_VERSION z public/index.html) — karta skanera porównuje ją ze swoją i odświeża się sama
const PAGE_FILE = path.join(ROOT, "public", "index.html");
let pageSeen = null;
const pageVersion = () => {
  try {
    const { mtimeMs, size } = fs.statSync(PAGE_FILE), key = `${mtimeMs}:${size}`;
    if (pageSeen?.key !== key) pageSeen = { key, app: fs.readFileSync(PAGE_FILE, "utf8").match(/const APP_VERSION = "([^"\n]{1,60})"/)?.[1] || null };
    return pageSeen.app;
  } catch { return null; }
};

// ── Handlery API: ładowane na nowo po aktualizacji (import z ?v=…), bez restartu serwera ──
let handlerGen = 0;
const handlerCache = new Map();
const loadHandler = async (name) => {
  const key = `${name}:${handlerGen}`;
  if (!handlerCache.has(key)) {
    const file = path.join(ROOT, "api", `${name}.js`);
    // package.json nie ma "type": "module" — plik .js z `export default` ładujemy przez kopię .mjs
    const tmp = path.join(DATA_DIR, `api-${name}-${handlerGen}.mjs`);
    fs.copyFileSync(file, tmp);
    handlerCache.set(key, import(pathToFileURL(tmp).href + `?v=${handlerGen}`).then(m => m.default));
  }
  return handlerCache.get(key);
};
const API = { "/api/scrape": "scrape", "/api/gemini": "gemini", "/api/discord": "discord" };

// v6.61: strona ogłoszenia dla bota tym samym handlerem co dla karty skanera — kontrola domeny, limit czasu i wspólna przerwa po HTTP 402
export const scrapePage = async (url) => {
  const handler = await loadHandler("scrape");
  return new Promise((resolve) => {
    let code = 200;
    const done = (text) => { resolve({ status: code, text: String(text ?? "") }); return res; };
    const res = { setHeader() {}, status(c) { code = c; return res; }, json: (o) => done(JSON.stringify(o)), send: done, end: done };
    Promise.resolve(handler({ method: "GET", query: { url }, headers: {} }, res)).catch((e) => { code = 500; done(e?.message); });
  });
};

// ── v6.75: blokada jednego skanera i jego stan do wglądu (lib/scanner.mjs) — też ładowane dynamicznie ──
const SCANNER_FILE = path.join(ROOT, "lib", "scanner.mjs");
let scannerPromise = null;
export const loadScanner = () => {
  if (!scannerPromise) {
    scannerPromise = (async () => {
      if (!fs.existsSync(SCANNER_FILE)) return null;
      const m = await import(pathToFileURL(SCANNER_FILE).href);
      return m.createScanner({ dataDir: DATA_DIR, logDir: LOG_DIR, log });
    })().catch((e) => { log(`skaner: nie wczytano modułu blokady — ${e?.message || e}`); scannerPromise = null; return null; });
  }
  return scannerPromise;
};

// ── v6.76: skaner w ukrytym oknie Chrome (lib/background.mjs) — też ładowane dynamicznie ──
const BACKGROUND_FILE = path.join(ROOT, "lib", "background.mjs");
let backgroundPromise = null;
export const loadBackground = () => {
  if (!backgroundPromise) {
    backgroundPromise = (async () => {
      const scanner = await loadScanner();
      if (!scanner || !fs.existsSync(BACKGROUND_FILE)) return null;
      const m = await import(pathToFileURL(BACKGROUND_FILE).href);
      const test = JSON.parse(process.env.DDF_TLO_TEST || "{}"); // tylko w testach: krótsze czasy
      return m.createBackground({ dataDir: DATA_DIR, port: PORT, scanner, log, notify: async (text) => (await loadWatchdog())?.notify(text), ms: test, ...(test.tick ? { tickMs: test.tick } : {}) });
    })().catch((e) => { log(`skaner w tle: nie wczytano modułu — ${e?.message || e}`); backgroundPromise = null; return null; });
  }
  return backgroundPromise;
};

// ── v6.76: ile stron pobrano w każdej godzinie i jakie były przerwy (lib/hours.mjs) ──
const HOURS_FILE = path.join(ROOT, "lib", "hours.mjs");
let hoursPromise = null;
const loadHours = () => (hoursPromise ||= (async () => (fs.existsSync(HOURS_FILE) ? (await import(pathToFileURL(HOURS_FILE).href)).createHours({ dataDir: DATA_DIR, logFile: LOG_FILE, log }) : null))().catch((e) => { log(`godziny: nie wczytano modułu — ${e?.message || e}`); return null; }));

// ── v6.84: czy laptop ma internet (lib/net-check.mjs); DDF_NET_HOSTS tylko w testach ──
const NET_FILE = path.join(ROOT, "lib", "net-check.mjs");
let netPromise = null;
const loadNet = () => (netPromise ||= (async () => (fs.existsSync(NET_FILE) ? (await import(pathToFileURL(NET_FILE).href)).createNetCheck(process.env.DDF_NET_HOSTS ? { hosts: process.env.DDF_NET_HOSTS.split(","), keepMs: 0 } : {}) : null))().catch((e) => { log(`internet: nie wczytano modułu — ${e?.message || e}`); return null; }));

// ── v6.75: alerty już wysłane (lib/sent.mjs) ──
const SENT_FILE = path.join(ROOT, "lib", "sent.mjs");
let sentPromise = null;
const loadSent = () => {
  if (!sentPromise) {
    sentPromise = (async () => {
      if (!fs.existsSync(SENT_FILE)) return null;
      const m = await import(pathToFileURL(SENT_FILE).href);
      return { ...m.createSent({ dataDir: DATA_DIR, log }), keyOf: m.alertKey };
    })().catch((e) => { log(`wysłane alerty: nie wczytano modułu — ${e?.message || e}`); sentPromise = null; return null; });
  }
  return sentPromise;
};
const LOST = { ok: false, status: 409, lost: true, error: "Skanuje teraz inne okno, więc to nic nie wysyła." };
// Okno, które straciło blokadę (np. spało, a skanować zaczęło inne), nie wyśle już alertu ani nie zmieni ustawień bota
const lostLock = async (body) => typeof body?.okno === "string" && (await loadScanner())?.allows(body.okno) === false;

// ── v6.41: bot Discord (lib/discord-service.mjs) — ładowany dynamicznie: brak pliku (np. pierwsza aktualizacja
// starszym serwerem, który nie pobierał lib/) nie może zatrzymać serwera skanera ──
const BOT_FILE = path.join(ROOT, "lib", "discord-service.mjs");
let botPromise = null;
export const loadBot = () => {
  if (!botPromise) {
    botPromise = (async () => {
      if (!fs.existsSync(BOT_FILE)) return null;
      const m = await import(pathToFileURL(BOT_FILE).href);
      return m.createDiscordService({ dataDir: DATA_DIR, log, scrape: scrapePage, scanner: await loadScanner(), background: await loadBackground(), hours: await loadHours() });
    })().catch((e) => { log(`discord-bot: nie wczytano modułu — ${e?.message || e}`); botPromise = null; return null; });
  }
  return botPromise;
};
// ── v6.44: powiadomienia o przerwach (lib/watchdog.mjs) — też ładowane dynamicznie ──
const WATCHDOG_FILE = path.join(ROOT, "lib", "watchdog.mjs");
let wdPromise = null;
const loadWatchdog = () => {
  if (!wdPromise) {
    wdPromise = (async () => {
      if (!fs.existsSync(WATCHDOG_FILE)) return null;
      const m = await import(pathToFileURL(WATCHDOG_FILE).href);
      const background = await loadBackground();
      return m.createWatchdog({ dataDir: DATA_DIR, log, getBot: loadBot, inBackground: () => background?.isOn() === true });
    })().catch((e) => { log(`watchdog: nie wczytano modułu — ${e?.message || e}`); wdPromise = null; return null; });
  }
  return wdPromise;
};
// ── v6.55: codzienna kopia pamięci skanera (lib/backup.mjs → data/kopie) — też ładowane dynamicznie ──
const BACKUP_FILE = path.join(ROOT, "lib", "backup.mjs");
let backupPromise = null;
const loadBackups = () => {
  if (!backupPromise) {
    backupPromise = (async () => {
      if (!fs.existsSync(BACKUP_FILE)) return null;
      const m = await import(pathToFileURL(BACKUP_FILE).href);
      return m.createBackups({ dataDir: DATA_DIR, log });
    })().catch((e) => { log(`kopia pamięci: nie wczytano modułu — ${e?.message || e}`); backupPromise = null; return null; });
  }
  return backupPromise;
};
const localOnly = (req, res) => {
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { res.status(403).json({ ok: false, status: 403, error: "Niedozwolony adres" }); return false; }
  return true;
};
async function readJsonBody(req, res, max = 64 * 1024) {
  try { const v = JSON.parse((await readBody(req, max)).toString("utf8") || "{}"); if (v && typeof v === "object") return v; throw new Error("nie obiekt"); } // samo „null” zostawiało zapytanie bez odpowiedzi
  catch { res.status(400).json({ ok: false, status: 400, error: "Niepoprawny JSON" }); return null; }
}
// Znak życia karty skanera (co 2 min)
async function handleHeartbeat(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!localOnly(req, res)) return;
  const body = await readJsonBody(req, res); if (!body) return;
  // v6.75: o tym, czy skaner działa, mówi tylko okno, które skanuje; „zatrzymany” z podglądu w innej przeglądarce wyłączałby powiadomienie „skaner stoi”
  if (typeof body.okno === "string" && (await loadScanner())?.allows(body.okno) === false) return res.status(200).json({ ok: true, ignored: true });
  const wd = await loadWatchdog();
  return res.status(200).json(wd ? await wd.heartbeat(body) : { ok: false, error: "moduł powiadomień niedostępny" });
}
// v6.55: POST = kopia pamięci z karty skanera (bez kluczy), GET = lista kopii, GET ?name=… = jedna kopia. Tylko z tego komputera:
// obca strona ma inny Origin, a przy podstawionej nazwie domeny (DNS) — inny Host.
async function handleBackup(req, res, url) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  const backups = await loadBackups();
  if (!backups) return res.status(503).json({ ok: false, error: "Moduł kopii niedostępny — poczekaj na aktualizację serwera (do 10 min)." });
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    let data;
    try { data = JSON.parse((await readBody(req, MAX_MIGRATE_BODY)).toString("utf8")); }
    catch (e) { return res.status(e.code === 413 ? 413 : 400).json({ ok: false, error: e.code === 413 ? e.message : "Niepoprawny JSON" }); }
    const r = backups.save(data);
    return res.status(r.ok ? 200 : 400).json(r);
  }
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  const name = url.searchParams.get("name");
  if (!name) return res.status(200).json({ ok: true, files: backups.list() });
  const text = backups.read(name);
  if (text == null) return res.status(404).json({ ok: false, error: "Nie ma takiej kopii" });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(200).end(text);
}
// v6.75: POST { action: take | keep | free, id } — okno skanera bierze, odnawia i oddaje blokadę; GET — kto skanuje i jego stan (?patrze=1 = ktoś patrzy, ?mam=N = bez powtarzania tego samego)
async function handleScanner(req, res, url) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ ok: false });
  let body = null;
  if (req.method === "POST") {
    try { body = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString("utf8")); if (!body || typeof body !== "object") throw new Error("nie obiekt"); }
    catch (e) { return res.status(e.code === 413 ? 413 : 400).json({ ok: false, error: e.code === 413 ? e.message : "Niepoprawny JSON" }); }
  }
  const scanner = await loadScanner();
  if (!scanner) return res.status(503).json({ ok: false, error: "Moduł blokady niedostępny." });
  res.setHeader("Cache-Control", "no-store");
  const q = (k) => url.searchParams.get(k);
  if (!body) return res.status(200).json({ ...scanner.view({ id: q("okno"), profile: q("profil"), have: Number(q("mam")) || 0, watch: q("patrze") === "1" }), tlo: (await loadBackground())?.status() || null, ...(q("godziny") === "1" ? { hours: (await loadHours())?.rows() || null } : {}) });
  if (!["take", "keep", "free"].includes(body.action)) return res.status(400).json({ ok: false, error: "Nieznana akcja" });
  return res.status(200).json(scanner[body.action](body));
}
// v6.76: skaner w tle. „start” przynosi, a „stop” oddaje pamięć skanera razem z kluczami, więc odpowiadamy tylko własnej stronie: ten sam adres i port, z którego przyszło zapytanie
async function handleBackground(req, res, url) {
  const host = req.headers.host || "";
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) || (req.headers.origin && req.headers.origin !== `http://${host}`)) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  res.setHeader("Cache-Control", "no-store");
  if (url.pathname === "/api/tlo/pusta") { res.setHeader("Content-Type", "text/html; charset=utf-8"); return res.status(200).end("<!DOCTYPE html><title>DirtDealFinder</title>"); } // tu serwer wpisuje pamięć, zanim ruszy skaner
  const bg = await loadBackground();
  if (!bg) return res.status(503).json({ ok: false, error: "Moduł skanera w tle niedostępny." });
  if (req.method === "GET") return res.status(200).json({ ok: true, ...bg.status() });
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!req.headers.origin) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  let body;
  try { body = JSON.parse((await readBody(req, MAX_MIGRATE_BODY)).toString("utf8")); if (!body || typeof body !== "object") throw new Error("nie obiekt"); }
  catch (e) { return res.status(e.code === 413 ? 413 : 400).json({ ok: false, error: e.code === 413 ? e.message : "Niepoprawny JSON" }); }
  const todo = { start: () => bg.start(body.memory), stop: () => bg.stop(), received: () => bg.received(), undo: () => bg.undo(), run: () => bg.run(body.on === true), settings: () => bg.settings(body.data || null), clear: () => bg.clear() }[body.action];
  if (!todo) return res.status(400).json({ ok: false, error: "Nieznana akcja" });
  return res.status(200).json(await todo());
}
// v6.44: uwagi i prompty z Discorda (do odczytu przez Claude z karty skanera); POST { id, done } — oznaczenie jako załatwione
async function handleNotes(req, res, url) {
  if (!localOnly(req, res)) return;
  const bot = await loadBot();
  if (!bot) return res.status(503).json({ ok: false, error: "Moduł bota Discord niedostępny." });
  if (req.method === "POST") {
    const body = await readJsonBody(req, res); if (!body) return;
    const ok = await bot.store.markDone(String(body.id || ""), body.done !== false);
    return res.status(ok ? 200 : 404).json({ ok });
  }
  const type = url.searchParams.get("type");
  const all = await bot.store.allCorrections();
  const entries = all.filter(e => !type || (type === "prompt" ? e.type === "prompt" : e.type !== "prompt"))
    .filter(e => url.searchParams.get("open") !== "1" || !e.done);
  return res.status(200).json({ ok: true, count: entries.length, entries });
}
// v6.61: statusy okazji i przewoźnicy — tylko odczyt, tylko z tego komputera (dane prywatne: miejscowości, telefony, ceny zakupu)
async function handleDeals(req, res, what) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  const bot = await loadBot();
  if (!bot?.deals) return res.status(503).json({ ok: false, error: "Moduł bota Discord niedostępny." });
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(what === "deals" ? { ok: true, deals: bot.deals.list() } : what === "patterns" ? { ok: true, patterns: bot.patterns.list() } : { ok: true, carriers: bot.carriers.list(), trips: bot.carriers.trips() });
}
// v6.67: magazyn — odczyt i wpisanie rowerów z arkusza (tylko z karty skanera na tym komputerze)
async function handleStock(req, res) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ ok: false });
  let rows = null;
  if (req.method === "POST") {
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
    const body = await readJsonBody(req, res); if (!body) return;
    rows = body.bikes; if (!Array.isArray(rows)) return res.status(400).json({ ok: false, error: "Brak listy rowerów" });
  }
  const bot = await loadBot();
  if (!bot?.stock) return res.status(503).json({ ok: false, error: "Moduł bota Discord niedostępny." });
  res.setHeader("Cache-Control", "no-store");
  if (bot.stock.error()) return res.status(503).json({ ok: false, error: bot.stock.error() });
  if (!rows) return res.status(200).json({ ok: true, rate: bot.stock.rate(), bikes: bot.stock.list() });
  const out = bot.stock.importBikes(rows); return res.status(out.ok ? 200 : 400).json(out);
}
// v6.72: rynek OLX — odczyt dla Claude (poprawki cennika) z karty skanera na tym komputerze; ?rower=… = jeden model, ?pelne=1 = całe zapisy, ?proba=1 = czy OLX wpuszcza. Włącza i wyłącza tylko /rynek.
async function handleMarket(req, res, url) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  const bot = await loadBot(), title = (url.searchParams.get("rower") || "").slice(0, 80);
  if (!bot?.market) return res.status(503).json({ ok: false, error: "Moduł rynku niedostępny." });
  res.setHeader("Cache-Control", "no-store");
  if (bot.market.error()) return res.status(503).json({ ok: false, error: bot.market.error() });
  if (url.searchParams.get("proba") === "1") return res.status(200).json(await bot.market.probe()); // jedna strona, bez zapisu
  const clean = (r) => ({ ...r, _n: undefined, _g: undefined, q: undefined });
  if (title) { const hit = bot.market.find(title); return res.status(200).json({ ok: true, level: hit.level, ads: hit.ads.map(clean), gone: hit.gone.map(clean) }); }
  return res.status(200).json({ ok: true, status: bot.market.status(), ...(url.searchParams.get("pelne") === "1" ? bot.market.dump() : { models: bot.market.models() }) });
}
// v6.69: próba polecenia dla AI (ogłoszenie, tłumacz) bez Discorda i bez zapisu — tylko z karty skanera na tym komputerze
async function handleTry(req, res) {
  if (!localOnly(req, res)) return;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin || "")) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  const body = await readJsonBody(req, res, 2 * 1024 * 1024); if (!body) return; // v6.85: całe polecenie weryfikacji z cennikiem
  const bot = await loadBot();
  if (!bot?.tryOut) return res.status(503).json({ ok: false, error: "Moduł bota Discord niedostępny." });
  const out = await bot.tryOut(body); return res.status(out.ok ? 200 : 502).json(out);
}
async function handleBridge(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, status: 405, error: "Dozwolony tylko POST." });
  // tylko z karty skanera na tym komputerze (serwer i tak słucha wyłącznie na 127.0.0.1)
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return res.status(403).json({ ok: false, status: 403, error: "Niedozwolony adres" });
  let body;
  try { body = JSON.parse((await readBody(req, 256 * 1024)).toString("utf8") || "{}"); }
  catch (e) { return res.status(e.code === 413 ? 413 : 400).json({ ok: false, status: 400, error: "Niepoprawny JSON" }); }
  if (["publish", "config"].includes(body?.action) && await lostLock(body)) return res.status(409).json(body.action === "publish" ? LOST : { ...LOST, error: "Skanuje inne okno i to ono ustawia bota." });
  const bot = await loadBot();
  if (!bot) return res.status(503).json({ ok: false, status: 503, error: "Moduł bota Discord niedostępny — poczekaj na aktualizację serwera (do 10 min)." });
  const sent = body?.action === "publish" ? await loadSent() : null, key = sent?.keyOf(body.alert);
  let reply = null;
  const send = async () => { reply = await bot.bridge(body); return reply[1]?.ok === true; };
  if (!key) await send();
  else if (await sent.once(key, send) === "duplicate") return res.status(200).json({ ok: true, status: 200, duplicate: true });
  return res.status(reply[0]).json(reply[1]);
}

// v6.64: tłumacz rozmowy ze sprzedawcą — karta skanera wisi na tym zapytaniu, aż ktoś na Discordzie wklei wiadomość
async function handleReplyWait(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Dozwolony tylko POST." });
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
  req.resume();
  const gone = new AbortController();
  res.on("close", () => { if (!res.writableFinished) gone.abort(); }); // przed pierwszym await, żeby nie przegapić karty zamkniętej w trakcie
  const bot = await loadBot();
  if (gone.signal.aborted) return;
  if (!bot?.replies) return res.status(503).json({ ok: false, error: "Moduł bota Discord niedostępny." });
  const job = await bot.replies.wait(25000, gone.signal);
  if (gone.signal.aborted) { if (job) bot.replies.release(job.id, job.lease); return; } // karta zniknęła w tej samej chwili — zlecenie wraca do kolejki
  return res.status(200).json({ ok: true, job });
}

// Odpowiedź w stylu Vercela: res.status(…).json(…) / .send(…) / .end()
const vercelRes = (res) => {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => { if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(obj)); return res; };
  res.send = (body) => {
    if (body != null && typeof body === "object" && !Buffer.isBuffer(body)) return res.json(body);
    if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(body == null ? "" : body); return res;
  };
  return res;
};

const readBody = (req, limit) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on("data", (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error("Za duże zapytanie"), { code: 413 })); req.destroy(); } else chunks.push(c); });
  req.on("end", () => resolve(Buffer.concat(chunks)));
  req.on("error", reject);
});

// ── Przeniesienie pamięci (localStorage) ──
const MIGRATE_FILE = path.join(DATA_DIR, "migrate.json");
const migrateCors = (req, res) => {
  const origin = req.headers.origin;
  if (origin && MIGRATE_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  // Chrome: strona z internetu → adres lokalny (Private Network Access) wymaga tej zgody w odpowiedzi
  res.setHeader("Access-Control-Allow-Private-Network", "true");
};
async function handleMigrate(req, res, url) {
  migrateCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  const origin = req.headers.origin;
  if (req.method === "POST") {
    if (origin && !MIGRATE_ORIGINS.has(origin)) return res.status(403).json({ ok: false, error: "Niedozwolony adres" });
    let data;
    try { data = JSON.parse((await readBody(req, MAX_MIGRATE_BODY)).toString("utf8")); }
    catch (e) { return res.status(e.code === 413 ? 413 : 400).json({ ok: false, error: e.message }); }
    if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ ok: false, error: "Oczekiwano obiektu {klucz: wartość}" });
    const keys = Object.keys(data).filter(k => /^ddf_[a-z0-9_]+$/i.test(k) && typeof data[k] === "string");
    if (!keys.includes("ddf_cfg")) return res.status(400).json({ ok: false, error: "Brak ddf_cfg — to nie wygląda na pamięć skanera" });
    const clean = Object.fromEntries(keys.map(k => [k, data[k]]));
    fs.writeFileSync(MIGRATE_FILE, JSON.stringify(clean));
    log(`migrate: zapisano ${keys.length} kluczy (${Math.round(JSON.stringify(clean).length / 1024)} KB) od ${origin || "?"}`);
    return res.status(200).json({ ok: true, keys: keys.length });
  }
  if (req.method === "GET") {
    if (!fs.existsSync(MIGRATE_FILE)) return res.status(404).json({ ok: false });
    if (url.searchParams.get("done") === "1") {
      fs.renameSync(MIGRATE_FILE, path.join(DATA_DIR, `migrate-wczytane-${Date.now()}.json`));
      log("migrate: pamięć wczytana przez stronę — plik odłożony");
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(fs.readFileSync(MIGRATE_FILE, "utf8"));
  }
  return res.status(405).end();
}

// ── Serwer ──
let inFlight = 0;
let restartWanted = false;
const RELOAD_HOLD_MS = 15000; // v6.71: karta właśnie się odświeża — restart w tej chwili zostawiłby w niej stronę błędu zamiast skanera
let holdRestartUntil = 0;
export const restartWait = () => Math.max(0, holdRestartUntil - Date.now());
export const server = http.createServer(async (req, res) => {
  vercelRes(res);
  const started = Date.now();
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const name = API[url.pathname];
  // v6.64: tu karta skanera czeka na zlecenie tłumaczenia (do 25 s, w kółko). To nie praca, więc nie wstrzymuje restartu po aktualizacji ani nie zapełnia logu.
  if (url.pathname === "/api/reply-wait") return void handleReplyWait(req, res).catch((e) => { log(`BŁĄD ${url.pathname}: ${e?.message || e}`); try { res.end(); } catch {} });
  inFlight++;
  res.on("close", () => {
    inFlight--;
    if (url.pathname.startsWith("/api/") && !(["/api/skaner", "/api/siec"].includes(url.pathname) && res.statusCode < 400)) log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started} ms`);
    if (name === "scrape" && res.writableFinished) void loadHours().then((h) => h?.mark(res.statusCode)); // v6.76; przerwane przez STOP się nie liczy
    if (restartWanted && inFlight === 0) restartNow();
  });
  try {
    if (name) {
      req.query = Object.fromEntries(url.searchParams);
      if (req.method === "POST") {
        const raw = await readBody(req, MAX_BODY);
        try { req.body = raw.length ? JSON.parse(raw.toString("utf8")) : {}; } catch { return res.status(400).json({ error: "Niepoprawny JSON" }); }
      }
      const handler = await loadHandler(name);
      if (name === "discord" && req.method === "POST") { // v6.75: webhooki — ta sama kontrola okna i powtórzeń co przy bocie
        if (await lostLock(req.body)) return res.status(409).json(LOST);
        const sent = await loadSent(), key = sent?.keyOf(req.body?.alert);
        if (key) {
          const json = res.json; let ok = false; res.json = (o) => { ok = o?.ok === true; return json(o); };
          if (await sent.once(key, async () => { await handler(req, res); return ok; }) === "duplicate") return json({ ok: true, status: 200, duplicate: true });
          return;
        }
      }
      return await handler(req, res);
    }
    if (url.pathname === "/api/migrate") return await handleMigrate(req, res, url);
    if (url.pathname === "/api/discord-bridge") return await handleBridge(req, res);
    if (url.pathname === "/api/heartbeat") return await handleHeartbeat(req, res);
    if (url.pathname === "/api/skaner") return await handleScanner(req, res, url); // v6.75
    if (url.pathname === "/api/tlo" || url.pathname === "/api/tlo/pusta") return await handleBackground(req, res, url); // v6.76
    if (url.pathname === "/api/siec") { const check = await loadNet(); return check ? res.status(200).json({ ok: true, net: await check() }) : res.status(404).json({ ok: false }); } // v6.84
    if (url.pathname === "/api/uwagi") return await handleNotes(req, res, url);
    if (url.pathname === "/api/backup") return await handleBackup(req, res, url);
    if (url.pathname === "/api/okazje") return await handleDeals(req, res, "deals");
    if (url.pathname === "/api/przewoznicy") return await handleDeals(req, res, "carriers");
    if (url.pathname === "/api/magazyn") return await handleStock(req, res); // v6.67
    if (url.pathname === "/api/proba") return await handleTry(req, res); // v6.69
    if (url.pathname === "/api/rynek") return await handleMarket(req, res, url); // v6.72
    if (url.pathname === "/api/wzorce") return await handleDeals(req, res, "patterns"); // v6.67
    if (url.pathname === "/api/version" && url.searchParams.get("odswiezam") === "1" && !restartWanted) holdRestartUntil = Date.now() + RELOAD_HOLD_MS; // v6.71
    if (url.pathname === "/api/version") return res.status(200).json({ ...readVersion(), app: pageVersion(), restarting: restartWanted, port: PORT, local: true });
    // Ostatnie linie logu serwera — do podglądu z karty skanera (serwer słucha tylko na tym komputerze)
    if (url.pathname === "/api/log") {
      const n = Math.min(2000, Math.max(1, Number(url.searchParams.get("lines")) || 200));
      let text = ""; try { text = fs.readFileSync(url.searchParams.get("co") === "skaner" ? path.join(LOG_DIR, "skaner.log") : LOG_FILE, "utf8"); } catch {} // v6.75: ?co=skaner = dziennik skanera
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(200).end(text.split("\n").slice(-n - 1).join("\n"));
    }
    if (url.pathname.startsWith("/api/")) return res.status(404).json({ error: "Nie ma takiego adresu" });
    // Strona: plik z public/ albo index.html (jak rewrite na Vercelu)
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.join(ROOT, "public", rel);
    const inside = file.startsWith(path.join(ROOT, "public") + path.sep);
    const target = inside && rel && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(ROOT, "public", "index.html");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Content-Type", target.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream");
    return res.status(200).end(fs.readFileSync(target));
  } catch (e) {
    log(`BŁĄD ${req.method} ${url.pathname}: ${e?.stack || e}`);
    if (!res.headersSent) return res.status(e.code === 413 ? 413 : 500).json({ error: String(e?.message || e) });
    try { res.end(); } catch {}
  }
});
// Zapytania do AI trwają do kilku minut — bez limitu czasu po stronie serwera (limity mają same handlery)
server.requestTimeout = 0;
server.headersTimeout = 60000;
server.keepAliveTimeout = 5000;

// ── Samoaktualizacja z GitHuba ──
// Minimalny czytnik tar (paczka GitHuba: nagłówki pax + zwykłe pliki w katalogu „repo-sha/”)
export function untar(buf) {
  const files = []; let off = 0, paxPath = null;
  const str = (b) => b.toString("utf8").replace(/\0.*$/s, "");
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every(b => b === 0)) break;
    let name = str(h.subarray(0, 100));
    const prefix = str(h.subarray(345, 500));
    if (prefix) name = `${prefix}/${name}`;
    const size = parseInt(str(h.subarray(124, 136)).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") { const m = data.toString("utf8").match(/\d+ path=([^\n]*)\n/); paxPath = m ? m[1] : null; continue; }
    if (type === "g") continue;
    if (type === "0" || type === "\0") files.push({ name: paxPath || name, data: Buffer.from(data) });
    paxPath = null;
  }
  return files;
}
// Zapisuje pliki z paczki (bez katalogu „repo-sha/” na początku) — zwraca listę zmienionych
export function applyFiles(files, root = ROOT) {
  const changed = [];
  for (const f of files) {
    const rel = f.name.split("/").slice(1).join("/");
    if (!rel || !UPDATE_PATHS.some(re => re.test(rel)) || rel.includes("..")) continue;
    const dest = path.join(root, rel);
    let old = null; try { old = fs.readFileSync(dest); } catch {}
    if (old && old.equals(f.data)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest + ".nowy", f.data);
    fs.renameSync(dest + ".nowy", dest);
    changed.push(rel);
  }
  return changed;
}
let restarting = false;
async function restartNow() {
  if (restarting) return;
  if (restartWait() > 0) { setTimeout(restartNow, restartWait()); return; }
  restarting = true;
  log("aktualizacja: restart serwera (start.bat uruchomi go ponownie)");
  try { await (await backgroundPromise)?.shutdown(20000); } catch (e) { log(`skaner w tle: ${e?.message || e}`); } // v6.76: ukryte okno zapisuje pamięć i wstanie z nowym serwerem
  server.close(); setTimeout(() => process.exit(0), 500);
}
export async function checkForUpdate() {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "dirtdealfinder-local" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) { log(`aktualizacja: GitHub odpowiedział ${r.status}`); return; }
    const sha = (await r.json())?.sha;
    // v6.41: brak plików lib/ (serwer sprzed v6.41 ich nie pobierał) — pobieramy paczkę jeszcze raz, nawet przy tej samej wersji
    if (!sha || (sha === readVersion().sha && fs.existsSync(BOT_FILE))) return;
    const t = await fetch(`https://codeload.github.com/${REPO}/tar.gz/${sha}`, { signal: AbortSignal.timeout(60000) });
    if (!t.ok) { log(`aktualizacja: pobieranie paczki — ${t.status}`); return; }
    const files = untar(zlib.gunzipSync(Buffer.from(await t.arrayBuffer())));
    if (!files.some(f => /\/public\/index\.html$/.test(f.name))) { log("aktualizacja: paczka bez public/index.html — pomijam"); return; }
    const changed = applyFiles(files);
    fs.writeFileSync(VERSION_FILE, JSON.stringify({ sha, at: new Date().toISOString() }));
    log(`aktualizacja: wersja ${sha.slice(0, 7)} — zmienione: ${changed.join(", ") || "nic"}`);
    if (changed.some(c => c.startsWith("api/"))) handlerGen++;      // nowe handlery od następnego zapytania
    if (changed.includes("server.mjs") || changed.some(c => c.startsWith("lib/"))) { // lib/ (bot Discord) — też restart                            // nowy serwer — restart, gdy nic nie trwa
      restartWanted = true;
      if (inFlight === 0) restartNow();
      else setTimeout(restartNow, 6 * 60 * 1000);                   // najpóźniej po 6 min
    }
  } catch (e) { log(`aktualizacja: błąd — ${e?.message || e}`); }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") { log(`Port ${PORT} jest zajęty — serwer już działa? Zamykam ten.`); process.exit(2); }
    log(`BŁĄD serwera: ${e.message}`); process.exit(1);
  });
  const background = await loadBackground(); // v6.76: przed pierwszym zapytaniem, żeby karta z autostartem nie zajęła miejsca skanera w tle
  server.listen(PORT, HOST, () => {
    log(`DirtDealFinder działa: http://localhost:${PORT}  (wersja ${readVersion().sha?.slice(0, 7) || "z dysku"})`);
    background?.resume(); // v6.76: skaner w tle wstaje razem z serwerem
    loadBot(); // v6.41: bot Discord łączy się sam, gdy jest włączony w ustawieniach (data/discord-bot.json)
    // v6.44: co minutę „żyję” + raport po przerwie (pierwsze sprawdzenie po 20 s — bot zdąży się połączyć)
    const wdTick = async () => { try { const wd = await loadWatchdog(); if (wd) await wd.tick(); } catch (e) { log(`watchdog: ${e?.message || e}`); } };
    setTimeout(wdTick, 20000); setInterval(wdTick, 60000);
    for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
      try { process.on(sig, async () => { try { const wd = await loadWatchdog(); await Promise.allSettled([wd?.shutdown(sig === "SIGINT" ? "zatrzymanie ręczne" : "zamykanie systemu"), backgroundPromise?.then((bg) => bg?.shutdown(6000))]); } finally { process.exit(0); } }); } catch {}
    }
    if (AUTO_UPDATE) { setTimeout(checkForUpdate, 15000); setInterval(checkForUpdate, UPDATE_EVERY_MS); }
  });
}
