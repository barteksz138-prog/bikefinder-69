import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.31: Sonnet 5.5 jako model analizy (wybór w Ustawieniach). Kolejka jak przy weryfikacji.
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
const B = { id: "2000006311", title: "Canyon Torque AL 6 2021 L", price: 900 };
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


const SON = { ...CFG, geminiModel: "claude-sonnet-5-5" };

await test("Sonnet jako model analizy: analiza Sonnetem przez ApiDuck (bez zastępstwa DeepSeekiem), weryfikacja Sonnetem", async () => {
  await twoPhase({ cfg: SON, world: { detail: () => ({ desc: GOOD }), ai: ok } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const g = genReqs(app.st);
    const a = g.filter(b => !isVer(b) && ofB(b));
    assert.ok(a.length >= 1 && a.every(b => hop(b) === "apiduck:claude-sonnet-5-5"), a.map(hop).join(", "));
    assert.deepEqual(g.filter(isVer).map(hop), ["apiduck:claude-sonnet-5-5"]);
    await app.waitLog(/💲 claude-sonnet-5-5 przez ApiDuck \[analiza\]/);
  });
});

await test("Sonnet jako model analizy: ApiDuck 402 → CheapDev → Anthropic", async () => {
  await twoPhase({ cfg: SON, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? ERR("ApiDuck") : isCd(b) ? ERR("CheapDev") : ok(b) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 3).map(hop), ["apiduck:claude-sonnet-5-5", "cheapdev:claude-sonnet-5-5", "anthropic:claude-sonnet-5-5"]);
  });
});

await test("Ustawienia: Sonnet 5.5 do wyboru jako model analizy, zapis w ddf_cfg", async () => {
  const app = await openApp({ cfg: CFG, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    const sel = app.page.locator("select").filter({ has: app.page.locator('option[value="gpt-6.1-terra"]') }).first();
    await sel.selectOption("claude-sonnet-5-5");
    await app.waitUntil(async () => (await app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_cfg") || "{}").geminiModel)) === "claude-sonnet-5-5", 8000, "zapis modelu");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
