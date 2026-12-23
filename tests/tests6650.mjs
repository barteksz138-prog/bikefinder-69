// v6.65 (plan rozbudowy, etap 2): niesprawny silnik liczony w dwóch scenariuszach, „usterka do wyjaśnienia” i znane modele z „Bastlerrad” w tytule.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const block = (n) => src.match(new RegExp(`// ==${n}_START==[\\s\\S]*?// ==${n}_END==`))[0];
const R = new Function(`${block("REPAIRS")}\nreturn { REPAIRS, cleanRepairs, repairTable, normalizeRepairs, repairCost, repairPrompt, motorDead, motorIn, MOTOR_SURE_RE, motorPlan, motorProfits };`)();
const S = new Function(`${block("SELLER")}\nreturn { cleanBuyer, sellerQuestion, motorQuestion, askMessage, BROKEN_TITLE_RE, BROKEN_SAID_RE };`)();
const KB = new Function(`${src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="))}\nreturn KB;`)();
const promptOf = (b) => (b.messages?.[0]?.parts || []).map((p) => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const fullPrompt = (b) => [b.staticPrefix, b.system, b.systemInstruction, promptOf(b)].filter(Boolean).map((x) => typeof x === "string" ? x : JSON.stringify(x)).join("\n");
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }

// ── funkcje ──
const DEAD = ["Motor defekt, lässt sich nicht mehr einschalten.", "Zeigt Fehler 503 an und unterstützt nicht mehr", "E-Bike ohne Funktion, für Bastler", "Geht leider nicht mehr an, Akku ist voll.", "Der Motor setzt nach ein paar Minuten aus.",
  "Im Display steht E010.", "Antrieb hat einen Wasserschaden", "Motor unterstützt nur noch sporadisch, vermutlich nur Sensor.", "Display bleibt schwarz.", "Motor defekt, muss getauscht werden.", "Motor wurde letztes Jahr getauscht, jetzt kommt wieder Fehler 500.",
  "Motor unterstützt nicht mehr, keine Fehlermeldung im Display.", "Keine Unterstützung mehr beim Treten.", "Motor macht nichts mehr", "Rad hat einen Motorschaden", "Motor is dead, sold as is", "Motor ist kaputt, kann repariert werden", "Lässt sich nicht einschalten", "Motor wurde noch nicht repariert, Fehler 504",
  // przegląd kodu przez ChatGPT
  "Fehler 503 noch nicht behoben.", "Motor defekt, Kette wurde gewechselt.", "Motor wurde 2023 getauscht, geht nicht mehr an.", "Motor macht keinen Mucks mehr.", "Motor geht ständig aus.", "Der Motor ist hin.", "Fehlermeldung Nr. 620", "Motor gibt keinen Schub mehr",
  "Akku wurde getauscht, Motor läuft nicht", "Motor läuft kurz an und schaltet sofort wieder ab", "Motor defekt, Sensor wurde schon getauscht"];
const ALIVE = ["Motor wurde auf Garantie getauscht, läuft super.", "Motor läuft sauber, keine Fehlermeldungen.", "Fehler 503 war nur der Magnet, ist behoben.", "Motor leise, keine Probleme.", "Motor top, Gabel defekt.", "Gabel defekt, Motor top.",
  "Reifen platt, E-Bike fährt einwandfrei.", "Bosch CX Motor, 625 Wh Akku, 1200 km.", "Motor hat 900 km und läuft ohne Fehler", "Neuer Motor wurde im Mai ersetzt",
  "Motor ist nicht kaputt.", "Motor nicht getestet.", "Bosch Motor nicht getunt.", "Motorfehler 503 behoben, läuft wieder.", "E-Bike läuft, nur das Licht geht nicht an.", "E-Bike, nur der Ständer ist defekt.", "Motor war defekt, wurde repariert",
  "Motor macht keine Geräusche", "Vario-Stütze ohne Funktion", "Keine Fehlermeldung, Akku mit 625 Wh", "Ob der Motor unterstützt weiß ich nicht", "Motor schaltet wie es sein soll bei 25 km/h ab"];
