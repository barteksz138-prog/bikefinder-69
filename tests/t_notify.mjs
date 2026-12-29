// v6.90: każde powiadomienie bota ma swój kanał, a rozmowa o rowerze idzie na priv (uwagi z Discorda z 25.12.2026 i prośba właściciela z 28.12.2026).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService, USTAW_COMMAND } from "../lib/discord-service.mjs";
import { NOTIFY, createNotify, createdMessage, nameLike } from "../lib/notify.mjs";
import { MESSAGE_FIELD, REMIND_AFTER } from "../lib/deals.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-kanaly-"));
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LID = "3600933629", LINK = `https://www.kleinanzeigen.de/s-anzeige/specialized-enduro/${LID}-217-1234`;
const GUILD = "123456789012345678", DEAL = "223456789012345678", NEAR = "323456789012345678", UNC = "423456789012345678", CAT = "623456789012345678", BOT_ROLE = "723456789012345678";
const CFG = { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL, near: NEAR, uncertain: UNC };
const OWNER = { user: { id: "700000000000000001", username: "wlasciciel" }, nick: "Szef", permissions: "32" };
const MATE = { user: { id: "700000000000000002", username: "kolega" }, permissions: "0" };
const VIEW = 1n << 10n, SEND = 1n << 11n, HISTORY = 1n << 16n, MANAGE_ROLES = 1n << 28n;
const RULES = [{ id: GUILD, type: 0, allow: "0", deny: String(VIEW) }, { id: BOT_ROLE, type: 0, allow: String(VIEW | SEND | HISTORY), deny: "0" }];
const AUTO = Object.keys(NOTIFY).filter((k) => NOTIFY[k].auto !== false);
const answer = (status, json = {}) => ({ ok: status < 300, status, headers: new Headers(), json: async () => json });

// Serwer Discorda z kanałami: zakładanie, wiadomości, kanały prywatne
function discord({ like = {}, category = {}, extra = [], allow = () => true } = {}) {
  let n = 1;
  const d = { calls: [], posts: [], channels: [
    { id: CAT, type: 4, name: "Skaner", permission_overwrites: RULES, ...category },
    { id: DEAL, type: 0, name: "🔥│okazje", parent_id: CAT, permission_overwrites: RULES, ...like },
    { id: NEAR, type: 0, name: "🎯│na-granicy", parent_id: CAT, permission_overwrites: RULES, ...like }, ...extra], closed: new Set(), dead: new Map() };
  d.name = (id) => d.channels.find((c) => c.id === id)?.name;
  d.rest = async (method, route, body) => {
    d.calls.push({ method, url: route, body });
    const lost = [...d.dead].find(([id]) => route.startsWith(`/channels/${id}/`)); if (lost) return answer(lost[1]);
    if (route === `/guilds/${GUILD}/channels`) {
      if (method === "GET") return answer(200, [...d.channels]);
      const no = allow(body, d.calls.filter((c) => c.method === "POST" && c.url === route).length); if (no !== true) return answer(no.status || no, no.json);
      const c = { id: String(800000000000000000n + BigInt(n++)), ...body }; d.channels.push(c); return answer(201, c);
    }
    if (route === "/users/@me/channels") return answer(200, { id: "9" + String(body.recipient_id).slice(1) });
    if (method === "POST" && /^\/channels\/\d+\/messages$/.test(route)) {
      const ch = route.split("/")[2]; if (d.closed.has(ch)) return answer(403, { code: 50007 });
      const m = { id: String(500000000000000000n + BigInt(n++)), channel_id: ch }; d.posts.push({ ...m, body }); return answer(200, m);
    }
    return answer(200);
  };
  return d;
}
const maker = (d, dir = tmp(), logs = []) => Object.assign(createNotify({ dataDir: dir, rest: d.rest, guild: () => GUILD, base: () => ({ deal: DEAL, near: NEAR }), log: (m) => logs.push(m), sleep: async () => {} }), { dir, logs });

await test("Nazwa kanału w stylu sąsiada: z emotką, z kreską, bez niczego", () => {
  assert.equal(nameLike("🔥│okazje", NOTIFY.nego), "🤝│do-negocjacji");
  assert.equal(nameLike("okazje", NOTIFY.olx), "olx-wygasa");
  assert.equal(nameLike("❤️‍🔥・okazje", NOTIFY.sell), "📉・długo-wisi", "emotka z dwóch części zamieniona w całości");
  assert.equal(nameLike("│okazje", NOTIFY.list), "│rower-stoi"); assert.equal(nameLike("", NOTIFY.list), "rower-stoi");
});

