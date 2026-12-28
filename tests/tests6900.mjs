import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.90 (uwaga z Discorda o dircie „na granicy”: „to nie Pike DJ, tylko Reba, i widać napis na zdjęciach”): z 9 zdjęć pobrało się wtedy jedno, a „na granicy” nikt nie sprawdzał.
// Teraz zdjęcia pobierają się przed pytaniem do AI, a widelec, którego sprzedawca nie podaje, sprawdzamy na zdjęciach także przy „na granicy”.
// Do tego: „🎲 Usterka do wyjaśnienia” ma swój kanał, a Ustawienia pokazują osobne kanały powiadomień. Ogłoszenia w testach są zmyślone.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 600)}`); } }
const NEAR = "https://discord.com/api/webhooks/3/near";
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI"), isFork = (b) => /^gemini-4-/.test(b.model || "") && promptOf(b).includes("PRZEDNI WIDELEC"), isRedo = (b) => /=== WIDELEC ZE ZDJĘĆ/.test(promptOf(b)), ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const kinds = (reqs) => reqs.map(b => isFork(b) ? "zdjęcia" : isVer(b) ? "weryfikacja" : isRedo(b) ? "powtórka" : "analiza");
const A = { id: "6900000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const DESC = "Verkaufe mein Dirtbike, wurde nur auf dem Pumptrack gefahren, Rechnung ist da, kleine Kratzer am Rahmen, sonst alles top. Abholung in Berlin.";
const WHEELS = `${DESC} Laufräder: Noa Hubs 120 Klicks.`, WITH_PIKE = `${WHEELS} Gabel: RockShox Pike DJ.`; // koła w ogłoszeniu, bo pytanie o widelec pada też z ich powodu (v6.89)
const FAKTY = { rocznik: 2022, rocznik_zrodlo: "podany", e_bike: false, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
// Dirt za 520 €: „tak” od 824 € sprzedaży, „na granicy” trochę niżej
const dirt = (sale, model = "RockShox Pike DJ (seryjny)", zrodlo = "seryjny", price = 520) => analysisJson({ typ_roweru: "dirt", decyzja: (sale - price - 70) / price >= 0.45 ? "tak" : "nie", cena_zakupu_eur: price, szacowana_sprzedaz_eur: sale, przewidywany_zysk: sale - price - 70, fakty: FAKTY,
  dirt: { marka: "znana", wyglada_staro: false }, widelec: { model, zrodlo, lagi: "czarne" }, usterki: [] });
const LOOK = (napis, model, luk = "przod") => JSON.stringify({ zdjecia: [{ nr: 2, aparat: "z boku", widac: "poprzeczka nad oponą", luk }], luk, napis, napis_zdj: napis ? 2 : null, marka: napis ? "RockShox" : null, model, skad: napis ? "napis" : "ksztalt", lagi: "czarne", hamulce: { klamka: "tak", tarcza: "tak", zacisk: "tak" } });
const down = { __status: 503, __json: { error: { message: "CheapDev: HTTP 503 service unavailable" } } };
let nr = 10;
const run = async ({ title = "Dartmoor Two6player Pro 2022", price = 520, desc = DESC, images = 3, look = () => LOOK(null, null, "nie_widac"), ai, groq = "dirt", cfg = {}, world = {}, test: t, wait = true }, check) => {
  const C = { id: `69000000${nr++}`, title, price }; let phase = 1;
  const app = await openApp({ test: { photoRetryMs: 30, forkAskRetryMs: 5, ...t }, cfg: { cheapdevKey: "cd-test", nearWebhook: NEAR, excludeElektryk: false, nightCheckEnabled: false, profitTiers: [75, 45, 35, 35], groqClassifierKey: "gsk_test", ...cfg },
    world: { detail: (id) => ({ desc: id === C.id ? desc : DESC, images: id === C.id ? images : 2 }), groq: () => groqResp(groq), search: (k) => k === "torque" ? (phase >= 2 ? [A, C] : [A]) : [],
      ai: (b, st) => { if (b.action) return {}; if (ofTitle(b, A.title)) return NO(); const r = isFork(b) ? look(b) : ai(b, st); return typeof r === "string" ? geminiResp(r, { imagesAttached: b.imageUrls?.length ?? 0 }) : r; }, ...world } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); app.st.photoReqs = []; phase = 2;
    if (wait) { await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === C.id), 40000, "wynik analizy"); await app.waitQueueEmpty(); }
    await check({ app, C, r: JSON.parse(await app.ls("ddf_results") || "[]").find(x => x.listing.listingId === C.id)?.analysis, reqs: app.st.aiReqs.filter(b => !b.action && !ofTitle(b, A.title)), sent: app.st.discord.filter(d => d.payload && JSON.stringify(d.payload).includes(title)), photos: app.st.photoReqs });
    assert.deepEqual(app.st.errors, []);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const titleOf = (d) => d.payload.embeds[0].title, field = (d, name) => d.payload.embeds[0].fields.find(f => f.name.includes(name))?.value;

// ── 1. „Na granicy” z widelcem, którego sprzedawca nie podaje ──
await test("„na granicy” policzone z seryjnym Pike'iem DJ, a na goleniach REBA: powtórna analiza, a potem cisza na Discordzie", async () => {
  await run({ look: () => LOOK("REBA", "Reba"), ai: (b) => isRedo(b) ? dirt(560, "RockShox Reba", "napis") : dirt(800) }, async ({ app, r, reqs, sent }) => {
    assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia", "powtórka"]); await app.waitLog(/🔧 Na zdjęciach jest RockShox Reba, a wycena liczyła „RockShox Pike DJ”[^\n]*powtarzam analizę z tym widelcem/);
    assert.match(promptOf(reqs[2]), /RockShox Reba, napis „REBA” na zdj\. 2/); assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 560); assert.equal(sent.length, 0);
  });
});
await test("napis potwierdza Pike'a DJ albo widelca nie da się rozpoznać: „na granicy” wychodzi jak dotąd, bez drugiej analizy", async () => {
  await run({ look: () => LOOK("PIKE DJ", "Pike DJ"), ai: () => dirt(800) }, async ({ r, reqs, sent }) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia"]); assert.equal(r.decyzja, "nie"); assert.equal(sent.length, 1); assert.match(titleOf(sent[0]), /NA GRANICY/); assert.equal(field(sent[0], "Do sprawdzenia"), undefined, "napis go potwierdził"); assert.ok(!/sprawdź widelec/.test(r.krotki_opis)); });
  await run({ look: () => LOOK(null, null, "nie_widac"), ai: () => dirt(800) }, async ({ reqs, sent }) => { assert.deepEqual(kinds(reqs), ["analiza", "zdjęcia"]); assert.equal(sent.length, 1); assert.equal(field(sent[0], "Do sprawdzenia"), "sprawdź widelec (brak w opisie i na zdjęciach — przyjęto seryjny: RockShox Pike DJ (seryjny))"); });
  // model wyceny „widział napis”, którego Gemini nie potwierdza (albo nie odpowiada): karta mówi, że widelec jest niepewny
  const read = () => dirt(800, "RockShox Pike DJ", "napis");
  await run({ look: () => LOOK(null, null, "nie_widac"), ai: read }, async ({ sent }) => { assert.equal(sent.length, 1); assert.equal(field(sent[0], "Do sprawdzenia"), "wycena liczy RockShox Pike DJ, a sprzedawca nie podaje widelca i na zdjęciach nie widać jego nazwy"); });
  await run({ look: () => down, ai: read }, async ({ sent }) => { assert.equal(sent.length, 1); assert.match(field(sent[0], "Do sprawdzenia"), /a sprzedawca nie podaje widelca i zdjęć nie udało się sprawdzić$/); });
});
await test("powtórna analiza się nie udaje: „na granicy” z widelcem, którego nie ma, nie wychodzi", async () => {
  await run({ look: () => LOOK("REBA", "Reba"), ai: (b) => isRedo(b) ? down : dirt(800) }, async ({ app, r, sent }) => {
    assert.equal(r.decyzja, "nie"); assert.equal(sent.length, 0); assert.match(r.krotki_opis, /^Na zdjęciach jest RockShox Reba, a wycena liczyła droższy widelec/); await app.waitLog(/nie wysyłam „na granicy”/);
  });
});
await test("bez pytania: widelec jest w ogłoszeniu, nie ma kanału „na granicy”, rower daleko od granicy", async () => {
  await run({ desc: WITH_PIKE, ai: () => dirt(800, "RockShox Pike DJ", "opis") }, async ({ reqs, sent }) => { assert.deepEqual(kinds(reqs), ["analiza"]); assert.equal(sent.length, 1); });
  await run({ desc: WHEELS, cfg: { nearWebhook: "" }, ai: () => dirt(800) }, async ({ reqs }) => assert.deepEqual(kinds(reqs), ["analiza"]));
  await run({ desc: WHEELS, price: 900, ai: () => dirt(1000, undefined, undefined, 900) }, async ({ reqs, sent }) => { assert.deepEqual(kinds(reqs), ["analiza"]); assert.equal(sent.length, 0); });
});

// ── 2. Zdjęcia ──
const first = () => dirt(640, "RockShox Pike DJ", "opis");
await test("zdjęcia pobierają się przed pytaniem do AI: z 9 przyszło jedno, więc skaner czeka i próbuje jeszcze raz", async () => {
  let n = 0; const order = [];
  await run({ images: 9, desc: WITH_PIKE, ai: () => { order.push("ai"); return first(); }, world: { photos: (b) => { if (b.imageUrls.length < 5) return { wanted: 2, got: 2 }; order.push("zdjęcia"); return { wanted: 8, got: [1, 5, 6][n++] }; } } }, async ({ app, r, photos, reqs }) => {
    assert.deepEqual(order, ["zdjęcia", "zdjęcia", "zdjęcia", "ai"]); assert.equal(photos[0].imageUrls.length, 9); assert.equal(reqs.length, 1);
    await app.waitLog(/📷 Pobrało się tylko 1 z 8 zdjęć, próbuję jeszcze raz za 15 s — Dartmoor/); await app.waitLog(/📷 Pobrało się tylko 5 z 8 zdjęć, próbuję jeszcze raz za 45 s/); assert.ok(!r.ostrzezenia, "6 z 8 wystarczy");
  });
});
await test("zdjęcia nie przychodzą: po trzeciej próbie ocena idzie z tym, co jest, a karta mówi, ile zdjęć widziała AI", async () => {
  const few = (n) => ({ images: 9, desc: WITH_PIKE, world: { photos: (b) => b.imageUrls.length < 5 ? { wanted: 2, got: 2 } : { wanted: 8, got: n } } });
  await run({ ...few(1), ai: (b) => geminiResp(dirt(800, "RockShox Pike DJ", "opis"), { imagesAttached: 1 }) }, async ({ app, r, sent, photos }) => {
    assert.equal(photos.filter(b => b.imageUrls.length === 9).length, 3); await app.waitLog(/📷 Pobrało się tylko 1 z 8 zdjęć, oceniam z tym, co jest/);
    assert.match(r.ostrzezenia, /^AI widziała tylko 1 z 9 zdjęć, reszta się nie pobrała/); assert.equal(sent.length, 1); assert.match(field(sent[0], "Do sprawdzenia"), /AI widziała tylko 1 z 9 zdjęć/);
  });
  await run({ ...few(0), ai: () => geminiResp(first(), { imagesAttached: 0 }) }, async ({ r }) => assert.match(r.krotki_opis, /⚠️ AI nie widziała zdjęć, bo się nie pobrały\./));
});
await test("serwer nie odpowiada na prośbę o zdjęcia: to też nieudana próba, więc skaner pyta dalej, a nie ocenia bez zdjęć", async () => {
  let n = 0; await run({ images: 9, desc: WITH_PIKE, ai: () => first(), world: { photos: (b) => b.imageUrls.length < 5 ? { wanted: 2, got: 2 } : [{ wanted: 8, got: 0 }, null, { wanted: 8, got: 8 }][n++] } }, async ({ app, r, photos }) => {
    assert.equal(photos.filter(b => b.imageUrls.length === 9).length, 3); await app.waitLog(/📷 Zdjęcia się nie pobrały, próbuję jeszcze raz za 45 s/); assert.ok(!r.ostrzezenia);
  });
});
await test("dostawca przyjmuje 20 zdjęć, a doszło sześć: karta o tym mówi; przy limicie ośmiu sześć wystarczy", async () => {
  const seen = (imagesWanted) => run({ images: 20, desc: WITH_PIKE, ai: () => geminiResp(first(), { imagesAttached: 6, imagesWanted }) }, async ({ r }) => { if (imagesWanted === 20) assert.match(r.ostrzezenia, /^AI widziała tylko 6 z 20 zdjęć/); else assert.ok(!r.ostrzezenia, r.ostrzezenia); });
  await seen(20); await seen(8);
});
await test("okazja: przed weryfikacją pobierają się wszystkie zdjęcia, nie tylko cztery z pierwszej analizy; STOP w tym czasie zostawia ją w kolejce z gotową analizą", async () => {
  const full = { title: "Canyon Spectral AL 2021", groq: "full", desc: "Sehr gepflegtes Bike, Fox 38, SRAM GX, Größe L, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.", images: 9, price: 900 }, order = [];
  const ai = (b) => { order.push(isVer(b) ? "weryfikacja" : "analiza"); return analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1900, przewidywany_zysk: 930 }); };
  await run({ ...full, ai, world: { photos: (b) => { if (b.imageUrls.length > 2) order.push(b.imageUrls.length); return { wanted: Math.min(b.imageUrls.length, 8), got: Math.min(b.imageUrls.length, 8) }; } } }, async ({ r, sent }) => { assert.equal(r.decyzja, "tak"); assert.equal(sent.length, 1); assert.deepEqual(order.filter((x, i) => x !== order[i - 1]), [4, "analiza", 8, "weryfikacja"]); });
  await run({ ...full, title: "Canyon Spectral AL 2022", wait: false, test: { photoRetryMs: 60000 }, ai, world: { photos: (b) => b.imageUrls.length <= 4 ? { wanted: b.imageUrls.length, got: b.imageUrls.length } : { wanted: 8, got: 3 } } }, async ({ app, C }) => {
    await app.waitLog(/📷 Pobrało się tylko 3 z 8 zdjęć/, 40000); await app.stop(); await app.waitStopped();
    assert.deepEqual(app.st.aiReqs.filter(b => ofTitle(b, C.title)).map(isVer), [false]); const q = JSON.parse(await app.ls("ddf_pending") || "[]").find(x => JSON.stringify(x).includes(C.id)); assert.ok(q, "w kolejce"); assert.match(JSON.stringify(q), /szacowana_sprzedaz_eur/);
  });
});
await test("STOP w trakcie czekania na zdjęcia: AI nie dostaje pytania, a oferta zostaje w kolejce", async () => {
  await run({ images: 9, wait: false, test: { photoRetryMs: 60000 }, ai: () => first(), world: { photos: (b) => b.imageUrls.length < 5 ? { wanted: 2, got: 2 } : { wanted: 8, got: 1 } } }, async ({ app, C }) => {
    await app.waitLog(/📷 Pobrało się tylko 1 z 8 zdjęć/, 40000); await app.stop(); await app.waitStopped();
    assert.equal(app.st.aiReqs.filter(b => ofTitle(b, C.title)).length, 0); assert.ok(JSON.parse(await app.ls("ddf_pending") || "[]").some(x => JSON.stringify(x).includes(C.id)));
  });
});
await test("nie ma ani jednego zdjęcia, bo padł internet: oferta czeka w kolejce i ocena idzie dopiero po powrocie sieci, ze zdjęciami", async () => {
  let net = true, tries = 0;
  await run({ images: 9, desc: WITH_PIKE, ai: () => first(), world: { net: () => net, photos: (b) => { if (b.imageUrls.length < 5) return { wanted: 2, got: 2 }; if (!tries++) { net = false; setTimeout(() => { net = true; }, 1500); } return net ? { wanted: 8, got: 8 } : { wanted: 8, got: 0 }; } }, test: { netCheckMs: 200 } }, async ({ app, reqs, r }) => {
    await app.waitLog(/🔌 Brak internetu/); assert.equal(reqs.length, 1); assert.equal(reqs[0].imageUrls.length, 9); assert.ok(!r.ostrzezenia); assert.equal(await app.countLogs(/📷 Pobrało się tylko/), 0);
  });
});
await test("starszy serwer bez pobierania zdjęć: ocena idzie od razu, jak dotąd", async () => {
  await run({ images: 9, desc: WITH_PIKE, ai: () => first(), world: { photos: () => ({ error: "Brak apiKey" }) } }, async ({ reqs, photos, app }) => { assert.equal(reqs.length, 1); assert.equal(photos.filter(b => b.imageUrls.length === 9).length, 1); assert.equal(await app.countLogs(/📷 Pobrało się tylko/), 0); });
});

