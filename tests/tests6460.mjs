import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.46: niepewne szosy / gravele tylko na kanał szos; brak internetu = jeden komunikat i koniec wyszukiwań w cyklu;
// statystyki dnia liczone w skanerze i wysyłane do bota
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 };
const R0 = { id: "3000000001", title: "Canyon Endurace AL 6.0 alt", price: 600 };
const DESC = "Verkaufe mein Rennrad, Shimano Ultegra 6800 2x11, Felgenbremsen, Mavic Aksium Laufräder, Rahmenhöhe 56 cm, guter Zustand, kleine Gebrauchsspuren. Abholung in Köln.";
const isRoadGroq = (b) => /szosa\/gravel\/inny/.test(b.messages[0].content);
const ROAD_HOOK = "https://discord.com/api/webhooks/9/road", UNC_HOOK = "https://discord.com/api/webhooks/2/unc", STATUS_HOOK = "https://discord.com/api/webhooks/7/status";
const run = async ({ roadCards = [], ai, cfg = {}, world = {} } = {}) => {
  let phase = 1;
  const app = await openApp({ cfg: { profitTiers: [27, 27, 27, 27], transportCostEur: 70, groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: () => ({ desc: DESC, images: 3 }), ai,
      groq: (b) => groqResp(isRoadGroq(b) ? "szosa" : "full"),
      search: (k, n, st, url) => /Canyon Endurace/.test(url) ? [R0, ...(phase >= 2 ? roadCards : [])] : k === "torque" ? [A] : [], ...world } });
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  return app;
};

await test("Niepewna szosa (v6.52: szosy tylko okazje) → „nie”, nic na kanale szos ani niepewnych; statystyki dnia w pamięci skanera", async () => {
  const S = { id: "3000006461", title: "Canyon Endurace CF 2016", price: 500 };
  const app = await run({ roadCards: [S], cfg: { roadEnabled: true, selectedRoad: ["road_canyon_endurace"], roadWebhook: ROAD_HOOK, uncertainWebhook: UNC_HOOK },
    ai: (b) => b.action ? {} : geminiResp(analysisJson({ decyzja: "niepewne", niepewne_kategoria: "za_malo_opisu", typ_roweru: "szosa", cena_zakupu_eur: 500, szacowana_sprzedaz_eur: null, przewidywany_zysk: 0,
      naped: { grupa: "Shimano Ultegra 6800", biegi: "2x11", zrodlo: "opis", hamulce: "szczekowe" } }), { imagesAttached: b.imageUrls?.length || 0 }) });
  try {
    await app.waitUntil(async () => (JSON.parse(await app.ls("ddf_results") || "[]")).some(x => x.listing.listingId === S.id), 60000, "szosa oceniona");
    await app.waitLog(/Cykl #3 zakończony/, 90000);
    const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === S.id);
    assert.equal(r.analysis.decyzja, "nie");
    assert.ok(!app.st.discord.some(d => d.webhookUrl === UNC_HOOK || d.webhookUrl === ROAD_HOOK), "nic na kanałach");
    const stats = JSON.parse(await app.ls("ddf_daily_stats"));
    const today = Object.values(stats).at(-1);
    assert.ok(today.ocenione >= 1 && today.nowe >= 1, JSON.stringify(today));
  } finally { await close(app); }
});

await test("Brak internetu: 3 błędy połączenia z rzędu → jeden wpis „🔌 Brak połączenia”, reszta wyszukiwań w cyklu pominięta; po powrocie „działa znowu”", async () => {
  let down = true;
  const urls = [];
  const app = await openApp({ cfg: { statusWebhook: STATUS_HOOK, selectedBikes: ["canyon_torque", "canyon_spectral", "canyon_strive", "canyon_neuron", "trek_remedy", "trek_slash"] },
    world: { search: (k, n, st, url) => { urls.push(url); return down ? { status: 500 } : (k === "torque" ? [A] : []); }, ai: () => ({}) } });
  try {
    await app.start();
    await app.waitLog(/🔌 Brak połączenia z internetem \(3 wyszukiwania pod rząd/, 60000);
    down = true;
    const logs = (await app.logs()).join("\n");
    const off = (logs.match(/🔌 Brak połączenia/g) || []).length, errs = (logs.match(/błąd scraping/g) || []).length;
    assert.ok(off >= 1 && errs <= 2 * off + 2, `w każdym cyklu najwyżej 2 linie błędów + jedna „🔌” (błędy ${errs}, 🔌 ${off})`);
    assert.ok(urls.length <= 3 * off + 3, `po 3 błędach reszta wyszukiwań pominięta (zapytań ${urls.length}, cykli ${off})`);
    down = false;
    await app.waitLog(/✅ Problem minął: połączenie z internetem/, 120000);
    const msgs = app.st.discord.filter(d => d.webhookUrl === STATUS_HOOK).map(d => d.payload.content);
    assert.ok(msgs.some(m => /nie ma połączenia z internetem/.test(m)), "komunikat o braku internetu");
    assert.ok(msgs.some(m => /działa znowu[\s\S]*połączenie z internetem — problem trwał/.test(m)), "komunikat „działa znowu”");
  } finally { await close(app); }
});

await test("Bot: statystyki dnia idą do serwera (akcja „stats”) z dzisiejszym dniem", async () => {
  const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679" };
  const app = await openApp({ cfg: { discordBot: BOT }, ls: { ddf_daily_stats: { [new Date().toISOString().slice(0, 10)]: { nowe: 3, ocenione: 2, okazje: 1, granica: 0, niepewne: 0, odrzucone: 1 } } },
    world: { search: () => [], ai: () => ({}), discord: (b) => b.action === "config" ? { ok: true, channels: { near: false, uncertain: false } } : { ok: true } } });
  try {
    await app.waitUntil(() => app.st.discord.some(b => b.action === "stats"), 90000, "stats");
    const b = app.st.discord.find(x => x.action === "stats");
    assert.match(b.today, /^\d{4}-\d{2}-\d{2}$/, JSON.stringify(b));
    assert.equal(typeof b.days, "object");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