await test("Bot zakłada sześć kanałów obok okazji i „na granicy”: ta sama kategoria i uprawnienia, w każdym wiadomość, co tu będzie", async () => {
  const d = discord({ extra: [{ id: "823456789012345678", type: 0, name: "ogólny", permission_overwrites: [] }] }), k = maker(d);
  const res = await k.create();
  assert.equal(res.ok, true); assert.deepEqual(res.made, AUTO); assert.equal(AUTO.length, 6);
  for (const kind of AUTO) {
    const c = d.channels.find((x) => x.id === k.get(kind));
    assert.equal(c.name, `${NOTIFY[kind].icon}│${NOTIFY[kind].name}`); assert.equal(c.parent_id, CAT); assert.equal(c.topic, NOTIFY[kind].topic); assert.deepEqual(c.permission_overwrites, RULES, "nowy kanał widzą te same osoby");
    assert.match(d.posts.find((p) => p.channel_id === c.id).body.content, new RegExp(NOTIFY[kind].label, "i"));
  }
  assert.equal(k.get("remind"), null, "przypomnienie idzie na priv, kanału nie potrzebuje");
  assert.match(createdMessage(res, k.list()), /^✅ Każde powiadomienie ma swój kanał:\n🤝 do negocjacji: <#\d+> \(nowy\)/);
  const n = d.channels.length, again = await maker(d, k.dir).create(); // po restarcie: numery są w pliku
  assert.equal(again.ok, true); assert.deepEqual(again.kept, AUTO); assert.equal(d.channels.length, n, "drugi raz nic nie zakłada");
  const other = await maker(d).create(); // pusty katalog danych, ale kanały na serwerze już są
  assert.deepEqual(other.found, AUTO); assert.equal(d.channels.length, n, "kanał o tej nazwie bierze, zamiast robić drugi");
});

await test("Dwa kliknięcia naraz nie zakładają kanałów podwójnie; skasowany kanał wraca przy następnym zakładaniu", async () => {
  const d = discord(), k = maker(d), [a, b] = await Promise.all([k.create(), k.create()]);
  assert.equal(a, b); assert.equal(d.channels.filter((c) => c.name?.includes("olx-wygasa")).length, 1);
  d.channels.splice(d.channels.findIndex((c) => c.id === k.get("olx")), 1);
  assert.deepEqual((await k.create()).made, ["olx"]);
});

await test("Bez „Zarządzania kanałami”: jasna odpowiedź, co włączyć, i ani jednego kanału widocznego dla wszystkich", async () => {
  const d = discord({ allow: () => 403, category: { permission_overwrites: [] } }), k = maker(d), res = await k.create();
  assert.equal(res.ok, false); assert.match(res.error, /Zarządzanie kanałami/); assert.equal(d.channels.length, 3);
  const tries = d.calls.filter((c) => c.method === "POST" && c.url.startsWith("/guilds/"));
  assert.ok(tries.every((c) => c.body.permission_overwrites?.length), "kanał obok ma inne uprawnienia niż kategoria, więc bez uprawnień nie próbuje");
  assert.match(createdMessage(res, k.list()), /^⚠️ Bot nie ma na serwerze uprawnienia/);
});

await test("Bot nie może nadać wszystkich uprawnień sąsiada: nowy kanał dostaje te o oglądaniu i pisaniu", async () => {
  const own = VIEW | SEND, rules = [...RULES, { id: "733456789012345678", type: 0, allow: String(VIEW | MANAGE_ROLES), deny: "0" }, { id: "743456789012345678", type: 0, allow: String(MANAGE_ROLES), deny: "0" }];
  const may = (body) => (body.permission_overwrites || []).every((o) => !((BigInt(o.allow) | BigInt(o.deny)) & ~own)) || 403;
  const d = discord({ like: { permission_overwrites: rules }, allow: may }), k = maker(d), res = await k.create();
  assert.equal(res.ok, true);
  assert.deepEqual(d.channels.find((c) => c.id === k.get("nego")).permission_overwrites, [
    { id: GUILD, type: 0, allow: "0", deny: String(VIEW) }, { id: BOT_ROLE, type: 0, allow: String(own), deny: "0" }, { id: "733456789012345678", type: 0, allow: String(VIEW), deny: "0" }]);
  // same uprawnienia kategorii i bot, który nie może nadać żadnych: kanał bez uprawnień dostaje je od kategorii
  const d2 = discord({ allow: (b) => (b.permission_overwrites ? 403 : true) }); assert.equal((await maker(d2).create()).ok, true);
  assert.equal(d2.channels.at(-1).permission_overwrites, undefined); assert.equal(d2.channels.at(-1).parent_id, CAT);
});

await test("Limit Discorda przy zakładaniu: czeka tyle, ile każe, i kończy; kanał bez prawa pisania nie zostaje ustawiony", async () => {
  const d = discord({ allow: (b, n) => (n === 2 ? { status: 429, json: { retry_after: 1.5 } } : true) }), k = maker(d);
  assert.equal((await k.create()).ok, true); assert.equal(d.channels.length, 9);
  const d2 = discord({ extra: [{ id: "833456789012345678", type: 0, name: "olx-wygasa", parent_id: CAT, permission_overwrites: RULES }] }); d2.closed.add("833456789012345678");
  const k2 = maker(d2), res = await k2.create();
  assert.deepEqual(res.failed, [{ kind: "olx", error: "bot nie może pisać na tym kanale" }]); assert.equal(k2.get("olx"), null); assert.equal(res.made.length, 5);
});

await test("Nowe powiadomienia nie trafią do szerszego grona: kanał o tej nazwie widoczny dla innych, niewidoczny wzór, zakaz czytania historii", async () => {
  // kanał o właściwej nazwie już jest, ale widzą go wszyscy: bot go nie bierze i mówi, co zrobić
  const open = { id: "843456789012345678", type: 0, name: "do-negocjacji", parent_id: CAT, permission_overwrites: [] }, d = discord({ extra: [open] }), k = maker(d), res = await k.create();
  assert.equal(res.ok, false); assert.equal(k.get("nego"), null); assert.equal(res.made.length, 5); assert.match(res.failed[0].error, /widzą go inne osoby niż kanał obok/); assert.equal(d.posts.filter((p) => p.channel_id === open.id).length, 0);
  // te same osoby widzą, różni się co innego (np. bot nie mógł przepisać wszystkiego): kanał jest dobry
  const same = { ...open, permission_overwrites: [{ id: BOT_ROLE, type: 0, allow: String(VIEW | SEND), deny: "0" }, { id: GUILD, type: 0, allow: "0", deny: String(VIEW) }] }, d2 = discord({ extra: [same] }), k2 = maker(d2); assert.deepEqual((await k2.create()).found, ["nego"]); assert.equal(k2.get("nego"), open.id);
  // jedna osoba ma w nim dodatkowe pozwolenie na czytanie historii, jedna go nie widzi (przestałaby dostawać powiadomienia); ktoś bez historii to nie przeszkoda
  const quietAll = RULES.map((o) => (o.id === GUILD ? { ...o, deny: String(VIEW | HISTORY) } : o)), one = (extra) => ({ ...open, permission_overwrites: [...quietAll, ...extra] }), like = { permission_overwrites: quietAll };
  assert.deepEqual((await maker(discord({ like, extra: [one([{ id: MATE.user.id, type: 1, allow: String(HISTORY), deny: "0" }])] })).create()).failed.map((f) => f.kind), ["nego"]);
  assert.deepEqual((await maker(discord({ like, extra: [one([{ id: MATE.user.id, type: 1, allow: "0", deny: String(VIEW) }])] })).create()).failed.map((f) => f.kind), ["nego"]);
  assert.deepEqual((await maker(discord({ like, extra: [one([{ id: MATE.user.id, type: 1, allow: "0", deny: String(HISTORY) }])] })).create()).found, ["nego"]);
  // bot nie widzi kanału „na granicy”: nie bierze wzoru z kanału okazji, który mogą widzieć wszyscy
  const d3 = discord({ like: { permission_overwrites: [] } }); d3.channels.splice(d3.channels.findIndex((c) => c.id === NEAR), 1); const r3 = await maker(d3).create();
  assert.deepEqual(r3.failed.map((f) => f.kind), ["nego", "fault"]); assert.match(r3.failed[0].error, /nie widzę kanału „na granicy”/); assert.deepEqual(r3.made, ["olx", "list", "sell", "spend"]);
  // bez ustawionego kanału „na granicy” wszystko staje obok okazji
  const d4 = discord(), k4 = createNotify({ dataDir: tmp(), rest: d4.rest, guild: () => GUILD, base: () => ({ deal: DEAL, near: "" }), sleep: async () => {} }); assert.equal((await k4.create()).ok, true);
  // ktoś nie może czytać historii, a bot nie może tego przepisać: lepiej brak kanału niż kanał bez tego zakazu
  const quiet = [...RULES, { id: "753456789012345678", type: 0, allow: "0", deny: String(HISTORY) }], d5 = discord({ like: { permission_overwrites: quiet }, allow: (b) => (b.permission_overwrites || []).every((o) => !((BigInt(o.allow) | BigInt(o.deny)) & HISTORY)) || 403 });
  assert.equal((await maker(d5).create()).ok, false); assert.equal(d5.channels.length, 3);
});

await test("Bot przeniesiony na inny serwer nie pisze na kanały poprzedniego", async () => {
  const d = discord(), k = maker(d); await k.create(); assert.ok(k.get("olx"));
  const other = createNotify({ dataDir: k.dir, rest: d.rest, guild: () => "999999999999999999", base: () => ({ deal: DEAL, near: NEAR }) });
  assert.equal(other.get("olx"), null); assert.equal((await other.send("olx", { content: "x" }, DEAL)).channelId, DEAL); assert.ok(other.list().every((x) => !x.channel));
});

await test("Zmiana serwera w Ustawieniach w trakcie zakładania kanałów: nic z dawnego serwera się nie zapisuje", async () => {
  let g = GUILD; const d = discord(), { rest } = d, k = createNotify({ dataDir: tmp(), guild: () => g, base: () => ({ deal: DEAL, near: NEAR }), sleep: async () => {}, rest: async (...a) => { const r = await rest(...a); if (/messages$/.test(a[1]) && d.posts.length === 2) g = "999999999999999999"; return r; } });
  const res = await k.create(); assert.equal(res.ok, false); assert.match(res.failed.at(-1).error, /zmieniły się ustawienia serwera/); assert.ok(k.list().every((x) => !x.channel)); assert.ok(d.channels.length <= 5, "dalej już nie zakłada");
  // kanał o tej nazwie widzą te same osoby, ale brakuje w nim zakazu czytania historii
  const quiet = [...RULES, { id: "753456789012345678", type: 0, allow: "0", deny: String(HISTORY) }], d2 = discord({ like: { permission_overwrites: quiet }, extra: [{ id: "863456789012345678", type: 0, name: "olx-wygasa", parent_id: CAT, permission_overwrites: RULES }] }), r2 = await maker(d2).create();
  assert.deepEqual(r2.failed.map((f) => f.kind), ["olx"]); assert.equal(r2.made.length, 5);
});

await test("Wysyłanie: na swój kanał, bez niego na dawny; skasowany kanał przestaje się liczyć, awaria Discorda nie zmienia kanału", async () => {
  const d = discord(), k = maker(d), body = { content: "x" };
  assert.equal((await k.send("olx", body, DEAL)).channelId, DEAL);
  await k.create(); const own = k.get("olx");
  assert.equal((await k.send("olx", body, DEAL)).channelId, own);
  d.dead.set(own, 500); const bad = await k.send("olx", body, DEAL); assert.equal(bad.r.status, 500); assert.equal(bad.channelId, own); assert.equal(d.posts.at(-1).channel_id, own, "przy awarii nie dubluje na drugi kanał");
  d.dead.set(own, 403); assert.equal((await k.send("olx", body, DEAL)).channelId, DEAL); assert.equal(k.get("olx"), own);
  d.dead.set(own, 404); assert.equal((await k.send("olx", body, DEAL)).channelId, DEAL); assert.equal(k.get("olx"), null);
  assert.equal(maker(d, k.dir).get("olx"), null, "zapisane na dysku");
});

// ── cały bot ──
const text = (custom_id, value) => ({ component: { type: 4, custom_id, value } });
const adPage = ({ price = "1.200 €", deleted = false, paused = false } = {}) => `<link rel="canonical" href="${LINK}"/><script>showPausedVeil: ${paused}, showDeletedVeil: ${deleted}</script><h1 id="viewad-title">Specialized Enduro</h1><h2 class="x" id="viewad-price">${price}</h2><p id="viewad-description-text">Opis</p>`;
const EMBED = { title: "🚲 OKAZJA: Specialized Enduro", url: LINK, color: 0x22c55e, fields: [{ name: "💰 Cena z ogłoszenia", value: "**1200€**", inline: true }, { name: "📍 Lokalizacja", value: "74906 Bad Rappenau", inline: true }, { name: MESSAGE_FIELD, value: "```\nHallo, 900 €\n```" }] };
async function setup({ t0 = Date.UTC(2026, 11, 23, 11, 0), opts = {} } = {}) {
  const w = { t: t0, d: discord(opts), page: adPage(), dir: tmp(), hooks: [], logs: [] };
  const fetchImpl = async (url, o = {}) => {
    const route = String(url).replace("https://discord.com/api/v10", ""), body = typeof o.body === "string" ? JSON.parse(o.body) : o.body;
    if (/^\/(interactions|webhooks)\//.test(route)) { if (w.lost) throw new Error("fetch failed"); w.onHook?.(); w.hooks.push({ method: o.method, url: route, body }); return answer(200, { id: "1" }); }
    return w.d.rest(o.method, route, body);
  };
  class WS { constructor() {} send() {} close() {} }
  const make = () => createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: WS, log: (m) => w.logs.push(m), now: () => w.t, statsTickMs: 0, dealsGapMs: 0, scrape: async () => { const text = w.page; await w.onPage?.(); return { status: 200, text }; } });
  w.svc = make(); w.restart = () => { w.svc.stop(); w.svc = make(); };
  await w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "instant", town: "Testowo", name: "Jan" } });
  w.publish = (o = {}) => w.svc.bridge({ action: "publish", category: "deal", noticeId: "deal-1", payload: { embeds: [EMBED] }, deal: { location: "74906 Bad Rappenau" },
    evaluation: { url: LINK, title: "Specialized Enduro", verdict: "approved", model: "m", reason: "r", category: "full", priceEur: 1200 }, ...o });
  const run = async (i) => { const n = w.hooks.length; await w.svc.handleInteraction({ id: "i" + n, token: "tok", application_id: "app", ...i }); const all = w.hooks.slice(n); return { ...all.find((c) => /\/callback$/.test(c.url)).body, more: all.filter((c) => !/\/callback$/.test(c.url)).map((c) => c.body) }; };
  w.rec = () => w.svc.deals.get(LID);
  w.click = (custom_id, member = OWNER, extra = {}) => run({ type: 3, guild_id: GUILD, channel_id: w.rec()?.channelId || DEAL, member, data: { custom_id }, message: { id: w.rec()?.messageId || "1", flags: 0 }, ...extra });
  // na priv Discord podaje samą osobę: bez serwera, bez uprawnień i bez pseudonimu
  w.dm = (custom_id, who = OWNER, extra = {}) => run({ type: 3, channel_id: "9" + who.user.id.slice(1), user: who.user, data: { custom_id }, message: { id: w.rec()?.dm?.id || "1", flags: 0 }, ...extra });
  w.command = (options, member = OWNER) => run({ type: 2, guild_id: GUILD, channel_id: DEAL, member, data: { name: "ustaw", options } });
  w.inDm = (who) => w.d.posts.filter((p) => p.channel_id === "9" + who.user.id.slice(1));
  w.on = (id) => w.d.posts.filter((p) => p.channel_id === id);
  w.edits = (id) => w.d.calls.filter((c) => c.method === "PATCH" && c.url.endsWith("/messages/" + id)).map((c) => c.body);
  return w;
}
const ids = (m) => m.components.flatMap((r) => r.components.map((c) => c.custom_id));

