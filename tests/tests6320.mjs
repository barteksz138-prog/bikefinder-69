import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.32: modele osobno dla każdego dostawcy (relayModels) i kolejność dostawców (relayOrder).
// v6.29: pośrednik CheapDev (cheapdev.ru) — kolejka ApiDuck → CheapDev → klucz Anthropic → Freemodel (decyzja właściciela 3.12.2026).
//  - GPT-6.1 Terra: ApiDuck (Terra) → CheapDev (Terra) → Anthropic (Haiku) → Freemodel (Terra)
//  - Haiku 5.5:     ApiDuck (DeepSeek) → CheapDev (Haiku) → Anthropic (Haiku)
//  - Sonnet 5.5:    ApiDuck → CheapDev → Anthropic → Freemodel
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
const B = { id: "2000006321", title: "Canyon Torque AL 6 2021 L", price: 900 };
const ofB = (b) => promptOf(b).includes("Canyon Torque AL 6 2021");
const GOOD = "Sehr gepflegtes Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const CFG = { geminiModel: "claude-haiku-5-5", strongModel: "claude-sonnet-5-5", claudeKey: "sk-ant-test", freemodelKey: "sk-myapi_test", apiduckKey: " duck_test ", cheapdevKey: "cd-test" };
const GPT = { ...CFG, geminiModel: "gpt-6.1-terra" };
const ERR = (who, code = 402) => ({ __status: code, __json: { error: { message: `${who} HTTP ${code} billing_error: insufficient balance`, code } } });
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const twoPhase = async (opts, after) => {
  let phase = 1;
  const app = await openApp({ ...opts, world: { ...opts.world, search: () => [A, ...(phase >= 2 ? [B] : [])] } });
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  try { await after(app); } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const ok = (b) => b.action ? {} : geminiResp(analysisJson());


const RM = {
  apiduck:   { an: "gpt-6.1-terra",     ver: "claude-sonnet-5-5" },
  cheapdev:  { an: "claude-haiku-5-5",  ver: "" },
  anthropic: { an: "claude-sonnet-5-5", ver: "claude-haiku-5-5" },
  freemodel: { an: "",                  ver: "claude-sonnet-5-5" },
};
const MIX = { ...CFG, geminiModel: "relays", strongModel: "relays", relayModels: RM };

await test("Każdy dostawca swoim modelem: ApiDuck 402 → analiza Haiku (CheapDev) → Sonnet (Anthropic); weryfikacja: Sonnet (ApiDuck) → CheapDev pominięty → Haiku (Anthropic)", async () => {
  await twoPhase({ cfg: MIX, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? ERR("ApiDuck") : isCd(b) ? ERR("CheapDev") : ok(b) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.some(d => d.payload.embeds), 20000, "okazja"); // v6.93: wcześniej przychodzi komunikat, że w CheapDev skończyły się tokeny
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 3).map(hop), ["apiduck:gpt-6.1-terra", "cheapdev:claude-haiku-5-5", "anthropic:claude-sonnet-5-5"]);
    assert.equal(a[1].generationConfig.claudeEffort, a[0].generationConfig.reasoningEffort, "poziom myślenia GPT → effort Claude");
    const v = genReqs(app.st).filter(isVer);
  // v6.50: po 402 (brak salda) pośrednik pomijany 60 min — weryfikacja już go nie pyta
    assert.deepEqual(v.map(hop), ["anthropic:claude-haiku-5-5"]);
    await app.waitLog(/ApiDuck nie odpowiedział \(ApiDuck HTTP 402.*ponawiam claude-haiku-5-5 przez CheapDev/);
    await app.waitLog(/💲 claude-haiku-5-5 \(extra high\) \[weryfikacja\]/); // v6.57
  });
});

await test("Kolejność dostawców: Anthropic pierwszy → analiza i weryfikacja przez klucz Anthropic", async () => {
  await twoPhase({ cfg: { ...MIX, relayOrder: ["anthropic", "apiduck", "cheapdev", "freemodel"] }, world: { detail: () => ({ desc: GOOD }), ai: ok } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const g = genReqs(app.st);
    assert.ok(g.filter(b => !isVer(b)).every(b => hop(b) === "anthropic:claude-sonnet-5-5"), g.map(hop).join(", "));
    assert.deepEqual(g.filter(isVer).map(hop), ["anthropic:claude-haiku-5-5"]);
  });
});

await test("Effort Claude → GPT: analiza Haiku (Anthropic) pada → Terra (CheapDev) dostaje reasoningEffort", async () => {
  const rm = { apiduck: { an: "", ver: "" }, cheapdev: { an: "gpt-6.1-terra", ver: "" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-sonnet-5-5" }, freemodel: { an: "", ver: "" } };
  await twoPhase({ cfg: { ...MIX, relayModels: rm, relayOrder: ["anthropic", "cheapdev", "apiduck", "freemodel"] },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (!isVer(b) && routeOf(b) === "anthropic") ? ERR("Claude") : ok(b) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 2).map(hop), ["anthropic:claude-haiku-5-5", "cheapdev:gpt-6.1-terra"]);
    assert.equal(a[1].generationConfig.reasoningEffort, a[0].generationConfig.claudeEffort);
  });
});

await test("Migracja starych ustawień (Terra + Sonnet): tabelka jak dawna kolejka, po zmianie zapis z geminiModel = relays", async () => {
  const app = await openApp({ cfg: { ...GPT }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    const val = (l) => app.page.getByLabel(l).inputValue();
    assert.deepEqual(await Promise.all(["ApiDuck", "CheapDev", "Klucz Anthropic", "Freemodel"].map(p => val(`${p} — analiza`))),
      ["gpt-6.1-terra", "gpt-6.1-terra", "claude-haiku-5-5", "gpt-6.1-terra"]);
    assert.deepEqual(await Promise.all(["ApiDuck", "CheapDev", "Klucz Anthropic", "Freemodel"].map(p => val(`${p} — weryfikacja`))),
      Array(4).fill("claude-sonnet-5-5"));
    // v6.47: DeepSeek wraca — tylko u CheapDev i tylko jako model analizy
    assert.equal(await app.page.locator('option[value="deepseek-v4.1-flash"]').count(), 1, "DeepSeek tylko w CheapDev — analiza");
    assert.equal(await app.page.getByLabel("CheapDev — analiza").locator('option[value="deepseek-v4.1-flash"]').count(), 1);
    await app.page.getByLabel("CheapDev — weryfikacja").selectOption("claude-haiku-5-5");
    await app.waitUntil(async () => (await app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_cfg") || "{}").relayModels?.cheapdev?.ver)) === "claude-haiku-5-5", 8000, "zapis");
    const c = await app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_cfg")));
    assert.equal(c.geminiModel, "relays"); assert.equal(c.strongModel, "relays");
    assert.deepEqual(c.relayOrder, ["apiduck", "cheapdev", "anthropic", "freemodel"]);
  } finally { await app.close(); }
});

await test("Ustawienia: strzałki zmieniają kolejność, „nie używaj” zapisuje pusty model", async () => {
  const app = await openApp({ cfg: MIX, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.getByRole("button", { name: "Freemodel wyżej" }).click();
    await app.page.getByLabel("ApiDuck — analiza").selectOption("");
    await app.waitUntil(async () => {
      const c = await app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_cfg") || "{}"));
      return JSON.stringify(c.relayOrder) === JSON.stringify(["apiduck", "cheapdev", "freemodel", "anthropic"]) && c.relayModels?.apiduck?.an === "";
    }, 8000, "zapis kolejności i modelu");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
