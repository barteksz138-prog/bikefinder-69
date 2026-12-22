import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.50 (decyzje właściciela 19.12.2026): pusta odpowiedź CheapDev → ponowienie bez przerwy; brak salda → godzina przerwy;
// duplikat przy innym tytule (ten sam sprzedawca, cena, opis); e-MTB hardtail tylko jako mega okazja; stary dirt odrzucany;
// Giant zamiast całej marki — modele.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const now = Date.now();
const DS = "deepseek-v4.1-flash";
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n");
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const routeOf = (b) => b.relay || (b.provider === "apiduck-openai" ? "apiduck" : b.provider === "freemodel-gpt" ? "freemodel" : b.provider === "cheapdev-openai" ? "cheapdev" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const A = { id: "5000000001", title: "Canyon Torque AL alt", price: 1000 };
const B = { id: "5000000002", title: "Canyon Torque AL 6 2021 L", price: 900 };
const ofB = (b) => promptOf(b).includes("Canyon Torque AL 6 2021");
const GOOD = "Sehr gepflegtes Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const RM = { apiduck: { an: "gpt-6.1-terra", ver: "" }, cheapdev: { an: DS, ver: "gpt-6.2-sol" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-sonnet-5-5" }, freemodel: { an: "", ver: "" } };
const CFG = { geminiModel: "relays", strongModel: "relays", relayModels: RM, relayOrder: ["cheapdev", "anthropic"], claudeKey: "sk-ant-test", cheapdevKey: "cd-test", apiduckKey: "ad-test", nightCheckEnabled: false };
const ok = (b) => b.action ? {} : geminiResp(analysisJson());
const EMPTY = { __status: 503, __json: { error: { message: "CheapDev HTTP 503 upstream_empty: Модель вернула пустой ответ, расход не списан. Повторите запрос.", code: 503 } } };
const NOBAL = { __status: 402, __json: { error: { message: "ApiDuck HTTP 402 insufficient_balance_error: API key token allowance exhausted.", code: 402 } } };
const twoPhase = async (opts, after) => {
  let phase = 1;
  const app = await openApp({ ...opts, world: { ...opts.world, search: (k, n, st) => opts.world.search ? opts.world.search(k, n, st, phase) : [A, ...(phase >= 2 ? [B] : [])] } });
  await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
  try { await after(app); } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("Pusta odpowiedź CheapDev → od razu ponowienie u CheapDev, bez przerwy i bez zapasu", async () => {
  let empties = 0;
  const ai = (b) => { if (b.action) return {}; if (!isVer(b) && b.model === DS && ofB(b) && empties++ === 0) return EMPTY; return ok(b); };
  await twoPhase({ cfg: CFG, world: { detail: () => ({ desc: GOOD }), ai } }, async (app) => {
    await app.waitUntil(() => app.st.discord.length >= 1, 30000, "okazja");
    const a = genReqs(app.st).filter(b => !isVer(b) && ofB(b));
    assert.deepEqual(a.slice(0, 2).map(hop), [`cheapdev:${DS}`, `cheapdev:${DS}`]);
    await app.waitLog(/🔁 CheapDev: pusta odpowiedź modelu deepseek-v4\.1-flash — ponawiam u tego samego dostawcy za \d+ s \(próba 2\/4\)/);
    assert.ok(!(await app.logs()).join("\n").includes("⏸ CheapDev"), "bez przerwy dla CheapDev");
  });
});

await test("v6.51: same puste odpowiedzi → 4 próby u CheapDev, potem zapas; przerwa dla DeepSeeka u CheapDev dopiero po 2. takiej ofercie z rzędu (Sol przez CheapDev działa dalej)", async () => {
  const C = { id: "5000000004", title: "Canyon Torque AL 5 2022 M", price: 950 };
  const ofC = (b) => promptOf(b).includes("Canyon Torque AL 5 2022");
  const ai = (b) => b.action ? {} : (!isVer(b) && b.model === DS) ? EMPTY : ok(b);
  await twoPhase({ cfg: CFG, world: { detail: () => ({ desc: GOOD }), ai, search: (k, n, st, phase) => [A, ...(phase >= 2 ? [B, C] : [])] } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).filter(b => !isVer(b) && routeOf(b) === "anthropic").length >= 2, 40000, "dwie analizy zapasem");
    const first = genReqs(app.st).filter(b => !isVer(b) && (ofB(b) || ofC(b)));
    const firstListing = ofB(first[0]) ? ofB : ofC;
    const hopsFirst = first.filter(firstListing).map(hop);
    assert.deepEqual(hopsFirst.slice(0, 5), [`cheapdev:${DS}`, `cheapdev:${DS}`, `cheapdev:${DS}`, `cheapdev:${DS}`, "anthropic:claude-haiku-5-5"]);
    const ev = async () => (await app.ls("ddf_events")) || "";
    await app.waitUntil(async () => /⏸ CheapDev: 2 oferty z rzędu bez odpowiedzi modelu deepseek-v4\.1-flash \(po 4 próbach każda\)/.test(await ev()), 20000, "przerwa po drugiej ofercie");
    assert.ok(!/⏸ CheapDev ma awarię/.test(await ev()), "pusta odpowiedź to nie awaria");
  });
});

