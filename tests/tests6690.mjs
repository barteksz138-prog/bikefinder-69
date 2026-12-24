// v6.69: (1) tłumacz i ogłoszenie najpierw przez klucz Anthropic, bo ktoś na nie czeka, a oceny rowerów dalej według kolejności z Ustawień;
// (2) Groq „stary”, choć w ogłoszeniu jest rocznik mieszczący się w limicie → decyduje analiza AI („Gt Sanction 2017”, 24.12.2026).
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const TALK = { id: "11111111-2222-3333-4444-555555555555", lease: "66666666-7777-8888-9999-000000000000", text: "Ist noch da.", want: "zgoda", pay: "cash", deal: null };
const AD = { ...TALK, id: TALK.id.replace(/^1/, "2"), kind: "olx", title: "Giant Trance X E+ 2 2022", typ: "elektryk_gorski", known: {} };
const text = (b) => b.messages?.[0]?.parts?.map((p) => p.text).join("\n") || "", talk = (b) => /^Pomagasz Polakowi/.test(text(b)), ad = (b) => /^Piszesz po polsku ogłoszenie/.test(text(b)), price = (b) => /^Sprawdzasz w cenniku/.test(text(b));
const answer = (b) => geminiResp(JSON.stringify(talk(b) ? { stan: "pytanie", sens: "Jest.", odpowiedz_de: "Danke!", odpowiedz_pl: "Dzięki!" } : ad(b) ? { tytul: "Giant Trance X E+ 2", wstep: "Full na szlaki." } : { od: 6900, do: 8800, cena: 7500, zrodlo: "cennik", rama: "cała" }));
const via = (b) => b.relay || (b.provider === "anthropic" ? "klucz Anthropic" : b.provider);
const bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 };
const done = (app) => app.st.discord.filter((b) => b.action === "reply-done");
const KEYS = { discordBot: BOT, cheapdevKey: "cd-test", freemodelKey: "fm-test" };

await test("Tłumacz i ogłoszenie idą od razu przez klucz Anthropic; gdy zawiedzie, reszta dostawców w zwykłej kolejności; bez klucza Anthropic jak dotąd", async () => {
  const run = async (cfg, ai, jobs = [TALK, AD]) => { const app = await openApp({ cfg: { ...KEYS, ...cfg }, world: { search: () => [], discord: bridge, replyJob: (n) => jobs[n - 1] || null, ai } }); try { await app.waitUntil(() => done(app).length >= jobs.length, 40000, "wyniki"); return { all: app.st.aiReqs.map((b) => [talk(b) ? "tłumacz" : ad(b) ? "tekst" : price(b) ? "cena" : "?", via(b), b.model]), done: done(app), errors: app.st.errors }; } finally { await app.close(); } };
  const fast = await run({}, answer); assert.deepEqual(fast.all.map((x) => x[1]), ["klucz Anthropic", "klucz Anthropic", "klucz Anthropic"]); assert.ok(fast.all.every((x) => x[2] === "claude-haiku-5-5"), JSON.stringify(fast.all)); assert.ok(fast.done.every((d) => d.reply)); assert.deepEqual(fast.errors, []);
  const down = await run({}, (b) => via(b) === "klucz Anthropic" ? { __status: 500, __json: { error: { message: "awaria" } } } : answer(b), [TALK]); assert.equal(down.all[0][1], "klucz Anthropic"); assert.ok(down.all.length >= 2 && down.all[1][1] !== "klucz Anthropic", JSON.stringify(down.all)); assert.ok(down.done[0].reply);
  const none = await run({ claudeKey: "" }, answer, [TALK]); assert.notEqual(none.all[0][1], "klucz Anthropic"); assert.ok(none.done[0].reply);
});

// Jedno nowe ogłoszenie przez cały skaner. Cykle w teście biegną szybko i wypychają wpisy z logu, więc wynik czytam z pamięci karty (ddf_results).
const scan = async (title, desc, groq, cfg = {}) => {
  const old = { id: "3000000000", title: "Canyon Torque alt", price: 5000 }, fresh = { id: "3000000001", title, price: 1000, loc: "52076 Aachen", desc };
  const app = await openApp({ cfg: { groqClassifierKey: "gsk_x", cheapdevKey: "cd-test", freemodelKey: "fm-test", ...cfg }, world: { search: (k, n) => k !== "torque" ? [] : n >= 2 ? [fresh, old] : [old], groq: () => groqResp(groq), detail: () => ({ desc, images: 4 }), ai: () => geminiResp(analysisJson({ cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 1100 })) } });
  try {
    await app.start(); let hit = null;
    await app.waitUntil(async () => (hit = await app.page.evaluate((id) => JSON.parse(localStorage.getItem("ddf_results") || "[]").find((r) => String(r.listing?.listingId) === id) || null, fresh.id)), 60000, "wynik");
    await app.stop(); await app.waitStopped(); return { ai: app.st.aiReqs.length, first: app.st.aiReqs[0] && via(app.st.aiReqs[0]), why: hit.analysis.krotki_opis || "", errors: app.st.errors };
  } finally { await app.close(); }
};

await test("Groq „stary” przy roczniku podanym w tytule albo opisie: rower idzie do analizy AI (a ona dalej zaczyna od CheapDev); bez rocznika, przy roku samej części i przy Cube sprzed 2020 odpada", async () => {
  const gt = await scan("Mountainbike Enduro Gt Sanction 2017", "Zum Verkauf steht ein Gt Sanction. Sehr gepflegt, Rahmengröße M, alles funktioniert einwandfrei.", "stary");
  assert.ok(gt.ai >= 1, gt.why); assert.match(gt.first, /^cheapdev/, "ocena rowerów trzyma kolejność z Ustawień"); assert.deepEqual(gt.errors, []);
  const aus = await scan("Gt Sanction Enduro Fully", "Verkaufe mein Rad aus 2019, Rahmengröße M, sehr gepflegt, alles funktioniert einwandfrei und ist frisch gewartet.", "stary"); assert.ok(aus.ai >= 1, aus.why);
  for (const [title, desc] of [["Gt Sanction Enduro Fully", "Verkaufe mein Rad, Gabel aus 2019, Rahmengröße M, sehr gepflegt, alles funktioniert einwandfrei."], ["Gt Sanction Enduro Fully", "Sehr gepflegtes Rad, Rahmengröße M, 26 Zoll, alles funktioniert einwandfrei, frisch gewartet."], ["Cube Stereo 140 Fully 2018", "Cube Stereo, Rahmengröße M, sehr gepflegt, alles funktioniert einwandfrei und ist frisch gewartet."]]) { const r = await scan(title, desc, "stary"); assert.equal(r.ai, 0, title); assert.match(r.why, /sprzed 2017|rok 2018|2020/, title); }
});

await closeBrowser();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