// ── 3. Kanały powiadomień ──
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
await test("„🎲 Usterka do wyjaśnienia” idzie do bota z dopiskiem, na jaki kanał; zwykłe „na granicy” bez niego", async () => {
  const bot = { cfg: { discordBot: BOT, nearWebhook: "", profitTiers: [45, 45, 45, 45] }, world: { discord: (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 } } };
  await run({ ...bot, title: "Cube Stereo Hybrid 140 2021", price: 700, groq: "elektryk_gorski", desc: "Verkaufe mein Cube Stereo Hybrid 140 von 2021, Bosch CX, 625 Wh, Fox 36, Größe L. Leider kommt Fehler 503 und der Motor unterstützt nicht mehr. Sonst guter Zustand, Abholung in Berlin.",
    ai: () => analysisJson({ typ_roweru: "elektryk_gorski", fakty: { ...FAKTY, rocznik: 2021, e_bike: true }, cena_zakupu_eur: 700, decyzja: "nie", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: [{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: "Fehler 503 und der Motor unterstützt nicht mehr" }] }) }, async ({ sent }) => {
    assert.equal(sent.length, 1); assert.match(titleOf(sent[0]), /USTERKA DO WYJAŚNIENIA/); assert.equal(sent[0].category, "near"); assert.equal(sent[0].kind, "fault");
  });
  await run({ ...bot, desc: WITH_PIKE, ai: () => dirt(720, "RockShox Pike DJ", "opis"), cfg: { ...bot.cfg } }, async ({ sent }) => { assert.equal(sent.length, 1); assert.equal(sent[0].category, "near"); assert.equal(sent[0].kind, undefined); });
});
await test("Ustawienia → Discord: lista kanałów powiadomień, przycisk zakłada brakujące, a błąd mówi, co włączyć", async () => {
  const kinds = [["nego", "🤝", "do negocjacji"], ["olx", "⌛", "ogłoszenie na OLX wygasa"]], list = (on) => kinds.map(([kind, icon, label]) => ({ kind, icon, label, auto: true, channel: on ? "123456789012345671" : null })); let made = false, fail = true;
  const app = await openApp({ cfg: { discordBot: BOT }, world: { search: () => [], ai: () => NO(), discord: (b) => b.action === "config" ? { ok: true, channels: { near: true }, connected: true, user: "Bot" }
    : b.action === "channels" ? (b.op === "create" ? (fail ? { ok: false, channels: list(false), error: "Bot nie ma na serwerze uprawnienia „Zarządzanie kanałami”." } : (made = true, { ok: true, channels: list(true) })) : { ok: true, channels: list(made) }) : { ok: true } } });
  try {
    await app.page.getByRole("button", { name: /Ustawienia/ }).first().click(); const box = app.page.getByTestId("notify-channels"); await box.waitFor({ timeout: 15000 });
    assert.match(await box.innerText(), /🤝 do negocjacji: bez osobnego kanału[\s\S]*⌛ ogłoszenie na OLX wygasa: bez osobnego kanału/);
    await box.getByRole("button", { name: "Załóż brakujące kanały" }).click(); await app.waitUntil(async () => /⚠️ Bot nie ma na serwerze uprawnienia/.test(await box.innerText()), 8000, "opis błędu");
    fail = false; await box.getByRole("button", { name: "Załóż brakujące kanały" }).click(); await app.waitUntil(async () => /do negocjacji: ✅ ma swój kanał/.test(await box.innerText()), 8000, "kanały założone");
    assert.equal(await box.getByRole("button").count(), 0, "nic już nie brakuje"); const ops = app.st.discord.filter(d => d.action === "channels").map(d => d.op); assert.equal(ops[0], "list"); assert.deepEqual(ops.filter(op => op !== "list"), ["create", "create"]); // lista odświeża się też po połączeniu bota assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
