// v6.63 (decyzja właściciela 23.12.2026): zysk po naprawie. AI wybiera usterki z listy i wycenia rower PO naprawie, części odejmuje program (raz).
// Do tego pierwsze pytanie w wiadomości do sprzedawcy — o to, czego nie ma w opisie. Ogłoszenia w tests/dane/naprawy.json są WYMYŚLONE (ChatGPT).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import { cleanDetails } from "../lib/discord-bot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const ADS = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/dane/naprawy.json"), "utf8"));
const block = (n) => src.match(new RegExp(`// ==${n}_START==[\\s\\S]*?// ==${n}_END==`))[0];
const R = new Function(`${block("REPAIRS")}\nreturn { REPAIRS, cleanRepairs, repairTable, normalizeRepairs, repairCost, repairPrompt };`)();
const S = new Function(`${block("SELLER")}\nreturn { SELLER_PAY, cleanBuyer, sellerQuestion, dealMessage, offerMessage };`)();
const KB = new Function(`${src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="))}\nreturn KB;`)();
const promptOf = (b) => (b.messages?.[0]?.parts || []).map((p) => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const fullPrompt = (b) => [b.staticPrefix, b.system, b.systemInstruction, promptOf(b)].filter(Boolean).map((x) => typeof x === "string" ? x : JSON.stringify(x)).join("\n");
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }

// ── funkcje ──
await test("Lista: 23 pozycje, niepowtarzalne numery, sensowne kwoty; w poleceniu dla AI jest każda poza tańszym scenariuszem silnika", () => {
  assert.equal(R.REPAIRS.length, 23); // v6.87: + brak hamulca w dircie
  assert.equal(new Set(R.REPAIRS.map((r) => r[0])).size, 23);
  for (const [id, label, zl, h, kiedy, re, de] of R.REPAIRS) {
    assert.match(id, /^[a-z]+(?:_[a-z0-9]+)*$/); assert.ok(label && zl >= 0 && zl <= 4000 && h >= 0 && h <= 5, id);
    if (id === "silnik_serwis") { assert.deepEqual([kiedy, re, de], [null, null, null]); continue; } // v6.65: liczy go program
    assert.ok(kiedy && de && (re instanceof RegExp || id === "silnik_nie_dziala" || id === "hamulec_brak"), id); assert.ok(!/\d|€/.test(de), "powód do negocjacji bez liczb");
  }
  const p = R.repairPrompt(R.repairTable());
  for (const [id] of R.REPAIRS) assert.equal(p.includes(`${id} — `), id !== "silnik_serwis", id);
  assert.ok(!/\bzł\b/.test(p), "AI nie dostaje kwot, żeby nie odejmowała ich sama");
});

await test("36 wymyślonych ogłoszeń: każda prawdziwa usterka przechodzi kontrolę słów w opisie", () => {
  assert.equal(ADS.length, 36);
  for (const a of ADS) {
    const r = R.normalizeRepairs(a.usterki.map((id) => ({ id, zrodlo: "opis" })), { text: a.opis, ebike: a.typ === "emtb" });
    assert.deepEqual(r.items.map((x) => x.id).sort(), [...a.usterki].sort(), `ogłoszenie ${a.nr}`); assert.deepEqual(r.skipped, []);
  }
});

