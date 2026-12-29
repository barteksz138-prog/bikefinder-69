import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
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
const B = { id: "2000006291", title: "Canyon Torque AL 6 2021 L", price: 900 };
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


await test("GPT: ApiDuck 402 → Terra przez CheapDev (format OpenAI, klucz cd-), weryfikacja Sonnetem przez CheapDev", async () => {
  await twoPhase({ cfg: GPT, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? ERR("ApiDuck") : geminiResp(analysisJson()) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 2).map(hop), ["apiduck:gpt-6.1-terra", "cheapdev:gpt-6.1-terra"]);
    assert.equal(a[1].provider, "cheapdev-openai"); assert.equal(a[1].apiKey, "cd-test");
    assert.ok(Array.isArray(a[1].imageUrls) && a[1].imageUrls.length > 0, "zdjęcia do CheapDev");
    const v = genReqs(app.st).filter(isVer);
  // v6.50: po 402 (brak salda) pośrednik pomijany 60 min — weryfikacja już go nie pyta
    assert.deepEqual(v.map(hop), ["cheapdev:claude-sonnet-5-5"]);
    assert.equal(v[0].provider, "anthropic"); assert.equal(v[0].apiKey, "cd-test");
    assert.ok(!genReqs(app.st).some(isFm), "Freemodel nieużywany");
    await app.waitLog(/ApiDuck nie odpowiedział \(ApiDuck HTTP 402.*ponawiam gpt-6\.1-terra przez CheapDev/);
    await app.waitLog(/💲 gpt-6\.1-terra przez CheapDev \[analiza\]/);
  });
});

await test("Sonnet: ApiDuck i CheapDev padają → klucz Anthropic, Freemodel nieużywany", async () => {
  await twoPhase({ cfg: CFG, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : isDuck(b) ? ERR("ApiDuck") : isCd(b) ? ERR("CheapDev") : geminiResp(analysisJson()) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.some(d => d.payload.embeds), 20000, "okazja"); // v6.94: wcześniej może przyjść komunikat, że w CheapDev skończyły się tokeny
    const v = genReqs(app.st).filter(isVer);
  // v6.50: po 402 (brak salda) pośrednik pomijany 60 min — weryfikacja już go nie pyta
    assert.deepEqual(v.map(hop), ["anthropic:claude-sonnet-5-5"]);
    assert.ok(!genReqs(app.st).some(isFm));
  });
});

await test("Start: GPT działa z samym kluczem CheapDev", async () => {
  await twoPhase({ cfg: { ...GPT, apiduckKey: "", claudeKey: "", freemodelKey: "" }, world: { detail: () => ({ desc: GOOD }), ai: ok } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const g = genReqs(app.st);
    assert.ok(g.length >= 2 && g.every(isCd), g.map(hop).join(", "));
  });
});

await test("Ustawienia: pole klucza CheapDev zapisuje się w ddf_cfg, Status pokazuje CheapDev", async () => {
  const app = await openApp({ cfg: { ...CFG, cheapdevKey: "" }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    const inp = app.page.locator('input[placeholder="cd-..."]');
    await inp.fill(" cd-nowy ");
    await inp.press("Enter");
    await app.waitUntil(async () => String((await app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_cfg") || "{}").cheapdevKey)) || "").trim() === "cd-nowy", 8000, "zapis klucza");
    await app.page.getByRole("button", { name: "🔍 Skaner" }).click();
    await app.page.getByText(/CheapDev/).first().waitFor({ timeout: 8000 });
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
