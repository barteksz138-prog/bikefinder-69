import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.25 (zdarzenie 27.11.2026, 11:11–11:15): Freemodel 503 po ok. 40 s, potem ApiDuck przerwany po 180 s, potem brak środków na kluczu Anthropic.
//  - ApiDuck dostaje dłuższy limit czasu (APIDUCK_TIMEOUT_MS = 290 s) — tu skrócony przez window.__DDF_TEST
//  - po awarii Freemodel (5xx / czas / brak połączenia) Freemodel jest pomijany przez 10 min; błąd salda (402) nie włącza przerwy
const DS = "deepseek-v4.1-flash";
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const routeOf = (b) => b.relay || (b.provider === "apiduck-openai" ? "apiduck" : b.provider === "freemodel-gpt" ? "freemodel" : b.provider === "cheapdev-openai" ? "cheapdev" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const isDuck = (b) => b.relay === "apiduck" || b.provider === "apiduck-openai";
const isFm = (b) => b.relay === "freemodel" || b.provider === "freemodel-gpt";
const isCd = (b) => b.relay === "cheapdev" || b.provider === "cheapdev-openai"; // v6.29: CheapDev na miejscu Freemodel
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const B = { id: "2000006251", title: "Canyon Torque AL 6 2021 L", price: 900 };
const ofB = (b) => promptOf(b).includes("Canyon Torque AL 6 2021");
const GOOD = "Sehr gepflegtes Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const CFG = { geminiModel: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5", claudeKey: "sk-ant-test", freemodelKey: "sk-myapi_test", apiduckKey: "duck_test", cheapdevKey: "cd-test" };
const GPT = { ...CFG, geminiModel: "gpt-6.1-terra" };
const FM503 = { __status: 503, __json: { error: { message: "CheapDev HTTP 503 server_error: The service is temporarily unavailable. Please try again in a moment.", code: 503 } } };
const FM402 = { __status: 402, __json: { error: { message: "CheapDev HTTP 402 billing_error: insufficient balance", code: 402 } } };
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

// v6.28: błąd ApiDucka (czas / 5xx / połączenie) przy ANALIZIE → oferta odkładana na ≥10 min, bez przechodzenia do zapasu;
// przy powrocie oferta idzie od razu przez Freemodel (Terra); przerwa dla całego ApiDucka zniesiona (zostaje tylko dla Freemodel)
const DUCK503 = { __status: 503, __json: { error: { message: "ApiDuck HTTP 503 server_error: upstream unavailable", code: 503 } } };
const DUCK402 = { __status: 402, __json: { error: { message: "ApiDuck HTTP 402 billing_error: insufficient balance", code: 402 } } };
const HREF = (id) => `https://www.kleinanzeigen.de/s-anzeige/x/${id}-217-1234`;
const pendingJob = (extra) => ({ listing: { listingId: B.id, title: B.title, price: B.price, href: HREF(B.id), desc: "", bike: "Canyon Torque" },
  source: "new", stage: "analyze", groqType: "full", attempts: 0, addedAt: Date.now(), nextAttemptAt: 0, ...extra });
const readPending = async (app) => JSON.parse((await app.ls("ddf_pending")) || "[]");

await test("ApiDuck 503 przy analizie → oferta odłożona na 10 min, bez Freemodel; bez przerwy dla całego ApiDucka", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK503 : ok() } }, async (app) => {
    await app.waitLog(/⏭ ApiDuck: ApiDuck HTTP 503.* — odkładam ofertę na 10 min i biorę następną; przy powrocie pójdzie przez CheapDev — Canyon Torque AL 6 2021/, 20000);
    const a = genReqs(app.st).filter(b => ofB(b));
    assert.deepEqual(a.map(hop), ["apiduck:gpt-6.1-terra"], "bez przejścia do Freemodel / Anthropic w tej próbie");
    const job = (await readPending(app)).find(j => j.listing.listingId === B.id);
    assert.ok(job?.apiduckFailedAt > 0 && job.nextAttemptAt > Date.now() + 9 * 60e3, "zadanie odłożone o ≥10 min z flagą");
    assert.equal(job.attempts || 0, 0, "odłożenie nie zużywa prób");
    assert.equal(await app.countLogs(/⏸ ApiDuck/), 0, "bez przerwy dla całego ApiDucka");
  });
});