await test("Kontrola wyboru AI: część nieobecna w opisie, silnik w zwykłym rowerze i zgadywanie ze zdjęć nie zabierają pieniędzy", () => {
  const n = (list, o = {}) => R.normalizeRepairs(list, { text: "Der Dämpfer verliert  Luft, Bremsen müssen entlüftet werden.", ...o });
  assert.deepEqual(n([{ id: "stery", zrodlo: "opis" }, { id: "naped", zrodlo: "opis" }]), { items: [], skipped: ["stery", "kaseta, łańcuch i zębatka"] });
  assert.deepEqual(n([{ id: "silnik_bosch2", zrodlo: "opis" }], { text: "Motor macht Geräusche" }).skipped, ["zestaw naprawczy silnika Bosch gen. 2"]);
  assert.equal(n([{ id: "silnik_bosch2", zrodlo: "opis" }], { text: "Motor macht Geräusche", ebike: true }).items.length, 1);
  assert.deepEqual(n([{ id: "hamulce", zrodlo: "zdjecie" }, { id: "opony", zrodlo: "zdjecie" }], { photos: 3 }).items.map((x) => [x.id, x.zrodlo]), [["opony", "zdjecie"]]);
  assert.deepEqual(n([{ id: "opony", zrodlo: "zdjecie" }]).items, [], "AI nie dostała zdjęć, więc nic na nich nie widziała");
  assert.deepEqual(n([{ id: "opony", zrodlo: "opis", dowod: "Reifen abgefahren" }], { photos: 3 }), { items: [], skipped: ["dwie opony z mlekiem"] }, "usterka „z opisu” bez śladu w opisie nie zamienia się w usterkę ze zdjęcia");
  assert.deepEqual(n([{ id: "damper_maly", zrodlo: "opis" }, { id: "damper_pelny", zrodlo: "opis" }]).items.map((x) => x.id), ["damper_pelny"], "pełny serwis zawiera mały");
  assert.deepEqual(n(["damper_maly", "DAMPER_MALY ", "nie_ma_takiej", null, 5]).items.map((x) => x.id), ["damper_maly"], "powtórki i śmieci odpadają");
  assert.equal(n([{ id: "damper_maly", zrodlo: "opis", dowod: "Dämpfer verliert Luft" }]).items[0].dowod, "Dämpfer verliert Luft");
  assert.equal(n([{ id: "damper_maly", zrodlo: "opis", dowod: "Dämpfer komplett defekt" }]).items[0].dowod, undefined, "cytat, którego nie ma w opisie, nie trafia do alertu");
  for (const x of [undefined, null, "brak", {}, []]) assert.deepEqual(n(x), { items: [], skipped: [] });
});

