// v6.96: wydatki na API — panel na kanale „wydatki”, kto kupuje następny, okienko „Kupiłem”, historia, wołanie przy końcu tokenów.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService } from "../lib/discord-service.mjs";
import { FALLBACK_USD, balance, parsePaid } from "../lib/spend.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const HOUR = 3600e3, T0 = Date.UTC(2026, 11, 29, 18, 0), GUILD = "123456789012345678", DEAL = "223456789012345678", CAT = "623456789012345678", PAY = "633456789012345678";
const CFG = { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL };
const A = { user: { id: "700000000000000001", username: "ala" }, nick: "Ala", permissions: "32" }, B = { user: { id: "700000000000000002", username: "olek", global_name: "Olek" }, permissions: "0" }, C = { user: { id: "700000000000000003", username: "obcy" }, permissions: "0" };

async function setup({ extra = [{ id: PAY, type: 0, name: "💸│wydatki", parent_id: "643456789012345678" }], nbp = () => ({ rates: [{ effectiveDate: "2026-12-29", mid: 3.6 }] }) } = {}) {
  const w = { t: T0, calls: [], n: 0, nbp, dir: fs.mkdtempSync(path.join(os.tmpdir(), "ddf-wyd-")), gone: new Set(), fail: 0, channels: [{ id: DEAL, type: 0, name: "okazje", parent_id: CAT }, ...extra] };
  const reply = (status, json = {}) => ({ ok: status < 300, status, headers: new Headers(), json: async () => json });
  const fetchImpl = async (url, o = {}) => {
    if (/api\.nbp\.pl/.test(url)) { const x = w.nbp(); w.calls.push({ url: "nbp" }); return x ? reply(200, x) : reply(503); }
    const c = { url: String(url).replace("https://discord.com/api/v10", ""), method: o.method, body: typeof o.body === "string" ? JSON.parse(o.body) : null }; w.calls.push(c);
    if (c.url === `/guilds/${GUILD}/channels`) { if (c.method === "GET") return reply(200, w.channels); const ch = { id: String(800000000000000000n + BigInt(++w.n)), ...c.body }; w.channels.push(ch); return reply(201, ch); }
    if (c.method === "PATCH" && w.fail) return reply(w.fail);
    if (c.method === "PATCH" && w.gone.has(c.url.split("/")[4])) return reply(404);
    return reply(200, c.method === "POST" && /\/messages$/.test(c.url) ? { id: (c.id = String(500000000000000000n + BigInt(++w.n))), channel_id: c.url.split("/")[2] } : {});
  };
  const make = () => createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: class { send() {} close() {} }, now: () => w.t, statsTickMs: 0 });
  w.svc = make(); w.restart = () => { w.svc.stop(); w.svc = make(); };
  await w.svc.bridge({ action: "config", setup: CFG });
  const run = async (i) => { const n = w.calls.length; await w.svc.handleInteraction({ id: `9${++w.n}`, token: "tok", application_id: "app", guild_id: GUILD, channel_id: PAY, ...i }); await w.svc.spend.idle(); const c = w.calls.slice(n); return { ...c.find((x) => /\/callback$/.test(x.url))?.body, more: c.filter((x) => /\/webhooks\//.test(x.url)).map((x) => x.body) }; };
  w.click = (custom_id, { member = A, msg = "1", priv = false, ...data } = {}) => run({ type: 3, member, data: { custom_id, ...data }, message: { id: msg, flags: priv ? 64 : 0 } });
  w.paid = (amount, cur, { member = A, what = "", msg = "1", ...i } = {}) => run({ type: 5, member, message: { id: msg, flags: 0 }, data: { custom_id: "wyd:buy-save", components: [{ component: { type: 4, custom_id: "amount", value: amount } }, { component: { type: 3, custom_id: "cur", values: [cur] } }, { component: { type: 4, custom_id: "what", value: what } }] }, ...i });
  w.who = (members, extraUsers = {}) => w.click("wyd:who-save", { priv: true, values: [...members.map((m) => m.user.id), ...Object.keys(extraUsers)], resolved: { users: { ...Object.fromEntries(members.map((m) => [m.user.id, m.user])), ...extraUsers }, members: Object.fromEntries(members.map((m) => [m.user.id, { nick: m.nick }])) } });
  w.posts = (ch = PAY) => w.calls.filter((c) => c.method === "POST" && c.url === `/channels/${ch}/messages`);
  w.create = () => w.svc.bridge({ action: "channels", op: "create" });
  w.panel = () => w.svc.spend.message().embeds[0];
  w.tokens = async () => { await w.svc.bridge({ action: "publish", category: "status", topup: true, payload: { content: "🪫" } }); await w.svc.spend.idle(); };
  return w;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

await test("Kwota wpisana ręką: przecinek, kropka, znak waluty ważniejszy od listy; niejasne wraca do poprawy", () => {
  for (const [t, c, want] of [["5,59", "usd", { amount: 5.59, cur: "usd" }], ["5.59 $", "pln", { amount: 5.59, cur: "usd" }], ["$5.5", "pln", { amount: 5.5, cur: "usd" }], ["23 zł", "usd", { amount: 23, cur: "pln" }], ["1 200", "pln", { amount: 1200, cur: "pln" }],
    ["1.200", "pln", null], ["", "usd", null], ["0", "usd", null], ["-5", "usd", null], ["5 €", "usd", null], ["$5 zł", "usd", null], ["30000", "pln", null], ["5", "eur", null], ["2x5", "usd", null]]) assert.deepEqual(parsePaid(t, c), want, t);
});

await test("Kolej: najmniejsza suma; po równo kupuje ten, kto kupował najdawniej; zakupy osoby spoza listy się nie liczą", () => {
  const people = [{ id: "a" }, { id: "b" }], buy = (by, pln, at) => ({ by, pln, at });
  assert.equal(balance({ people, buys: [] }).next.id, "a"); assert.equal(balance({ people, buys: [buy("a", 20, 1)] }).next.id, "b"); assert.equal(balance({ people, buys: [buy("a", 20, 1), buy("b", 20, 2)] }).next.id, "a");
  const r = balance({ people, buys: [buy("a", 0.1, 1), buy("a", 0.2, 2), buy("b", 0.3, 3), buy("x", 99, 4)] }); assert.equal(r.gap, 0, "grosze bez błędów zaokrągleń"); assert.equal(r.next.id, "a"); assert.equal(balance({ people: [], buys: [] }).next, null);
});

await test("Panel staje na istniejącym kanale „wydatki” z innej kategorii; bez niego bot zakłada kanał, a przy kilku pyta który", async () => {
  const w = await setup(), r = (await w.create())[1]; assert.ok(r.found.includes("spend")); assert.equal(w.svc.notify.get("spend"), PAY); assert.equal(w.posts().length, 1);
  assert.match(w.posts()[0].body.embeds[0].description, /Kto się składa/); assert.deepEqual(w.posts()[0].body.components[0].components.map((c) => c.custom_id), ["wyd:buy", "wyd:hist:0", "wyd:who"]);
  await w.create(); assert.equal(w.posts().length, 1, "drugi raz nie dubluje panelu");
  const w2 = await setup({ extra: [] }); await w2.create(); assert.equal(w2.channels.find((c) => c.id === w2.svc.notify.get("spend")).name, "wydatki");
  const w3 = await setup({ extra: [{ id: PAY, type: 0, name: "wydatki" }, { id: "653456789012345678", type: 0, name: "wydatki-api" }] }); assert.match((await w3.create())[1].error, /kilka takich kanałów/); assert.equal(w3.svc.notify.get("spend"), null);
});

await test("Na zmianę: kto wydał mniej, ten kupuje; dolary po kursie NBP z dnia wpisu, a późniejszy kurs nie rusza starych zakupów; po restarcie wszystko jest", async () => {
  const w = await setup(); await w.create(); await w.who([A, B]);
  const m = await w.click("wyd:buy"); assert.equal(m.type, 9); assert.deepEqual(m.data.components[1].component.options.map((o) => [o.value, o.default]), [["usd", true], ["pln", false]]);
  const r = await w.paid("5,59", "usd", { what: "CheapDev 100M" }); assert.equal(r.type, 7); assert.match(r.data.embeds[0].description, /Następny kupuje: <@700000000000000002>\nWydał o \*\*20,12 zł\*\* mniej niż Ala/); assert.match(r.more[0].content, /5,59 \$ \(20,12 zł\), kurs 3,6\. Następny kupuje: Olek/);
  assert.deepEqual(r.data.allowed_mentions, { parse: [] }, "sam panel nikogo nie woła");
  w.nbp = () => ({ rates: [{ effectiveDate: "2026-12-30", mid: 4 }] }); w.t += 24 * HOUR; await w.svc.spend.tick();
  await w.paid("25", "pln", { member: B }); near(w.svc.spend.balance().gap, 4.88); assert.match(w.panel().description, /kupuje: <@700000000000000001>/);
  await w.paid("10", "usd"); assert.deepEqual(w.svc.spend.list().map((b) => b.pln), [20.12, 25, 40]); assert.match(w.panel().fields[0].value, /^30\.12 · Ala · 10,00 \$ \(40,00 zł\) · CheapDev\n/); assert.match(w.panel().footer.text, /Razem 85,12 zł/);
  assert.equal((await w.click("wyd:buy", { member: B })).data.components[1].component.options[1].default, true, "waluta z ostatniego zakupu tej osoby");
  w.restart(); assert.equal(w.svc.spend.list().length, 3); assert.equal(w.svc.spend.balance().next.id, B.user.id);
});

await test("Uprawnienia, zła kwota i podwójne wysłanie; kto kupił, ten jest na liście; bot się nie składa", async () => {
  const w = await setup(); await w.create();
  for (const id of ["wyd:buy", "wyd:hist:0", "wyd:who"]) assert.match((await w.click(id, { member: C })).data.content, /osoby, które się składają/); assert.match((await w.paid("5", "usd", { member: C })).data.content, /osoby, które/);
  assert.match((await w.paid("1.200", "pln")).data.content, /Nie rozumiem kwoty/); assert.equal(w.svc.spend.list().length, 0);
  await w.paid("20", "pln", { id: "777" }); await w.paid("20", "pln", { id: "777" }); assert.equal(w.svc.spend.list().length, 1); assert.deepEqual(w.svc.spend.people().map((p) => p.name), ["Ala"]);
  const r = await w.who([A, B], { "710000000000000009": { username: "bot", bot: true } }); assert.match(r.data.content, /Składają się: Ala, Olek\./); assert.equal(w.svc.spend.people().length, 2);
  assert.deepEqual((await w.click("wyd:who", { member: B })).data.components[0].components[0].default_values.map((x) => x.id), [A.user.id, B.user.id]);
});

await test("Pomyłka: własny wpis da się usunąć i przywrócić, cudzy tylko zarządzający; historia dzieli się na strony", async () => {
  const w = await setup(); await w.create(); await w.who([A, B]);
  const r = await w.paid("20", "pln"), undo = r.more[0].components[0].components[0].custom_id, bid = undo.split(":")[2];
  assert.match((await w.click(undo, { member: B, priv: true })).data.content, /zakup innej osoby/); assert.ok(!(await w.click("wyd:hist:0", { member: B })).data.components.some((x) => x.components[0].type === 3), "cudzych nie ma na liście do usunięcia");
  const d = await w.click("wyd:del", { priv: true, values: [bid] }); assert.equal(d.type, 7); assert.match(d.data.content, /🗑 Usunięte: Ala, 20,00 zł/); assert.equal(w.svc.spend.list().length, 0);
  assert.match((await w.click(undo, { priv: true })).data.content, /już nie ma/); assert.match((await w.click(`wyd:back:${bid}`, { priv: true })).data.content, /Przywrócone/); assert.equal(w.svc.spend.list().length, 1);
  for (let i = 0; i < 16; i++) { w.t += HOUR; await w.paid("1", "pln", { member: B }); }
  const h = await w.click("wyd:hist:0"); assert.match(h.data.content, /\(1 z 2\)/); assert.equal(h.data.components.at(-1).components[0].custom_id, "wyd:hist:1"); assert.match((await w.click("wyd:hist:1", { priv: true })).data.content, /20,00 zł/);
});

await test("Kończą się tokeny: bot raz woła osobę, na którą wypada kolej; „Kupiłem” pod tą wiadomością zamyka ją i zmienia panel", async () => {
  const w = await setup(); await w.tokens(); assert.equal(w.posts().length, 0, "bez kanału cisza"); await w.create(); await w.tokens(); assert.equal(w.posts().length, 1, "bez osób nie ma kogo wołać");
  await w.who([A, B]); await w.paid("20", "pln"); await w.tokens(); assert.equal(w.posts().length, 1, "świeżo po zakupie nie woła"); w.t += 2 * HOUR; await w.tokens(); await w.tokens(); assert.equal(w.posts().length, 2);
  const p = w.posts()[1]; assert.match(p.body.content, /Kolej na <@700000000000000002>/); assert.deepEqual(p.body.allowed_mentions, { parse: [], users: [B.user.id] });
  const n = w.calls.length, r = await w.paid("30", "pln", { member: B, msg: p.id }); assert.equal(r.type, 7); assert.match(r.data.content, /✅ Olek kupił: 30,00 zł · CheapDev/); assert.deepEqual(r.data.components, []);
  const edits = w.calls.slice(n).filter((c) => c.method === "PATCH" && /^\/channels/.test(c.url)); assert.equal(edits.length, 1); assert.match(edits[0].body.embeds[0].description, /kupuje: <@700000000000000001>/);
  w.t += 21 * HOUR; await w.tokens(); const q = w.posts()[2]; assert.match(q.body.content, /<@700000000000000001>/); const k = w.calls.length; await w.paid("9", "pln"); assert.ok(w.calls.slice(k).some((c) => c.method === "PATCH" && c.url.endsWith(q.id) && /✅ Ala/.test(c.body.content)), "zakup z panelu też zamyka wołanie");
  const m = w.posts().length; w.t += 21 * HOUR; await w.svc.bridge({ action: "publish", category: "status", payload: { content: "inny problem" } }); await w.svc.spend.idle(); assert.equal(w.posts().length, m);
});

await test("Skasowany panel wraca, awaria Discorda jest nadrabiana, nowy kanał zdejmuje stary panel; bez NBP kurs jest oznaczony jako orientacyjny", async () => {
  const w = await setup({ nbp: () => null }); await w.create(); const first = w.posts()[0].id; w.gone.add(first);
  const r = await w.paid("10", "usd"); assert.match(r.more[0].content, /orientacyjny/); near(w.svc.spend.list()[0].pln, 10 * FALLBACK_USD); assert.equal(w.posts().length, 2);
  w.fail = 500; await w.paid("5", "pln"); w.fail = 0; const n = w.calls.length; await w.svc.spend.tick(); assert.ok(w.calls.slice(n).some((c) => c.method === "PATCH" && c.body.embeds)); const k = w.calls.length; await w.svc.spend.tick(); assert.equal(w.calls.slice(k).filter((c) => c.method === "PATCH").length, 0);
  await w.svc.notify.set("spend", DEAL); await w.svc.spend.idle(); assert.equal(w.posts(DEAL).length, 1); assert.ok(w.calls.some((c) => c.method === "DELETE" && c.url.startsWith(`/channels/${PAY}/`)));
});

console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
