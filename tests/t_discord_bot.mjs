// v6.41: bot Discord na laptopie (przeróbka PR #48) — interakcje, magazyn w plikach, kolejka „Sprawdź rower”,
// akcje skanera (config / publish / record / claim / complete) i połączenie Gateway (atrapa WebSocket, bez sieci).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listingUrl } from "../lib/listing-url.mjs";
import { interactionResponse } from "../lib/discord-interactions.mjs";
import { makeEvaluation, evaluationMessage } from "../lib/discord-bot.mjs";
import { fileReviewStore, memoryJobs } from "../lib/discord-store.mjs";
import { createDiscordService, configProblems, cleanConfig } from "../lib/discord-service.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 500)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-bot-"));
const link = "https://www.kleinanzeigen.de/s-anzeige/rower/123456789-217-1234";
const GUILD = "123456789012345678", DEAL = "223456789012345678", FEED = "323456789012345678", UNC = "423456789012345678";
const CFG = { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL, feedback: FEED, uncertain: UNC };
const evalIn = { url: link, title: "Testowy rower", verdict: "rejected", model: "model-testowy", reason: "Opis wskazywał inne przeznaczenie.", category: "mtb", priceEur: 700 };
const member = (perm = "32") => ({ user: { id: "u1" }, permissions: perm });
const inter = (type, data, extra = {}) => ({ id: "i1", token: "tok", application_id: "app1", type, data, guild_id: GUILD, channel_id: "panel", member: member(), ...extra });
const input = (custom_id, value) => ({ component: { type: 4, custom_id, value } });

