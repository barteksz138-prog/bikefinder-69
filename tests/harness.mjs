import path from "node:path";
import { fileURLToPath } from "node:url";
// Playwright: zainstalowany normalnie ("playwright") albo w środowisku Claude (/opt/npm-tools)
const pw = await import("playwright").then(m => m.default || m).catch(() => import("/opt/npm-tools/node_modules/playwright/index.js").then(m => m.default || m));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const { chromium } = pw;
import fs from "node:fs";
import { astroPage } from "./strona-astro.mjs"; // v6.80: { astro: true } = nowa strona ogłoszenia

export const IMG = (n, set = "ab") => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/${set}/1234567${n}-1234-1234-1234-123456789abc?rule=$_57.JPG`;
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
export const card = (l) => `<article class="aditem" data-adid="${l.id}"><a href="/s-anzeige/x/${l.id}-${l.cat || 217}-1234">${esc(l.title)}</a><div class="aditem-main--top--left">${esc(l.loc || "10115 Berlin")}</div>${l.date ? `<div class="aditem-main--top--right"><i class="icon"></i> ${esc(l.date)}</div>` : ""}<h2>${esc(l.title)}</h2><p class="aditem-main--middle--description">${esc(l.desc || "Gepflegtes Bike")}</p><p class="aditem-main--middle--price-shipping--price">${l.price} €</p></article>`;
export const detailHtml = (d) => { if (d.astro) return astroPage({ ...d, photos: d.images ?? 2 }); const n = d.images ?? 2, set = d.imgSet || "ab"; const gal = Array.from({ length: Math.max(0, n - 1) }, (_, i) => `<div class="galleryimage-element"><img src="${IMG(i + 2, set)}"></div>`).join(""); return `<html><head>${n > 0 ? `<meta property="og:image" content="${IMG(1, set)}">` : ""}</head><body>${d.title ? `<h1 id="viewad-title">${esc(d.title)}</h1>` : ""}${d.seller ? `<div id="viewad-contact"><a href="/s-bestandsliste.html?userId=${d.seller}">Alle Anzeigen</a></div>` : ""}<div id="viewad-description-text">${esc(d.desc)}</div>${gal}${d.foreign ? `<section class="recommendations"><img src="${IMG(9)}"></section><img src="${IMG(8)}">` : ""}${d.price ? `<h2 id="viewad-price">${d.price} €</h2>` : ""}${d.deleted !== undefined ? `<script>var adState = { showPausedVeil: false, showDeletedVeil: ${d.deleted} };</script>` : ""}</body></html>`; }; // v6.55: deleted — znacznik „Gelöscht” ze strony ogłoszenia
// v6.1: ten sam odcisk treści co contentKey(l, false) w aplikacji (v6.10: adresy zdjęć w odcisku w postaci $_59) (tytuł + opis + zdjęcia ze strony ogłoszenia z detailHtml)
export const hashStr = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
export const normTitle = (t) => String(t || "").toLowerCase().replace(/^\s*(reserviert|gelöscht)\s*[•·|-]\s*/g, "").replace(/[^a-z0-9äöüß]+/g, " ").trim();
export const contentKeyOf = ({ title, desc, images = 2 }) => hashStr(`${normTitle(title)}||${String(desc).replace(/[ \t]+/g, " ").trim()}|${Array.from({ length: images }, (_, i) => IMG(i + 1).replace("$_57.JPG", "$_59.JPG")).join(",")}`);
export const analysisJson = (o = {}) => JSON.stringify({
  typ_roweru: "full", decyzja: "tak", niepewne_kategoria: null, cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 600, oplaca_sie: true,
  fakty: { rocznik: 2021, rocznik_zrodlo: "podany", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true },
  powod_decyzji: "test", krotki_opis: "Test", zdjecia: "Rama alu", ...o });
export const geminiResp = (text, extra = {}) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 9000, cachedContentTokenCount: 0, candidatesTokenCount: 800, thoughtsTokenCount: 0 }, ...extra });
export const groqResp = (typ) => ({ choices: [{ message: { content: `powód testowy\n${typ}` }, finish_reason: "stop" }] });

const html0 = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
// Czekania skrócone do 5 ms. v6.71: pierwsza minutowa przerwa między przeglądami trwa 400 ms — testy po „Cykl #1 zakończony” zmieniają dane („faza 2”)
// i pod obciążeniem drugi przegląd bywał szybszy od nich.
const appJs = fs.readFileSync(path.join(HERE, ".build/app.js"), "utf8").replace("const sleep = (ms) => new Promise((r) => setTimeout(r, ms));",
  "const sleep = (ms) => new Promise((r) => setTimeout(r, ms === 60000 && !window.__ddfPause ? (window.__ddfPause = 1, 400) : Math.min(ms, 5)));");
if (!appJs.includes("Math.min(ms, 5)")) throw new Error("sleep patch failed");
const html = html0.replace(/<script type="text\/babel"[^>]*>[\s\S]*?<\/script>/, () => `<script>${appJs}</script>`);
const shim = fs.readFileSync(path.join(HERE, "react-shim.js"), "utf8");

let browser;
// v6.2: adres app.localhost jest „bezpieczny” dla przeglądarki (jak https) — potrzebne do Web Locks (blokada jednej karty)
export const getBrowser = async () => (browser ||= await chromium.launch());
export const chromePath = () => chromium.executablePath(); // v6.76: ten sam Chromium do ukrytego okna
export const closeBrowser = async () => { if (browser) await browser.close(); };

// Odpowiedzi „świata” na zapytania skanera — wspólne dla openApp i tests/laptop.mjs (v6.75)
export async function scrapeReply(world, st, target) {
  if (target.includes("/s-anzeige/")) {
    const id = (target.match(/\/(\d{7,})(?:-|$)/) || [])[1]; // v6.4: także krótki adres /s-anzeige/<numer> (nocne sprawdzanie cen)
    st.detailCalls.push(id);
    const d = world.detail ? await world.detail(id, st) : { desc: "Sehr gepflegtes Bike, Fox 38, SRAM GX, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung." };
    if (d.status) return { status: d.status, body: d.body || "" };
    return { body: detailHtml(d.price === undefined && st.cardPrices[id] != null ? { ...d, price: st.cardPrices[id] } : d) }; // price: null → strona bez ceny
  }
  // v6.40: lista kategorii (tryb próbny) — osobny klucz „feed”, żeby nie mieszać się z licznikami wyszukiwań
  // v6.91: dział „Sport & Camping”: „feedsport” = lista, „sportold” = fraza z jednorazowego przeglądu starszych ogłoszeń
  const sport = target.match(/\/s-sport-camping\/anzeige:angebote\/(?:seite:\d+\/)?preis:\d+:\d+\/([^/]+\/k0)?c230\+sport_camping\.art_s:radsport$/);
  const feedKind = sport ? (sport[1] ? "sportold" : "feedsport") : /\/c217\+fahrraeder\.type_s:mountainbike$/.test(target) ? "feed" : /\/c217\+fahrraeder\.type_s:\(cross/.test(target) ? "feedroad"
    : /\/c217\+fahrraeder\.type_s:\(bmx/.test(target) ? "feeddirt" : /\/c217\+fahrraeder\.type_s:ebike$/.test(target) ? "feedebike" : null; // v6.48: + dirty, e-bike
  const key = feedKind || (/Trek%20Slash|Trek Slash/.test(target) ? "slash" : /Canyon%20Torque|Canyon Torque/.test(target) ? "torque" : "other");
  st.searchCalls[key] = (st.searchCalls[key] || 0) + 1;
  if (feedKind && !world.feed) return { body: "<html><body></body></html>" };
  const cards = await (feedKind ? world.feed(feedKind, st.searchCalls[key], st, decodeURIComponent(target)) : world.search(key, st.searchCalls[key], st, decodeURIComponent(target))); // v6.3: + adres wyszukiwania; v6.48: może być Promise (wolne wyszukiwanie)
  if (cards && cards.status) return { status: cards.status, headers: cards.headers, body: "" }; // v6.15: blokada wyszukiwania (np. 403)
  for (const c of cards) st.cardPrices[c.id] = c.price; // v5.14: strona ogłoszenia pokazuje tę samą cenę co karta (jak na prawdziwym Kleinanzeigen)
  return { body: `<html><body>${cards.map(card).join("")}</body></html>` };
}
export async function aiReply(world, st, body) {
  if (body.provider === "groq") { st.groqReqs.push(body); return { status: 200, json: world.groq ? world.groq(body, st) : groqResp("full") }; }
  if (body.provider === "photos") { // v6.90: pobranie zdjęć przed pytaniem do AI; world.photos(body, st) → { wanted, got } albo null, bez niego wszystkie są od razu
    (st.photoReqs ||= []).push(body);
    const n = Math.min(body.imageUrls.length, 8);
    const r = world.photos ? await world.photos(body, st) : { wanted: n, got: n };
    return r ? { status: 200, json: r } : { abort: true }; // null = serwer nie odpowiedział
  }
  // v6.91: osobne pytanie o model roweru ze zdjęć; world.model(body, st) → odpowiedź, bez niego „nie wiadomo” (starsze testy o to pytanie nie pytają)
  const isModel = /Modelu ani rocznika nie znamy/.test(body.messages?.[0]?.parts?.map(p => p.text || "").join("\n") || "");
  (isModel ? (st.modelReqs ||= []) : st.aiReqs).push(body);
  const r = isModel ? world.model ? await world.model(body, st) : geminiResp(JSON.stringify({ marka: null, model: null, pewnosc: 0 }), { imagesAttached: body.imageUrls?.length || 0 }) : await world.ai(body, st);
  if (r && r.__delay) await new Promise(res => setTimeout(res, r.__delay));
  return { status: (r && r.__status) || 200, json: r && r.__json !== undefined ? r.__json : r };
}
export const newState = () => ({ searchCalls: {}, aiReqs: [], discord: [], detailCalls: [], errors: [], groqReqs: [], cardPrices: {} });
// Strona z testowej kompilacji bez internetu: React z atrapy w środku; test → window.__DDF_TEST
export const pageHtml = (test) => { let n = 0; return html.replace(/<script src="https:\/\/cdnjs[^>]*><\/script>/g, () => n++ ? "" : `<script>${test ? `window.__DDF_TEST = ${JSON.stringify(test)};` : ""}</script><script>${shim}</script>`); };
export const testCfg = (cfg = {}) => ({ claudeKey: "sk-ant-test", discordWebhook: "https://discord.com/api/webhooks/1/x",
  uncertainWebhook: "https://discord.com/api/webhooks/2/y", selectedBikes: ["canyon_torque"], feedTrial: false, fastLane: false, giantV649: true, solV645: true, filterV655: true, verV655: true, verV657: true, verV660: true,
  nightCheckHour: (new Date().getHours() + 12) % 24, ...cfg }); // v6.55: noc zawsze „za 12 h” — testy uruchomione między 2:00 a 7:00 trafiały w prawdziwe nocne sprawdzanie i dawały fałszywe błędy // v6.49: giantV649 — bez jednorazowego zaznaczenia Giant // v6.48: fastLane — stare testy na dawnym cyklu // v6.45: solV645 — stare testy kolejki dostawców bez przestawienia CheapDev

// world: { search(bikeKey, n, st) -> [cards], detail(id, st) -> {desc, price?} | {status}, ai(body, st) -> json | {status, json}, discord(body, st) -> {ok,status,...} }
// v6.70: world.version(n, st) → odpowiedź /api/version (brak = 404, jak na Vercelu); world.page(html, n) → strona podana przy n-tym wejściu; test → window.__DDF_TEST od pierwszego wejścia
export async function openApp({ cfg = {}, ls = {}, world, keepContext, test }) {
  const b = await getBrowser();
  const ctx = keepContext || await b.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  const st = newState();
  page.on("pageerror", e => { st.errors.push(e.message); console.log("PAGEERROR", e.message); });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes("cdnjs") && url.includes("react") && !url.includes("react-dom")) return route.fulfill({ body: shim, contentType: "text/javascript" });
    if (url.includes("cdnjs")) return route.fulfill({ body: "", contentType: "text/javascript" });
    if (url === "http://app.localhost/") {
      const nav = req.isNavigationRequest(); if (nav) st.pageLoads = (st.pageLoads || 0) + 1;
      const r = world?.page ? await world.page(html, st.pageLoads, nav) : html; // v6.71: może czekać
      return route.fulfill(typeof r === "string" ? { body: r, contentType: "text/html" } : r);
    }
    if (/^http:\/\/app\.localhost\/api\/version(\?|$)/.test(url) && world?.version) {
      st.versionAsks = (st.versionAsks || 0) + 1; if (url.includes("odswiezam=1")) st.holds = (st.holds || 0) + 1; // v6.71: prośba o wstrzymanie restartu serwera
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(world.version(st.versionAsks, st)) });
    }
    if (url.startsWith("http://app.localhost/api/scrape")) {
      const r = await scrapeReply(world, st, decodeURIComponent(new URL(url).searchParams.get("url")));
      return route.fulfill({ status: r.status || 200, headers: r.headers, body: r.body, contentType: "text/html" });
    }
    if (url.startsWith("http://app.localhost/api/gemini")) {
      const r = await aiReply(world, st, JSON.parse(req.postData()));
      if (r.abort) return route.abort();
      return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.json) }).catch(() => {});
    }
    if (url.startsWith("http://app.localhost/api/siec")) { // v6.84: world.net(st) → czy jest internet; bez niego 404, jak na Vercelu i starszym serwerze
      if (!world?.net) return route.fulfill({ status: 404, body: "" });
      st.netAsks = (st.netAsks || 0) + 1;
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, net: world.net(st) }) }).catch(() => {});
    }
    if (url.startsWith("http://app.localhost/api/skaner")) { // v6.75: world.scanner = moduł blokady, wspólny dla kilku okien; bez niego 404, jak na Vercelu i starszym serwerze. world.scannerDown() = serwer nie odpowiada
      if (!world?.scanner) return route.fulfill({ status: 404, body: "" });
      if (world.scannerDown?.()) return route.abort();
      const q = new URL(url).searchParams, b = req.method() === "POST" ? JSON.parse(req.postData()) : null;
      if (world.scannerFail?.(b)) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Moduł blokady niedostępny." }) });
      if (b) (st.scannerCalls ||= []).push(b);
      const r = b ? world.scanner[b.action](b) : world.scanner.view({ id: q.get("okno"), profile: q.get("profil"), have: Number(q.get("mam")) || 0, watch: q.get("patrze") === "1" });
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(r) }).catch(() => {});
    }
    if (url.startsWith("http://app.localhost/api/heartbeat")) { // v6.44: znak życia skanera dla serwera (powiadomienie „skaner stoi”)
      (st.heartbeats ||= []).push(JSON.parse(req.postData() || "{}"));
      return route.fulfill({ contentType: "application/json", body: "{\"ok\":true}" });
    }
    if (url.startsWith("http://app.localhost/api/backup")) { // v6.55: codzienna kopia pamięci (włączana w teście przez window.__DDF_FORCE_BACKUP)
      if (req.method() === "POST") { (st.backups ||= []).push(JSON.parse(req.postData())); return route.fulfill({ status: world.backupStatus || 200, contentType: "application/json", body: JSON.stringify(world.backupStatus ? { ok: false, error: "test" } : { ok: true, name: "pamiec-2026-12-22.json", size: 2097152 }) }); }
      const name = new URL(url).searchParams.get("name");
      return route.fulfill({ contentType: "application/json", body: name ? JSON.stringify(world.backup || {}) : JSON.stringify({ ok: true, files: world.backup ? [{ name: "pamiec-2026-12-21.json", day: "2026-12-21", size: 1000 }] : [] }) });
    }
    if (url.startsWith("http://app.localhost/api/reply-wait")) { // v6.64: tłumacz rozmowy — world.replyJob(n, st) → zlecenie, null (nikt nie prosi) albo brak funkcji = stary serwer (404)
      if (!world.replyJob) return route.fulfill({ status: 404, body: "" });
      st.replyWaits = (st.replyWaits || 0) + 1;
      const job = await world.replyJob(st.replyWaits, st);
      if (!job) await new Promise(res => setTimeout(res, 1500));
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, job: job || null }) }).catch(() => {});
    }
    if (url.startsWith("http://app.localhost/api/discord")) {
      const body = JSON.parse(req.postData());
      st.discord.push(body);
      const r = world.discord ? world.discord(body, st) : { ok: true, status: 204, retryAfter: null, error: null };
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(r) });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  const fullCfg = testCfg(cfg);
  if (!keepContext) {
    await page.addInitScript(({ c, extra }) => {
      if (!sessionStorage.getItem("__init")) {
        sessionStorage.setItem("__init", "1");
        localStorage.clear();
        localStorage.setItem("ddf_cfg", JSON.stringify(c));
        for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      }
    }, { c: fullCfg, extra: ls });
  }
  if (test) await page.addInitScript((t) => { window.__DDF_TEST = t; }, test);
  await page.goto("http://app.localhost/");
  await page.waitForTimeout(300);
  return pageApi({ page, st, ctx, keepContext });
}
// Obsługa otwartej karty skanera
export function pageApi({ page, st, ctx, keepContext }) {
  const api = {
    page, st, ctx,
    text: () => page.evaluate(() => document.body?.innerText || "").catch((e) => { if (/context was destroyed|navigat/i.test(e.message)) return ""; throw e; }), // v6.75: karta może się właśnie odświeżać
    logs: async () => (await api.text()).split("\n").filter(l => /^\d{1,2}:\d{2}:\d{2} /.test(l)),
    start: async () => { await page.getByRole("button", { name: /Start — skanuj/ }).click(); },
    stop: async () => { await page.getByRole("button", { name: "⏹ Stop", exact: true }).click(); },
    waitLog: async (re, timeout = 15000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const l = await api.logs();
        const hit = l.find(x => re.test(x));
        if (hit) return hit;
        await page.waitForTimeout(100);
      }
      throw new Error("timeout waiting for log " + re);
    },
    countLogs: async (re) => (await api.logs()).filter(x => re.test(x)).length,
    waitUntil: async (fn, timeout = 15000, label = "condition") => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) { if (await fn()) return true; await page.waitForTimeout(100); }
      throw new Error("timeout waiting for " + label);
    },
    waitStopped: async (timeout = 15000) => api.waitLog(/⏹ Zatrzymano/, timeout),
    ls: (k) => page.evaluate((k) => localStorage.getItem(k), k),
    // v6.3: analizy idą w tle — czekamy, aż kolejka będzie pusta i wykonawca AI nic nie robi
    waitQueueEmpty: async (timeout = 20000) => api.waitUntil(async () => {
      const p = JSON.parse((await page.evaluate(() => localStorage.getItem("ddf_pending"))) || "[]");
      return p.length === 0 && !(await page.evaluate(() => !!document.querySelector("[data-testid=ai-status]")));
    }, timeout, "pusta kolejka analiz"),
    close: async () => { await page.close(); if (!keepContext) await ctx.close(); },
  };
  return api;
}
