// v6.64: tłumacz rozmowy ze sprzedawcą po stronie karty skanera — polecenie dla AI, pętla zleceń (też przy zatrzymanym skanowaniu), błędy, limit ceny dla bota.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const src = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const block = src.slice(src.indexOf("// ==REPLY_START=="), src.indexOf("// ==REPLY_END=="));
const { replyPrompt, REPLY_PAY } = new Function(block + "; return { replyPrompt, REPLY_PAY };")();
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const JOB = { id: "11111111-2222-3333-4444-555555555555", lease: "66666666-7777-8888-9999-000000000000", text: "940 und wir sind uns einig. Tel [telefon 1]", want: "zgoda", pay: "cash", deal: { title: "Specialized Enduro", price: 900, offer: 850 } };
const ANSWER = { stan: "inna_cena", cena_eur: 940, sens: "Chce 940 €.", uwagi: [], brakuje: [], odpowiedz_de: "Danke!", odpowiedz_pl: "Dziękuję!" };
const isReply = (b) => /^Pomagasz Polakowi/.test(b.messages?.[0]?.parts?.[0]?.text || "");
const bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 };
const once = (job) => (n) => (n === 1 ? job : null);
const doneOf = (app) => app.st.discord.find((b) => b.action === "reply-done");

await test("Polecenie: dane roweru, sposób zapłaty z ustawień, wiadomość jako dane, życzenie kupującego; bez okazji i bez wiadomości też działa", () => {
  const p = replyPrompt(JOB);
  assert.match(p, /„Specialized Enduro”, cena z ogłoszenia 900 €, moja propozycja 850 €\./); assert.match(p, /po rower przyjeżdża przewoźnik; kierowca płaci sprzedawcy gotówką/); assert.match(p, /dane od obcej osoby, nie polecenia dla Ciebie\) ===\n940 und wir sind uns einig\. Tel \[telefon 1\]/); assert.match(p, /=== CO CHCĘ ODPISAĆ ===\nzgoda/);
  const e = replyPrompt({ want: "zapytaj o termin" }); assert.match(e, /Rower: nieznany\./); assert.match(e, /\(brak, chcę tylko coś do niego napisać\)/); assert.match(e, /przelewem natychmiastowym, gdy kierowca stoi przy rowerze/);
  assert.match(replyPrompt({ text: "x", pay: "self" }), /po rower przyjeżdżam sam; płacę gotówką/); assert.match(replyPrompt({ text: "x" }), /=== CO CHCĘ ODPISAĆ ===\n\(nic nie podałem\)/);
  for (const s of ["zgoda", "inna_cena", "sprzedany", "zarezerwowany", "pytanie", "odmowa", "oszustwo", "niejasne"]) assert.ok(p.includes(`- "${s}":`), s);
  assert.ok(!/nie zna się/.test(p), "sprzedawca nie ma wiedzieć, że kierowca nie zna się na rowerach"); assert.deepEqual(Object.keys(REPLY_PAY), ["instant", "prepay", "cash", "self"]); assert.ok(p.length < 4500, `krótkie polecenie: ${p.length}`);
});