// Przegląd kodu przez ChatGPT i Gemini (23.12.2026) — każda potwierdzona uwaga ma tu swój przykład
await test("Uwagi z przeglądu: jeden silnik i jedna bateria, trzeszczący suport to nie trzy naprawy, żadna naprawa nie znika", () => {
  const ids = (list, text, o = {}) => R.normalizeRepairs(list.map((id) => ({ id, zrodlo: "opis" })), { text, ebike: true, ...o }).items.map((x) => x.id);
  assert.deepEqual(ids(["silnik_bosch2", "silnik_yamaha"], "Bosch Motor macht Geräusche"), ["silnik_bosch2"]);
  assert.deepEqual(ids(["silnik_bosch2", "silnik_yamaha"], "Yamaha PW Motor macht Geräusche"), ["silnik_yamaha"]);
  assert.deepEqual(ids(["bateria_smart", "bateria_stara"], "Bosch Smart System, PowerTube fehlt"), ["bateria_smart"]);
  assert.deepEqual(ids(["bateria_smart", "bateria_stara"], "Bosch, Akku tot"), ["bateria_stara"], "bez wskazówki droższa");
  assert.deepEqual(ids(["suport", "lozyska_ramy", "piasty"], "Tretlager knackt"), ["suport"]);
  assert.deepEqual(ids(["widelec_pelny"], "Dämpfung der Gabel ohne Funktion"), ["widelec_pelny"]);
  const all = ["widelec_pelny", "damper_pelny", "lozyska_ramy", "naped", "hamulce", "tarcze", "opony", "suport", "bateria_stara"];
  assert.deepEqual(ids(all, "Gabel und Dämpfer defekt, Hinterbau hat Spiel, Kette, Bremsen, Scheiben, Reifen und Tretlager runter, Akku tot"), all, "dziewiąta pozycja też się liczy");
  for (const [id, t] of [["damper_maly", "Vivid Air verliert leicht Luft."], ["damper_pelny", "DHX2 schmatzt."], ["widelec_maly", "Ölfilm am Tauchrohr."], ["widelec_pelny", "Bomber Z1 verliert Luft."], ["opony", "Bereifung müsste bald neu."],
    ["opony", "Die Schlappen sind runter."], ["kola", "Hinten eiert es leicht."], ["naped", "Zahnkranz ist verschlissen, springt im schweren Gang."], ["lozyska_ramy", "Hinten hat es leichtes Spiel."], ["piasty", "Lager in den Laufrädern müssen neu"]]) assert.deepEqual(ids([id], t), [id], t);
  assert.deepEqual(ids(["lancuch"], "Lackabplatzer an der Kettenstrebe"), [], "Kettenstrebe to rura ramy");
});
await test("Uwagi z przeglądu: pytanie nie dotyczy baterii, której nie ma, zasięg to nie przebieg, hardtail nie ma dampera", () => {
  const e = (text, o = {}) => S.sellerQuestion({ text, typ: "elektryk_gorski", ...o });
  for (const t of ["Kein Akku vorhanden", "Verkauf ohne Akku", "PowerTube fehlt", "Akku nicht dabei"]) assert.equal(e(t), "Wie viele Kilometer ist das Rad gelaufen?", t);
  for (const t of ["Akku neu. 50 km pro Ladung.", "Akku hält 60 km", "Mit einer Akkuladung komme ich 80 km weit, Akku top"]) assert.equal(e(t), "Wie viele Kilometer ist das Rad gelaufen?", t);
  assert.equal(e("Akku hat 15 Ladezyklen, 900 km gefahren. Keine Dellen. Kette neu.", { hardtail: true }), "Wann wurde die Gabel zuletzt gewartet?");
  assert.equal(e("Akku ist super und das Rad hat 1200 km. Keine Dellen, Kette neu, Service gemacht"), "Gibt es Mängel, die man auf den Fotos nicht sieht?");
  assert.equal(e("Bosch 500 Wh Akku. 1200 km"), "Wie gut hält der Akku noch?", "sama pojemność to nie stan baterii");
  const f = (text) => { const out = new Set(); for (let i = 0; i < 12; i++) out.add(S.sellerQuestion({ text, typ: "full", id: String(i) })); return [...out].join(" | "); };
  assert.ok(!/Dellen/.test(f("Der Rahmen ist rissfrei und dellenfrei."))); assert.ok(!/Dellen/.test(f("Kein Rahmenriss."))); assert.ok(/Dellen/.test(f("Trek Modell 2019")), "„Modell” to nie „Delle”");
  for (const t of ["Gabel und Dämpfer waren letztes Jahr in der Inspektion.", "Federgabel frisch gemacht.", "Fahrwerk wurde im Frühjahr revidiert."]) assert.ok(!/gewartet/.test(f(t)), t);
  assert.ok(!/Kassette/.test(f("Alle Verschleißteile neu"))); assert.ok(/Kassette/.test(f("Kratzer an der Kettenstrebe")));
});

await test("Zapis ustawień: tylko zmienione kwoty, własne naprawy z limitem; śmieci wracają do domyślnych", () => {
  assert.deepEqual(R.cleanRepairs(undefined), { rows: {}, own: [] });
  const c = R.cleanRepairs({ rows: { opony: ["300", "0,5"], naped: [550, 1], suport: [-5, 200], cos: [1, 1], stery: "x" }, own: [{ label: '  Nowa "przerzutka" ', zl: "250", h: 0.5 }, { label: "" }, { id: "wlasna_1", label: "druga", zl: 99999 }] });
  assert.deepEqual(c.rows, { opony: [300, 0.5] });
  assert.deepEqual(c.own, [{ id: "wlasna_1", label: "Nowa przerzutka", zl: 250, h: 0.5 }]);
  const t = R.repairTable(c);
  assert.equal(t.length, 24); assert.equal(t.find((x) => x.id === "opony").zl, 300); assert.equal(t.find((x) => x.id === "suport").zl, 85);
  const r = R.normalizeRepairs([{ id: "wlasna_1", zrodlo: "opis" }], { text: "Schaltwerk verbogen", table: t });
  assert.equal(r.items[0].zl, 250); assert.match(R.repairPrompt(t), /\nwlasna_1 — Nowa przerzutka$/);
  assert.equal(R.cleanRepairs({ own: Array.from({ length: 30 }, (_, i) => ({ label: `n${i}` })) }).own.length, 10);
  assert.deepEqual(R.repairCost([{ zl: 180, h: 1 }, { zl: 85, h: 0.2 }]), { zl: 265, h: 1.2 });
});

