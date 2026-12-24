// v6.44: powiadomienia o przerwach — raport po wyłączeniu / uśpieniu, „skaner stoi” i „znowu działa”, kolejka niewysłanych
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWatchdog, fmtDur } from "../lib/watchdog.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 500)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-wd-"));
const HOOK = "https://discord.com/api/webhooks/123/abc-DEF";
const MIN = 60000;
const mk = ({ dir = tmp(), bot = null, fail = () => false } = {}) => {
  let t = Date.UTC(2026, 11, 17, 9, 0);
  const sent = [];
  const fetchImpl = async (url, opts) => { const ok = !fail(); if (ok) sent.push({ url, body: JSON.parse(opts.body) }); return { ok, status: ok ? 204 : 500 }; };
  const wd = createWatchdog({ dataDir: dir, fetchImpl, getBot: async () => bot, now: () => t });
  return { wd, sent, dir, adv: (ms) => { t += ms; }, now: () => t };
};

await test("Czas przerwy po polsku", () => {
  assert.equal(fmtDur(30000), "1 min"); assert.equal(fmtDur(47 * MIN), "47 min"); assert.equal(fmtDur(572 * MIN), "9 h 32 min"); assert.equal(fmtDur(80 * 3600e3), "3 dni");
});

await test("Raport po wyłączeniu laptopa: po starcie serwera wiadomość z czasem przerwy; krótki restart bez wiadomości", async () => {
  const a = mk();
  await a.wd.heartbeat({ running: true, webhook: HOOK });
  await a.wd.tick();
  assert.equal(a.sent.length, 0);
  // restart po aktualizacji (2 min) — nic
  const b = createWatchdog({ dataDir: a.dir, fetchImpl: async (u, o) => { a.sent.push({ u, body: JSON.parse(o.body) }); return { ok: true }; }, now: () => a.now() + 2 * MIN });
  await b.tick();
  assert.equal(a.sent.length, 0, "restart 2 min bez powiadomienia");
  // laptop wyłączony 9,5 h
  const c = createWatchdog({ dataDir: a.dir, fetchImpl: async (u, o) => { a.sent.push({ u, body: JSON.parse(o.body) }); return { ok: true }; }, now: () => a.now() + 2 * MIN + 572 * MIN });
  await c.tick();
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0].body.content, /skaner nie działał\*\* od .* \(9 h 32 min\) — laptop był wyłączony, uśpiony albo serwer zatrzymany/);
  assert.equal(a.sent[0].u, HOOK, "webhook problemów zapamiętany ze skanera");
});

await test("Uśpienie w trakcie pracy (przerwa między tyknięciami) → raport, bez fałszywego „skaner stoi”", async () => {
  const a = mk();
  await a.wd.heartbeat({ running: true, webhook: HOOK });
  await a.wd.tick();
  a.adv(3 * 3600e3);
  await a.wd.tick();
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0].body.content, /\(3 h\)/);
  a.adv(MIN); await a.wd.tick();
  assert.equal(a.sent.length, 1, "brak „skaner stoi” zaraz po wybudzeniu");
});

await test("Karta zamknięta: po 30 min bez znaku życia „skaner stoi”, po wznowieniu „znowu działa”; zatrzymany skaner bez alarmu", async () => {
  const a = mk();
  await a.wd.heartbeat({ running: true, webhook: HOOK });
  for (let i = 0; i < 29; i++) { a.adv(MIN); await a.wd.tick(); }
  assert.equal(a.sent.length, 0);
  for (let i = 0; i < 3; i++) { a.adv(MIN); await a.wd.tick(); }
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0].body.content, /skaner stoi\*\* od/);
  for (let i = 0; i < 10; i++) { a.adv(MIN); await a.wd.tick(); }
  assert.equal(a.sent.length, 1, "jedno powiadomienie");
  await a.wd.heartbeat({ running: true, activityAt: a.now() });
  assert.equal(a.sent.length, 2);
  assert.match(a.sent[1].body.content, /skaner znowu działa\*\* \(przerwa od .*, 4\d min\)/);
  // Stop w skanerze → cisza mimo braku znaków życia
  await a.wd.heartbeat({ running: false });
  for (let i = 0; i < 70; i++) { a.adv(MIN); await a.wd.tick(); }
  assert.equal(a.sent.length, 2);
});

await test("Karta otwarta, ale skaner zawieszony (brak aktywności 30 min) → „skaner stoi”", async () => {
  const a = mk();
  const start = a.now();
  for (let i = 0; i < 16; i++) { await a.wd.heartbeat({ running: true, activityAt: start, webhook: HOOK }); a.adv(2 * MIN); await a.wd.tick(); }
  assert.equal(a.sent.length, 1);
  assert.match(a.sent[0].body.content, /skaner stoi/);
});

await test("Bot włączony → wiadomość przez bota; niewysłane czekają w kolejce i idą przy następnym tyknięciu", async () => {
  const calls = [];
  const bot = { status: () => ({ on: true, connected: true }), bridge: async (b) => { calls.push(b); return [200, { ok: true }]; } };
  const a = mk({ bot });
  await a.wd.heartbeat({ running: true });
  await a.wd.notify("test");
  assert.equal(calls.length, 1); assert.equal(calls[0].category, "status");
  let down = true;
  const b = mk({ fail: () => down });
  await b.wd.heartbeat({ running: true, webhook: HOOK });
  await b.wd.notify("czeka");
  assert.equal(b.wd.state().queue.length, 1);
  down = false; b.adv(MIN); await b.wd.tick();
  assert.equal(b.wd.state().queue.length, 0); assert.equal(b.sent[0].body.content, "czeka");
});

await test("Webhook spoza discord.com nie jest zapamiętywany", async () => {
  const a = mk();
  await a.wd.heartbeat({ running: true, webhook: "https://evil.example/api/webhooks/1/x" });
  assert.equal(a.wd.state().webhook, null);
});

await test("v6.75: podgląd otwarty w innej przeglądarce nie wyłącza alarmu po zamkniętym skanerze; STOP w skanerze i w tej samej przeglądarce wyłącza", async () => {
  const a = mk(), run = (o) => a.wd.heartbeat({ webhook: HOOK, ...o }), wait = async (min) => { for (let i = 0; i < min; i++) { a.adv(MIN); await a.wd.tick(); } };
  await run({ running: true, okno: "okno-A", profil: "chrome" }); await a.wd.tick(); assert.deepEqual(await run({ running: false, okno: "okno-B", profil: "edge" }), { ok: true, ignored: true }); assert.equal(a.wd.state().hb.running, true); await wait(32); assert.equal(a.sent.length, 1); assert.match(a.sent[0].body.content, /skaner stoi/);
  await run({ running: true, okno: "okno-C", profil: "chrome" }); assert.match(a.sent.at(-1).body.content, /znowu działa/); await run({ running: false, okno: "okno-D", profil: "chrome" }); await wait(40); assert.equal(a.sent.length, 2, "„Nie wznawiaj” w nowej karcie tej samej przeglądarki to świadomy STOP");
  await run({ running: true, okno: "okno-E", profil: "chrome" }); await run({ running: false, okno: "okno-E", profil: "chrome" }); await wait(40); assert.equal(a.sent.length, 2); await run({ running: true }); await run({ running: false }); await wait(40); assert.equal(a.sent.length, 2, "starsza karta bez numeru okna działa jak dotąd");
});

console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
