import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
// v6.45 (uwagi kolegów z Discorda): rower „bez wartości” (najtańszy widelec, 3x, przestarzała rama) nie idzie jako „na granicy”;
// w poleceniu dla AI: pole bez_wartosci, XXL −15–20%, serwis obniża wycenę zamiast odrzucać, nieistniejąca specyfikacja, RST ≤ 200 €
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const GOOD = "Sehr gepflegtes Bike, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const NEAR_HOOK = "https://discord.com/api/webhooks/3/near";
const twoPhase = async (opts, after) => {
  let phase = 1;
  const app = await openApp({ ...opts, world: { detail: () => ({ desc: GOOD, images: 3 }), ...opts.world, search: (k) => k !== "torque" ? [] : [A, ...(phase >= 2 ? opts.newOnes : [])] } });
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  try { await after(app); } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const okAi = (o = {}) => (b) => b.action ? {} : geminiResp(analysisJson(o), { imagesAttached: b.imageUrls?.length || 0 });

await test("bez_wartosci: true → bez „na granicy” (z powodem w logu); false → „na granicy” jak dotąd", async () => {
  const B = { id: "2000000016", title: "Canyon Torque CF 7 2022", price: 1400 };
  await twoPhase({ newOnes: [B], cfg: { nearWebhook: NEAR_HOOK, minProfit: 35 }, world: { ai: okAi({ decyzja: "nie", cena_zakupu_eur: 1400, szacowana_sprzedaz_eur: 1931, bez_wartosci: true, bez_wartosci_powod: "widelec RST, 3 tarcze" }) } }, async (app) => {
    await app.waitLog(/🚫 Bez „na granicy”: widelec RST, 3 tarcze — Canyon Torque CF 7 2022/, 30000);
    await app.waitLog(/Cykl #2 zakończony/);
    assert.ok(!app.st.discord.some(d => d.webhookUrl === NEAR_HOOK), "brak „na granicy”");
    const p = promptOf(genReqs(app.st)[0]);
    assert.match(p, /=== ROWER BEZ WARTOŚCI \(pole "bez_wartosci"/);
    assert.match(p, /"bez_wartosci": true \| false/);
    assert.match(p, /NIE ustawiaj true za serwis albo usterki/);
    assert.match(p, /ROZMIAR XXL/);
    assert.match(p, /SERWIS I USTERKI .*NIE są powodem odrzucenia/);
    assert.match(p, /NX AXS/);
  });
  const C = { id: "2000000017", title: "Canyon Torque CF 8 2022", price: 1400 };
  await twoPhase({ newOnes: [C], cfg: { nearWebhook: NEAR_HOOK, minProfit: 35 }, world: { ai: okAi({ decyzja: "nie", cena_zakupu_eur: 1400, szacowana_sprzedaz_eur: 1931, bez_wartosci: false }) } }, async (app) => {
    await app.waitUntil(() => app.st.discord.some(d => d.webhookUrl === NEAR_HOOK), 30000, "na granicy");
  });
});

await test("Baza (wpisy wybierane do polecenia według modelu): najtańsze widelce dirtowe ≤ 200 €, Cube Stereo 140 HPC 29\" 2022+ 5000–5500 zł, Specialized Enduro — rama rozstrzyga", async () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /NAJTAŃSZE WIDELCE [^\n]*RST, Bolany, SR Suntour XCT \/ XCM \/ XCR \/ XCE, Zoom [^\n]*najwyżej ok\. 200 €/);
  assert.ok(!/SR Suntour, RST, RockShox Sektor/.test(html), "RST już nie w paśmie „słabszy widelec”");
  assert.match(html, /Stereo 140 HPC 29\\" \(2022\+\) \| karbon, Race \/ SLX \/ TM \| sprzedaż PL 5000–5500 zł/);
  assert.match(html, /RAMA ROZSTRZYGA [^\n]*X-Wing z linkami w ramie albo 27,5" na zdjęciach = 2017–2019/);
});

await test("Weryfikacja w CheapDev: Sonnet raz przestawiany na GPT-6.2 Sol; po zmianie ręcznej z powrotem — zostaje", async () => {
  const rm = { cheapdev: { an: "gpt-6.1-terra", ver: "claude-sonnet-5-5" }, apiduck: { an: "gpt-6.1-terra", ver: "claude-sonnet-5-5" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "gpt-6.1-terra", ver: "claude-sonnet-5-5" } };
  for (const [extra, want] of [[{ solV645: undefined }, "gpt-6.2-sol"], [{ solV645: true }, "claude-sonnet-5-5"]]) {
    const app = await openApp({ cfg: { cheapdevKey: "cd-test", relayModels: rm, ...extra } });
    try {
      await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
      const sel = app.page.getByLabel("CheapDev — weryfikacja");
      await sel.waitFor({ timeout: 15000 });
      assert.equal(await sel.inputValue(), want);
      assert.equal(await app.page.getByLabel("ApiDuck — weryfikacja").inputValue(), "claude-sonnet-5-5", "inni dostawcy bez zmian");
    } finally { await app.close(); }
  }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
