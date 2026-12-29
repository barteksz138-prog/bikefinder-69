// v6.41: bot Discord uruchamiany przez server.mjs na laptopie (przeróbka PR #48 z Vercela).
// Zamiast publicznego adresu „Interactions Endpoint” bot łączy się z Discordem przez Gateway (stałe połączenie WebSocket
// wychodzące z laptopa), więc kliknięcia przycisków i /panel docierają bez publicznego adresu. Ustawienia (token, serwer,
// kanały) przychodzą z karty skanera (akcja „config”) i są zapisywane w data/discord-bot.json — nigdy w repozytorium.
import fs from "node:fs";
import path from "node:path";
import { DISCORD_API, NO_MENTIONS, buttonRow, correctionButton, evaluationMessage, makeEvaluation } from "./discord-bot.mjs";
import { interactionResponse } from "./discord-interactions.mjs";
import { fileReviewStore, memoryJobs } from "./discord-store.mjs";
import { createStats, STAT_KINDS } from "./discord-stats.mjs";
import { snapshotListing } from "./listing-snapshot.mjs";
import { componentsFor, createDeals } from "./deals.mjs";
import { createCarriers } from "./carriers.mjs";
import { TEXT_MAX, checkReply, createReplies, redact } from "./reply.mjs";
import { createStock } from "./stock.mjs";
import { createPatterns } from "./patterns.mjs";
import { checkOlx, olxJob } from "./olx.mjs";
import { createMarket } from "./market.mjs";
import { MARKET_COMMAND } from "./market-interactions.mjs";
import { SCANNER_COMMAND } from "./scanner-interactions.mjs";
import { NOTIFY, createNotify } from "./notify.mjs";
import { createSpend } from "./spend.mjs";

const SNOWFLAKE = /^\d{17,20}$/;
const UUID = /^[\da-f-]{36}$/i;
const TRY_MODEL_RE = /^(?:(?:gpt|claude|gemini|grok|glm|kimi|minimax|mimo|hy4|nemotron|deepseek)-|qwen\d)[a-z0-9.-]{1,40}$/; // v6.81: katalog CheapDev
const TRY_TEXT_MAX = 200000; // v6.85: mieści całe polecenie weryfikacji okazji (było 4000 znaków), żeby porównać na nim modele
const checkTry = (t) => {
  const images = Array.isArray(t?.images) ? t.images.filter((u) => typeof u === "string" && AD_PHOTO_RE.test(u)).slice(0, 8) : [], tekst = typeof t?.tekst === "string" ? t.tekst.trim().slice(0, TRY_TEXT_MAX) : "";
  if (!images.length || !tekst || !TRY_MODEL_RE.test(t.model || "")) return null;
  const kadry = (Array.isArray(t.kadry) ? t.kadry.slice(0, 8) : []).filter((k) => Array.isArray(k) && k.length === 5 && k.every(Number.isFinite) && images[k[0] - 1] && k[1] >= 0 && k[2] >= 0 && k[3] > 0.01 && k[4] > 0.01 && k[1] + k[3] <= 1.001 && k[2] + k[4] <= 1.001);
  return { images, tekst, model: t.model, poziom: ["low", "medium", "high"].includes(t.poziom) ? t.poziom : "low", ...(kadry.length ? { kadry, szer: Math.min(1600, Math.max(200, Number(t.szer) || 1000)), ...(t.kolaz === true ? { kolaz: true } : {}) } : {}), ...(t.format === "openai" ? { format: "openai" } : {}) };
};
const AD_PHOTO_RE = /^https:\/\/img\.kleinanzeigen\.de\/api\/v1\/prod-ads\/images\/[\w-]+\/[\w-]+(?:\?rule=[$\w.]+)?$/; // v6.78: zdjęcia z ogłoszeń
const CHANNEL_KEYS = ["deal", "road", "near", "uncertain", "status", "feedback"];
const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