// Atrapa fetch: zapisuje zapytania, odpowiada 200 {} (albo wg reguły)
const mockFetch = (rule = () => null) => {
  const calls = [];
  const f = async (url, opts = {}) => {
    calls.push({ url, method: opts.method, body: typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body, headers: opts.headers });
    const r = rule(url, opts) || { status: 200, json: { id: "m1" } };
    return { ok: r.status < 300, status: r.status, headers: new Headers(r.headers || {}), json: async () => r.json ?? {} };
  };
  f.calls = calls;
  return f;
};
// Atrapa WebSocket Gateway
class FakeWS {
  static last = null;
  constructor(url) { this.url = url; this.sent = []; FakeWS.last = this; }
  send(t) { this.sent.push(JSON.parse(t)); }
  close() { this.closed = true; }
  emit(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
}
const tick = () => new Promise(r => setTimeout(r, 20));

await test("Linki: tylko kleinanzeigen.de, krótka i długa forma", () => {
  assert.equal(listingUrl(link + "?x=1").url, link);
  assert.equal(listingUrl("https://kleinanzeigen.de/s-anzeige/123456789").id, "123456789");
  assert.equal(listingUrl("https://kleinanzeigen.de.evil.test/s-anzeige/123456789"), null);
  assert.equal(listingUrl("https://user@kleinanzeigen.de/s-anzeige/123456789"), null);
});

await test("Interakcje: /panel tylko z uprawnieniem, okno „Sprawdź rower”, „Popraw ocenę”, obcy serwer odrzucony", () => {
  const env = { DISCORD_GUILD_ID: GUILD, DISCORD_FEEDBACK_CHANNEL_ID: FEED };
  const opts = { env, store: {}, defer: () => ({ type: 5 }), queueCheck: () => "queued" };
  assert.match(interactionResponse(inter(2, { name: "panel" }, { member: member("0") }), opts).data.content, /Zarządzanie serwerem/);
  const panel = interactionResponse(inter(2, { name: "panel" }), opts);
  assert.equal(panel.data.components[0].components[0].custom_id, "bike:check");
  assert.equal(interactionResponse(inter(2, { name: "panel" }, { channel_id: FEED }), opts).data.components[0].components[0].custom_id, "bike:check", "v6.46: ten sam panel w każdym kanale");
  assert.equal(interactionResponse(inter(3, { custom_id: "bike:check" }), opts).type, 9);
  const id = "11111111-2222-3333-4444-555555555555";
  assert.equal(interactionResponse(inter(3, { custom_id: "bike:correct:" + id }), opts).data.custom_id, "bike:save:" + id);
  assert.match(interactionResponse(inter(2, { name: "panel" }, { guild_id: "999999999999999999" }), opts).data.content, /skonfigurowanym serwerze/);
});

await test("Wynik słowami skanera: Okazja / Na granicy / Niepewne / Odrzucone; nieznany wynik odrzucony", () => {
  const val = (verdict) => evaluationMessage(makeEvaluation({ ...evalIn, verdict })).embeds[0].fields.find(x => x.name === "Wynik").value;
  assert.deepEqual(["approved", "near", "uncertain", "rejected"].map(val), ["Okazja", "Na granicy", "Niepewne", "Odrzucone"]);
  assert.throws(() => makeEvaluation({ ...evalIn, verdict: "maybe" }));
});

await test("v6.44: prompt dla Claude z panelu — przycisk w obu panelach, okno, zapis razem z uwagami, oznaczanie jako załatwione", async () => {
  const f = mockFetch();
  const svc = createDiscordService({ dataDir: tmp(), fetchImpl: f, WebSocketImpl: FakeWS, log: () => {} });
  await svc.bridge({ action: "config", setup: CFG });
  const env = { DISCORD_GUILD_ID: GUILD, DISCORD_FEEDBACK_CHANNEL_ID: FEED };
  const opts = { env, store: svc.store, defer: () => ({ type: 5 }), queueCheck: () => "queued" };
  const ids = (r) => r.data.components.map((row) => row.components.map(c => c.custom_id));
  const PANEL = [["bike:check", "say:open:0", "near:all", "mag:list"], ["bike:prompt", "bike:download:0", "skan:stan"]];
  assert.deepEqual(ids(interactionResponse(inter(2, { name: "panel" }), opts)), PANEL, "v6.46: jeden panel; v6.64: tłumacz i odbiory; v6.67: magazyn; v6.75: stan skanera");
  assert.match(interactionResponse(inter(3, { custom_id: "skan:stan" }), opts).data.content, /nie ma jeszcze modułu|tylko osoba zarządzająca/, "v6.75: bez modułu stanu bot odpowiada, a nie milczy");
  assert.deepEqual(ids(interactionResponse(inter(2, { name: "panel" }, { channel_id: FEED }), opts)), PANEL);
  const m = interactionResponse(inter(3, { custom_id: "bike:prompt" }), opts);
  assert.equal(m.type, 9); assert.equal(m.data.custom_id, "bike:prompt-save");
  await svc.handleInteraction(inter(5, { custom_id: "bike:prompt-save", components: [input("prompt", "Dodaj wyszukiwanie YT Decoy")] }, { member: { user: { id: "u7", username: "kolega" }, permissions: "0" } }));
  assert.match(f.calls.find(c => c.method === "PATCH").body.content, /Zapisane/);
  const all = await svc.store.allCorrections();
  assert.equal(all.length, 1);
  assert.equal(all[0].type, "prompt"); assert.equal(all[0].prompt, "Dodaj wyszukiwanie YT Decoy"); assert.equal(all[0].submittedByName, "kolega");
  assert.deepEqual((await svc.store.correctionPage(0)).entries.map(e => e.type), ["prompt"], "w eksporcie „Pobierz dane”");
  assert.equal(await svc.store.markDone(all[0].id), true);
  assert.ok((await svc.store.allCorrections())[0].done);
  assert.equal(await svc.store.markDone("nie-ma"), false);
  svc.stop();
});

await test("v6.46: „Pobierz dane” w każdym kanale (tylko zarządzający), /ustaw kanal — statystyki i liczniki", async () => {
  const set = [];
  const env = { DISCORD_GUILD_ID: GUILD, DISCORD_FEEDBACK_CHANNEL_ID: FEED };
  let deferred = null;
  const opts = { env, store: { correctionPage: async () => ({ entries: [{ id: "a" }], next: null }) }, defer: (w) => { deferred = w; return { type: 5 }; }, queueCheck: () => "queued", setStatsChannel: async (k, c) => { set.push([k, c]); return true; } };
  assert.match(interactionResponse(inter(3, { custom_id: "bike:download:0" }, { member: member("0") }), opts).data.content, /Zarządzanie serwerem/);
  assert.equal(interactionResponse(inter(3, { custom_id: "bike:download:0" }), opts).type, 5, "zarządzający pobiera z dowolnego kanału");
  assert.equal((await deferred()).file.name, "bikefinder69-uwagi-1.json");
  const ustaw = (rodzaj, kanal, extra) => inter(2, { name: "ustaw", options: [{ name: "kanal", type: 1, options: [{ name: "rodzaj", value: rodzaj }, ...(kanal ? [{ name: "kanal", value: kanal }] : [])] }] }, extra);
  assert.match(interactionResponse(ustaw("stats", null, { member: member("0") }), opts).data.content, /Zarządzanie serwerem/);
  assert.equal(interactionResponse(ustaw("stats", null, { channel_id: "523456789012345678" }), opts).type, 5);
  assert.match((await deferred()).content, /Statystyki dnia/);
  interactionResponse(ustaw("checked", "623456789012345678"), opts);
  assert.match((await deferred()).content, /Zarządzanie kanałami/);
  assert.deepEqual(set, [["stats", "523456789012345678"], ["checked", "623456789012345678"]]);
});

await test("v6.46: statystyki dnia — embed wysłany raz i edytowany, nowy dzień = nowa wiadomość; liczniki w nazwach kanałów najwyżej co 10 min", async () => {
  let t = Date.UTC(2026, 11, 18, 10, 0);
  const calls = [];
  let n = 0;
  const rest = async (method, route, body) => { calls.push({ method, route, body }); return { ok: true, status: 200, json: async () => ({ id: "m" + (++n) }) }; };
  const { createStats } = await import("../lib/discord-stats.mjs");
  const st = createStats({ dataDir: tmp(), rest, now: () => t });
  await st.setChannel("stats", "523456789012345678");
  await st.setChannel("checked", "623456789012345678");
  await st.setChannel("deals", "723456789012345678");
  const c = (o) => ({ nowe: 10, ocenione: 5, okazje: 1, granica: 1, niepewne: 0, odrzucone: 3, ...o });
  await st.update({ today: "2026-12-18", days: { "2026-12-18": c() } });
  const post = calls.filter(x => x.method === "POST");
  assert.equal(post.length, 1); assert.match(post[0].body.embeds[0].title, /Statystyki dnia — 18\.12\.2026/);
  assert.equal(post[0].body.embeds[0].fields.find(f => f.name.includes("Sprawdzone")).value, "5");
  const ren = () => calls.filter(x => x.method === "PATCH" && /^\/channels\/\d+$/.test(x.route)).map(x => x.body.name);
  assert.deepEqual(ren(), ["🔍 Sprawdzono dziś: 5", "🔥 Okazje dziś: 1"]);
  t += 30000;
  await st.update({ today: "2026-12-18", days: { "2026-12-18": c({ ocenione: 6 }) } });
  assert.equal(calls.filter(x => x.method === "PATCH" && x.route.endsWith("/messages/m1")).length, 1, "edycja tej samej wiadomości");
  assert.deepEqual(ren(), ["🔍 Sprawdzono dziś: 5", "🔥 Okazje dziś: 1"], "nazwa bez zmian przed upływem 10 min");
  t += 10 * 60000; await st.tick();
  assert.equal(ren().at(-1), "🔍 Sprawdzono dziś: 6");
  t += 14 * 3600e3;
  await st.update({ today: "2026-12-19", days: { "2026-12-18": c({ ocenione: 6 }), "2026-12-19": c({ ocenione: 1, okazje: 0 }) } });
  const posts = calls.filter(x => x.method === "POST");
  assert.equal(posts.length, 2); assert.match(posts[1].body.embeds[0].title, /19\.12\.2026/);
});

await test("v6.46: uwaga „Popraw ocenę” zapisuje pełny opis i zdjęcia ogłoszenia (z galerii, bez polecanych ofert); szczegóły analizy w ocenie", async () => {
  const dir = tmp();
  const IMG = (i) => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/dc/dcf7ec8a-2818-4e01-8325-8caeed6251${String(i).padStart(2, "0")}`;
  const html = `<h1 id="viewad-title" x>\n Testowy rower</h1><h2 id="viewad-price">\n 320 € VB</h2><p id="viewad-description-text" class="x">Verkaufe mein<br>Rad &amp; Zubehör</p>` +
    `<img data-imgsrc="${IMG(1)}?rule=$_59.AUTO"><img data-imgsrc="${IMG(2)}?rule=$_59.AUTO"><img data-imgsrc="${IMG(1)}?rule=$_2.AUTO"><img src="${IMG(9)}?rule=$_2.AUTO">`;
  const f = async (url, opts = {}) => {
    if (String(url).includes("kleinanzeigen.de/s-anzeige")) return { ok: true, status: 200, text: async () => html };
    if (String(url).includes("img.kleinanzeigen.de")) return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(2000).buffer };
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({}) , text: async () => "" };
  };
  const svc = createDiscordService({ dataDir: dir, fetchImpl: f, WebSocketImpl: FakeWS, log: () => {}, statsTickMs: 0 });
  await svc.bridge({ action: "config", setup: CFG });
  const ev = makeEvaluation({ ...evalIn, details: { rocznik: 2019, widelec: "RST Dirt (opis)", szacowana_sprzedaz_eur: 600, zly: { x: 1 } } });
  assert.deepEqual(ev.details, { rocznik: 2019, widelec: "RST Dirt (opis)", szacowana_sprzedaz_eur: 600 }, "tylko dozwolone pola");
  await svc.store.recordEvaluation(ev);
  await svc.handleInteraction(inter(5, { custom_id: "bike:save:" + ev.evaluationId, components: [input("reason", "RST, nic nie warte"), input("expected", "Odrzucone")] }));
  await svc.snapshotFor({ id: "i1", evaluation: ev }); // to samo, co dzieje się w tle — czekamy na koniec
  const c = (await svc.store.allCorrections())[0];
  assert.equal(c.listing.title, "Testowy rower"); assert.equal(c.listing.price, 320);
  assert.equal(c.listing.desc, "Verkaufe mein\nRad & Zubehör");
  assert.deepEqual(c.listing.photos, ["01.jpg", "02.jpg"], "2 zdjęcia z galerii (polecane pominięte)");
  assert.ok(fs.existsSync(path.join(dir, "uwagi-zdjecia", "i1", "02.jpg")));
  assert.equal(c.evaluation.details.rocznik, 2019);
  svc.stop();
});

await test("Magazyn w plikach: ocena, najnowsza dla ogłoszenia, uwagi bez duplikatów, stronicowanie, trwałość", async () => {
  const dir = tmp();
  const st = fileReviewStore(dir);
  const ev = makeEvaluation(evalIn);
  await st.recordEvaluation(ev);
  assert.equal((await st.latest("123456789")).evaluationId, ev.evaluationId);
  assert.equal(await st.saveCorrection({ id: "c1", evaluation: ev, reason: "zły rocznik" }), 1);
  assert.equal(await st.saveCorrection({ id: "c1", evaluation: ev, reason: "zły rocznik" }), 0);
  const again = fileReviewStore(dir);
  assert.equal((await again.evaluation(ev.evaluationId)).title, "Testowy rower");
  assert.deepEqual((await again.correctionPage(0)).entries.map(c => c.id), ["c1"]);
  for (let i = 0; i < 250; i++) await again.saveCorrection({ id: "x" + i });
  const p0 = await again.correctionPage(0);
  assert.equal(p0.entries.length, 200); assert.equal(p0.next, 200);
  assert.equal((await again.correctionPage(200)).next, null);
});

await test("Kolejka „Sprawdź rower”: duplikat, limit osoby, pełna kolejka, dzierżawa, wygaśnięcie", async () => {
  let t = 1000;
  const jobs = memoryJobs({ now: () => t, max: 2 });
  const it = (u) => ({ token: "tk", application_id: "a", member: { user: { id: u } } });
  assert.equal(await jobs.enqueue({ id: "1", url: link }, it("a")), "queued");
  assert.equal(await jobs.enqueue({ id: "1", url: link }, it("b")), "existing");
  assert.equal(await jobs.enqueue({ id: "2", url: link }, it("a")), "rate");
  assert.equal(await jobs.enqueue({ id: "2", url: link }, it("b")), "queued");
  assert.equal(await jobs.enqueue({ id: "3", url: link }, it("c")), "busy");
  const c1 = await jobs.claim(), c2 = await jobs.claim();
  assert.ok(c1 && c2 && c1.id !== c2.id);
  assert.equal(await jobs.claim(), null, "obie wydzierżawione");
  assert.ok(await jobs.accepted(c1.id, c1.lease));
  assert.equal(await jobs.accepted(c1.id, "inny"), null);
  t += 14 * 60 * 1000;
  assert.equal(jobs.size(), 0, "wygasły");
});

await test("Ustawienia: brakujące pola po polsku, wyłączony bot nie łączy się", async () => {
  assert.deepEqual(configProblems(cleanConfig({ on: true })), ["token bota", "ID serwera", "ID kanału okazji"]);
  assert.deepEqual(configProblems(cleanConfig({ ...CFG, near: "abc" })), ["ID kanału „near”"]);
  const svc = createDiscordService({ dataDir: tmp(), fetchImpl: mockFetch(), WebSocketImpl: FakeWS });
  FakeWS.last = null;
  const [, off] = await svc.bridge({ action: "config", setup: { ...CFG, on: false } });
  assert.equal(off.ok, false); assert.match(off.error, /wyłączony/);
  const [, miss] = await svc.bridge({ action: "config", setup: { on: true } });
  assert.match(miss.error, /Uzupełnij w Ustawieniach: token bota/);
  assert.equal(FakeWS.last, null, "bez połączenia przy niepełnych ustawieniach");
  svc.stop();
});

await test("Gateway: HELLO → IDENTIFY, READY → rejestracja /panel, kliknięcie → odpowiedź i wynik z magazynu; zły token zatrzymuje", async () => {
  const dir = tmp();
  const f = mockFetch();
  const svc = createDiscordService({ dataDir: dir, fetchImpl: f, WebSocketImpl: FakeWS, log: () => {} });
  const [, cfgRes] = await svc.bridge({ action: "config", setup: CFG });
  assert.equal(cfgRes.ok, true); assert.deepEqual(cfgRes.channels, { near: false, uncertain: true });
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, "discord-bot.json"), "utf8")).token, "ustawienia zapisane na laptopie");
  const ws = FakeWS.last;
  assert.match(ws.url, /^wss:\/\/gateway\.discord\.gg\//);
  ws.emit({ op: 10, d: { heartbeat_interval: 60000 } });
  assert.equal(ws.sent[0].op, 2); assert.equal(ws.sent[0].d.token, CFG.token); assert.equal(ws.sent[0].d.intents, 1);
  ws.emit({ op: 0, s: 1, t: "READY", d: { application: { id: "app1" }, user: { username: "BikeBot" } } });
  await tick();
  assert.ok(f.calls.some(c => c.method === "PUT" && c.url.endsWith(`/applications/app1/guilds/${GUILD}/commands`) && c.body[0].name === "panel" && c.body[1].name === "ustaw" && c.body.some((x) => x.name === "skaner" && x.default_member_permissions === "32")), "v6.46: /ustaw, v6.75: /skaner rejestrowane");
  assert.equal(svc.status().connected, true);
  // zapisana ocena → „Sprawdź rower” z linkiem odpowiada od razu z magazynu (odpowiedź odroczona + edycja)
  const ev = makeEvaluation(evalIn);
  await svc.store.recordEvaluation(ev);
  ws.emit({ op: 0, s: 2, t: "INTERACTION_CREATE", d: inter(5, { custom_id: "bike:lookup", components: [input("url", link)] }) });
  await tick(); await tick();
  const cb = f.calls.find(c => c.url.endsWith("/interactions/i1/tok/callback"));
  assert.equal(cb.body.type, 5);
  const edit = f.calls.find(c => c.method === "PATCH" && c.url.endsWith("/webhooks/app1/tok/messages/@original"));
  assert.equal(edit.body.embeds[0].title, "Testowy rower");
  // zły token: 4004 → bez ponownego łączenia, błąd w stanie
  ws.onclose({ code: 4004 });
  assert.match(svc.status().error, /token/);
  svc.stop();
});

await test("Akcje skanera: publish z przyciskiem i zapisem oceny, status bez oceny, błędy Discorda po polsku", async () => {
  const f = mockFetch((url) => url.includes(`/channels/${UNC}/`) ? { status: 403 } : null);
  const svc = createDiscordService({ dataDir: tmp(), fetchImpl: f, WebSocketImpl: FakeWS, log: () => {} });
  await svc.bridge({ action: "config", setup: CFG });
  const [, pub] = await svc.bridge({ action: "publish", category: "deal", payload: { embeds: [{ title: "OKAZJA" }] }, evaluation: evalIn, noticeId: "deal-abc" });
  assert.equal(pub.ok, true);
  const msg = f.calls.find(c => c.url.endsWith(`/channels/${DEAL}/messages`));
  assert.equal(msg.headers.Authorization, "Bot " + CFG.token);
  assert.equal(msg.body.embeds[0].title, "OKAZJA");
  assert.match(msg.body.components[0].components[0].custom_id, /^bike:correct:/);
  assert.equal(msg.body.nonce, "deal-abc");
  assert.ok(await svc.store.latest("123456789"), "ocena zapisana");
  const [, st] = await svc.bridge({ action: "publish", category: "status", payload: { content: "problem" } });
  assert.equal(st.ok, true);
  assert.equal(f.calls.at(-1).body.components, undefined, "status bez przycisku");
  const [, unc] = await svc.bridge({ action: "publish", category: "uncertain", payload: { content: "?" }, evaluation: evalIn });
  assert.equal(unc.ok, false); assert.match(unc.error, /nie ma uprawnień/);
  const [, near] = await svc.bridge({ action: "publish", category: "near", payload: { content: "?" }, evaluation: evalIn });
  assert.match(near.error, /Brak skonfigurowanego kanału/);
  svc.stop();
});

await test("Sprawdź rower: zlecenie z Discorda → skaner pobiera (claim) → wynik (complete) wraca do pytającego", async () => {
  const f = mockFetch();
  const svc = createDiscordService({ dataDir: tmp(), fetchImpl: f, WebSocketImpl: FakeWS, log: () => {} });
  await svc.bridge({ action: "config", setup: CFG });
  await svc.handleInteraction(inter(5, { custom_id: "bike:lookup", components: [input("url", link)] }));
  const queued = f.calls.find(c => c.method === "PATCH");
  assert.match(queued.body.content, /trafił do kolejki/);
  const [, claim] = await svc.bridge({ action: "claim" });
  assert.equal(claim.job.listing.id, "123456789");
  const [, done] = await svc.bridge({ action: "complete", id: claim.job.id, lease: claim.job.lease, evaluation: { ...evalIn, url: undefined } });
  assert.equal(done.ok, true);
  const result = f.calls.filter(c => c.method === "PATCH").at(-1);
  assert.equal(result.body.embeds[0].fields.find(x => x.name === "Wynik").value, "Odrzucone");
  const [code] = await svc.bridge({ action: "complete", id: claim.job.id, lease: claim.job.lease, error: "x" });
  assert.equal(code, 409, "zlecenie już zakończone");
  svc.stop();
});

await test("scrape: HTTP 402 od Kleinanzeigen wstrzymuje kolejne pobrania (Retry-After)", async () => {
  const { default: handler, retryDelay } = await import("../api/scrape.js?t=" + Date.now());
  assert.equal(retryDelay(null), 21600); assert.equal(retryDelay("75"), 75); assert.equal(retryDelay("999999"), 172800);
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return { status: 402, ok: false, headers: new Headers({ "retry-after": "120" }), url: "https://www.kleinanzeigen.de/s-x/k0", body: { cancel: async () => {} }, text: async () => "" }; };
  try {
    const mk = () => { const r = { code: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, end() { return this; } }; return r; };
    const a = mk(); await handler({ method: "GET", query: { url: "https://www.kleinanzeigen.de/s-fahrraeder/k0c217" } }, a);
    assert.equal(a.code, 402); assert.equal(a.headers["Retry-After"], "120");
    const b = mk(); await handler({ method: "GET", query: { url: "https://www.kleinanzeigen.de/s-fahrraeder/k0c217" } }, b);
    assert.equal(b.code, 402); assert.equal(calls, 1, "drugie zapytanie nie idzie do Kleinanzeigen");
  } finally { globalThis.fetch = orig; }
});

console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
