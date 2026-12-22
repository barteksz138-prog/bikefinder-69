import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.47 (decyzja właściciela 18.12.2026): DeepSeek V4.1 Flash jako model analizy u CheapDev (format OpenAI),
// weryfikacja okazji bez zmian (Sol); przy błędzie DeepSeeka — następny dostawca z kolejki.
const DS = "deepseek-v4.1-flash";
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const routeOf = (b) => b.relay || (b.provider === "apiduck-openai" ? "apiduck" : b.provider === "freemodel-gpt" ? "freemodel" : b.provider === "cheapdev-openai" ? "cheapdev" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const B = { id: "2000006471", title: "Canyon Torque AL 6 2021 L", price: 900 };
const ofB = (b) => promptOf(b).includes("Canyon Torque AL 6 2021");
const GOOD = "Sehr gepflegtes Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const RM = {
  apiduck:   { an: "", ver: "" },
  cheapdev:  { an: DS, ver: "gpt-6.2-sol" },
  anthropic: { an: "claude-haiku-5-5", ver: "claude-sonnet-5-5" },
  freemodel: { an: "gpt-6.1-terra", ver: "" },
};
const CFG = { geminiModel: "relays", strongModel: "relays", relayModels: RM, relayOrder: ["cheapdev", "apiduck", "anthropic", "freemodel"],
  claudeKey: "sk-ant-test", freemodelKey: "sk-myapi_test", cheapdevKey: "cd-test" };
const ok = (b) => b.action ? {} : geminiResp(analysisJson());
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const twoPhase = async (opts, after) => {
  let phase = 1;
  const app = await openApp({ ...opts, world: { ...opts.world, search: () => [A, ...(phase >= 2 ? [B] : [])] } });
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  try { await after(app); } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("Analiza DeepSeekiem przez CheapDev (format OpenAI, myślenie przeniesione), weryfikacja Sol przez CheapDev, koszt liczony jako DeepSeek", async () => {
  await twoPhase({ cfg: CFG, world: { detail: () => ({ desc: GOOD }), ai: ok } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.equal(hop(a[0]), `cheapdev:${DS}`);
    assert.equal(a[0].provider, "cheapdev-openai"); assert.ok(!a[0].relay, "nie format Anthropic");
    assert.ok(["low", "medium", "high"].includes(a[0].generationConfig.reasoningEffort), "reasoningEffort dla DeepSeeka");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), ["cheapdev:gpt-6.2-sol"]);
    await app.waitLog(/💲 deepseek-v4\.1-flash/); // licznik kosztów po cenie DeepSeek
  });
});

await test("Pusta odpowiedź DeepSeeka (502 z pośrednika) → po 3 ponowieniach (v6.51) ta sama analiza Haiku przez klucz Anthropic", async () => {
  const EMPTY = { __status: 502, __json: { error: { message: "CheapDev: odpowiedź bez treści (HTTP 200)", code: 502 } } };
  await twoPhase({ cfg: CFG, world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : (!isVer(b) && b.model === DS) ? EMPTY : ok(b) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 20000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 5).map(hop), [...Array(4).fill(`cheapdev:${DS}`), "anthropic:claude-haiku-5-5"]);
    await app.waitLog(/CheapDev nie odpowiedział .*ponawiam claude-haiku-5-5 przez klucz Anthropic/);
  });
});

await test("DeepSeek nie do wyboru jako weryfikacja; zapisany jako weryfikacja (ręcznie w ddf_cfg) → odrzucony przy wczytaniu", async () => {
  const app = await openApp({ cfg: { ...CFG, relayModels: { ...RM, cheapdev: { an: DS, ver: DS } } }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    assert.equal(await app.page.getByLabel("CheapDev — analiza").inputValue(), DS);
    assert.equal(await app.page.getByLabel("CheapDev — weryfikacja").locator(`option[value="${DS}"]`).count(), 0);
    assert.notEqual(await app.page.getByLabel("CheapDev — weryfikacja").inputValue(), DS);
    for (const p of ["ApiDuck", "Klucz Anthropic", "Freemodel"]) assert.equal(await app.page.getByLabel(`${p} — analiza`).locator(`option[value="${DS}"]`).count(), 0, p);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