// ── wiadomość ──
await test("Pytanie do sprzedawcy nie dotyczy rzeczy, którą już opisał (36 ogłoszeń), i nie jest zawsze takie samo", () => {
  const TYP = { full: "full", dirt: "dirt", emtb: "elektryk_gorski" }, seen = new Set();
  for (const a of ADS) for (const id of ["1", "2", "3", String(3000000000 + a.nr)]) {
    const q = S.sellerQuestion({ text: a.opis, typ: TYP[a.typ], id }); seen.add(q);
    const says = (k) => a.mowi.includes(k), ctx = `${a.nr}: ${q}`;
    assert.match(q, /^[A-ZÄÖÜ].*\?$/, ctx); assert.ok(q.length < 90, ctx);
    if (/gewartet/.test(q)) assert.ok(!says("serwis"), ctx);
    if (/Dellen oder Risse/.test(q)) assert.ok(!says("rama"), ctx);
    if (/Kassette/.test(q)) assert.ok(!says("naped"), ctx);
    if (/Kilometer/.test(q)) assert.ok(a.typ === "emtb" && !says("przebieg"), ctx);
    if (/Akku/.test(q)) assert.ok(a.typ === "emtb" && !says("bateria"), ctx);
    if (a.typ === "dirt") assert.ok(!/Dämpfer/.test(q), "dirt nie ma dampera");
  }
  assert.ok(seen.size >= 5, [...seen].join(" | "));
  assert.equal(S.sellerQuestion({ text: ADS[29].opis, typ: "elektryk_gorski" }), "Wie viele Kilometer ist das Rad gelaufen?", "zasięg baterii to nie przebieg");
});
await test("Pytanie przy znanych usterkach i pęknięciu; szosa bez pytania o amortyzatory", () => {
  assert.equal(S.sellerQuestion({ text: "Kette muss neu", typ: "full", naprawy: { items: [{ id: "lancuch", zrodlo: "opis" }] } }), "Gibt es außer dem, was Sie beschrieben haben, noch weitere Mängel?");
  assert.equal(S.sellerQuestion({ text: "Rahmen gerissen", typ: "full", pekniecie: { gdzie: "x" } }), "Wo genau ist der Riss, und wie lang ist er?");
  for (let i = 0; i < 20; i++) assert.ok(!/Gabel|Dämpfer/.test(S.sellerQuestion({ text: "Canyon Ultimate, Ultegra", typ: "szosa", id: String(i) })));
  assert.match(S.sellerQuestion(), /\?$/, "brak danych nie psuje wiadomości");
});
await test("Teksty jak w planie: pytanie, odbiór, płatność; bez zwrotów kojarzonych z oszustwem", () => {
  const q = "Hält der Dämpfer die Luft?";
  assert.equal(S.dealMessage(S.cleanBuyer({ name: "Jan" }), q), "Hallo,\nist das Rad noch zu haben? Hält der Dämpfer die Luft?\nIch wohne in Polen, ein Fahrer würde das Rad für mich abholen. Ich zahle bei der Abholung per Echtzeitüberweisung, und er nimmt es erst mit, wenn das Geld auf Ihrem Konto ist.\nWäre das für Sie in Ordnung?\nViele Grüße\nJan");
  assert.match(S.dealMessage(S.cleanBuyer({ pay: "cash" }), q), /für mich abholen\. Er bezahlt bei der Übergabe bar\.\nWäre das/);
  assert.match(S.dealMessage(S.cleanBuyer({ pay: "prepay" }), q), /Ich überweise Ihnen den Betrag vorab, und den Termin machen wir erst aus, wenn das Geld bei Ihnen ist\./);
  assert.match(S.dealMessage(S.cleanBuyer({ pay: "self" }), q), /\nIch würde es selbst abholen und bar bezahlen\.\nWann würde es Ihnen passen\?\nViele Grüße$/);
  assert.match(S.dealMessage(S.cleanBuyer(null)), /Gibt es Mängel, die man auf den Fotos nicht sieht\?/);
  for (const pay of Object.keys(S.SELLER_PAY)) for (const t of [S.dealMessage(S.cleanBuyer({ pay }), q), S.offerMessage(S.cleanBuyer({ pay }), 800), S.offerMessage(S.cleanBuyer({ pay }), 800, ["Kette"])])
    assert.ok(!/angegebenen Preis|Kosten|vorstrecken|heraus/.test(t) && t.length < 600 && !/undefined|null/.test(t), t);
});

