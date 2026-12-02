import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.25 (zdarzenie 27.11.2026, 11:11–11:15): Freemodel 503 po ok. 40 s, potem ApiDuck przerwany po 180 s, potem brak środków na kluczu Anthropic.
//  - ApiDuck dostaje dłuższy limit czasu (APIDUCK_TIMEOUT_MS = 290 s) — tu skrócony przez window.__DDF_TEST
//  - po awarii Freemodel (5xx / czas / brak połączenia) Freemodel jest pomijany przez 10 min; błąd salda (402) nie włącza przerwy
const DS = "deepseek-v4.1-flash";
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const routeOf = (b) => b.relay || (b.provider === "apiduck-openai" ? "apiduck" : b.provider === "freemodel-gpt" ? "freemodel" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const isDuck = (b) => b.relay === "apiduck" || b.provider === "apiduck-openai";
const isFm = (b) => b.relay === "freemodel" || b.provider === "freemodel-gpt";
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const B = { id: "2000006251", title: "Canyon Torque AL 6 2021 L", price: 900 };
const ofB = (b) => promptOf(b).includes("Canyon Torque AL 6 2021");
const GOOD = "Sehr gepflegtes Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const CFG = { geminiModel: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5", claudeKey: "sk-ant-test", freemodelKey: "sk-myapi_test", apiduckKey: "duck_test" };
const GPT = { ...CFG, geminiModel: "gpt-6.1-terra" };
const FM503 = { __status: 503, __json: { error: { message: "Freemodel HTTP 503 server_error: The service is temporarily unavailable. Please try again in a moment.", code: 503 } } };
const FM402 = { __status: 402, __json: { error: { message: "Freemodel HTTP 402 billing_error: insufficient balance", code: 402 } } };
const ok = () => geminiResp(analysisJson());
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const twoPhase = async ({ cfg, world, testCfg }, after) => {
  let phase = 1;
  const app = await openApp({ cfg, world: { ...world, search: () => [A, ...(phase >= 2 ? [B] : [])] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  try { await after(app); } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

// v6.26: ApiDuck jest pierwszy — przerwa po awarii działa dla każdego pośrednika osobno
const DUCK503 = { __status: 503, __json: { error: { message: "ApiDuck HTTP 503 server_error: upstream unavailable", code: 503 } } };
await test("ApiDuck 503 → przerwa: weryfikacja tej samej oferty idzie od razu przez Freemodel, bez czekania na ApiDuck", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK503 : ok() } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 2).map(hop), ["apiduck:gpt-6.1-terra", "freemodel:gpt-6.1-terra"]);
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["freemodel:claude-sonnet-5-5"], "ApiDuck pominięty w czasie przerwy");
    await app.waitLog(/⏸ ApiDuck ma awarię — przez 10 min/);
    assert.equal(await app.countLogs(/⏸ ApiDuck ma awarię/), 1);
  });
});

await test("Freemodel 503 (drugi w kolejce) → przerwa tylko dla Freemodel, ApiDuck dalej pytany", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (isDuck(b) || isFm(b)) ? (isDuck(b) ? DUCK503 : FM503) : ok() } }, async (app) => {
    await app.waitLog(/⏸ Freemodel ma awarię/, 20000);
    await app.waitLog(/⏸ ApiDuck ma awarię/, 20000);
  });
});

await test("ApiDuck 402 (saldo) nie włącza przerwy — weryfikacja nadal najpierw przez ApiDuck", async () => {
  const DUCK402 = { __status: 402, __json: { error: { message: "ApiDuck HTTP 402 billing_error: insufficient balance", code: 402 } } };
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK402 : ok() } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["apiduck:claude-sonnet-5-5", "freemodel:claude-sonnet-5-5"]);
    assert.equal(await app.countLogs(/⏸/), 0);
  });
});

await test("Po końcu przerwy ApiDuck znów jest pytany pierwszy", async () => {
  await twoPhase({ cfg: GPT, testCfg: { freemodelPauseMs: 1 }, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK503 : ok() } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["apiduck:claude-sonnet-5-5", "freemodel:claude-sonnet-5-5"]);
  });
});

await test("Freemodel jako jedyna droga (bez ApiDuck i Anthropic) — przerwa go nie pomija", async () => {
  let n = 0;
  await twoPhase({ cfg: { ...GPT, apiduckKey: "", claudeKey: "" }, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (isFm(b) && n++ === 0) ? FM503 : ok() } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).filter(b => ofB(b) && isFm(b)).length >= 2, 30000, "ponowna próba przez Freemodel");
    assert.ok(genReqs(app.st).every(isFm));
  });
});

await test("DeepSeek przez ApiDuck ma własny (dłuższy) limit czasu — po jego przekroczeniu zapas przez klucz Anthropic", async () => {
  await twoPhase({ cfg: CFG, testCfg: { apiduckTimeoutMs: 800 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 2500, __json: ok() } : { __delay: 1200, __json: ok() } } }, async (app) => {
    await app.waitLog(/ApiDuck nie odpowiedział \(signal timed out po 1 s\) — ponawiam claude-haiku-5-5 przez klucz Anthropic/, 30000);
    await app.waitLog(/💲 claude-haiku-5-5 \[analiza\]/, 30000); // Anthropic odpowiada po 1,2 s — limit ApiDuck go nie dotyczy
  });
});

// v6.27: Terra / Sonnet przez ApiDuck mają własny limit (240 s, tu skrócony) — niezależny od limitu DeepSeeka
await test("Terra przez ApiDuck: własny limit czasu (240 s) — limit DeepSeeka jej nie dotyczy", async () => {
  await twoPhase({ cfg: GPT, testCfg: { apiduckTimeoutMs: 800, apiduckRelayTimeoutMs: 3000 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 1500, __json: ok() } : ok() } }, async (app) => {
    await app.waitLog(/💲 gpt-6\.1-terra przez ApiDuck \[analiza\]/, 30000);
    assert.equal(await app.countLogs(/signal timed out/), 0);
  });
});

await test("Terra przez ApiDuck: po przekroczeniu limitu → Terra przez Freemodel (log podaje limit)", async () => {
  await twoPhase({ cfg: GPT, testCfg: { apiduckRelayTimeoutMs: 1000, freemodelPauseMs: 1 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 2500, __json: ok() } : ok() } }, async (app) => {
    await app.waitLog(/ApiDuck nie odpowiedział \(signal timed out po 1 s\) — ponawiam gpt-6\.1-terra przez Freemodel/, 30000);
    await app.waitLog(/💲 gpt-6\.1-terra przez Freemodel \[analiza\]/, 30000);
  });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
