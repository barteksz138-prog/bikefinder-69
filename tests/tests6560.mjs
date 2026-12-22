import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.56 (decyzja właściciela 22.12.2026): YT Izzo to full bez silnika — AI nie dostaje do niego katalogu cen e-MTB; YT Decoy (e-MTB) dalej dostaje.
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const DESC = "Sehr gepflegtes Bike, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const OLD = { id: "5600000001", title: "Altes Bike", price: 900 };
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
// Polecenie pierwszej analizy dla jednej nowej oferty z wyszukiwania „YT (cała marka)”
const promptFor = async (ad, typ) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, selectedBikes: ["yt"], groqClassifierKey: "gsk_test" },
    world: { search: (k, n, st, target) => /\/dirt(bike)?\/k0c217/.test(target) ? [] : phase >= 2 ? [OLD, ad] : [OLD],
      groq: () => groqResp(typ), detail: () => ({ desc: DESC }),
      ai: (b) => b.action ? {} : geminiResp(analysisJson({ typ_roweru: typ, decyzja: "nie", cena_zakupu_eur: ad.price, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -200 })) } });
  const mine = () => app.st.aiReqs.find(b => !b.action && promptOf(b).includes(`Tytuł: ${ad.title}`));
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => !!mine(), 20000, "analiza");
    return promptOf(mine());
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const entriesOf = (p) => (p.match(/WPISY DLA TEGO OGŁOSZENIA \(dobrane automatycznie po marce \/ typie: ([^)]*)\)/) || [])[1];

await test("YT Izzo (full): tylko wpis YT, bez katalogu i zasad e-MTB; wpis mówi, że Izzo nie ma silnika", async () => {
  const p = await promptFor({ id: "5600000011", title: "YT Izzo Core 2 2022 Gr. M", price: 1100 }, "full");
  assert.equal(entriesOf(p), "YT");
  assert.ok(!p.includes("PASMA E-MTB FULL") && !p.includes("## YT Decoy — e-MTB"), "bez cen e-MTB dla Izzo");
  assert.ok(p.includes("Izzo (trail, BEZ silnika)"));
});

await test("YT Decoy: katalog e-MTB zostaje, także gdy etap 1 pomylił go z fullem", async () => {
  const p = await promptFor({ id: "5600000012", title: "YT Decoy Core 3 2022 Gr. L", price: 1300 }, "full");
  assert.match(entriesOf(p), /^YT, e-MTB — zasady i kategorie, e-MTB YT$/);
  assert.ok(p.includes("## YT Decoy — e-MTB"));
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