await test("Niesprawny silnik liczy się tylko wtedy, gdy ogłoszenie naprawdę o nim mówi", () => {
  for (const t of DEAD) assert.equal(R.motorDead(t), true, t);
  for (const t of ALIVE) assert.notEqual(R.motorDead(t), true, t);
  const n = (text, x = {}, o = {}) => R.normalizeRepairs([{ id: "silnik_nie_dziala", zrodlo: "opis", ...x }], { text, ebike: true, ...o });
  const hit = n("Canyon Spectral:ON. Fehler 503, Motor geht nicht.", { dowod: "Fehler 503, Motor geht nicht" });
  assert.deepEqual(hit.items, [{ id: "silnik_nie_dziala", label: "silnik nie działa (liczę nowy)", zl: 3900, h: 3, zrodlo: "opis", dowod: "Fehler 503, Motor geht nicht" }]);
  assert.deepEqual(n("Motor wurde auf Garantie getauscht.", { dowod: "Motor wurde auf Garantie getauscht" }), { items: [], skipped: ["silnik nie działa (liczę nowy)"] });
  assert.equal(n("Beim Anfahren ruckelt es stark, sonst top.", { dowod: "Beim Anfahren ruckelt es stark" }).items.length, 1, "nieznany zwrot, ale prawdziwy cytat z ogłoszenia");
  assert.deepEqual(n("Alles top.", { dowod: "Motor ist komplett tot" }), { items: [], skipped: ["silnik nie działa (liczę nowy)"], unsure: true }, "cytat zmyślony przez AI");
  assert.equal(R.motorDead("Motor wurde auf Garantie getauscht.", "Motor wurde auf Garantie getauscht"), false); assert.equal(R.motorDead("Alles gut."), null);
  for (const [t, d] of [["Motor läuft leise.", "Motor"], ["Motor läuft leise und zuverlässig", "Motor läuft leise"], ["Akku ist komplett leer und alt", "Akku ist komplett leer"]]) assert.equal(n(t, { dowod: d }).items.length, 0, `cytat nie o awarii: ${d}`);
  assert.equal(n("Beim Anfahren ruckelt es stark. Sonst top.", { dowod: "Beim Anfahren ruckelt es stark." }).items.length, 1, "kropka w cytacie nie przeszkadza");
  assert.equal(n("Motor defekt", {}, { ebike: false }).items.length, 0); assert.equal(n("Motor defekt", { zrodlo: "zdjecie" }, { photos: 4 }).items[0].zrodlo, "opis", "kod na zdjęciu, a w opisie potwierdzenie"); assert.equal(n("Alles top.", { zrodlo: "zdjecie" }, { photos: 4 }).unsure, true, "tylko ze zdjęcia: niepewne");
});
await test("28 wymyślonych ogłoszeń e-MTB (ChatGPT): każdy niesprawny napęd przechodzi kontrolę także bez cytatu, żaden sprawny, głośny ani bez baterii", () => {
  const ads = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/dane/silniki.json"), "utf8")); assert.equal(ads.length, 28);
  for (const a of ads) {
    const text = `${a.tytul}\n${a.opis}`, ctx = `${a.nr}. ${a.tytul}`; assert.ok(a.opis.includes(a.dowod), ctx);
    if (a.naped === "niesprawny") { assert.ok(R.motorDead(text), ctx); const r = R.normalizeRepairs([{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: a.dowod }], { text, ebike: true }); assert.equal(r.items[0]?.dowod, a.dowod, ctx); assert.match(S.motorQuestion(text), /\?$/); }
    else if (a.naped !== "nie_wiadomo") assert.ok(!R.motorDead(text), ctx);
  }
});
await test("140 zmyślonych zdań (Gemini i ChatGPT, układane bez znajomości reguł): z cytatem nie przepada żadna awaria, bez cytatu prawie nic nie jest fałszywe", () => {
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/dane/silnik-zdania.json"), "utf8")), dead = set.filter((x) => x.a), alive = set.filter((x) => !x.a); assert.deepEqual([dead.length, alive.length], [70, 70]);
  for (const x of dead) assert.equal(R.motorDead(x.z, x.d || x.z), true, x.z);
  const wrong = alive.filter((x) => R.motorDead(x.z) === true); assert.ok(wrong.length <= 2, wrong.map((x) => x.z).join(" | "));
  const seen = dead.filter((x) => R.motorDead(x.z) === true).length; assert.ok(seen >= 48, `bez cytatu ${seen} z 70`);
});
await test("Cytat w postaci całego zdania: sprawna bateria, brak kodu albo wymiana innej części nie unieważnia awarii, a naprawiony silnik nią nie jest (drugi przegląd ChatGPT)", () => {
  for (const t of ["Kein Antrieb mehr, keine Fehlermeldung.", "Motor ruckelt stark, Akku ist gut.", "Motor ruckelt, weiß nicht warum.", "Motor läuft nur noch mit halber Leistung, sonst top.", "Motor defekt, Lenker wurde gewechselt.", "Motor defekt, Pedale wurden getauscht.",
    "Motor defekt, nur der Rahmen wurde getauscht.", "Motor schaltet nach 25 Minuten ab.", "Motor schaltet bei 25 % Akku ab."]) assert.equal(R.motorDead(t, t), true, t);
  for (const t of ["Motorfehler 503 behoben, läuft wieder.", "Motor war defekt, wurde repariert und läuft wieder.", "Motor stottert nicht.", "Motor nicht getestet.", "Bosch Motor nicht getunt.", "Motor schaltet bei 25 km/h ab"]) assert.equal(R.motorDead(t, t), false, t);
});
await test("Gdy AI przeoczy awarię: tylko najpewniejsze zwroty zatrzymują okazję, prawie nigdy przy sprawnym silniku", () => {
  const sure = (t) => R.motorIn(t, R.MOTOR_SURE_RE), set = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/dane/silnik-zdania.json"), "utf8"));
  const wrong = [...set.filter((x) => !x.a).map((x) => x.z), ...ALIVE].filter(sure); assert.ok(wrong.length <= 1, wrong.join(" | "));
  for (const t of ["Motor defekt", "Fehlercode 504", "Unterstützt nicht mehr", "Lässt sich nicht mehr einschalten", "Das ganze System ist tot", "E-Bike ohne Funktion", "Die Unterstützung setzt ständig aus", "Motorschaden"]) assert.ok(sure(t), t);
  for (const t of ["Licht lässt sich nicht einschalten", "Motorschutz defekt", "Geht weg wegen Platzmangel", "Akku 500 Wh, Motor top"]) assert.ok(!sure(t), t);
});
await test("Lista napraw: AI widzi niesprawny silnik, ale nie tańszy scenariusz; nowy silnik zastępuje łożyska", () => {
  const p = R.repairPrompt(R.repairTable()); assert.match(p, /silnik_nie_dziala — e-MTB: silnik albo elektryka nie działa/); assert.ok(!p.includes("silnik_serwis")); assert.ok(!/null|undefined/.test(p));
  const ids = (list, text) => R.normalizeRepairs(list.map((id) => ({ id, zrodlo: "opis" })), { text, ebike: true }).items.map((x) => x.id);
  assert.deepEqual(ids(["silnik_serwis"], "Motor defekt"), []); assert.deepEqual(ids(["silnik_bosch2", "silnik_nie_dziala", "bateria_stara"], "Motor defekt, Akku tot"), ["silnik_nie_dziala", "bateria_stara"]);
  for (const t of ["Motor geht nicht mehr an, weil der Akku tot ist", "Der Akku ist tot, deshalb geht das Rad nicht an"]) assert.deepEqual(ids(["bateria_stara", "silnik_nie_dziala"], t), ["bateria_stara"], `jedna usterka, nie dwie: ${t}`);
  assert.deepEqual(ids(["bateria_stara", "silnik_nie_dziala"], "Der Motor ist defekt. Akku fehlt, deshalb keine Probefahrt."), ["bateria_stara", "silnik_nie_dziala"], "dwie niezależne usterki");
  assert.deepEqual(ids(["widelec_maly", "widelec_pelny", "lancuch", "naped"], "Gabel verliert Luft, Kette und Kassette runter"), ["widelec_pelny", "naped"], "dawne zastępowanie bez zmian");
});
await test("Dwa scenariusze: serwis i nowy silnik, z pozostałymi naprawami; kwoty z Ustawień, nigdy serwis droższy od nowego", () => {
  const items = [{ id: "silnik_nie_dziala", zl: 3900, dowod: "Motor defekt" }, { id: "damper_maly", zl: 180 }], t = R.repairTable();
  const p = R.motorPlan(items, t, 1500, 4080, 4.35); assert.deepEqual(p, { nowy_zl: 3900, serwis_zl: 500, nowy_eur: 1500 - 938, serwis_eur: 1500 - 156, dowod: "Motor defekt" });
  assert.deepEqual(R.motorProfits({ silnik: p, cena_zakupu_eur: 700, transport_eur: 70 }), { serwis: 574, nowy: -208 });
  for (const x of ["Shimano Steps E8000", "Shimano EP8 Motor", "EP801", "Fazua Ride 60", "TQ HPR50", "Turbo Levo SL"]) assert.equal(R.motorPlan(items, t, 1500, 4080, 4.35, x).inny, true, x);
  for (const x of ["Bosch CX, Shimano XT", "Turbo Levo", "Fehler E010", "Stepstone", ""]) assert.equal(R.motorPlan(items, t, 1500, 4080, 4.35, x).inny, undefined, x);
  assert.equal(R.motorPlan([items[1]], t, 1500, 180, 4.35), null); assert.equal(R.motorPlan(items, t, null, 4080, 4.35), null);
  const own = R.repairTable(R.cleanRepairs({ rows: { silnik_serwis: [900, 2], silnik_nie_dziala: [700, 3] } })); assert.equal(own.find((r) => r.id === "silnik_nie_dziala").zl, 700);
  assert.equal(R.motorPlan([{ id: "silnik_nie_dziala", zl: 700 }], own, 1500, 700, 4.35).serwis_zl, 700);
});
await test("Pytanie do sprzedawcy zależy od tego, co już napisał; rower bez podanej usterki: „was genau ist defekt?”", () => {
  const q = (text, o = {}) => S.sellerQuestion({ text, typ: "elektryk_gorski", naprawy: { items: [{ id: "silnik_nie_dziala", zrodlo: "opis" }] }, ...o });
  assert.equal(q("Motor defekt"), "Welcher Fehlercode steht auf dem Display, und läuft der Motor noch?");
  for (const t of ["Fehler 503", "Fehlercode: 504", "Error 500", "Display zeigt W013", "Fehlermeldung Nr. 620"]) assert.equal(q(t), "Kommt der Fehler nach einem Neustart wieder, und läuft der Motor dann noch?", t);
  assert.equal(q("Fehler 500, Neustart bringt nix"), "Kommt der Fehler sofort oder erst nach ein paar Kilometern?");
  assert.equal(q("Motor defekt, keine Fehlermeldung, 625 Wh Akku"), "Leuchten die LEDs am Akku, und zeigt das Display beim Einschalten irgendetwas an?", "pojemność to nie kod błędu, a kodu nie ma");
  for (const t of ["Lässt sich nicht mehr einschalten", "geht nicht mehr an", "Display bleibt schwarz", "E-Bike ohne Funktion", "Jetzt bleibt das ganze System tot"]) assert.equal(q(t), "Leuchten die LEDs am Akku, und zeigt das Display beim Einschalten irgendetwas an?", t);
  assert.equal(q("Fehler 503", { pekniecie: { gdzie: "x" } }), "Wo genau ist der Riss, und wie lang ist er?");
  assert.equal(S.sellerQuestion({ text: "Cube Stereo defekt\nVerkaufe mein Rad, Größe L.", typ: "full", broken: true }), "Was genau ist an dem Rad defekt?");
  assert.equal(S.sellerQuestion({ text: "Cube Stereo defekt\nSchaltwerk abgerissen, sonst top.", typ: "full", broken: true }), "Gibt es außer dem, was Sie beschrieben haben, noch weitere Mängel?", "nie pytamy o to, co już napisał");
  assert.equal(S.askMessage(S.cleanBuyer({ name: "Jan" }), "Läuft der Motor noch?"), "Hallo,\nist das Rad noch zu haben? Läuft der Motor noch?\nEin kurzes Video davon wäre super.\nViele Grüße\nJan");
  for (const t of ["Cube Bastlerrad", "Cube für Bastler", "Cube Schrott", "Cube defekt", "Defektes E-Bike", "KAPUTT Cube"]) assert.ok(S.BROKEN_TITLE_RE.test(t), t);
  for (const [t, w] of [["Muss heute abgeholt werden.", false], ["Bastlerrad, muss weg.", false], ["Verkaufe als defekt. Keine Ahnung, was kaputt ist.", false], ["Rahmen top, mehr weiß ich nicht", false], ["Schaltwerk ist abgerissen", true], ["Gabel verliert Öl", true], ["Es fehlt die Kette", true], ["Bremsen müssen entlüftet werden", true]]) assert.equal(S.BROKEN_SAID_RE.test(t), w, t);
  for (const t of ["Cube Stereo", "Cube unverbastelt"]) assert.ok(!S.BROKEN_TITLE_RE.test(t), t);
});
await test("Baza cen i zasady mówią jedno: niesprawny silnik to usterka z listy, a nie „niepewne”", () => {
  assert.match(KB.core, /niesprawny silnik → usterka z listy NAPRAWY, cena jak za sprawny rower/); assert.ok(!/niesprawny silnik → niepewne/.test(KB.core));
  assert.match(KB.chunks.emtb_core.text, /Usterki z listy NAPRAWY, z ceną jak za sprawny rower: niesprawny albo zalany silnik i błędy napędu/); assert.match(KB.chunks.emtb_core.text, /Wady istotne \(bateria innej firmy niż Bosch uszkodzona/);
});

// ── cały przebieg ──
const A = { id: "6500000001", title: "Canyon Torque AL alt", price: 1000 };
const FAKTY = { rocznik: 2021, rocznik_zrodlo: "podany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const DESC = "Verkaufe mein Cube Stereo Hybrid 140 von 2021, Bosch CX, 625 Wh, Fox 36, Größe L. Leider kommt Fehler 503 und der Motor unterstützt nicht mehr. Sonst guter Zustand, Abholung in Berlin.";
const UST = [{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: "Fehler 503 und der Motor unterstützt nicht mehr" }];
const NEAR = "https://discord.com/api/webhooks/3/near";
let nr = 10;
const run = async ({ price, desc = DESC, ai, cfg = {}, title = "Cube Stereo Hybrid 140 2021", groq = "elektryk_gorski", waitFor }, check) => {
  const l = { id: `65000000${nr++}`, title, price }; let phase = 1; const reqs = [];
  const app = await openApp({ cfg: { excludeElektryk: false, selectedBikes: ["canyon_torque"], profitTiers: [45, 45, 45, 45], nightCheckEnabled: false, nearWebhook: NEAR, ...cfg }, world: {
    search: () => phase >= 2 ? [A, l] : [A], detail: () => ({ desc, images: 3 }), groq: () => groqResp(groq),
    discord: (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 },
    ai: (b) => {
      if (b.action) return {};
      if (!promptOf(b).includes(`Tytuł: ${title}`)) return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900 }));
      reqs.push(b); return geminiResp(analysisJson({ typ_roweru: "elektryk_gorski", fakty: FAKTY, cena_zakupu_eur: price, ...(typeof ai === "function" ? ai(b) : ai) }));
    } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    if (waitFor) await app.waitLog(waitFor, 30000);
    else { await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some((x) => x.listing?.listingId === l.id), 30000, "wynik analizy"); await app.waitQueueEmpty(); }
    const r = JSON.parse(await app.ls("ddf_results") || "[]").find((x) => x.listing.listingId === l.id)?.analysis;
    const sent = app.st.discord.filter((d) => d.payload && JSON.stringify(d.payload).includes(title));
    await check({ r, l, sent, msgs: sent.map((d) => d.payload), reqs, logs: (await app.logs()).join("\n"), app });
    assert.deepEqual(app.st.errors, []);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const field = (m, name) => m.embeds[0].fields.find((f) => f.name.includes(name))?.value;

await test("Nowy silnik zjada zysk, serwis nie: „usterka do wyjaśnienia” z oboma zyskami, bezpieczną ceną i samym pytaniem do sprzedawcy", async () => {
  await run({ price: 700, ai: { decyzja: "niepewne", niepewne_kategoria: "inne", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: UST } }, async ({ r, l, msgs, reqs, logs, app }) => {
    assert.equal(r.decyzja, "nie"); assert.equal(r.szacowana_sprzedaz_eur, 603); assert.equal(r.przewidywany_zysk, -167); // 1500 − 897 − 700 − 70
    assert.deepEqual([r.silnik.serwis_eur, r.silnik.nowy_eur], [1385, 603]);
    assert.match(r.krotki_opis, /🎲 Usterka do wyjaśnienia: gdy wystarczy serwis silnika, zysk ~615€; z nowym silnikiem strata ~167€\./);
    assert.equal(msgs.length, 1); const m = msgs[0], e = m.embeds[0];
    assert.equal(e.title, "🎲 USTERKA DO WYJAŚNIENIA: Cube Stereo Hybrid 140 2021"); assert.match(field(m, "Szac. sprzedaż"), /^1500€ .*po naprawie$/);
    assert.equal(field(m, "Silnik nie działa"), "Sprzedawca: „Fehler 503 und der Motor unterstützt nicht mehr”\nWystarczy serwis (500 zł): **zysk ~615€** (≈ 2645 zł)\nPotrzebny nowy silnik (3900 zł): **strata ~167€** (≈ 718 zł)\nNawet z nowym silnikiem opłaca się do **367€** (≈ 1578 zł)");
    for (const x of ["Proponuj", "Opłaca się do", "Do naprawy"]) assert.equal(field(m, x), undefined, x);
    assert.equal(field(m, "Wiadomość do sprzedawcy"), "```\nHallo,\nist das Rad noch zu haben? Kommt der Fehler nach einem Neustart wieder, und läuft der Motor dann noch?\nEin kurzes Video davon wäre super.\nViele Grüße\n```");
    assert.match(logs, /🎲 Wysłano „usterka do wyjaśnienia”: Cube Stereo Hybrid 140 2021/); assert.ok(!/🤏/.test(logs));
    assert.equal(reqs.filter(isVer).length, 0); const p = fullPrompt(reqs[0]); assert.match(p, /Silnik albo elektryka nie działa → "silnik_nie_dziala" i cena jak za sprawny rower/);
    const seen = JSON.parse(await app.ls("ddf_seen_v5") || await app.ls("ddf_seen") || "{}"), flat = JSON.stringify(seen); assert.ok(!flat.includes('"watchSale":1385'), "zgłoszona, więc czekamy już tylko na cenę dobrą z nowym silnikiem");
    const st = JSON.parse(await app.ls("ddf_daily_stats")); assert.equal(Object.values(st)[0].granica, 1);
  });
});
await test("Przez bota: na kanał „na granicy”, z listą usterek do przycisku i bez kwot do negocjacji", async () => {
  await run({ price: 700, cfg: { discordBot: { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" }, nearWebhook: "" }, ai: { decyzja: "nie", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: [...UST, { id: "hamulce", zrodlo: "opis" }] }, desc: DESC + " Bremsen müssen entlüftet werden." }, async ({ sent }) => {
    assert.equal(sent.length, 1); const d = sent[0]; assert.equal(d.category, "near"); assert.equal(d.evaluation.verdict, "near");
    assert.deepEqual(d.deal.faults, ["silnik_nie_dziala", "hamulce"]); for (const k of ["offer", "maxPrice", "profit", "limit"]) assert.equal(d.deal[k], undefined, k);
    assert.equal(field(d.payload, "Do naprawy"), "klocki i odpowietrzenie hamulców 180 zł\nCzęści ok. **180 zł** (41€), ok. 1 h pracy", "bez silnika, bo ma własne pole");
    assert.match(field(d.payload, "Silnik nie działa"), /zysk ~574€/); // 1500 − (180 + 500) / 4,35 − 770
  });
});
await test("Opłaca się nawet z nowym silnikiem: zwykła okazja po weryfikacji, z dopiskiem w tytule i zyskiem policzonym ostrożnie", async () => {
  await run({ price: 300, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 2000, przewidywany_zysk: 1630, usterki: UST } }, async ({ r, msgs, reqs }) => {
    assert.equal(r.decyzja, "tak"); assert.equal(r.przewidywany_zysk, 733); // 2000 − 897 − 300 − 70
    assert.equal(reqs.filter(isVer).length, 1); assert.match(promptOf(reqs.find(isVer)), /już po odjęciu części za 897€: silnik nie działa \(liczę nowy\); po naprawie 2000€/);
    const m = msgs.find((x) => /OKAZJA/.test(x.embeds?.[0]?.title)); assert.equal(m.embeds[0].title, "🚲 OKAZJA (silnik nie działa): Cube Stereo Hybrid 140 2021");
    assert.match(field(m, "Przewidywany zysk"), /~733€/); assert.match(field(m, "Silnik nie działa"), /Wystarczy serwis \(500 zł\): \*\*zysk ~1515€\*\*.*\nPotrzebny nowy silnik \(3900 zł\): \*\*zysk ~733€\*\*/); assert.ok(!/Nawet z nowym|Z nowym silnikiem/.test(field(m, "Silnik nie działa")));
    assert.match(field(m, "Wiadomość do sprzedawcy"), /Kommt der Fehler nach einem Neustart wieder.*\nIch wohne in Polen/);
  });
});
await test("Nawet serwis się nie opłaca: cisza na Discordzie, a skaner czeka na cenę, przy której serwis już wystarczy", async () => {
  await run({ price: 1100, ai: { decyzja: "nie", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 330, usterki: UST } }, async ({ r, msgs, app, l }) => {
    assert.equal(r.decyzja, "nie"); assert.equal(msgs.length, 0); assert.ok(!/🎲/.test(r.krotki_opis));
    const all = await app.page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))); const seen = Object.entries(all).find(([k, v]) => /seen/.test(k) && v.includes(l.id));
    assert.ok(seen && seen[1].includes('"watchSale":1385'), "zapamiętana cena sprzedaży po samym serwisie");
  });
});
await test("AI widzi usterkę, której nie ma w ogłoszeniu: rower liczony jak sprawny, ślad w logu", async () => {
  await run({ price: 700, desc: "Cube Stereo Hybrid 140 von 2021, Bosch CX, 625 Wh. Motor wurde auf Garantie getauscht, läuft leise, keine Fehlermeldungen. Größe L, 1200 km, Akku top.", ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: [{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: "Motor wurde auf Garantie getauscht" }] } }, async ({ r, msgs, logs }) => {
    assert.equal(r.decyzja, "tak"); assert.equal(r.silnik, null); assert.equal(r.przewidywany_zysk, 730); assert.match(logs, /bez potwierdzenia w ogłoszeniu, nie odejmuję: silnik nie działa/); assert.ok(!/silnik nie działa/i.test(msgs[0].embeds[0].title));
  });
});
await test("AI pisze o niesprawnym silniku bez śladu w ogłoszeniu: żadnej zielonej okazji, rower idzie do niepewnych", async () => {
  await run({ price: 700, desc: "Cube Stereo Hybrid 140 von 2021, Bosch CX, 625 Wh, Größe L, 1200 km, Akku top. Abholung in Berlin.", ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: [{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: null }] } }, async ({ r, msgs }) => {
    assert.equal(r.decyzja, "niepewne"); assert.match(r.krotki_opis, /AI pisze, że silnik nie działa, a w ogłoszeniu tego nie widać/); assert.ok(!msgs.some((x) => /OKAZJA/.test(x.embeds?.[0]?.title)));
  });
});
await test("AI nie wpisała usterki, a w opisie stoi „Motor defekt”: zamiast okazji „niepewne”", async () => {
  await run({ price: 700, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: [] } }, async ({ r, msgs }) => {
    assert.equal(r.decyzja, "niepewne"); assert.match(r.krotki_opis, /w opisie jest coś o niesprawnym silniku albo kod błędu, a AI tego nie policzyła/); assert.ok(!msgs.some((x) => /OKAZJA/.test(x.embeds?.[0]?.title)));
  });
});
await test("Shimano: serwis do wyceny osobno; pęknięta rama i silnik naraz widać w tytule; z nowym silnikiem nie opłaca się w ogóle", async () => {
  await run({ price: 300, title: "Merida eOne-Sixty 2021", desc: "Merida eOne-Sixty von 2021 mit Shimano Steps E8000, Größe L. Motor defekt, Rahmen am Unterrohr gerissen. Abholung in Berlin.", ai: { decyzja: "nie", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 1130, usterki: [{ id: "silnik_nie_dziala", zrodlo: "opis", dowod: "Motor defekt" }], pekniecie: { jest: true, gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_rama_eur: 1500 } } }, async ({ r, msgs }) => {
    assert.equal(r.silnik.serwis_eur, 635); assert.equal(r.silnik.nowy_eur, -147); // połowa z 1500 €, potem naprawa
    const m = msgs[0]; assert.equal(m.embeds[0].title, "🎲 USTERKA DO WYJAŚNIENIA (pęknięta rama): Merida eOne-Sixty 2021");
    assert.match(field(m, "Silnik nie działa"), /zysk ~265€.*\nPotrzebny nowy silnik \(3900 zł\): \*\*strata ~517€\*\*.*\nSerwis silników Shimano, Fazua, TQ i Mahle trzeba wycenić osobno\nZ nowym silnikiem nie opłaca się nawet przy dużej obniżce$/);
    assert.match(field(m, "Wiadomość do sprzedawcy"), /Wo genau ist der Riss, und wie lang ist er\?/); assert.ok(field(m, "Pęknięta rama"));
  });
});
await test("E-hardtail i rower bez wartości nie wracają jako „usterka do wyjaśnienia”", async () => {
  await run({ price: 400, title: "Cube E-MTB Pro 750 2021", ai: { decyzja: "nie", hardtail: true, szacowana_sprzedaz_eur: 1000, przewidywany_zysk: 530, usterki: UST } }, async ({ msgs }) => assert.equal(msgs.length, 0));
  await run({ price: 700, ai: { decyzja: "nie", bez_wartosci: true, bez_wartosci_powod: "widelec RST", szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 730, usterki: UST } }, async ({ msgs }) => assert.equal(msgs.length, 0));
});
await test("„Bastlerrad” i „Schrott” w tytule: znany model trafia do AI, nieznany dalej odpada za darmo", async () => {
  const T = { price: 300, title: "Canyon Torque 2021 Bastlerrad", groq: "full", ai: { typ_roweru: "full", fakty: { ...FAKTY, e_bike: false }, decyzja: "tak", szacowana_sprzedaz_eur: 1400, przewidywany_zysk: 1030 } };
  await run({ ...T, desc: "Canyon Torque AL von 2021, Fox 38, SRAM GX, Größe L. Verkaufe das Rad so wie es ist, mehr kann ich nicht sagen. Abholung in Berlin." }, async ({ r, msgs, reqs }) => {
    assert.ok(reqs.length >= 1); assert.equal(r.decyzja, "niepewne", "nie wiadomo, co jest zepsute"); assert.equal(r.niepewne_kategoria, "za_malo_opisu"); assert.match(r.krotki_opis, /w tytule jest „Bastlerrad”, a sprzedawca nie pisze, co jest zepsute/);
    assert.ok(!msgs.some((x) => /OKAZJA/.test(x.embeds?.[0]?.title)), "to nie jest zielona okazja"); assert.equal(r.pytanie, "Was genau ist an dem Rad defekt?");
  });
  await run({ ...T, desc: "Canyon Torque AL von 2021, Fox 38, SRAM GX, Größe L. Schaltwerk ist abgerissen, sonst guter Zustand. Abholung in Berlin." }, async ({ r, msgs }) => {
    assert.equal(r.decyzja, "tak", "sprzedawca pisze, co się stało"); assert.match(r.ostrzezenia, /^w tytule jest „Bastlerrad”, a wycena nie liczy żadnej usterki/);
    const m = msgs.find((x) => /OKAZJA/.test(x.embeds?.[0]?.title)); assert.match(field(m, "Do sprawdzenia"), /„Bastlerrad”/); assert.match(field(m, "Wiadomość do sprzedawcy"), /Gibt es außer dem, was Sie beschrieben haben, noch weitere Mängel\?/);
  });
  await run({ price: 300, title: "Mountainbike Bastlerrad Fully", waitFor: /🚫 Filtr: odrzucono \(słowo: "bastlerrad"\) — Mountainbike Bastlerrad Fully/i, ai: {} }, async ({ reqs, msgs }) => { assert.equal(reqs.length, 0); assert.equal(msgs.length, 0); });
  await run({ price: 300, title: "Canyon Torque nur Rahmen Bastlerrad", waitFor: /🚫 Filtr: odrzucono \(słowo: "nur rahmen"\)/i, ai: {} }, async ({ reqs }) => assert.equal(reqs.length, 0, "inne słowa z listy dalej działają"));
});

console.log(results.join("\n"));
await closeBrowser();
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
