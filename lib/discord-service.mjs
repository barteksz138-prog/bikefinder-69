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

const SNOWFLAKE = /^\d{17,20}$/;
const UUID = /^[\da-f-]{36}$/i;
const CHANNEL_KEYS = ["deal", "road", "near", "uncertain", "status", "feedback"];
const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

export const PANEL_COMMAND = { name: "panel", description: "Wyświetl panel Bike Finder 69 w tym kanale", type: 1, default_member_permissions: "32" };
// v6.46 (prośba z Discorda): /ustaw kanal — kanał statystyk dnia albo kanał-licznik (nazwa zmienia się sama)
export const USTAW_COMMAND = {
  name: "ustaw", description: "Ustawienia Bike Finder 69", type: 1, default_member_permissions: "32",
  options: [{
    type: 1, name: "kanal", description: "Ustaw kanał statystyk albo licznika",
    options: [
      { type: 3, name: "rodzaj", description: "Do czego ma służyć kanał", required: true,
        choices: Object.entries(STAT_KINDS).map(([value, name]) => ({ name: name[0].toUpperCase() + name.slice(1), value })) },
      { type: 7, name: "kanal", description: "Kanał (domyślnie ten, w którym piszesz)", required: false },
    ],
  }],
};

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

export function createDiscordService({ dataDir, log = () => {}, fetchImpl = (...a) => fetch(...a), WebSocketImpl = globalThis.WebSocket, now = Date.now, jobs = memoryJobs(), statsTickMs = 60000 } = {}) {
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

  // Edycja odpowiedzi na interakcję (wynik „Sprawdź rower”, plik z uwagami) — bez tokenu bota, token interakcji wystarcza
  const editReply = async (interaction, result) => {
    const { file, ...data } = result;
    const payload = { allowed_mentions: NO_MENTIONS, ...data };
    let body = payload;
    if (file) {
      payload.attachments = [{ id: 0, filename: file.name }];
      body = new FormData();
      body.set("payload_json", JSON.stringify(payload));
      body.set("files[0]", new Blob([file.text], { type: "application/json" }), file.name);
    }
    const r = await fetchImpl(`${DISCORD_API}/webhooks/${encodeURIComponent(interaction.application_id)}/${encodeURIComponent(interaction.token)}/messages/@original`, {
      method: "PATCH",
      headers: body instanceof FormData ? {} : { "Content-Type": "application/json" },
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) log(`discord-bot: odpowiedź na interakcję nie przeszła (HTTP ${r.status})`);
  };

  const env = () => ({ DISCORD_GUILD_ID: cfg.guild, DISCORD_FEEDBACK_CHANNEL_ID: cfg.feedback });

  // v6.46: statystyki dnia (embed + kanały-liczniki)
  const stats = createStats({ dataDir, rest: (m, r, b) => rest(m, r, b), log, now });
  const statsTimer = statsTickMs > 0 ? setInterval(() => { if (state.ready) stats.tick(); }, statsTickMs) : null;
  statsTimer?.unref?.();
  // v6.46: migawka ogłoszenia przy uwadze „Popraw ocenę” — pełny opis i zdjęcia (w tle, nie blokuje odpowiedzi)
  const snapshotFor = async (corr) => {
    try {
      const url = corr.evaluation?.url;
      if (!url) return;
      const listing = await snapshotListing({ url, dir: path.join(dataDir, "uwagi-zdjecia", String(corr.id)), fetchImpl });
      await store.updateCorrection(corr.id, { listing });
    } catch (e) { log(`discord-bot: migawka ogłoszenia nie powiodła się — ${e?.message || e}`); }
  };

  // Obsługa jednej interakcji (z Gateway albo z testu)
  const handleInteraction = async (interaction) => {
    let deferred = null;
    const response = interactionResponse(interaction, {
      env: env(), store,
      queueCheck: (listing) => jobs.enqueue(listing, interaction),
      setStatsChannel: (kind, ch) => stats.setChannel(kind, ch),
      onCorrection: (corr) => { void snapshotFor(corr); },
      defer(work) { deferred = work; return { type: 5, data: { flags: 64 } }; },
    });
    const r = await fetchImpl(`${DISCORD_API}/interactions/${interaction.id}/${interaction.token}/callback`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(response), signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) { log(`discord-bot: odpowiedź na kliknięcie odrzucona (HTTP ${r.status})`); return; }
    if (deferred) {
      let result;
      try { result = await deferred(); } catch (e) { log(`discord-bot: akcja nie powiodła się — ${e?.message || e}`); result = { content: "Nie udało się wykonać tej akcji. Spróbuj ponownie później." }; }
      try { await editReply(interaction, result); } catch (e) { log(`discord-bot: nie dostarczono odpowiedzi — ${e?.message || e}`); }
    }
  };

  const registerCommand = async () => {
    try {
      const r = await rest("PUT", `/applications/${state.applicationId}/guilds/${cfg.guild}/commands`, [PANEL_COMMAND, USTAW_COMMAND]);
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

  const displayPayload = (raw, evaluation, noticeId) => {
    const content = typeof raw?.content === "string" ? raw.content.slice(0, 2000) : undefined;
    const embeds = Array.isArray(raw?.embeds) ? raw.embeds.slice(0, 1) : undefined;
    return {
      ...(content || embeds?.length ? { content, embeds } : evaluation ? evaluationMessage(evaluation) : {}),
      allowed_mentions: NO_MENTIONS,
      ...(evaluation ? { components: [buttonRow(correctionButton(evaluation.evaluationId))] } : {}),
      ...(typeof noticeId === "string" && /^[\da-z-]{1,25}$/i.test(noticeId) ? { nonce: noticeId, enforce_nonce: true } : {}),
    };
  };

  // Akcje skanera (POST /api/discord-bridge): config, publish, record, claim, complete
  const bridge = async (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body).length > 60_000) return [400, { ok: false, status: 400, error: "Niepoprawne dane skanera." }];
    if (body.action === "config") {
      if (body.setup) applyConfig(body.setup);
      const problems = configProblems(cfg);
      if (!cfg.on) return [200, { ok: false, status: 503, error: "Bot Discord wyłączony w Ustawieniach." }];
      if (problems.length) return [200, { ok: false, status: 503, error: `Uzupełnij w Ustawieniach: ${problems.join(", ")}.` }];
      if (!state.ws && !state.error) connect();
      return [200, { ok: true, channels: { near: SNOWFLAKE.test(cfg.near), uncertain: SNOWFLAKE.test(cfg.uncertain) }, connected: state.ready, user: state.user, error: state.error }];
    }
    if (!cfg.on || configProblems(cfg).length) return [200, { ok: false, status: 503, error: "Bot Discord nie jest skonfigurowany." }];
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
      const channels = channelsOf(cfg);
      if (body.action !== "publish" || !Object.hasOwn(channels, body.category)) return [400, { ok: false, status: 400, error: "Nieznana akcja." }];
      const destination = channels[body.category];
      if (!SNOWFLAKE.test(destination ?? "")) return [200, { ok: false, status: 503, error: "Brak skonfigurowanego kanału." }];
      const evaluation = body.category === "status" || body.test === true ? null : makeEvaluation(body.evaluation);
      if (evaluation) await store.recordEvaluation(evaluation);
      const r = await rest("POST", `/channels/${destination}/messages`, displayPayload(body.payload, evaluation, body.noticeId));
      const info = await r.json().catch(() => null);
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
    bridge, handleInteraction, applyConfig, store, jobs, stats, snapshotFor,
    status: () => ({ on: cfg.on, connected: state.ready, user: state.user, error: state.error }),
    stop() { state.stopped = true; stopSocket(); if (statsTimer) clearInterval(statsTimer); },
  };
}