export const PANEL_COMMAND = { name: "panel", description: "Wyświetl panel Bike Finder 69 w tym kanale", type: 1, default_member_permissions: "32" };
// v6.46 (prośba z Discorda): /ustaw kanal — kanał statystyk dnia albo kanał-licznik (nazwa zmienia się sama)
export const USTAW_COMMAND = {
  name: "ustaw", description: "Ustawienia Bike Finder 69", type: 1, default_member_permissions: "32",
  options: [{
    type: 1, name: "kanaly", description: "Załóż osobny kanał dla każdego rodzaju powiadomienia", // v6.90
  }, {
    type: 1, name: "kanal", description: "Ustaw kanał powiadomienia, statystyk albo licznika",
    options: [
      { type: 3, name: "rodzaj", description: "Do czego ma służyć kanał", required: true,
        choices: [...Object.entries(NOTIFY).map(([value, k]) => ({ name: `${k.icon} ${k.label}`, value })), ...Object.entries(STAT_KINDS).map(([value, name]) => ({ name: name[0].toUpperCase() + name.slice(1), value }))] },
      { type: 7, name: "kanal", description: "Kanał (domyślnie ten, w którym piszesz)", required: false },
    ],
  }, {
    // v6.61: kto poza osobami z „Zarządzanie serwerem” może zmieniać statusy okazji
    type: 1, name: "osoba", description: "Kto może klikać „Biorę”, „Kupiłem” i resztę przycisków pod okazjami",
    options: [
      { type: 6, name: "kto", description: "Osoba", required: true },
      { type: 5, name: "moze", description: "Może klikać? (domyślnie tak)", required: false },
    ],
  }],
};
// v6.61: przewoźnicy z Niemiec
export const TRANSPORT_COMMAND = {
  name: "transport", description: "Znajdź przewoźnika roweru z Niemiec", type: 1,
  options: [
    { type: 3, name: "skad", description: "Kod pocztowy i miasto odbioru, np. 74906 Bad Rappenau", required: true, max_length: 80 },
    { type: 3, name: "dokad", description: "Dokąd (domyślnie miejscowość z Ustawień skanera)", required: false, max_length: 60 },
  ],
};
export const CARRIERS_COMMAND = { name: "przewoznicy", description: "Lista przewoźników: dodaj, popraw, usuń", type: 1 };
// v6.64: które rowery da się zabrać jednym kursem
export const PICKUPS_COMMAND = { name: "odbiory", description: "Rowery, które leżą blisko siebie i mogą jechać jednym kursem", type: 1 };

// v6.67: kupione rowery — daty, koszty, zysk
export const STOCK_COMMAND = { name: "magazyn", description: "Kupione rowery: co stoi, co wystawione, ile zarobiły", type: 1 };

export const cleanConfig = (raw = {}) => {
  const c = { on: raw.on === true, token: String(raw.token || "").trim(), guild: String(raw.guild || "").trim() };
  for (const k of CHANNEL_KEYS) c[k] = String(raw[k] || "").trim();
  return c;
};
export const channelsOf = (c) => ({
  deal: c.deal || null,
  road: c.road || c.deal || null,
  near: c.near || null,
  uncertain: c.uncertain || null,
  status: c.status || c.deal || null,
});
// Błędy ustawień — po polsku, do pokazania w skanerze
export const configProblems = (c) => {
  const p = [];
  if (!c.token || c.token.length < 50) p.push("token bota");
  if (!SNOWFLAKE.test(c.guild)) p.push("ID serwera");
  if (!SNOWFLAKE.test(c.deal)) p.push("ID kanału okazji");
  for (const k of ["road", "near", "uncertain", "status", "feedback"]) if (c[k] && !SNOWFLAKE.test(c[k])) p.push(`ID kanału „${k}”`);
  return p;
};