await test("Brak salda u pośrednika (HTTP 402) → jeden wpis „💸 brak salda”, potem pośrednik pomijany", async () => {
  const C = { id: "5000000003", title: "Canyon Torque AL 5 2022 M", price: 950 };
  const ai = (b) => b.action ? {} : (b.provider === "apiduck-openai") ? NOBAL : ok(b);
  const cfg = { ...CFG, relayOrder: ["apiduck", "anthropic"] };
  await twoPhase({ cfg, world: { detail: () => ({ desc: GOOD }), ai, search: (k, n, st, phase) => [A, ...(phase >= 2 ? [B, C] : [])] } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).filter(b => !isVer(b) && routeOf(b) === "anthropic").length >= 2, 30000, "dwie analizy zapasem");
    const apiduckCalls = genReqs(app.st).filter(b => routeOf(b) === "apiduck").length;
    assert.equal(apiduckCalls, 1, "ApiDuck pytany tylko raz");
    await app.waitLog(/💸 ApiDuck: brak salda — pomijam do \d\d:\d\d/);
  });
});

await test("Duplikat: ten sam sprzedawca, cena i opis, skrócony tytuł („Gravel Bike”) → bez drugiej analizy", async () => {
  const R1 = { id: "5000000011", title: "Canyon Torque CF 8 Enduro Fully 2022", price: 760 };
  const R2 = { id: "5000000012", title: "Canyon Torque Enduro", price: 760 };
  const DESC = "Verkaufe mein Rad, Carbon Rahmen, SRAM Rival 1x11, hydraulische Scheibenbremsen, DT Swiss Laufräder, sehr guter Zustand, wenig gefahren.";
  let phase = 1;
  const app = await openApp({ cfg: CFG, world: {
    search: () => phase === 1 ? [A] : phase === 2 ? [A, R1] : [A, R1, R2],
    detail: (id) => ({ desc: DESC, seller: "777", images: 4, imgSet: id === R1.id ? "g1" : "g2" }), ai: ok } }); // nowe zdjęcia — decyduje opis
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(() => genReqs(app.st).some(b => promptOf(b).includes("Canyon Torque CF 8 Enduro")), 30000, "analiza pierwszego");
    await app.waitLog(/Cykl #\d+ zakończony/); phase = 3;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === R2.id), 30000, "wynik drugiego");
    const r2 = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === R2.id);
    assert.match(r2.analysis.krotki_opis, /Duplikat ogłoszenia 5000000011 \(ten sam sprzedawca, cena i opis, skrócony tytuł\)/);
    assert.ok(!genReqs(app.st).some(b => /Tytuł: Canyon Torque Enduro\n/.test(promptOf(b))), "drugie ogłoszenie bez AI");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

const ehtCfg = { ...CFG, excludeElektryk: false, selectedBikes: ["specialized_levo"], profitTiers: [45, 45, 45, 45] };
const EH = { id: "5000000021", title: "Specialized Turbo Levo HT", price: 500 };
const ehtRun = async (sale, check, price = EH.price) => {
  let phase = 1;
  const app = await openApp({ cfg: ehtCfg, world: {
    search: () => phase === 1 ? [A] : [A, { ...EH, price }], detail: () => ({ desc: GOOD }),
    groq: () => groqResp("elektryk_gorski"),
    ai: (b) => b.action ? {} : geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", hardtail: true, decyzja: "tak", cena_zakupu_eur: price, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - price - 70,
      fakty: { rocznik: 2018, rocznik_zrodlo: "oszacowany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true } })) } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await check(app);
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
};
await test("e-MTB hardtail: zysk poniżej 2× progu → „nie”, bez „na granicy” i bez okazji", async () => {
  await ehtRun(580, async (app) => { // zysk 210 € = 70% — nad progiem 45%, ale poniżej 2× progu
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === EH.id), 30000, "wynik analizy");
    const r = JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === EH.id);
    assert.equal(r.analysis.decyzja, "nie");
    assert.equal(r.analysis.bez_wartosci, true);
    assert.equal(r.analysis.bez_wartosci_powod, "e-MTB hardtail");
    await new Promise(res => setTimeout(res, 1500));
    assert.ok(!app.st.discord.some(m => JSON.stringify(m).includes("Levo HT")), "brak powiadomień o hardtailu");
  }, 300);
});
await test("e-MTB hardtail: mega okazja (zysk ≥ 2× próg) → okazja", async () => {
  await ehtRun(1200, async (app) => { // v6.59: rocznik 2018 → wycena ucięta do 600 €; zysk 330 € = 165% ≥ 90%
    await app.waitUntil(() => app.st.discord.some(m => JSON.stringify(m).includes("Levo HT")), 30000, "okazja");
  }, 200);
});

await test("Stary dirt (oszacowany 2008–2012) odrzucony bez „na granicy”; dirt 2013–2018 — normalnie", async () => {
  const D1 = { id: "5000000031", title: "DMR Trailstar Dirt", price: 250 };
  const D2 = { id: "5000000032", title: "NS Movement Dirt", price: 300 };
  const fakt = (z) => ({ rocznik: 2010, rocznik_zrodlo: "oszacowany", rocznik_zakres: z, e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true });
  let phase = 1;
  const app = await openApp({ cfg: { ...CFG, selectedBikes: ["dirt_search"] }, world: {
    search: () => phase === 1 ? [] : [D1, D2], detail: () => ({ desc: GOOD }), groq: () => groqResp("dirt"),
    ai: (b) => b.action ? {} : promptOf(b).includes("DMR Trailstar")
      ? geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "nie", cena_zakupu_eur: 250, szacowana_sprzedaz_eur: 430, przewidywany_zysk: 110, fakty: fakt("2008–2012") }))
      : geminiResp(analysisJson({ typ_roweru: "dirt", decyzja: "nie", cena_zakupu_eur: 300, szacowana_sprzedaz_eur: 540, przewidywany_zysk: 170, fakty: { ...fakt("2013–2018"), rocznik: 2015 } })) } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => { const r = JSON.parse(await app.ls("ddf_results") || "[]"); return r.some(x => x.listing?.listingId === D1.id) && r.some(x => x.listing?.listingId === D2.id); }, 40000, "obie analizy");
    const r = JSON.parse(await app.ls("ddf_results"));
    const r1 = r.find(x => x.listing.listingId === D1.id), r2 = r.find(x => x.listing.listingId === D2.id);
    assert.equal(r1.analysis.odrzucenie, "dirt_stary_rok");
    assert.match(r1.analysis.krotki_opis, /Stary dirt — oszacowany rocznik/);
    assert.ok(!r2.analysis.odrzucenie, "2013–2018 nie odrzucony");
    assert.ok(!app.st.discord.some(m => JSON.stringify(m).includes("DMR Trailstar")), "stary dirt bez „na granicy”");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Giant: zamiast całej marki modele Reign / Trance / Stance / Glory (same się zaznaczają, stary „giant” znika)", async () => {
  const app = await openApp({ cfg: { selectedBikes: ["canyon_torque", "giant"], knownBikes: ["canyon_torque", "giant"] }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.locator("summary", { hasText: "⚙️ Zaawansowane" }).click();
    await app.page.getByLabel("Szybki tor").check();
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_cfg") || "{}").fastLane === true, 8000, "zapis");
    const c = JSON.parse(await app.ls("ddf_cfg"));
    for (const id of ["giant_reign", "giant_trance", "giant_stance", "giant_glory"]) assert.ok(c.selectedBikes.includes(id), id);
    assert.ok(!c.selectedBikes.includes("giant") && !c.knownBikes.includes("giant"), "cała marka usunięta");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