// ── cały przebieg ──
const A = { id: "6300000001", title: "Canyon Torque AL alt", price: 1000 };
const DESC = "Verkaufe mein Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L. Der Dämpfer verliert Luft und die Bremsen müssen entlüftet werden, sonst läuft alles. Abholung in Berlin.";
const CLEAN = "Verkaufe mein Canyon Torque AL 6, Fox 38 Performance, Float X2, SRAM GX Eagle, Code R Bremsen, Größe L, regelmäßig gewartet, kleine Kratzer, sonst top. Abholung in Berlin.";
const UST = [{ id: "damper_maly", zrodlo: "opis", dowod: "Dämpfer verliert Luft" }, { id: "hamulce", zrodlo: "opis", dowod: "Bremsen müssen entlüftet werden" }]; // 360 zł = 83 €
let nr = 10;
const run = async ({ price, desc = DESC, images = 3, ai, cfg = {}, title = "Canyon Torque AL 6 2021 L" }, check) => {
  const l = { id: `63000000${nr++}`, title, price }; let phase = 1, n = 0; const reqs = [];
  const app = await openApp({ cfg: { profitTiers: [45, 45, 45, 45], nightCheckEnabled: false, nearWebhook: "https://discord.com/api/webhooks/3/z", ...cfg }, world: {
    search: (k) => k === "torque" ? (phase >= 2 ? [A, l] : [A]) : [], detail: () => ({ desc, images }),
    ai: (b) => {
      if (b.action) return {};
      if (!promptOf(b).includes(`Tytuł: ${title}`)) return geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900 }));
      reqs.push(b); return geminiResp(analysisJson({ cena_zakupu_eur: price, ...(typeof ai === "function" ? ai(++n, b) : ai) }));
    } } });
  try {
    await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2;
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some((x) => x.listing?.listingId === l.id), 30000, "wynik analizy");
    await app.waitQueueEmpty();
    const r = JSON.parse(await app.ls("ddf_results")).find((x) => x.listing.listingId === l.id).analysis;
    const msgs = app.st.discord.map((d) => d.payload).filter((p) => JSON.stringify(p).includes(title));
    await check({ r, msgs, reqs, logs: (await app.logs()).join("\n"), app });
    assert.deepEqual(app.st.errors, []);
  } finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const field = (m, name) => m.embeds[0].fields.find((f) => f.name.includes(name))?.value;