export function createDiscordService({ dataDir, log = () => {}, fetchImpl = (...a) => fetch(...a), WebSocketImpl = globalThis.WebSocket, now = Date.now, jobs = memoryJobs(), statsTickMs = 60000, scrape = null, scanner = null, background = null, hours = null, dealsGapMs = 4000, replies = createReplies({ now }) } = {}) {
  const cfgFile = path.join(dataDir, "discord-bot.json");
  let cfg = cleanConfig((() => { try { return JSON.parse(fs.readFileSync(cfgFile, "utf8")); } catch { return {}; } })());
  const store = fileReviewStore(dataDir);
  const state = { connected: false, ready: false, applicationId: null, user: null, error: null, ws: null, seq: null, hb: null, retry: 0, timer: null, stopped: false, generation: 0 };

  const rest = async (method, route, body, extra = {}) => fetchImpl(DISCORD_API + route, {
    method,
    headers: { Authorization: "Bot " + cfg.token, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
    body: body == null ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(extra.timeout || 10000),
  });

  // Wiadomości przez token interakcji; przy limicie Discorda (429) jedna powtórka po czasie, który sam poda
  const interactionUrl = (i) => `${DISCORD_API}/webhooks/${encodeURIComponent(i.application_id)}/${encodeURIComponent(i.token)}`;
  const webhookCall = async (method, url, body) => {
    for (let again = true; ; again = false) {
      const r = await fetchImpl(url, { method, headers: body instanceof FormData ? {} : { "Content-Type": "application/json" }, body: body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
      if (r.status !== 429 || !again) return r;
      const s = Number((await r.json().catch(() => null))?.retry_after);
      if (!(s >= 0 && s <= 15)) return r;
      await new Promise((ok) => setTimeout(ok, s * 1000 + 100));
    }
  };
  // Edycja odpowiedzi na interakcję (wynik „Sprawdź rower”, plik z uwagami) — bez tokenu bota, token interakcji wystarcza
  const editReply = async (interaction, result) => {
    const { file, ...data } = result;
    const payload = { allowed_mentions: NO_MENTIONS, ...data };
    let body = payload;
    if (file) {
      payload.attachments = [{ id: 0, filename: file.name }];
      body = new FormData();
      body.set("payload_json", JSON.stringify(payload));
      body.set("files[0]", new Blob([file.text], { type: file.type || "application/json" }), file.name);
    }
    const r = await webhookCall("PATCH", `${interactionUrl(interaction)}/messages/@original`, body);
    if (!r.ok) log(`discord-bot: odpowiedź na interakcję nie przeszła (HTTP ${r.status})`);
    return r.ok;
  };

  // v6.90: na priv wszystko widzi tylko ta osoba, więc odpowiedzi zostają w rozmowie, zamiast znikać (64 = „widoczne tylko dla Ciebie”)
  const shown = (interaction, data) => (interaction.guild_id || !data?.flags ? data : { ...data, flags: data.flags & ~64 });
  // v6.64: druga wiadomość tylko dla klikającego (np. sam niemiecki tekst do skopiowania na telefonie)
  const followUp = async (interaction, data) => {
    const r = await webhookCall("POST", interactionUrl(interaction), shown(interaction, { allowed_mentions: NO_MENTIONS, flags: 64, ...data }));
    if (!r.ok) log(`discord-bot: druga wiadomość nie przeszła (HTTP ${r.status})`);
  };

  const env = () => ({ DISCORD_GUILD_ID: cfg.guild, DISCORD_FEEDBACK_CHANNEL_ID: cfg.feedback });

  // v6.46: statystyki dnia (embed + kanały-liczniki)
  const stats = createStats({ dataDir, rest: (m, r, b) => rest(m, r, b), log, now });
  const statsTimer = statsTickMs > 0 ? setInterval(() => { if (state.ready) stats.tick(); }, statsTickMs) : null;
  statsTimer?.unref?.();
  // v6.61: karta okazji (statusy, przypomnienia, czy ogłoszenie wisi) i lista przewoźników — stan w data/
  const spend = createSpend({ dataDir, rest: (m, r, b) => rest(m, r, b), fetchImpl, log, now, channel: () => notify.get("spend") }); // v6.96: wydatki na API
  const notify = createNotify({ dataDir, rest: (m, r, b) => rest(m, r, b), log, panels: { spend }, guild: () => cfg.guild, base: () => ({ deal: cfg.deal, near: cfg.near }) }); // v6.90: osobne kanały powiadomień
  const stock = createStock({ dataDir, rest: (m, r, b) => rest(m, r, b), log, now, notify, defaultChannel: () => cfg.deal, dealOf: (lid) => deals.get(lid), boughtDeals: () => deals.bought() }); // v6.67: magazyn
  const deals = createDeals({ dataDir, rest: (m, r, b) => rest(m, r, b), scrape, log, now, notify, guild: () => cfg.guild, gapMs: dealsGapMs, onChange: (rec) => { stock.syncDeal(rec); void patterns.add(rec); } });
  const patterns = createPatterns({ dataDir, deals, fetchImpl, log, now }); // v6.67: opis i zdjęcia branych i kupionych rowerów
  stock.ready(); // wczytuje magazyn i dopisuje rowery kupione wcześniej
  const carriers = createCarriers({ dataDir, log, now });
  // v6.72: własny zapis rynku fulli na OLX (wyłączony, dopóki właściciel nie włączy go w /rynek); powiadomienia tylko o przerwach w czytaniu
  const market = createMarket({ dataDir, fetchImpl, log, now, notify: async (content) => { if (cfg.on) await bridge({ action: "publish", category: "status", payload: { content } }); } });
  const dealsTimer = statsTickMs > 0 ? setInterval(() => { void market.tick(); stock.flush(); if (state.ready) { void deals.tick(); void stock.tick(); void spend.tick(); } }, statsTickMs) : null;
  dealsTimer?.unref?.();
  // v6.46: migawka ogłoszenia przy uwadze „Popraw ocenę” — pełny opis i zdjęcia (w tle, nie blokuje odpowiedzi)
  const snapshotFor = async (corr) => {
    try {
      const url = corr.evaluation?.url;
      if (!url) return;
      const listing = await snapshotListing({ url, dir: path.join(dataDir, "uwagi-zdjecia", String(corr.id)), fetchImpl });
      await store.updateCorrection(corr.id, { listing });
    } catch (e) { log(`discord-bot: migawka ogłoszenia nie powiodła się — ${e?.message || e}`); }
  };

  // v6.68: ogłoszenie na OLX — co bot wie o rowerze (ocena z alertu, zapisany niemiecki opis) i kolejka do karty skanera
  const ads = {
    alive: () => replies.alive(), ask: (job, who) => replies.ask(job, who),
    ebike: (b) => Boolean(b.lid && deals.get(b.lid)?.ebike),
    async facts(b) {
      const rec = b.lid ? deals.get(b.lid) : null, seen = b.lid ? patterns.list().find((x) => x.lid === b.lid) : null;
      return { rec, evaluation: rec?.evaluationId ? await store.evaluation(rec.evaluationId) : null, desc: seen?.listing?.desc || null };
    },
  };

  // Próba polecenia dla AI bez Discorda (POST /api/proba z karty skanera): ta sama kolejka, polecenie i model, nic nie zapisuje. Do sprawdzania po zmianie
  // modelu albo polecenia. { olx: { title, details, desc, form } } = ogłoszenie zmyślonego roweru, { rozmowa: { text, want, title, price, offer, pay } } = tłumacz,
  // { zdjecia: { pytanie: "amortyzator", images: [adresy] } } (v6.78) = krótkie pytanie sprzed weryfikacji okazji, na zdjęciach z ogłoszenia;
  // pytanie: "widelec" (v6.82) = osobne pytanie o widelec dirta, tym samym modelem co przy okazjach (zwraca też „werdykt” i „opis”);
  // zamiast „pytanie” może być własny „tekst”, a do tego „poziom” myślenia i rola: "an" = model analizy (v6.79, do porównywania wersji pytania).
  // { zdjecia: { proby: [{ images, tekst, model, poziom, kadry, kolaz, szer, format }] } } (v6.81) = do 8 prób naraz wybranymi modelami z katalogu CheapDev;
  // kadry: [[numer zdjęcia, x, y, szerokość, wysokość]] w ułamkach kadru — wycięte i powiększone w przeglądarce.
  const tryOut = async ({ olx = null, rozmowa = null, zdjecia = null } = {}) => {
    const own = typeof zdjecia?.tekst === "string" ? zdjecia.tekst.trim().slice(0, 4000) : "";
    const images = (own || ["amortyzator", "widelec"].includes(zdjecia?.pytanie)) && Array.isArray(zdjecia.images) ? zdjecia.images.filter((u) => typeof u === "string" && AD_PHOTO_RE.test(u)).slice(0, 8) : [];
    const tries = (Array.isArray(zdjecia?.proby) ? zdjecia.proby.slice(0, 8) : []).map(checkTry).filter(Boolean);
    if (!olx?.title && !rozmowa?.text && !images.length && !tries.length) return { ok: false, error: "Podaj rower albo wiadomość." };
    if (!replies.alive()) return { ok: false, error: "Karta skanera nie odpowiada." };
    if (tries.length) { const got = await replies.ask({ kind: "zdjecia", proby: tries }); return got.error ? { ok: false, error: got.error } : { ok: true, ...got.reply }; }
    if (images.length) {
      const got = await replies.ask({ kind: "zdjecia", pytanie: own ? "próba" : zdjecia.pytanie, images, ...(own ? { tekst: own } : {}), ...(["medium", "high"].includes(zdjecia.poziom) ? { poziom: zdjecia.poziom } : {}), ...(zdjecia.rola === "an" ? { rola: "an" } : {}) });
      return got.error ? { ok: false, error: got.error } : { ok: true, ...got.reply };
    }
    if (olx) {
      const job = olxJob({ b: { id: "proba", title: String(olx.title) }, evaluation: { details: olx.details || {} }, desc: olx.desc, form: olx.form || {} }), got = await replies.ask(job);
      return got.error ? { ok: false, error: got.error } : { ok: true, raw: got.reply, ad: checkOlx(got.reply, job, now()) };
    }
    const { want = "", title = "", price = null, offer = null, pay = "instant" } = rozmowa, text = String(rozmowa.text).slice(0, TEXT_MAX), safe = redact(text);
    const got = await replies.ask({ text: safe.text, want: redact(want, safe.map).text, pay, deal: title ? { title: redact(title).text, price, offer } : null });
    return got.error ? { ok: false, error: got.error } : { ok: true, raw: got.reply, res: checkReply(got.reply, { text, want, map: safe.map, known: [price, offer].filter(Number.isFinite), pay }) };
  };

  // Obsługa jednej interakcji (z Gateway albo z testu)
  const handleInteraction = async (interaction) => {
    let deferred = null;
    const later = []; // v6.61: praca po odpowiedzi (np. zmiana wiadomości z okazją) — na samą odpowiedź Discord daje 3 s
    const response = interactionResponse(interaction, {
      env: env(), store, deals, carriers, replies, stock, now, ads, market, scanner, background, hours, notify, spend, after: (fn) => later.push(fn), follow: (data) => later.push(() => followUp(interaction, data)),
      queueCheck: (listing) => jobs.enqueue(listing, interaction),
      setStatsChannel: (kind, ch) => stats.setChannel(kind, ch),
      onCorrection: (corr) => { void snapshotFor(corr); },
      defer(work) { deferred = work; return { type: 5, data: { flags: 64 } }; },
    });
    // v6.90: gdy odpowiedź nie dojdzie (brak sieci, limit czasu), status jest już zapisany, więc praca po odpowiedzi (karta na kanale i na priv) i tak idzie
    const r = await fetchImpl(`${DISCORD_API}/interactions/${interaction.id}/${interaction.token}/callback`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(response.data ? { ...response, data: shown(interaction, response.data) } : response), signal: AbortSignal.timeout(10000),
    }).catch((e) => ({ ok: false, status: e?.message || e }));
    if (!r.ok) log(`discord-bot: odpowiedź na kliknięcie odrzucona (HTTP ${r.status})`);
    const runLater = async () => { while (later.length) { const fn = later.shift(); try { await fn(); } catch (e) { log(`discord-bot: zmiana wiadomości — ${e?.message || e}`); } } };
    await runLater();
    if (!r.ok) return;
    if (deferred) {
      let result;
      try { result = await deferred(); } catch (e) { log(`discord-bot: akcja nie powiodła się — ${e?.message || e}`); result = { content: "Nie udało się wykonać tej akcji. Spróbuj ponownie później." }; }
      const { follow, ...main } = result;
      try { if (await editReply(interaction, main)) for (const x of [follow].flat().filter(Boolean)) await followUp(interaction, x); } // bez polskiego wyjaśnienia i ostrzeżeń nie wysyłam samego niemieckiego tekstu
       catch (e) { log(`discord-bot: nie dostarczono odpowiedzi — ${e?.message || e}`); }
      await runLater(); // praca zlecona dopiero w trakcie (np. nowy status po wklejeniu odpowiedzi)
    }
  };

  const registerCommand = async () => {
    try {
      const r = await rest("PUT", `/applications/${state.applicationId}/guilds/${cfg.guild}/commands`, [PANEL_COMMAND, USTAW_COMMAND, TRANSPORT_COMMAND, CARRIERS_COMMAND, PICKUPS_COMMAND, STOCK_COMMAND, MARKET_COMMAND, SCANNER_COMMAND]);
      if (!r.ok) log(`discord-bot: rejestracja /panel — HTTP ${r.status}`);
    } catch (e) { log(`discord-bot: rejestracja /panel — ${e?.message || e}`); }
  };

  // ── Gateway ──
  const stopSocket = () => {
    clearInterval(state.hb); state.hb = null;
    clearTimeout(state.timer); state.timer = null;
    const ws = state.ws; state.ws = null;
    state.generation++; // stare połączenie nie wywoła już ponownego łączenia
    state.connected = false; state.ready = false;
    if (ws) { try { ws.close(1000); } catch {} }
  };
  const scheduleReconnect = (why) => {
    if (state.stopped || !cfg.on) return;
    const delay = Math.min(60000, 5000 * 2 ** Math.min(state.retry++, 4));
    log(`discord-bot: rozłączono (${why}) — ponowne połączenie za ${Math.round(delay / 1000)} s`);
    clearTimeout(state.timer);
    state.timer = setTimeout(connect, delay);
  };
  const connect = () => {
    stopSocket();
    if (state.stopped || !cfg.on || configProblems(cfg).length) return;
    if (typeof WebSocketImpl !== "function") { state.error = "Node.js bez WebSocket — zainstaluj aktualny Node.js LTS (22 lub nowszy)"; log(`discord-bot: ${state.error}`); return; }
    const gen = ++state.generation;
    const ws = new WebSocketImpl(GATEWAY_URL);
    state.ws = ws;
    const send = (obj) => { try { ws.send(JSON.stringify(obj)); } catch {} };
    ws.onmessage = (ev) => {
      if (gen !== state.generation) return;
      let msg; try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString("utf8")); } catch { return; }
      if (msg.s != null) state.seq = msg.s;
      if (msg.op === 10) {
        const every = msg.d?.heartbeat_interval || 41250;
        clearInterval(state.hb);
        state.hb = setInterval(() => send({ op: 1, d: state.seq }), every);
        send({ op: 2, d: { token: cfg.token, intents: 1, properties: { os: "windows", browser: "bikefinder69", device: "bikefinder69" } } });
        state.connected = true;
      } else if (msg.op === 1) send({ op: 1, d: state.seq });
      else if (msg.op === 7 || msg.op === 9) { stopSocket(); scheduleReconnect(msg.op === 7 ? "Discord poprosił o ponowne połączenie" : "sesja wygasła"); }
      else if (msg.op === 0 && msg.t === "READY") {
        state.ready = true; state.retry = 0; state.error = null;
        state.applicationId = msg.d?.application?.id || state.applicationId;
        state.user = msg.d?.user?.username || null;
        log(`discord-bot: połączono jako ${state.user || "?"}`);
        registerCommand();
      } else if (msg.op === 0 && msg.t === "INTERACTION_CREATE") {
        handleInteraction(msg.d).catch(e => log(`discord-bot: błąd interakcji — ${e?.message || e}`));
      }
    };
    ws.onclose = (ev) => {
      if (gen !== state.generation) return;
      clearInterval(state.hb); state.hb = null;
      state.connected = false; state.ready = false;
      if (ev?.code === 4004) { state.error = "Discord odrzucił token bota (4004) — sprawdź token w Ustawieniach"; log(`discord-bot: ${state.error}`); return; }
      if (ev?.code === 4014 || ev?.code === 4013) { state.error = `Discord odrzucił połączenie (${ev.code})`; log(`discord-bot: ${state.error}`); return; }
      scheduleReconnect(`kod ${ev?.code ?? "?"}`);
    };
    ws.onerror = () => {};
  };

  const applyConfig = (raw) => {
    const next = cleanConfig(raw);
    const changed = JSON.stringify(next) !== JSON.stringify(cfg);
    if (!changed) return false;
    const reconnect = next.token !== cfg.token || next.on !== cfg.on || next.guild !== cfg.guild;
    cfg = next;
    try { fs.writeFileSync(cfgFile, JSON.stringify(cfg)); } catch (e) { log(`discord-bot: nie zapisano ustawień — ${e.message}`); }
    if (reconnect) { state.error = null; state.retry = 0; if (cfg.on) connect(); else stopSocket(); }
    return true;
  };

  // v6.61: pod okazją i „na granicy” — przyciski statusu i transportu; pozostałe wiadomości jak dotąd tylko „Popraw ocenę”
  const displayPayload = (raw, evaluation, noticeId, deal = null) => {
    const content = typeof raw?.content === "string" ? raw.content.slice(0, 2000) : undefined;
    const embeds = Array.isArray(raw?.embeds) ? raw.embeds.slice(0, 1) : undefined;
    return {
      ...(content || embeds?.length ? { content, embeds } : evaluation ? evaluationMessage(evaluation) : {}),
      allowed_mentions: NO_MENTIONS,
      ...(evaluation ? { components: deal ? componentsFor(deal) : [buttonRow(correctionButton(evaluation.evaluationId))] } : {}),
      ...(typeof noticeId === "string" && /^[\da-z-]{1,25}$/i.test(noticeId) ? { nonce: noticeId, enforce_nonce: true } : {}),
    };
  };

  // Akcje skanera (POST /api/discord-bridge): config, publish, record, claim, complete
  const bridge = async (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body).length > 60_000) return [400, { ok: false, status: 400, error: "Niepoprawne dane skanera." }];
    if (body.action === "config") {
      if (body.setup) applyConfig(body.setup);
      if (body.buyer && typeof body.buyer === "object") { deals.setBuyer(body.buyer); stock.setRate(body.buyer.rate); } // v6.61: jak płacę, dokąd przywożą, podpis
      const problems = configProblems(cfg);
      if (!cfg.on) return [200, { ok: false, status: 503, error: "Bot Discord wyłączony w Ustawieniach." }];
      if (problems.length) return [200, { ok: false, status: 503, error: `Uzupełnij w Ustawieniach: ${problems.join(", ")}.` }];
      if (!state.ws && !state.error) connect();
      return [200, { ok: true, channels: { near: SNOWFLAKE.test(cfg.near), uncertain: SNOWFLAKE.test(cfg.uncertain) }, connected: state.ready, user: state.user, error: state.error }];
    }
    if (!cfg.on || configProblems(cfg).length) return [200, { ok: false, status: 503, error: "Bot Discord nie jest skonfigurowany." }];
    // v6.64: tłumacz — karta skanera bierze zlecenie z /api/reply-wait (server.mjs), pyta AI i tu oddaje wynik
    if (body.action === "reply-done") {
      if (!UUID.test(body.id ?? "") || !UUID.test(body.lease ?? "")) return [400, { ok: false, status: 400, error: "Niepoprawne zlecenie." }];
      const ok = replies.done(body.id, body.lease, body.reply && typeof body.reply === "object" ? { reply: body.reply } : { error: String(body.error || "AI nie odpowiedziała.").slice(0, 300) });
      return ok ? [200, { ok: true }] : [409, { ok: false, status: 409, error: "Zlecenie wygasło." }];
    }
    try {
      if (body.action === "claim") return [200, { ok: true, job: await jobs.claim() }];
      if (body.action === "complete") {
        if (!UUID.test(body.id ?? "") || !UUID.test(body.lease ?? "")) return [400, { ok: false, status: 400, error: "Niepoprawne zlecenie." }];
        const job = await jobs.accepted(body.id, body.lease);
        if (!job) return [409, { ok: false, status: 409, error: "Zlecenie wygasło." }];
        let result;
        if (body.evaluation) {
          const evaluation = makeEvaluation({ ...body.evaluation, url: job.listing.url });
          await store.recordEvaluation(evaluation);
          result = evaluationMessage(evaluation);
        } else result = { content: String(body.error || "Ocena się nie powiodła.").slice(0, 400), allowed_mentions: NO_MENTIONS };
        try { await editReply({ application_id: job.applicationId, token: job.token }, result); } finally { await jobs.finish(job); }
        return [200, { ok: true }];
      }
      if (body.action === "record") { await store.recordEvaluation(makeEvaluation(body.evaluation)); return [200, { ok: true }]; }
      if (body.action === "stats") return [200, await stats.update(body)]; // v6.46
      if (body.action === "channels") { // v6.90: osobne kanały powiadomień (Ustawienia → Discord)
        const made = body.op === "create" ? await notify.create() : null;
        return [200, { ok: !made || made.ok, status: 200, channels: notify.list().filter((k) => k.auto || k.channel), ...(made ? { made: made.made, found: made.found, failed: made.failed, error: made.error || (made.ok ? null : made.failed.map((f) => `${NOTIFY[f.kind].label}: ${f.error}`).join("; ")) } : {}) }];
      }
      const channels = channelsOf(cfg);
      if (body.action !== "publish" || !Object.hasOwn(channels, body.category)) return [400, { ok: false, status: 400, error: "Nieznana akcja." }];
      const destination = channels[body.category];
      if (!SNOWFLAKE.test(destination ?? "")) return [200, { ok: false, status: 503, error: "Brak skonfigurowanego kanału." }];
      const evaluation = body.category === "status" || body.test === true ? null : makeEvaluation(body.evaluation);
      if (evaluation) await store.recordEvaluation(evaluation);
      // v6.61: okazja albo „na granicy” → karta z przyciskami; numer wiadomości zapisujemy, żeby bot mógł ją później zmieniać
      const isDeal = evaluation && ["deal", "near", "road"].includes(body.category) && ["approved", "near"].includes(evaluation.verdict);
      const known = isDeal ? deals.get(evaluation.listingId) : null;
      const card = isDeal ? { ...(known && known.status !== "lost" ? { status: known.status, transport: known.transport } : {}), lid: evaluation.listingId, evaluationId: evaluation.evaluationId, embed: Array.isArray(body.payload?.embeds) ? body.payload.embeds[0] : null, content: body.payload?.content || null, faults: body.deal?.faults } : null; // embed i content: czy jest wiadomość do skopiowania
      const sent = displayPayload(body.payload, evaluation, body.noticeId, card);
      const { r, channelId } = body.kind === "fault" ? await notify.send("fault", sent, destination) : { r: await rest("POST", `/channels/${destination}/messages`, sent), channelId: destination }; // v6.90: „🎲 Usterka do wyjaśnienia” ma swój kanał
      const info = await r.json().catch(() => null);
      if (body.category === "status" && body.topup === true) void spend.remind(); // v6.96: brakuje tokenów w CheapDev → bot woła osobę, na którą wypada kolej
      if (isDeal && r.ok && SNOWFLAKE.test(info?.id ?? "")) {
        const d = body.deal && typeof body.deal === "object" ? body.deal : {};
        const place = (sent.embeds?.[0]?.fields || []).find(f => f.name === "📍 Lokalizacja")?.value;
        deals.track({ lid: evaluation.listingId, evaluationId: evaluation.evaluationId, url: evaluation.url, title: evaluation.title, price: evaluation.priceEur, location: String(d.location || place || "").slice(0, 120),
          ebike: d.ebike === true || evaluation.category === "elektryk_gorski", offer: d.offer, limit: d.limit, maxPrice: d.maxPrice, profit: d.profit, pln: d.pln, repair: d.repair === true, est: d.est, broken: d.broken === true, faults: d.faults, category: body.category, channelId: info.channel_id || channelId, messageId: info.id, embed: sent.embeds?.[0] || null, content: sent.content || null });
      }
      const retryAfter = Number(r.headers.get("retry-after")) || info?.retry_after || null;
      // 403/404 od Discorda: bot nie ma dostępu do kanału albo zły ID — czytelny opis
      const error = r.ok ? null : r.status === 403 ? "Discord HTTP 403 — bot nie ma uprawnień do tego kanału" : r.status === 404 ? "Discord HTTP 404 — nie ma takiego kanału" : r.status === 401 ? "Discord HTTP 401 — zły token bota" : "Discord HTTP " + r.status;
      return [200, { ok: r.ok, status: r.status, retryAfter, error }];
    } catch (e) {
      log(`discord-bot: akcja „${body.action}” nie powiodła się — ${e?.message || e}`);
      return [502, { ok: false, status: 502, error: "Nie udało się wykonać akcji Discord." }];
    }
  };

  if (cfg.on) connect();
  return {
    bridge, handleInteraction, applyConfig, store, jobs, stats, notify, spend, snapshotFor, deals, carriers, replies, stock, patterns, market, tryOut,
    status: () => ({ on: cfg.on, connected: state.ready, user: state.user, error: state.error }),
    stop() { state.stopped = true; stopSocket(); if (statsTimer) clearInterval(statsTimer); if (dealsTimer) clearInterval(dealsTimer); },
  };
}
