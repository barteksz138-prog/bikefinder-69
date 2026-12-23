// v6.67: dziennik weryfikacji (ddf_verlog), wycena w złotówkach i „do naprawy” dla magazynu, kurs wysyłany do bota.
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const old = { id: "6670000000", title: "Canyon Torque alt", price: 5000 };
const bike = (n, o = {}) => ({ id: `667000000${n}`, title: `Canyon Torque AL Nr${n}`, price: 900, loc: `1${n}115 Ort${n}`, ...o });
const YES = (o = {}) => geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1700, ...o }));
const bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 };
const world = (cards, ai, o = {}) => ({ search: (k, n) => k !== "torque" ? [] : n >= 2 ? [...cards, old] : [old], detail: (id) => ({ desc: `Sehr gepflegtes Bike, Fox 38, SRAM GX, Größe L, Rechnung vorhanden, Rad ${id}, Abholung.`, seller: id, imgSet: `s${id.slice(-2)}` }), ai: (b) => b.action ? {} : ai(b), discord: bridge, ...o });
const verlog = (app) => app.page.evaluate(() => JSON.parse(localStorage.getItem("ddf_verlog") || "null"));
const published = (app, category) => app.st.discord.filter((b) => b.action === "publish" && b.category === category);

await test("Weryfikacja potwierdzona, obalona i nieudana → trzy wpisy z obiema wycenami, progiem i czasem; bez weryfikacji nie ma wpisu", async () => {
  const cards = [bike(1), bike(2), bike(3), bike(4)];
  const app = await openApp({ cfg: { discordBot: BOT, profitTiers: [35, 35, 35, 35] }, world: world(cards, (b) => {
    const nr = (promptOf(b).match(/Tytuł: Canyon Torque AL Nr(\d)/) || [])[1];
    if (nr === "4") return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 800, przewidywany_zysk: -170 }));
    if (!isVer(b)) return YES();
    if (nr === "1") return YES({ szacowana_sprzedaz_eur: 1600 });
    if (nr === "2") return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1000, powod_decyzji: "stara generacja ramy" }));
    return { __status: 500, __json: { error: { message: "awaria" } } };
  }) });
  try {
    await app.start();
    await app.waitUntil(async () => ((await verlog(app)) || []).length === 3, 60000, "trzy wpisy");
    const by = Object.fromEntries((await verlog(app)).map((x) => [x.tytul.slice(-1), x]));
    assert.deepEqual([by[1].id, by[1].cena, by[1].prog, by[1].s1, by[1].z1, by[1].wynik, by[1].s2, by[1].z2, by[1].typ], ["6670000001", 900, 35, 1700, 730, "tak", 1600, 630, "full"]);
    assert.deepEqual([by[2].wynik, by[2].s2, by[2].powod], ["nie", 1000, "stara generacja ramy"]); assert.deepEqual([by[3].wynik, by[3].s1, by[3].s2, by[3].m2], ["brak", 1700, null, null]);
    assert.ok(Object.values(by).every((x) => x.m1 && Number.isInteger(x.sek) && x.sek >= 0 && Date.now() - x.t < 120000)); assert.ok(!by[4]);
    const all = JSON.stringify(await verlog(app)); assert.ok(!/Fox 38|Abholung/.test(all), "bez opisu ogłoszenia");
    assert.deepEqual(app.st.errors, []); await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Dziennik ma najwyżej 400 wpisów, a zepsuty zapis nie zatrzymuje analizy", async () => {
  for (const [ls, want] of [[Array.from({ length: 400 }, (_, i) => ({ t: i, id: `x${i}` })), 400], [{ zle: 1 }, 1]]) {
    const app = await openApp({ cfg: { discordBot: BOT, profitTiers: [35, 35, 35, 35] }, ls: { ddf_verlog: ls }, world: world([bike(1)], () => YES()) });
    try {
      await app.start(); await app.waitUntil(() => published(app, "deal").length === 1, 30000, "okazja");
      const v = await verlog(app); assert.equal(v.length, want); assert.equal(v.at(-1).id, "6670000001"); if (want === 400) assert.equal(v[0].id, "x1");
      await app.stop(); await app.waitStopped();
    } finally { await app.close(); }
  }
});

await test("Magazyn dostaje wycenę w złotówkach po kursie z ustawień i znak „do naprawy”; zmiana kursu od razu idzie do bota", async () => {
  const cards = [bike(1), bike(2, { price: 700 })];
  const app = await openApp({ cfg: { discordBot: BOT, plnRate: 4.5, profitTiers: [35, 35, 35, 35] }, world: world(cards, (b) => /Tytuł: Canyon Torque AL Nr2/.test(promptOf(b)) ? YES({ cena_zakupu_eur: 700, szacowana_sprzedaz_eur: 1800, usterki: [{ id: "hamulce", zrodlo: "opis", dowod: "Bremsen müssen entlüftet werden" }] }) : YES(), { detail: (id) => ({ desc: `Sehr gepflegtes Bike, Fox 38, SRAM GX, Größe L, Rad ${id}. ${id.endsWith("2") ? "Bremsen müssen entlüftet werden." : "Alles top."}`, seller: id, imgSet: `s${id.slice(-2)}` }) }) });
  try {
    await app.start(); await app.waitUntil(() => published(app, "deal").length === 2, 40000, "dwie okazje");
    const of = (n) => published(app, "deal").find((p) => p.evaluation.title.endsWith(`Nr${n}`)).deal;
    assert.equal(of(1).est, 7650); assert.ok(!("broken" in of(1)));
    assert.deepEqual([of(2).broken, of(2).est, of(2).faults], [true, 8100, ["hamulce"]], "cena po naprawie, bez odejmowania części");
    assert.equal(app.st.discord.filter((b) => b.action === "config").at(-1).buyer.rate, 4.5);
    await app.stop(); await app.waitStopped();
    await app.page.getByRole("button", { name: /Ustawienia/ }).first().click(); await app.page.getByRole("button", { name: /Zysk i budżet/ }).first().click(); await app.page.getByLabel("Kurs złotówki na Discordzie").fill("4.2");
    await app.waitUntil(() => app.st.discord.filter((b) => b.action === "config").at(-1).buyer.rate === 4.2, 8000, "nowy kurs u bota");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("❌")).length;
console.log(`\n${results.length - bad}/${results.length} OK`);
process.exitCode = bad ? 1 : 0;