await test("Okazja z usterkami: po naprawie 1600 €, części 83 € odjęte raz; alert, opis i weryfikacja mówią to samo", async () => {
  await run({ price: 900, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 630, usterki: UST } }, async ({ r, msgs, reqs, logs }) => {
    assert.equal(r.decyzja, "tak");
    assert.equal(r.szacowana_sprzedaz_eur, 1517); assert.equal(r.przewidywany_zysk, 547); // 1600 − 83 − 900 − 70
    assert.equal(r.naprawy.sprzedaz_eur, 1600); assert.equal(r.naprawy.zl, 360); assert.equal(r.naprawy.eur, 83); assert.equal(r.naprawy.h, 2);
    assert.match(r.krotki_opis, /^Zakup 900€ → szacowana sprzedaż PL 1600€ po naprawie → zysk ~547€ po transporcie \(70€\) i częściach \(83€: mały serwis dampera, klocki i odpowietrzenie hamulców\)/);
    const m = msgs.find((x) => /OKAZJA/.test(x.embeds?.[0]?.title));
    assert.match(field(m, "Szac. sprzedaż"), /^1600€ .*po naprawie$/);
    assert.match(field(m, "zysk"), /^\*\*~547€\*\*.*\(po transporcie 70€ i częściach 83€\)$/);
    assert.equal(field(m, "Do naprawy"), "mały serwis dampera 180 zł („Dämpfer verliert Luft”), klocki i odpowietrzenie hamulców 180 zł („Bremsen müssen entlüftet werden”)\nCzęści ok. **360 zł** (83€), ok. 2 h pracy");
    assert.match(field(m, "Wiadomość do sprzedawcy"), /Gibt es außer dem, was Sie beschrieben haben, noch weitere Mängel\?/);
    assert.match(logs, /🔧 Do naprawy: mały serwis dampera, klocki i odpowietrzenie hamulców — części ok\. 360 zł \(83€\), 2 h pracy; po naprawie 1600€, do zysku liczę 1517€/);
    assert.ok(!/niespójna matematyka/.test(logs), "różnica przez części to nie błąd AI");
    const an = fullPrompt(reqs.find((b) => !isVer(b))), ver = promptOf(reqs.find(isVer));
    assert.match(an, /=== NAPRAWY \(pole "usterki"/); assert.match(an, /\ndamper_maly — przegląd należny albo traci powietrze/); assert.match(an, /"usterki": \[ \{ "id": "id z listy NAPRAWY"/);
    assert.match(ver, /szacowana sprzedaż 1517€ \(już po odjęciu części za 83€: mały serwis dampera, klocki i odpowietrzenie hamulców; po naprawie 1600€\), zysk ~547€/);
    assert.match(ver, /Usterki z listy NAPRAWY wpisz w "usterki" i podaj cenę roweru po naprawie/);
  });
});

await test("Po odjęciu części zysk poniżej progu: „tak” od AI → „nie”, a oferta idzie „na granicy” z powodami z listy napraw", async () => {
  await run({ price: 1000, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1540, przewidywany_zysk: 470, usterki: UST } }, async ({ r, msgs, logs }) => {
    assert.equal(r.decyzja, "nie"); assert.equal(r.przewidywany_zysk, 387); // 38,7% < 45%
    assert.ok(!/decyzja "tak" ale policzony zysk/.test(logs), "bez czerwonego wpisu");
    const m = msgs.find((x) => /NA GRANICY/.test(x.embeds?.[0]?.title));
    assert.match(field(m, "Szac. sprzedaż"), /^1540€ .*po naprawie$/); assert.match(field(m, "Proponuj"), /po transporcie i naprawie\)$/);
    assert.match(field(m, "Opłaca się do"), /^\*\*956€/); // (1457 − 70) / 1,45
    assert.match(field(m, "Wiadomość do sprzedawcy"), /Es ist allerdings noch etwas zu machen \(Dämpferservice, Bremsen\), und der Transport nach Polen kommt noch dazu\. Deshalb könnte ich Ihnen \d+ € anbieten\./);
    assert.ok(field(m, "Do naprawy"));
  });
});

await test("Kwoty z Ustawień i własna naprawa liczą się od razu; AI widzi własną pozycję", async () => {
  const cfg = { repairs: { rows: { damper_maly: [40, 1] }, own: [{ id: "wlasna_1", label: "nowa przerzutka", zl: 300, h: 0.5 }] } };
  await run({ price: 900, cfg, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 630, usterki: [UST[0], { id: "wlasna_1", zrodlo: "opis" }] } }, async ({ r, reqs }) => {
    assert.equal(r.naprawy.zl, 340); assert.equal(r.szacowana_sprzedaz_eur, 1600 - 78);
    assert.match(fullPrompt(reqs[0]), /\nwlasna_1 — nowa przerzutka\n/);
  });
});

await test("Usterka, której nie ma w opisie: nic nie odejmuję i zostaje ślad w logu; bez usterek wszystko jak dawniej", async () => {
  await run({ price: 900, desc: CLEAN, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 630, usterki: [{ id: "stery", zrodlo: "opis", dowod: "Steuersatz defekt" }] } }, async ({ r, msgs, logs }) => {
    assert.equal(r.naprawy, null); assert.equal(r.szacowana_sprzedaz_eur, 1600); assert.match(logs, /bez potwierdzenia w ogłoszeniu, nie odejmuję: stery/);
    assert.equal(field(msgs[0], "Do naprawy"), undefined);
  });
  for (const usterki of [undefined, [], null, "brak"]) await run({ price: 900, desc: CLEAN, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1600, przewidywany_zysk: 630, usterki } }, async ({ r, msgs }) => {
    assert.equal(r.naprawy, null); assert.equal(r.szacowana_sprzedaz_eur, 1600); assert.equal(r.przewidywany_zysk, 630); assert.ok(!/naprawie/.test(r.krotki_opis + JSON.stringify(msgs[0].embeds[0].fields)));
  });
});

