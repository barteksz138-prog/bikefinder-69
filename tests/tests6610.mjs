// v6.61: gotowa wiadomość po niemiecku w każdej okazji i „na granicy” (sposób płatności z ustawień), dane dla przycisku „Transport”,
// ustawienia kupującego zapisane na komputerze i wysłane do bota.
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const FIELD = "✉️ Wiadomość do sprzedawcy (skopiuj)";
const deal = { id: "3000000001", title: "Canyon Torque AL 5 2021", price: 900, loc: "74906 Bad Rappenau" };
const near = { id: "3000000002", title: "Canyon Torque AL 6 2021", price: 1100, loc: "56072 Koblenz" };
const old = { id: "3000000000", title: "Canyon Torque alt", price: 5000 }; // pierwsze skanowanie tylko zapamiętuje, więc nowe oferty dopiero od drugiego
const world = (cards, over = {}) => ({
  search: (key, n) => key !== "torque" ? [] : n >= 2 ? [...cards, old] : [old],
  detail: () => ({ desc: "Canyon Torque AL, Baujahr 2021, sehr gepflegt, Fox 38 Performance, SRAM GX, Größe L, Rechnung vorhanden.", images: 2 }),
  ai: (body) => JSON.stringify(body).includes("Torque AL 6")
    ? geminiResp(analysisJson({ decyzja: "nie", oplaca_sie: false, cena_zakupu_eur: 1100, szacowana_sprzedaz_eur: 1330, powod_decyzji: "za mały zysk", argumenty_negocjacji: "Bremsbeläge verschlissen; Schaltung einstellen" }))
    : geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1700, typ_roweru: "elektryk_gorski" })),
  discord: (body) => body.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 },
  ...over,
});
const published = (app, category) => app.st.discord.find((b) => b.action === "publish" && b.category === category);
const msgOf = (payload) => payload.embeds[0].fields.find((f) => f.name === FIELD)?.value;

await test("Bot: okazja i „na granicy” mają wiadomość z płatnością z ustawień i podpisem, a bot dostaje miejsce i rodzaj roweru", async () => {
  const app = await openApp({ cfg: { discordBot: BOT, excludeElektryk: false, buyer: { pay: "instant", town: "Testowo", name: "Jan" } }, world: world([deal, near]) });
  try {
    await app.start();
    await app.waitUntil(() => published(app, "deal") && published(app, "near"), 30000, "okazja i „na granicy” na Discordzie");
    const d = published(app, "deal"), n = published(app, "near");
    const m = msgOf(d.payload);
    assert.match(m, /^```\nHallo,\nist das Rad noch zu haben\? Wie viele Kilometer hat das Rad, und wie gut hält der Akku\?\nIch wohne in Polen, ein Fahrer würde das Rad für mich abholen\. .*Echtzeitüberweisung.*auf Ihrem Konto ist\.\nWäre das für Sie in Ordnung\?\nViele Grüße\nJan\n```$/);
    assert.ok(d.deal.limit >= 900 && d.deal.limit < 1700, `v6.64: najwyższa opłacalna cena, ${d.deal.limit}`); assert.deepEqual({ ...d.deal, limit: 0 }, { location: "74906 Bad Rappenau", ebike: true, limit: 0, est: 7310 }, "v6.67: wycena 1700 € w złotówkach");
    const mn = msgOf(n.payload);
    assert.match(mn, /Bremsbeläge verschlissen, Schaltung einstellen\), und der Transport nach Polen kommt noch dazu\. Deshalb könnte ich Ihnen \d+ € anbieten\.\nEin Fahrer würde das Rad für mich abholen\./); assert.ok(!/bar bezahlen/.test(mn), "bez obietnicy gotówki"); assert.equal(n.deal.location, "56072 Koblenz");
    assert.ok(mn.includes(`${n.deal.offer} €`) && n.deal.offer <= n.deal.maxPrice && n.deal.maxPrice < 1100 && n.deal.profit > 0, "kwoty „na granicy” dla bota"); assert.ok(!("offer" in d.deal));
    for (const p of [d, n]) { const e = p.payload.embeds[0]; assert.ok(e.fields.length <= 25 && e.fields.every((f) => f.value.length <= 1024)); assert.equal(e.fields.filter((f) => f.name === FIELD).length, 1); }
    assert.deepEqual(app.st.discord.find((b) => b.action === "config").buyer, { pay: "instant", town: "Testowo", name: "Jan", nego: true, rate: 4.3 });
    assert.deepEqual(app.st.errors, []);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Webhook bez bota: ta sama wiadomość, bez podpisu, gdy go nie wpisano; wersja tekstowa po odrzuceniu embeda mieści się w limicie", async () => {
  const app = await openApp({ cfg: { excludeElektryk: false, buyer: { pay: "prepay" } }, world: world([deal], { discord: (b) => b.payload?.embeds ? { ok: false, status: 400, error: "Invalid Form Body" } : { ok: true, status: 204 } }) });
  try {
    await app.start();
    await app.waitUntil(() => app.st.discord.some((b) => /OKAZJA/.test(b.payload?.content || "")), 30000, "wersja tekstowa");
    assert.match(msgOf(app.st.discord.find((b) => b.payload?.embeds).payload), /Ich überweise Ihnen den Betrag vorab, .*\nWäre das für Sie in Ordnung\?\nViele Grüße\n```$/);
    const t = app.st.discord.find((b) => /OKAZJA/.test(b.payload?.content || "")).payload.content;
    assert.ok(t.length <= 2000); assert.match(t, /Ich überweise Ihnen den Betrag vorab/); assert.equal((t.match(/```/g) || []).length, 2, "blok do skopiowania zamknięty");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Ustawienia: domyślnie przelew natychmiastowy, bez imienia i miejscowości w kodzie; zmiana zapisuje się i idzie do bota; śmieci w pamięci nie psują strony", async () => {
  const app = await openApp({ cfg: { discordBot: BOT, buyer: { pay: "cos-dziwnego", town: 5 } }, world: world([]) });
  try {
    await app.page.getByRole("button", { name: /Ustawienia/ }).first().click();
    const pay = app.page.getByLabel("Jak płacisz sprzedawcy"), town = app.page.getByLabel("Dokąd przywożą rower"), name = app.page.getByLabel("Podpis pod wiadomością");
    assert.equal(await pay.inputValue(), "instant"); assert.equal(await name.inputValue(), "");
    await pay.selectOption("cash"); await town.fill("Nowe Testowo "); await name.fill("Jan");
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_cfg")).buyer?.name === "Jan", 5000, "zapis ustawień");
    assert.deepEqual(JSON.parse(await app.ls("ddf_cfg")).buyer, { pay: "cash", town: "Nowe Testowo ", name: "Jan", nego: true });
    await app.waitUntil(() => app.st.discord.some((b) => b.action === "config" && b.buyer?.pay === "cash" && b.buyer?.name === "Jan"), 5000, "ustawienia u bota");
    // v6.62: wyłącznik listy do negocjacji
    const nego = app.page.getByLabel("Lista do negocjacji"); assert.equal(await nego.isChecked(), true); await nego.uncheck();
    await app.waitUntil(() => app.st.discord.some((b) => b.action === "config" && b.buyer?.nego === false), 5000, "wyłączona lista u bota");
    assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