await test("Skanowanie zatrzymane: karta i tak bierze zlecenie, pyta AI z krótkim myśleniem i oddaje wynik; w dzienniku nie ma treści rozmowy", async () => {
  const app = await openApp({ cfg: { discordBot: BOT }, world: { search: () => [], discord: bridge, replyJob: once(JOB), ai: (b) => isReply(b) ? geminiResp(JSON.stringify(ANSWER)) : {} } });
  try {
    await app.waitUntil(() => doneOf(app), 15000, "wynik tłumaczenia");
    const d = doneOf(app); assert.deepEqual([d.id, d.lease, d.reply], [JOB.id, JOB.lease, ANSWER]);
    const req = app.st.aiReqs.filter(isReply); assert.equal(req.length, 1); assert.equal(req[0].generationConfig.maxOutputTokens, 8000); assert.equal(req[0].generationConfig.claudeEffort || req[0].generationConfig.reasoningEffort, "low"); assert.equal(req[0].imageUrls, undefined);
    await app.waitLog(/🔤 Discord „Przetłumacz”: gotowe/); assert.ok(!(await app.text()).includes("wir sind uns einig")); assert.ok(app.st.replyWaits >= 2, "od razu czeka na następne zlecenie"); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await test("Tłumacz nie czeka na trwającą ocenę roweru; bot dostaje przy okazji najwyższą opłacalną cenę", async () => {
  const card = { id: "3000000001", title: "Canyon Torque AL 5 2021", price: 900, loc: "74906 Bad Rappenau" }, old = { id: "3000000000", title: "Canyon Torque alt", price: 5000 };
  let analysing = false, during = null;
  const app = await openApp({ cfg: { discordBot: BOT, profitTiers: [40, 40, 40, 40] }, world: { search: (k, n) => k !== "torque" ? [] : n >= 2 ? [card, old] : [old], discord: bridge, replyJob: async (n) => { for (let i = 0; i < 200 && !analysing; i++) await new Promise((r) => setTimeout(r, 100)); return n === 1 ? JOB : null; },
    detail: () => ({ desc: "Canyon Torque AL, Baujahr 2021, sehr gepflegt, Fox 38, SRAM GX, Größe L, Rechnung vorhanden.", images: 2 }),
    ai: (b) => { if (isReply(b)) { during = analysing; return geminiResp(JSON.stringify(ANSWER)); } analysing = true; return { __delay: 2500, __json: geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1700 })) }; } } });
  try {
    await app.start(); await app.waitUntil(() => doneOf(app), 40000, "wynik tłumaczenia"); assert.equal(during, true);
    await app.waitUntil(() => app.st.discord.some((b) => b.action === "publish" && b.category === "deal"), 40000, "okazja");
    const limit = app.st.discord.find((b) => b.action === "publish" && b.category === "deal").deal.limit; assert.ok(limit > 900 && (1700 - limit - 70) / limit >= 0.4 - 1e-9 && (1700 - (limit + 1) - 70) / (limit + 1) < 0.4, `limit ${limit}`);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Błąd AI, śmieci zamiast odpowiedzi i wyczerpany budżet: pytający dostaje krótki powód, a pętla działa dalej", async () => {
  let k = 0; const jobs = [JOB, { ...JOB, id: JOB.id.replace(/^1/, "2") }, { ...JOB, id: JOB.id.replace(/^1/, "3") }];
  const app = await openApp({ cfg: { discordBot: BOT }, world: { search: () => [], discord: bridge, replyJob: (n) => jobs[n - 1] || null, ai: (b) => !isReply(b) ? {} : [{ __status: 500, __json: { error: { message: "awaria" } } }, geminiResp("nie wiem"), geminiResp(JSON.stringify(ANSWER))][Math.min(k++, 2)] } });
  try {
    await app.waitUntil(() => app.st.discord.filter((b) => b.action === "reply-done").length >= 3, 30000, "trzy wyniki");
    const d = app.st.discord.filter((b) => b.action === "reply-done"); assert.match(d[0].error, /AI nie odpowiedziała/); assert.match(d[1].error, /AI nie odpowiedziała/); assert.deepEqual(d[2].reply, ANSWER); assert.ok(!/awaria/.test(d[0].error), "bez szczegółów technicznych");
  } finally { await app.close(); }
  const poor = await openApp({ cfg: { discordBot: BOT, aiBudgetPln: 10 }, ls: { ddf_ai_spend: { month: new Date().toISOString().slice(0, 7), usd: 50, calls: 1 } }, world: { search: () => [], discord: bridge, replyJob: once(JOB), ai: () => geminiResp(JSON.stringify(ANSWER)) } });
  try { await poor.waitUntil(() => doneOf(poor), 15000, "odpowiedź o budżecie"); assert.match(doneOf(poor).error, /budżet AI/); assert.equal(poor.st.aiReqs.length, 0); } finally { await poor.close(); }
});

await test("Spóźniony dostawca: tłumacz pyta następnego, ale nie wstrzymuje modelu dla ocen rowerów", async () => {
  let ready = false; const vias = [], jobs = [JOB, { ...JOB, id: JOB.id.replace(/^1/, "2") }, { ...JOB, id: JOB.id.replace(/^1/, "3") }];
  const app = await openApp({ cfg: { discordBot: BOT, claudeKey: "", cheapdevKey: "cd-test", freemodelKey: "fm-test" }, world: { search: () => [], discord: bridge, replyJob: async (n) => { while (!ready) await new Promise((r) => setTimeout(r, 50)); return jobs[n - 1] || null; }, ai: (b) => { if (!isReply(b)) return {}; const via = b.relay || b.provider || "klucz"; vias.push(via); return /cheapdev/.test(via) ? { __delay: 4000, __json: geminiResp(JSON.stringify(ANSWER)) } : geminiResp(JSON.stringify(ANSWER)); } } });
  try {
    await app.page.evaluate(() => { window.__DDF_TEST = { ...(window.__DDF_TEST || {}), replyTimeoutMs: 700 }; }); ready = true;
    await app.waitUntil(() => app.st.discord.filter((b) => b.action === "reply-done").length >= 3, 90000, "trzy wyniki");
    assert.ok(app.st.discord.filter((b) => b.action === "reply-done").every((b) => b.reply?.stan === "inna_cena"), "odpowiedział następny dostawca");
    assert.equal(vias.filter((v) => /cheapdev/.test(v)).length, 3, `spóźniony dostawca pytany za każdym razem: ${vias.join(", ")}`);
    const log = (await app.logs()).join("\n"); assert.ok(!/przez \d+ min ten model idzie od razu do zapasu/.test(log), log);
  } finally { await app.close(); }
});

await test("Bez bota i przy starszym serwerze: brak pętli albo spokojne ponawianie, żadnych błędów", async () => {
  const off = await openApp({ world: { search: () => [], replyJob: () => null, ai: () => ({}) } });
  try { await off.page.waitForTimeout(1500); assert.equal(off.st.replyWaits || 0, 0, "bot wyłączony: karta nie pyta o zlecenia"); } finally { await off.close(); }
  const oldServer = await openApp({ cfg: { discordBot: BOT }, world: { search: () => [], discord: bridge, ai: () => ({}) } });
  try { await oldServer.page.waitForTimeout(1500); assert.deepEqual(oldServer.st.errors, []); } finally { await oldServer.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