await test("Pęknięta rama i usterki razem: najpierw połowa ceny, potem części; limit wieku liczony przed częściami", async () => {
  await run({ price: 500, desc: `${DESC} Rahmen am Unterrohr gerissen.`, ai: { decyzja: "tak", szacowana_sprzedaz_eur: 1700, przewidywany_zysk: 1130, usterki: UST, pekniecie: { jest: true, gdzie: "dolna rura", zrodlo: "opis", sprzedaz_cala_rama_eur: 1700 } } }, async ({ r, msgs }) => {
    assert.equal(r.szacowana_sprzedaz_eur, 767); assert.equal(r.naprawy.sprzedaz_eur, 850); assert.equal(r.przewidywany_zysk, 197);
    assert.ok(msgs[0].embeds[0].fields.length <= 25);
  });
});

await test("Ustawienia: zmiana kwoty i własna naprawa zapisują się, da się je cofnąć", async () => {
  const app = await openApp({ world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: /Ustawienia/ }).first().click();
    const box = app.page.getByTestId("repairs"); await box.locator("summary").click();
    const saved = async () => JSON.parse(await app.ls("ddf_cfg")).repairs;
    await box.getByLabel("Części: suport").fill("120"); await box.getByLabel("Części: suport").blur();
    await box.getByLabel("Własna naprawa").fill("nowa przerzutka"); await box.getByRole("button", { name: /Dodaj/ }).click();
    await box.getByLabel("Części: nowa przerzutka").fill("250"); await box.getByLabel("Części: nowa przerzutka").blur();
    await app.waitUntil(async () => (await saved())?.own?.[0]?.zl === 250, 5000, "zapis");
    assert.deepEqual(await saved(), { rows: { suport: [120, 0.5] }, own: [{ id: "wlasna_1", label: "nowa przerzutka", zl: 250, h: 0 }] });
    await box.getByLabel("Przywróć: suport").click(); await box.getByLabel("Usuń: nowa przerzutka").click();
    await app.waitUntil(async () => { const x = await saved(); return !Object.keys(x.rows).length && !x.own.length; }, 5000, "cofnięcie");
    assert.equal(await box.getByLabel("Części: suport").inputValue(), "85"); assert.deepEqual(app.st.errors, []);
    // pełna pamięć: komunikat zamiast fałszywego „zapisane”
    await app.page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "ddf_cfg") throw new DOMException("pełno", "QuotaExceededError"); return o.call(this, k, v); }; });
    await box.getByLabel("Części: suport").fill("90"); await box.getByLabel("Części: suport").blur();
    await app.page.getByRole("button", { name: /Skaner/ }).first().click();
    await app.waitLog(/Ustawień nie udało się zapisać \(QuotaExceededError\)/, 5000);
  } finally { await app.close(); }
});

await test("Szosy bez zmian, a baza cen nie każe już odejmować usterek z listy", () => {
  const road = src.slice(src.indexOf("// ==ROAD_START=="), src.indexOf("// ==ROAD_END=="));
  assert.ok(!/usterki"|NAPRAWY/.test(road), "tor szos bez listy napraw");
  assert.match(KB.core, /- SERWIS I USTERKI .*NIE są powodem odrzucenia.*podajesz cenę roweru PO naprawie, a części odejmuje program/);
  assert.ok(!/odejmij koszt naprawy|Minus faktyczna wycena naprawy/.test(KB.core + KB.chunks.emtb_core.text), "stare zasady odejmowania");
  assert.match(KB.chunks.emtb_core.text, /Usterki z listy NAPRAWY.*brak baterii albo martwa bateria przy Boschu/);
  assert.deepEqual(cleanDetails({ typ: "full", naprawy: "stery — 125 zł", obce: "x" }), { typ: "full", naprawy: "stery — 125 zł" });
});

console.log(results.join("\n"));
await closeBrowser();
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