await test("/ustaw kanaly i /ustaw kanal: osobne kanały z komendy, tylko dla zarządzających; Ustawienia skanera widzą to samo", async () => {
  const w = await setup();
  assert.deepEqual(USTAW_COMMAND.options.map((o) => o.name), ["kanaly", "kanal", "osoba"]);
  const kinds = USTAW_COMMAND.options[1].options[0].choices.map((c) => c.value); for (const k of [...Object.keys(NOTIFY), "stats", "checked", "deals"]) assert.ok(kinds.includes(k), k);
  assert.match((await w.command([{ name: "kanaly", type: 1 }], MATE)).data.content, /Zarządzanie serwerem/); assert.equal(w.d.channels.length, 3);
  const before = await w.svc.bridge({ action: "channels", op: "list" }); assert.equal(before[1].ok, true); assert.equal(before[1].channels.length, 6); assert.ok(before[1].channels.every((c) => !c.channel));
  const r = await w.command([{ name: "kanaly", type: 1 }]); assert.equal(r.type, 5); assert.match(r.more[0].content, /✅ Każde powiadomienie ma swój kanał/); assert.equal(w.d.channels.length, 9);
  assert.ok((await w.svc.bridge({ action: "channels", op: "list" }))[1].channels.every((c) => c.channel));
  const set = await w.command([{ name: "kanal", type: 1, options: [{ name: "rodzaj", value: "remind" }, { name: "kanal", value: UNC }] }]);
  assert.match(set.more[0].content, /✅ Ustawione: ⏰ sprzedawca nie odpisał przychodzi teraz na <#423456789012345678>/); assert.equal(w.svc.notify.get("remind"), UNC);
  const w2 = await setup(), made = await w2.svc.bridge({ action: "channels", op: "create" }); assert.equal(made[1].ok, true); assert.equal(made[1].made.length, 6); assert.equal(w2.d.channels.length, 9);
  const w3 = await setup({ opts: { allow: () => 403, category: { permission_overwrites: [] } } }), no = await w3.svc.bridge({ action: "channels", op: "create" }); assert.equal(no[1].ok, false); assert.match(no[1].error, /Zarządzanie kanałami/);
});

await test("„🎲 Usterka do wyjaśnienia” i „🤝 Do negocjacji” idą na swoje kanały, a przyciski i zmiany działają tam, gdzie wiadomość jest", async () => {
  const w = await setup(); await w.svc.notify.create(); const { get } = w.svc.notify;
  await w.publish({ category: "near", kind: "fault", evaluation: { url: LINK, title: "Specialized Enduro", verdict: "near", model: "m", reason: "r", category: "elektryk_gorski", priceEur: 1200 } });
  assert.equal(w.rec().channelId, get("fault")); assert.equal(w.on(NEAR).length, 0);
  w.t += 15 * MIN; await w.svc.deals.tick(); assert.ok(w.d.calls.some((c) => c.method === "PATCH" && c.url === `/channels/${get("fault")}/messages/${w.rec().messageId}`));
  const n = await setup(); await n.svc.notify.create();
  await n.publish({ category: "near", deal: { location: "74906 Bad Rappenau", offer: 900, maxPrice: 1050, profit: 300 }, evaluation: { url: LINK, title: "Specialized Enduro", verdict: "near", model: "m", reason: "r", category: "full", priceEur: 1200 } });
  assert.equal(n.rec().channelId, NEAR, "zwykłe „na granicy” zostaje na swoim kanale");
  n.t += 3 * DAY + HOUR; await n.svc.deals.tick();
  const own = n.svc.notify.get("nego"); assert.equal(n.rec().channelId, own); assert.match(n.on(own).at(-1).body.embeds[0].title, /🤝 DO NEGOCJACJI/); assert.equal(n.on(NEAR).length, 1);
  n.page = adPage({ paused: true }); await n.click("deal:take:" + LID); n.t += 12 * HOUR; await n.svc.deals.tick();
  assert.equal(n.rec().status, "take"); assert.ok(n.d.calls.some((c) => c.method === "PATCH" && c.url === `/channels/${own}/messages/${n.rec().messageId}`), "poprawia wiadomość na nowym kanale");
});

await test("Magazyn: „OLX wygasa”, „rower stoi” i „długo wisi” — każde na swoim kanale", async () => {
  const w = await setup(); await w.svc.notify.create(); const { get } = w.svc.notify;
  const day = (n) => new Date(w.t - n * DAY).toISOString().slice(0, 10).split("-").reverse().join(".");
  const r = w.svc.stock.importBikes([{ title: "Stoi", bought: day(20), eur: 500 }, { title: "Wygasa", bought: day(40), listed: day(28), eur: 500, ask: 4000 }, { title: "Wisi", bought: day(90), listed: day(70), eur: 500, ask: 4000 }]);
  assert.equal(r.added.length, 3, JSON.stringify(r));
  for (let i = 0; i < 12; i++) { w.t += DAY; await w.svc.stock.tick(); }
  for (const [kind, title] of [["list", "Stoi"], ["olx", "Wygasa"], ["sell", "Wisi"]]) { const own = w.on(get(kind)).slice(1); assert.ok(own.some((p) => p.body.content.includes(title)), `${kind}: ${own.map((p) => p.body.content)}`); }
  assert.equal(w.on(DEAL).length, 0, "na kanale okazji nic z magazynu");
});

await test("„Napisałem” na kanale: karta roweru przychodzi na priv, a rozmowa toczy się tam; karta na kanale pokazuje to samo", async () => {
  const w = await setup(); await w.publish();
  const r = await w.click("deal:wrote:" + LID); assert.equal(r.type, 7); assert.match(r.more[0].content, /masz teraz na priv/); assert.equal(r.more[0].flags, 64, "na kanale widzi to tylko klikający");
  const [card] = w.inDm(OWNER); assert.match(card.body.content, /Prowadzisz ten rower/); assert.ok(ids(card.body).includes("deal:replied:" + LID)); assert.ok(ids(card.body).includes("say:open:" + LID)); assert.ok(ids(card.body).includes(`tr:open:${LID}:0`));
  assert.equal(card.body.embeds[0].title, EMBED.title);
  // druga zmiana na kanale: ta sama karta na priv się zmienia, bez nowej wiadomości i bez dopisku
  const again = await w.click("deal:replied:" + LID); assert.equal(again.more.length, 0); assert.equal(w.inDm(OWNER).length, 1); assert.match(JSON.stringify(w.edits(card.id).at(-1)), /Sprzedawca odpisał/);
  // na priv: transport zostaje w rozmowie (bez „widoczne tylko dla Ciebie”), a zmiana statusu poprawia też kartę na kanale
  const tr = await w.dm(`tr:open:${LID}:0`); assert.equal(tr.type, 4); assert.equal((tr.data.flags || 0) & 64, 0); assert.match(JSON.stringify(tr.data), /Bad Rappenau/);
  const lost = await w.dm("deal:lost:" + LID); assert.notEqual(lost.type, 9);
  const back = await w.dm("deal:wrote:" + LID); assert.equal(back.type, 7); assert.match(back.data.content, /Prowadzisz ten rower/); assert.equal(w.rec().by.name, "Szef", "pseudonim z serwera, którego na priv nie widać"); assert.match(JSON.stringify(w.edits(w.rec().messageId).at(-1)), /napisał do sprzedawcy/);
  const old = { id: "551", flags: 0, components: card.body.components }; // dawna karta w tej samej rozmowie: transport przychodzi pod nią, a karta zostaje
  assert.equal((await w.dm(`tr:open:${LID}:0`, OWNER, { message: old })).type, 4); assert.equal((await w.dm(`tr:open:${LID}:0`, OWNER, { message: { id: "552", flags: 0, components: tr.data.components } })).type, 7, "„Następni” zmienia wiadomość z transportem");
  const free = await w.dm("deal:take:" + LID); assert.equal(free.type, 7); const none = await w.dm("deal:take:" + LID); assert.match(none.data.content, /już nie prowadzisz/); assert.equal(w.rec().by, null);
});

await test("Przypomnienie po dobie idzie na priv, pod kartę roweru, z ponowieniem do skopiowania", async () => {
  const w = await setup(); await w.publish(); await w.click("deal:wrote:" + LID);
  w.t += REMIND_AFTER + MIN; await w.svc.deals.tick();
  const [card, note] = w.inDm(OWNER); assert.match(note.body.content, /^⏰ Minęła doba od wiadomości/); assert.match(note.body.content, /Ich hätte weiterhin Interesse/); assert.equal(note.body.message_reference.message_id, card.id);
  assert.equal(w.on(DEAL).length, 1, "na kanale tylko sama okazja"); assert.equal(w.rec().remindAt, null);
  const nudge = await w.dm("deal:nudge:" + LID, OWNER, { message: { id: note.id, flags: 0 } }); assert.match(nudge.data.content, /^Hallo,/); assert.equal((nudge.data.flags || 0) & 64, 0);
  await w.svc.deals.tick(); assert.equal(w.inDm(OWNER).length, 2, "drugi raz nie przypomina");
});

await test("Rower wzięty przed tą wersją: przypomnienie najpierw przynosi kartę na priv", async () => {
  const w = await setup(); await w.publish(); await w.click("deal:wrote:" + LID); w.rec().dm = null; w.d.posts.length = 0;
  w.t += REMIND_AFTER + MIN; await w.svc.deals.tick();
  assert.equal(w.inDm(OWNER).length, 2); assert.match(w.inDm(OWNER)[0].body.content, /Prowadzisz ten rower/); assert.match(w.inDm(OWNER)[1].body.content, /Minęła doba/);
});

await test("Wyłączone wiadomości prywatne: bot mówi raz na dobę, jak je włączyć, a przypomnienie wraca na kanał", async () => {
  const w = await setup(); w.d.closed.add("9" + OWNER.user.id.slice(1)); await w.publish();
  const r = await w.click("deal:take:" + LID); assert.equal(r.type, 7); assert.match(r.more[0].content, /wyłączone wiadomości prywatne/);
  assert.equal((await w.click("deal:wrote:" + LID)).more.length, 0, "drugi raz już o tym nie mówi"); assert.equal(w.rec().dm, null);
  w.t += REMIND_AFTER + MIN; await w.svc.deals.tick();
  const note = w.on(DEAL).at(-1); assert.match(note.body.content, /^⏰ <@700000000000000001> minęła doba/); assert.deepEqual(note.body.allowed_mentions.users, [OWNER.user.id]); assert.equal(note.body.message_reference.message_id, w.rec().messageId);
  // z własnym kanałem przypomnień: tam, z linkiem do karty
  const v = await setup(); await v.svc.notify.set("remind", UNC); v.d.closed.add("9" + OWNER.user.id.slice(1)); await v.publish(); await v.click("deal:wrote:" + LID);
  v.t += REMIND_AFTER + MIN; await v.svc.deals.tick();
  assert.match(v.on(UNC).at(-1).body.content, new RegExp(`\\[pod okazją\\]\\(https://discord\\.com/channels/${GUILD}/${DEAL}/${v.rec().messageId}\\)`)); assert.equal(v.on(UNC).at(-1).body.message_reference, undefined);
  v.d.closed.clear(); v.t += HOUR; assert.match((await v.click("deal:replied:" + LID)).more[0].content, /masz teraz na priv/, "po włączeniu wiadomości karta przychodzi");
});

await test("Na priv zmienia status tylko osoba, która prowadzi rower; obcy, nieznany kanał i odebrane uprawnienia nic nie zrobią", async () => {
  const w = await setup(); await w.publish(); w.svc.deals.setAllowed(MATE.user.id, true);
  await w.click("deal:take:" + LID, MATE); const card = w.rec().dm; assert.equal(card.uid, MATE.user.id);
  assert.match((await w.dm("deal:wrote:" + LID, OWNER)).data.content, /skonfigurowanym serwerze/, "bot nie pisał jeszcze do tej osoby"); assert.equal(w.rec().status, "take");
  assert.match((await w.dm("deal:wrote:" + LID, MATE, { channel_id: "923456789012345678" })).data.content, /skonfigurowanym serwerze/);
  assert.equal((await w.dm("deal:wrote:" + LID, MATE)).type, 7); assert.equal(w.rec().status, "wrote");
  // właściciel przejmuje rower: kolega widzi to na swojej karcie i już nic nie zmienia
  await w.click("deal:take:" + LID, OWNER); assert.equal(w.rec().by.id, OWNER.user.id); assert.match(w.edits(card.id).at(-1).content, /Ten rower prowadzi teraz \*\*Szef\*\*/);
  assert.match((await w.dm("deal:lost:" + LID, MATE, { message: { id: card.id, flags: 0 } })).data.content, /prowadzi już|Statusy i transport/); assert.equal(w.rec().status, "take");
  // zarządzający klika „Odpisał” za kolegę, który nie ma jeszcze karty: karta idzie do kolegi, a zarządzający nie czyta, że ma ją u siebie
  const m = await setup(); await m.publish(); m.svc.deals.setAllowed(MATE.user.id, true); await m.click("deal:wrote:" + LID, MATE); m.rec().dm = null; m.d.posts.length = 0;
  assert.equal((await m.click("deal:replied:" + LID, OWNER)).more.length, 0); assert.equal(m.inDm(MATE).length, 1); assert.equal(m.inDm(OWNER).length, 0); assert.equal(m.rec().by.id, MATE.user.id);
  // odebrane uprawnienia kończą też rozmowę na priv
  const v = await setup(); await v.publish(); v.svc.deals.setAllowed(MATE.user.id, true); await v.click("deal:take:" + LID, MATE); v.svc.deals.setAllowed(MATE.user.id, false);
  assert.match((await v.dm("deal:wrote:" + LID, MATE, { message: { id: "1", flags: 0 } })).data.content, /Statusy i transport ustawia właściciel/); assert.equal(v.rec().status, "take");
  assert.match((await v.dm("mag:list", MATE, { message: { id: "1", flags: 0 } })).data.content, /Magazyn prowadzi właściciel/);
});

await test("Zarządzający na priv prowadzi swój rower do końca: „Kupiłem” i magazyn działają bez uprawnień z serwera, a po restarcie dalej wiadomo, czyja to rozmowa", async () => {
  const w = await setup(); await w.publish(); await w.click("deal:wrote:" + LID); w.restart(); await w.svc.bridge({ action: "config", setup: CFG });
  assert.equal((await w.dm("deal:bought:" + LID)).type, 9);
  const r = await w.dm("deal:bought-save:" + LID, OWNER, { type: 5, data: { custom_id: "deal:bought-save:" + LID, components: [text("price", "1100")] } });
  assert.equal(r.type, 7); assert.equal(w.rec().status, "bought"); assert.equal(w.rec().buyPrice, 1100); assert.match(r.more[0].content, /Rower jest już w magazynie/); assert.equal((r.more[0].flags || 0) & 64, 0);
  const bike = await w.dm("mag:open:" + LID); assert.equal(bike.type, 4); assert.match(JSON.stringify(bike.data), /Specialized Enduro/);
  const list = await w.dm("mag:list", OWNER, { message: { id: "77", flags: 0 } }); assert.equal(list.type, 7, "z wiadomości na priv zmienia ją samą");
  assert.match(JSON.stringify(w.edits(w.rec().messageId).at(-1)), /Kupiony za/);
});

await test("„Biorę” i zaraz „Napisałem”: na priv przychodzi jedna karta", async () => {
  const w = await setup(); await w.publish();
  await Promise.all([w.click("deal:take:" + LID), w.click("deal:wrote:" + LID)]);
  assert.equal(w.inDm(OWNER).length, 1); assert.equal(w.rec().status, "wrote"); assert.match(JSON.stringify(w.edits(w.inDm(OWNER)[0].id).at(-1) || w.inDm(OWNER)[0].body), /napisał do sprzedawcy/);
});

const DM = "9" + OWNER.user.id.slice(1);
await test("Discord nie odpowiada: kliknięcie działa, a kartę na priv dosyła zegar albo następne kliknięcie", async () => {
  const w = await setup(); await w.publish(); w.d.dead.set(DM, 500);
  const r = await w.click("deal:take:" + LID); assert.equal(r.type, 7); assert.equal(r.more.length, 0); assert.equal(w.rec().status, "take");
  w.d.dead.clear(); assert.match((await w.click("deal:wrote:" + LID)).more[0].content, /masz teraz na priv/);
  const v = await setup(); await v.publish(); v.d.dead.set(DM, 503); await v.click("deal:take:" + LID); v.d.dead.clear();
  v.t += 6 * MIN; await v.svc.deals.tick(); assert.equal(v.inDm(OWNER).length, 1); v.t += 6 * MIN; await v.svc.deals.tick(); assert.equal(v.inDm(OWNER).length, 1);
  // zwolniony rower karty już nie potrzebuje
  const u = await setup(); await u.publish(); u.d.dead.set(DM, 503); await u.click("deal:take:" + LID); await u.click("deal:take:" + LID); u.d.dead.clear(); u.t += 6 * MIN; await u.svc.deals.tick(); assert.equal(u.inDm(OWNER).length, 0);
});

await test("Discord nie przyjmuje treści (HTTP 400): bot nie wmawia, że wiadomości prywatne są wyłączone, a przypomnienie idzie na kanał", async () => {
  const w = await setup(); await w.publish(); w.d.dead.set(DM, 400); assert.equal((await w.click("deal:wrote:" + LID)).more.length, 0);
  w.t += REMIND_AFTER + MIN; await w.svc.deals.tick(); assert.match(w.on(DEAL).at(-1).body.content, /minęła doba/); assert.equal(w.rec().remindAt, null);
});

await test("Odpowiedź na kliknięcie nie doszła do Discorda: status jest zapisany, więc karta na kanale i na priv i tak się zmienia", async () => {
  const w = await setup(); await w.publish(); w.lost = true; const n = w.d.calls.length;
  await w.svc.handleInteraction({ id: "ix", token: "tok", application_id: "app", type: 3, guild_id: GUILD, channel_id: DEAL, member: OWNER, data: { custom_id: "deal:wrote:" + LID }, message: { id: "77", flags: 0 } });
  assert.equal(w.rec().status, "wrote"); assert.equal(w.inDm(OWNER).length, 1); assert.ok(w.d.calls.slice(n).some((c) => c.method === "PATCH" && c.url.endsWith(w.rec().messageId)));
});

await test("Przypomnienie przy chwilowej awarii Discorda czeka i idzie na priv, a na kanał dopiero po piątej nieudanej próbie", async () => {
  const w = await setup(); await w.publish(); await w.click("deal:wrote:" + LID); w.t += REMIND_AFTER + MIN; w.d.dead.set(DM, 429); await w.svc.deals.tick();
  assert.equal(w.on(DEAL).length, 1, "na kanale nic"); assert.ok(w.rec().remindAt > w.t); w.d.dead.clear(); w.t += 31 * MIN; await w.svc.deals.tick();
  assert.match(w.inDm(OWNER).at(-1).body.content, /Minęła doba/); assert.equal(w.on(DEAL).length, 1); assert.equal(w.rec().remindAt, null);
  const v = await setup(); await v.publish(); await v.click("deal:wrote:" + LID); v.t += REMIND_AFTER + MIN; v.d.dead.set(DM, 503);
  for (let i = 0; i < 5; i++) { assert.equal(v.on(DEAL).length, 1, `próba ${i + 1}`); await v.svc.deals.tick(); v.t += 31 * MIN; }
  assert.equal(v.on(DEAL).length, 2); assert.match(v.on(DEAL)[1].body.content, /minęła doba/); assert.equal(v.rec().remindAt, null);
});

await test("„Odpisał” kliknięte, gdy przypomnienie właśnie się wysyła: przypomnienia nie ma", async () => {
  for (const act of ["replied", "take"]) { // „take” dwa razy zwalnia rower, więc nie ma już prowadzącego
    const w = await setup(); await w.publish(); await w.click("deal:wrote:" + LID); w.rec().dm = null; w.d.posts.length = 0; w.t += REMIND_AFTER + MIN;
    const { rest } = w.d; w.d.rest = async (...a) => { if (a[1] === "/users/@me/channels" || a[1] === `/channels/${DM}/messages`) { w.d.rest = rest; w.svc.deals.act(LID, act, { id: OWNER.user.id, name: "Szef" }); if (act === "take") w.svc.deals.act(LID, act, { id: OWNER.user.id, name: "Szef" }); } return rest(...a); };
    await w.svc.deals.tick(); assert.ok(!w.d.posts.some((p) => /inęła doba/.test(p.body.content || "")), act); assert.equal(w.rec().status, act === "take" ? null : "replied");
  }
});

await test("Nowy alert o tym samym rowerze w trakcie wysyłania karty: karta na priv jest jedna i pokazuje nowy alert", async () => {
  const w = await setup(); await w.publish(); const { rest } = w.d, first = w.rec().messageId;
  w.d.rest = async (...a) => { if (a[1] === `/channels/${DM}/messages`) { w.d.rest = rest; await w.publish({ noticeId: "deal-2" }); } return rest(...a); };
  await w.click("deal:take:" + LID); assert.notEqual(w.rec().messageId, first); assert.ok(w.rec().dm?.id);
  await w.click("deal:wrote:" + LID); w.t += MIN; await w.svc.deals.tick(); assert.equal(w.inDm(OWNER).length, 1);
});

await test("Stare sprawdzenie ogłoszenia nie zmienia nowego alertu, a przypomnienie nie przychodzi dobę za wcześnie", async () => {
  // „do negocjacji” pobiera stronę, a w tym czasie przychodzi alert po obniżce; stara strona mówi „usunięte”
  const near = { category: "near", deal: { location: "74906 Bad Rappenau", offer: 900, maxPrice: 1050, profit: 300 }, evaluation: { url: LINK, title: "Specialized Enduro", verdict: "near", model: "m", reason: "r", category: "full", priceEur: 1200 } };
  const w = await setup(); await w.publish(near); w.t += 3 * DAY + HOUR; w.page = adPage({ deleted: true }); w.onPage = async () => { w.onPage = null; w.t += 1000; await w.publish({ noticeId: "deal-2" }); };
  await w.svc.deals.tick(); assert.equal(w.rec().ad, null); assert.ok(w.rec().nextCheckAt > w.t); assert.equal(w.rec().status, null); assert.equal(w.d.posts.filter((p) => /DO NEGOCJACJI/.test(JSON.stringify(p.body))).length, 0);
  // dwa zaległe przypomnienia: gdy wysyła się pierwsze, przy drugim rowerze ktoś jeszcze raz klika „Napisałem”
  const v = await setup(), L2 = "6900000002"; await v.publish(); await v.publish({ noticeId: "x2", evaluation: { url: LINK.replace(LID, L2), title: "Drugi", verdict: "approved", model: "m", reason: "r", category: "full", priceEur: 1200 } });
  const me = { id: OWNER.user.id, name: "Szef" }; await v.click("deal:wrote:" + LID); v.svc.deals.act(L2, "wrote", me); await v.svc.deals.syncDm(v.svc.deals.get(L2)); v.t += REMIND_AFTER + MIN; const { rest } = v.d;
  v.d.rest = async (...a) => { if (a[0] === "POST" && /inęła doba/.test(a[2]?.content || "")) { v.d.rest = rest; v.svc.deals.act(L2, "wrote", me); } return rest(...a); };
  await v.svc.deals.tick(); assert.equal(v.inDm(OWNER).filter((p) => /inęła doba/.test(p.body.content)).length, 1); assert.ok(v.svc.deals.get(L2).remindAt > v.t + 20 * HOUR);
});

await test("Discord przyjął kartę, ale odpowiedź zginęła: ponowienie po minucie ma ten sam znacznik i poprawia kartę", async () => {
  const w = await setup(); await w.publish(); const { rest } = w.d; w.d.rest = async (...a) => { const r = await rest(...a); if (a[1] === `/channels/${DM}/messages`) { w.d.rest = rest; throw new Error("socket hang up"); } return r; };
  await w.click("deal:take:" + LID); assert.equal(w.rec().dm, null); w.t += 2 * MIN; await w.svc.deals.tick();
  const [a, b] = w.inDm(OWNER).map((p) => p.body); assert.ok(a.nonce && a.nonce.length <= 25 && a.enforce_nonce); assert.equal(a.nonce, b.nonce); assert.ok(w.edits(w.rec().dm.id).length >= 1);
  await w.click("deal:take:" + LID); w.t += MIN; await w.click("deal:take:" + LID); assert.equal(w.inDm(OWNER).length, 2, "zwolniony i wzięty znowu: ta sama karta");
  // zamiast czekać na zegar, klika po 15 sekundach „Napisałem”: znacznik jest ten sam
  const v = await setup(); await v.publish(); const send = v.d.rest; v.d.rest = async (...a) => { const r = await send(...a); if (a[1] === `/channels/${DM}/messages`) { v.d.rest = send; throw new Error("socket hang up"); } return r; };
  await v.click("deal:take:" + LID); v.t += 15000; await v.click("deal:wrote:" + LID); const two = v.inDm(OWNER).map((p) => p.body.nonce); assert.equal(two.length, 2); assert.equal(two[0], two[1]);
});

await test("Cofnięcie uprawnień jest ważniejsze od kliknięcia, które czekało w kolejce", async () => {
  const w = await setup(); await w.publish(); w.svc.deals.setAllowed(MATE.user.id, true); const { rest } = w.d;
  // cofnięte, gdy odpowiedź na kliknięcie szła jeszcze do Discorda
  w.onHook = () => { w.onHook = null; w.svc.deals.setAllowed(MATE.user.id, false); }; await w.click("deal:wrote:" + LID, MATE);
  assert.equal(w.rec().status, "wrote"); assert.equal(w.inDm(MATE).length, 0); assert.equal(w.svc.deals.dmLead(w.rec(), MATE.user.id), false); w.t += 2 * MIN; await w.svc.deals.tick(); assert.equal(w.inDm(MATE).length, 0);
  // przywrócone po godzinie: karta przychodzi bez klikania, a przypomnienie idzie na priv
  w.t += HOUR; w.svc.deals.setAllowed(MATE.user.id, true); await w.svc.deals.tick(); assert.equal(w.inDm(MATE).length, 1); assert.equal(w.svc.deals.dmLead(w.rec(), MATE.user.id), true);
  w.t += REMIND_AFTER; await w.svc.deals.tick(); assert.match(w.inDm(MATE).at(-1).body.content, /Minęła doba/); assert.equal(w.on(DEAL).length, 1);
  // cofnięte w trakcie samej wysyłki
  const v = await setup(); await v.publish(); v.svc.deals.setAllowed(MATE.user.id, true); const send = v.d.rest; v.d.rest = async (...a) => { const r = await send(...a); if (a[1] === `/channels/9${MATE.user.id.slice(1)}/messages`) v.svc.deals.setAllowed(MATE.user.id, false); return r; };
  await v.click("deal:wrote:" + LID, MATE); assert.equal(v.svc.deals.dmLead(v.rec(), MATE.user.id), false); assert.equal(v.rec().dm, null); assert.ok(rest);
});

await test("Cofnięte uprawnienia: przypomnienie nie otwiera rozmowy na priv na nowo, a ponownie dodana osoba dostaje kartę", async () => {
  const w = await setup(); await w.publish(); w.svc.deals.setAllowed(MATE.user.id, true); await w.click("deal:wrote:" + LID, MATE); w.svc.deals.setAllowed(MATE.user.id, false);
  w.t += REMIND_AFTER + MIN; await w.svc.deals.tick(); assert.equal(w.inDm(MATE).length, 1, "tylko dawna karta"); assert.equal(w.rec().dm, null); assert.match(w.on(DEAL).at(-1).body.content, /<@700000000000000002> minęła doba/);
  assert.match((await w.dm("deal:replied:" + LID, MATE)).data.content, /Statusy i transport ustawia właściciel/); assert.equal(w.rec().status, "wrote");
  const [card] = w.inDm(MATE); w.svc.deals.setAllowed(MATE.user.id, true); await w.svc.deals.tick(); assert.equal(w.inDm(MATE).length, 1, "wraca ta sama karta"); assert.equal(w.rec().dm.id, card.id); assert.ok(w.edits(card.id).length > 0);
  assert.equal((await w.dm("deal:replied:" + LID, MATE)).type, 7); assert.equal(w.rec().status, "replied"); assert.equal(w.inDm(MATE).length, 1);
  // cofnięte, a potem kliknięcie zarządzającego na serwerze: też ta sama karta; gdy rower prowadzi już ktoś inny, dawna karta nie wraca
  const v = await setup(); await v.publish(); await v.click("deal:take:" + LID); const mine = v.rec().dm.id; v.svc.deals.setAllowed(OWNER.user.id, false); assert.equal(v.rec().dm, null); await v.click("deal:wrote:" + LID); assert.equal(v.rec().dm.id, mine); assert.equal(v.inDm(OWNER).length, 1);
  v.svc.deals.setAllowed(MATE.user.id, true); await v.click("deal:take:" + LID); await v.click("deal:take:" + LID); await v.click("deal:take:" + LID, MATE); const his = v.rec().dm.id; v.svc.deals.setAllowed(MATE.user.id, false); await v.click("deal:wrote:" + LID); assert.notEqual(v.rec().dm.id, his); v.svc.deals.setAllowed(MATE.user.id, true); assert.equal(v.rec().dm.uid, OWNER.user.id);
});

console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("❌")).length;
console.log(`\n${results.length - bad}/${results.length} OK`);
process.exit(bad ? 1 : 0);