await test("ApiDuck: brak odpowiedzi w czasie przy analizie → komunikat o kolejce i odłożenie oferty", async () => {
  await twoPhase({ cfg: GPT, testCfg: { apiduckRelayTimeoutMs: 1000 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 2500, __json: ok() } : ok() } }, async (app) => {
    await app.waitLog(/⏭ ApiDuck: brak odpowiedzi w 1 s — zapytanie czeka w kolejce ApiDuck — odkładam ofertę na 10 min/, 30000);
    assert.equal(genReqs(app.st).filter(b => ofB(b) && isCd(b)).length, 0);
    assert.equal(await app.countLogs(/awari/), 0, "przekroczenie czasu ApiDucka to nie „awaria”");
  });
});

await test("Powrót odłożonej oferty → analiza od razu przez CheapDev (Terra), bez ApiDucka; weryfikacja nadal najpierw ApiDuck", async () => {
  const app = await openApp({ cfg: GPT, ls: { ddf_pending: [pendingJob({ apiduckFailedAt: Date.now() - 11 * 60e3 })] },
    world: { search: () => [A], detail: () => ({ desc: GOOD, images: 2, price: B.price }), ai: (b) => b.action ? {} : ok() } });
  try {
    await app.start();
    await app.waitUntil(() => app.st.discord.length >= 1, 30000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b));
    assert.ok(a.length >= 1 && a.every(isCd), `analiza: ${a.map(hop).join(", ")}`);
    assert.equal(hop(a[0]), "cheapdev:gpt-6.1-terra");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["apiduck:claude-sonnet-5-5"]);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
});

await test("Weryfikacja: ApiDuck 503 → od razu CheapDev (bez odkładania), bez przerwy dla ApiDucka", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (isDuck(b) && isVer(b)) ? DUCK503 : ok() } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["apiduck:claude-sonnet-5-5", "cheapdev:claude-sonnet-5-5"]);
    assert.equal(await app.countLogs(/⏭|⏸ ApiDuck/), 0);
  });
});

await test("ApiDuck 402 (saldo) przy analizie → bez odkładania, od razu CheapDev", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK402 : ok() } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(b => !isVer(b) && ofB(b)).slice(0, 2).map(hop), ["apiduck:gpt-6.1-terra", "cheapdev:gpt-6.1-terra"]);
    assert.equal(await app.countLogs(/⏭|⏸/), 0);
  });
});

await test("Freemodel 503 (drugi w kolejce) → przerwa tylko dla CheapDev", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? DUCK402 : isCd(b) ? FM503 : ok() } }, async (app) => {
    await app.waitLog(/⏸ CheapDev ma awarię/, 20000);
    assert.equal(await app.countLogs(/⏸ ApiDuck/), 0);
  });
});

await test("CheapDev jako jedyna droga (bez ApiDuck i Anthropic) — przerwa go nie pomija", async () => {
  let n = 0;
  await twoPhase({ cfg: { ...GPT, apiduckKey: "", claudeKey: "", freemodelKey: "" }, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (isCd(b) && n++ === 0) ? FM503 : ok() } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).filter(b => ofB(b) && isCd(b)).length >= 2, 30000, "ponowna próba przez CheapDev");
    assert.ok(genReqs(app.st).every(isCd));
  });
});

await test("DeepSeek przez ApiDuck (Haiku jako model analizy): brak odpowiedzi w czasie → oferta odłożona, przy powrocie CheapDev (Haiku)", async () => {
  await twoPhase({ cfg: CFG, testCfg: { apiduckTimeoutMs: 800 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 2500, __json: ok() } : ok() } }, async (app) => {
    await app.waitLog(/⏭ ApiDuck: brak odpowiedzi w 1 s — zapytanie czeka w kolejce ApiDuck — odkładam ofertę na 10 min i biorę następną; przy powrocie pójdzie przez CheapDev/, 30000);
  });
});

// v6.27: Terra / Sonnet przez ApiDuck mają własny limit (240 s, tu skrócony) — niezależny od limitu DeepSeeka
await test("Terra przez ApiDuck: własny limit czasu (290 s) — limit DeepSeeka jej nie dotyczy", async () => {
  await twoPhase({ cfg: GPT, testCfg: { apiduckTimeoutMs: 800, apiduckRelayTimeoutMs: 3000 },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? { __delay: 1500, __json: ok() } : ok() } }, async (app) => {
    await app.waitLog(/💲 gpt-6\.1-terra przez ApiDuck \[analiza\]/, 30000);
    assert.equal(await app.countLogs(/signal timed out/), 0);
  });
});


await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
