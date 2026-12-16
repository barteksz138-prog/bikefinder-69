import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.42 (prośba kolegi właściciela): „Sprawdź rower” w /panel — po wklejeniu linku bot pisze, DLACZEGO skaner odrzucił
// ogłoszenie i JAKIM modelem (z pamięci skanera, bez nowej analizy AI); nowa analiza tylko dla roweru nieocenianego.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const now = Date.now();
const url = (id) => `https://www.kleinanzeigen.de/s-anzeige/rower/${id}-217-1234`;
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679" };
const genReqs = (st) => st.aiReqs.filter(b => !b.action);

await test("Sprawdź rower: odrzucony przez AI (model z pamięci), filtrem słów (bez AI), drugi numer tego samego roweru, nowy → nowa analiza", async () => {
  const jobs = [
    { id: "j1", lease: "l1", listing: { id: "5000000001", url: url("5000000001") } },
    { id: "j2", lease: "l2", listing: { id: "5000000002", url: url("5000000002") } },
    { id: "j3", lease: "l3", listing: { id: "5000000009", url: url("5000000009") } },
    { id: "j4", lease: "l4", listing: { id: "5000000004", url: url("5000000004") } },
    { id: "j5", lease: "l5", listing: { id: "5000000005", url: url("5000000005") } },
  ];
  const app = await openApp({
    cfg: { discordBot: BOT },
    ls: {
      ddf_dupes: { "5000000001": { t: now - 3600e3, dec: "nie", typ: "full", opis: "Zysk 12% przy progu 25% — za drogo jak na Torque AL 2019", m: "claude-haiku-5-5", ids: ["5000000009"] },
                 "5000000005": { t: now - 7200e3, dec: "nie", typ: "dirt", opis: "Zysk 20% przy progu 25% 🤏 Na granicy: opłaca się do 520€ — proponuj 490€.", m: "claude-haiku-5-5", ids: [] } },
      ddf_seen: [{ id: "5000000001", price: 1100, lastSeenAt: now }, { id: "5000000002", price: 300, rej: "slowa", lastSeenAt: now }],
    },
    world: {
      search: () => [],
      detail: () => ({ title: "Canyon Spectral AL 6 2021", price: 1200, desc: "Canyon Spectral AL 6, Baujahr 2021, Fox 36, gepflegt, Rechnung.", images: 0 }),
      ai: (b) => b.action ? {} : geminiResp(analysisJson({ decyzja: "nie", oplaca_sie: false, cena_zakupu_eur: 1200, szacowana_sprzedaz_eur: 1300, krotki_opis: "Za mały zysk po transporcie" })),
      discord(body) {
        if (body.action === "config") return { ok: true, channels: { near: false, uncertain: false } };
        if (body.action === "claim") return { ok: true, job: jobs.shift() || null };
        return { ok: true };
      },
    },
  });
  try {
    await app.start();
    await app.waitUntil(() => app.st.discord.filter(b => b.action === "complete").length >= 5, 90000, "5 odpowiedzi");
    const done = Object.fromEntries(app.st.discord.filter(b => b.action === "complete").map(b => [b.id, b.evaluation]));
    assert.equal(done.j1.verdict, "rejected");
    assert.equal(done.j1.model, "claude-haiku-5-5");
    assert.match(done.j1.reason, /^📜 Z pamięci skanera \(ocena z .*\): Zysk 12% przy progu 25%/);
    assert.equal(done.j2.model, "bez AI — filtr programu");
    assert.match(done.j2.reason, /filtrem słów/);
    assert.match(done.j3.reason, /ten sam rower co ogłoszenie 5000000001/, "drugi numer tego samego roweru");
    assert.equal(done.j4.verdict, "rejected");
    assert.match(done.j4.reason, /^🆕 Nowa ocena \(skaner nie widział wcześniej tego ogłoszenia\): /);
    assert.ok(done.j4.model && !/nie zapisany/.test(done.j4.model), "model nowej oceny");
    assert.equal(done.j5.verdict, "near", "v6.43: na granicy osobnym wynikiem");
    assert.equal(genReqs(app.st).length, 1, "AI tylko dla nowego roweru");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
