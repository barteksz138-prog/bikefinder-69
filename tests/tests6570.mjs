import { openApp, closeBrowser, analysisJson, geminiResp, groqResp } from "./harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.57 (decyzja właściciela 22.12.2026 „wprowadź wszystko, weryfikację okazji przez klucz Anthropic daj na Haiku extra high”):
// nowy cennik z OLX (wiersz na generację ramy, cztery półki), poprawki ogólnej bazy i katalogu e-MTB, rozpoznawanie e-MTB,
// weryfikacja przez klucz Anthropic na Haiku 5.5 z effort "xhigh".
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const kbSrc = src.slice(src.indexOf("const KB = {"), src.indexOf("// ==KB_END=="));
const KB = new Function(`${kbSrc}\nreturn KB;`)();
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const routeOf = (b) => b.relay || (b.provider === "cheapdev-openai" ? "cheapdev" : b.provider === "apiduck-openai" ? "apiduck" : b.provider === "freemodel-gpt" ? "freemodel" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "5700000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = (o = {}) => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170, ...o }));
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
const twoPhase = async ({ cards, cfg = {}, world = {}, testCfg }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], ...cfg },
    world: { detail: () => ({ desc: GOOD }), ai: (b) => b.action ? {} : NO(), ...world, search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); } finally { await close(app); }
};

// ── 1. Cennik: każdy wiersz (generacja ramy) i każda półka ──
// [wpis, początek wiersza, półki: s = słaba, ś = średnia, d = dobra, p = premium; „?” = [niska pewność]]
const CENNIK = [
  ["canyon", "2018–2021", "s4400-4900 ś4800-5300 d6100-6800 p7000-8000"],
  ["canyon", "2022+ (nowa rama)", "s5700-6300 ś6400-7000 d7000-7700 p9200-10200"],
  ["canyon", "2018–2021 (starsza rama)", "s4300-4800 ś4600-5100 d4800-5400 p5400-6100"],
  ["canyon", "CF 2021–2023 i AL 2022–2024 (nowa rama)", "s5200-5800 ś6200-6900 d6300-7000 p7500-8700"],
  ["canyon", "Spectral 125 (2022+)", "s4600-5100 ś4900-5400 d7000-7800 p8200-9000"],
  ["canyon", "CF 2024+ (nowa rama)", "d7000-7700 ?"],
  ["canyon", "do 2018, 27,5\" (Shapeshifter 1.0)", "s3300-3700 ś3700-4200 d4000-4500 p4900-5500"],
  ["canyon", "2019–2021, 29\" (Shapeshifter 2.0), karbon", "s4500-5000 ś4800-5400 d5200-5800 p5500-6200 ?"],
  ["canyon", "2022+, 29\", karbon", "d8300-9300 p11000-13000"],
  ["canyon", "AL 2017–2019", "s3000-3400 ś3300-3800 ?"],
  ["canyon", "AL 2020+", "s4000-4400 ś4200-4700 d5000-5700"],
  ["canyon", "CF 2019–2022", "d4700-5200 p5400-6000"],
  ["trek", "2017–2018 (starsza rama)", "s3400-3800 ś3700-4200 d4100-4600 p4400-5000"],
  ["trek", "2019–2023 (nowsza rama)", "s4400-4900 ś5000-5700 d5700-6300 p6500-7800"],
  ["trek", "2017–2020 (Gen 4)", "ś4600-5200 d5600-6400 p6500-7500"],
  ["trek", "2021–2023 (Gen 5)", "s5300-5900 ś5700-6400 d7000-7900 p8300-9500"],
  ["trek", "2024+ (Gen 6)", "ś6800-7500 d9000-10000"],
  ["trek", "2017–2019 (Gen 4)", "s3000-3400 ś3300-3800 d4100-4700 p4900-5700"],
  ["trek", "2020–2023 (Gen 5)", "s3800-4300 ś4700-5300 d5300-6000 p6200-7300 ?"],
  ["trek", "2023+ (Gen 6)", "s4700-5200 ś5200-5800 d5900-6600 p8000-9000 ?"],
  ["specialized", "2016–2018 (starsza rama)", "s2500-2900 ś3000-3500 d3700-4200 p4500-5300 ?"],
  ["specialized", "2019–2020", "s3700-4100 ś4300-4900 d4700-5300 p5500-6500 ?"],
  ["specialized", "2021–2024", "s4200-4700 ś5500-6200 d6900-7700 p8500-10000"],
  ["specialized", "2017–2019 (X-Wing z linkami w ramie)", "s3700-4200 ś4000-4500 d4300-4900 p5000-5800"],
  ["specialized", "2020+ (nowa rama)", "s6800-7500 ś7400-8200 d8300-9300 p9200-10500 ?"],
  ["yt", "2018–2021", "s3800-4300 ś4500-5100 d5500-6200 p6000-6700"],
  ["yt", "2022+ (Core, nowa rama; w sprzedaży od połowy 2021)", "s5700-6300 ś6200-6900 d8500-9300 p9500-10800"],
  ["yt", "2016–2018 (1. generacja)", "s3200-3600 ś3500-3900 d4100-4600 p4500-5100"],
  ["yt", "2019–2023 (2. generacja, od 2022 nazwy Core)", "s4400-4900 ś5100-5700 d5400-6100 p5900-6700"],
  ["yt", "2024+ (3. generacja)", "s5500-6100 ś6300-7000 d7500-8300 p8500-9700 ?"],
  ["yt", "do 2017", "s4000-4500 d5400-6200 ?"],
  ["yt", "2018–2021 (3. generacja)", "s6300-7000 ś6800-7600 d7200-8100 p8000-9200 ?"],
  ["yt", "2022–2023 (Core, ta sama rama)", "s6800-7500 ś7500-8300 p8700-9900 ?"],
  ["commencal", "Meta AM V4 / V4.2 (do 2019)", "s2900-3300 ś3300-3800 p4200-4900 ?"],
  ["commencal", "Meta AM 29 (2019–2020)", "s4200-4600 ś4600-5200 d5200-5800 p5800-6600 ?"],
  ["commencal", "Meta AM 29 / TR 29 / SX (2021–2022, nowa rama; także AM 29 z 2023 na tej ramie)", "s5100-5700 ś5600-6200 d6200-7000 p7000-8000 ?"],
  ["commencal", "V1 (2019–2020)", "s4500-5000 ś5000-5600 d5600-6300 p6700-7700 ?"],
  ["commencal", "V2 (od 2021, nowa rama — wygląda prawie tak samo)", "s5600-6200 ś6300-7100 d7200-8000 p8300-9300"],
  ["commencal", "Supreme DH 29 (2019–2020)", "s6500-7100 ś6900-7600 d7400-8100 p8000-8800 ?"],
  ["commencal", "Supreme DH 29 / V4.4 / V4.5 (2021–2022)", "s7500-8300 ś8200-9000 d8900-9900 ?"],
  ["santa_cruz", "V2 (2016–2018)", "s3900-4400 ś4600-5200 d5300-6000 ?"],
  ["santa_cruz", "V3 (2019–2021)", "s5200-5800 ś6800-7500 d7700-8500 p8700-9700"],
  ["santa_cruz", "V1 (2016–2019)", "s4000-4500 ś4700-5200 d5300-6000"],
  ["santa_cruz", "V2 (2020–2021; 2022 bez schowka w ramie to też V2)", "s5700-6400 ś6800-7500 d7800-9000 ?"],
  ["santa_cruz", "V3 (2022–2024, schowek w rurze dolnej)", "ś10000-11500 ?"],
  ["santa_cruz", "V4 (2017–2020)", "s6000-6700 ś6300-7000 d7300-8200 p8800-10200"],
  ["santa_cruz", "V5 (2021–2022)", "ś8600-9600 d9800-11300 ?"],
  ["santa_cruz", "V6 (2023+, mullet MX)", "ś10000-11500 ?"],
  ["santa_cruz", "V1 (2019–2021; 2022 bez schowka w ramie to też V1)", "ś7800-8700 d9000-10200 ?"],
  ["giant", "27,5\" (2017–2020)", "s3500-3900 ś3900-4400 d4100-4600 p4600-5200"],
  ["giant", "Reign 29 (2020–2024; SX też mullet)", "s3900-4500 ś4600-5100 d5200-5900 p6200-7200"],
  ["giant", "Trance 27,5\" (2017–2021)", "s2800-3200 ś3300-3800 d3800-4300 p4200-4900 ?"],
  ["giant", "Trance 29 (od 2019)", "s2800-3200 ś3100-3600 d3600-4100 p4600-5300 ?"],
  ["giant", "Trance X 29 (od 2021)", "s5000-5600 ś5300-6000 d5700-6400 p6100-6900"],
  ["giant", "Trance X 27,5\" (2021–2022)", "ś4300-4900 ?"],
  ["cube", "Stereo 140 HPC 27,5\" (2020–2021)", "ś4400-4900 d4700-5300 p5400-6200 ?"],
  ["cube", "Stereo 150 C:62 (2020–2022, 29\")", "ś4800-5300 d5300-5900 p6200-7100"],
  ["cube", "Stereo 170 (2020–2022, 29\")", "ś4200-4700 d4600-5100 p5400-6200 ?"],
  ["cube", "Stereo ONE22 (2022+)", "s3500-4000 ś4600-5200 p5700-6400"],
  ["cube", "Stereo ONE44 / ONE55 (2023+)", "s5600-6300 d5800-6500 p7000-8000"],
  ["cube", "Stereo ONE77 (2022+)", "s5000-5700"],
  ["propain", "2019–2022 (przed „Tyee 5”)", "ś5900-6500 d6300-7000 p7000-7900"],
  ["propain", "Tyee 5 (2023+, nowa rama)", "ś6700-7400 d7300-8100 p8400-9700 ?"],
  ["propain", "do 2020 (alu, 27,5\")", "ś4800-5300 d5300-5900 ?"],
  ["propain", "od 2021 (nowa rama, Spindrift 4)", "ś7000-7700 d7700-8500 p9200-10400"],
  ["radon", "Swoop 170 alu (2017–2018, 27,5\")", "s3700-4200 ś4200-4800 ?"],
  ["radon", "Swoop AL (2019–2021, 29\")", "s4400-5000 ?"],
  ["radon", "Swoop karbon (2021+, 29\")", "s4700-5200 ś5100-5700 d5600-6300 p7000-8000 ?"],
  ["radon", "Slide Trail 29\" (2019+)", "s3900-4400 ś4900-5500 d5500-6200"],
  ["emtb_trek", "2020–2022, bateria 625 Wh", "s6200-6900 ś7400-8200 d8300-9200 p9000-10000"],
  ["emtb_trek", "2023–2024", "s7700-8400 ś7900-8600 d9300-10300"],
  ["emtb_specialized", "gen. 1 (2016–2018)", "s4300-4900 d5300-6100 ?"],
  ["emtb_specialized", "gen. 2 (2019–2021)", "s5600-6200 ś7000-7800 d7700-8600 p8700-10000 ?"],
  ["emtb_specialized", "gen. 1 (2020–2023), silnik SL 1.1, 320 Wh", "s5500-6200 ś6400-7200 d6700-7600"],
  ["emtb_cube", "2020–2022, bateria 625 Wh", "s5700-6400 ś6200-6900 d6900-7700 p7800-8800 ?"],
  ["emtb_cube", "2022–2024, bateria 750 Wh (Smart System)", "s7900-8700 ś8200-9000 d8600-9500 p9700-11200 ?"],
];
const zl = (x) => x < 10000 ? String(x) : `${Math.floor(x / 1000)} ${String(x % 1000).padStart(3, "0")}`;
const eur = (x) => Math.floor(x / 4.35 / 10 + 0.5) * 10;
const POLKA = { s: "słaba", ś: "średnia", d: "dobra", p: "premium" };

await test(`Cennik: ${CENNIK.length} wierszy — ceny, euro, kolejność półek i dopisek [niska pewność]`, () => {
  assert.equal(CENNIK.length, 76);
  for (const [id, start, bands] of CENNIK) {
    const want = bands.replace(" ?", "").split(" ").map(b => { const [, p, lo, hi] = b.match(/^(.)(\d+)-(\d+)$/); return [POLKA[p], +lo, +hi]; });
    const rows = KB.chunks[id].text.split("\n").filter(l => l.startsWith(`- ${start} |`) && want.every(([, lo, hi]) => l.includes(`${zl(lo)}–${zl(hi)} zł`)));
    assert.equal(rows.length, 1, `${id}: ${start}`);
    const row = rows[0];
    let last = [0, 0];
    for (const [p, lo, hi] of want) {
      assert.match(row, new RegExp(`${p} \\([^)]+\\) ${zl(lo)}–${zl(hi)} zł \\(≈${eur(lo)}–${eur(hi)} €\\)`), `${id}: ${start} — ${p}`);
      assert.ok(lo < hi && lo >= last[0] && hi >= last[1], `półki rosną: ${id} ${start} ${p}`); last = [lo, hi];
    }
    assert.equal((row.match(/(słaba|średnia|dobra|premium) \(/g) || []).length, want.length, `bez dodatkowych półek: ${start}`);
    assert.equal(row.includes("[niska pewność]"), bands.endsWith("?"), `pewność: ${id} ${start}`);
  }
});

await test("Baza: przy każdym paśmie zł zgadza się z euro (4,35)", () => {
  const num = (x) => Number(x.replace(/\s/g, ""));
  let n = 0;
  for (const [id, t] of [["core", KB.core], ...Object.entries(KB.chunks).map(([k, c]) => [k, c.text])])
    for (const m of t.matchAll(/(\d+(?: \d{3})?)–(\d+(?: \d{3})?) zł \(≈(\d+)–(\d+) €\)/g)) {
      n++;
      assert.ok(Math.abs(num(m[1]) / 4.35 - num(m[3])) <= 12 && Math.abs(num(m[2]) / 4.35 - num(m[4])) <= 12, `${id}: ${m[0]}`);
    }
  assert.ok(n > 350, `sprawdzone pasma: ${n}`);
});

await test("Ogólna baza: trzy poprawione kategorie, jedna zasada XS / XXL, luzy nie odrzucają, ostatnie sprzedaże, zasady półek", () => {
  const c = KB.core;
  assert.equal(KB.version, "12.2026-3");
  for (const x of ["marki BEZ własnego wpisu w bazie (Orbea Occam, Scott Genius", "2021+: 4000–5000 zł (≈920–1150 €)", 'karbon 27,5", 2017–2020 | sprzedaż PL 6500–8000 zł', "320–430 Wh), 2020–2023 | sprzedaż PL 6000–7500 zł",
    "(np. Bergamont Straitline) 3000–3800 zł", "Commencal Clash 9000 zł", "Trek Ticket 5800, 5900 i 6100 zł", "zwykły Canyon Stitched 4000 zł (kilka sztuk)", "ROZMIAR XXL I XS", "luzy w zawieszeniu i wgniecenia ramy → NIE odrzucaj",
    "PÓŁKI CENOWE — modele z cenami słaba / średnia / dobra / premium", "Aluminiowego nigdy nie przesuwaj na półkę wersji karbonowej", "pierwsza analiza: średnia, weryfikacja: słaba"]) assert.ok(c.includes(x), x);
  for (const gone of ["schodzą wolniej: ok. −5%", "luzy w zawieszeniu, niesprawny silnik) → niepewne", "8500–11 000 zł (≈1950–2530 €) [niska pewność]\n- e-HARDTAIL", "Dartmoor Blackbird, GT Force"]) assert.ok(!c.includes(gone), `usunięte: ${gone}`);
  // kategorie, które się sprawdziły, zostają
  for (const x of ["2017–2020: sprzedaż PL 3800–5300 zł", "2021+: sprzedaż PL 7000–9500 zł", "2017–2020: sprzedaż PL 7000–9000 zł", '29" / mullet, 2019+ | sprzedaż PL 7000–10 000 zł']) assert.ok(c.includes(x), x);
});

await test("Lista Luki: nowe ceny marek i modeli bez wpisu", () => {
  const t = (id) => KB.chunks[id].text;
  for (const [id, x] of [["cube", "Pro / SL 2022–2025 | sprzedaż PL 5000–5800 zł"], ["specialized", "Specialized Status 140 / 160"], ["specialized", "- od 2021 | sprzedaż PL 5000–5700 zł"], ["gt", "od 2018 | sprzedaż PL: alu 4300–5000 zł (≈990–1150 €), karbon 5500–6400 zł"],
    ["nukeproof", 'Mega 275 alu (2017–2019, 27,5") | sprzedaż PL 2700–3000 zł'], ["nukeproof", "Mega 297 (od 2022, mullet) | sprzedaż PL 6300–7200 zł"], ["nukeproof", "Dissent 297 (DH, mullet) | sprzedaż PL 6600–7600 zł"],
    ["rocky_mountain", "BEZ silnika (2018–2021) | sprzedaż PL: alu 3800–4500 zł"], ["emtb_trek", "- 2021–2023, Bosch CX gen. 4, 625 Wh | sprzedaż PL 6000–7500 zł"], ["emtb_trek", "nigdy nie jest wart więcej niż Rail 5"],
    ["emtb_core", "„[słabe dopasowanie]” w katalogu = cena niepewna"], ["emtb_core", "320–430 Wh; Fox Rhythm/Performance | 2020–2023: 6000–7500 zł"], ["commencal", "V5 (od 2023, nowa rama) | ok. 11 500–13 000 zł"]]) assert.ok(t(id).includes(x), `${id}: ${x}`);
  assert.ok(!t("commencal").includes("Supreme DH Essential (V5)"), "Supreme 2022 to jeszcze V4");
});

await test("e-MTB: jedna cena na rower — ceny tylko w katalogu, reszta katalogu −7,5%, e-hardtaile ucięte do pasma (v6.59)", () => {
  const t = (id) => KB.chunks[id].text;
  for (const id of ["canyon", "trek", "specialized", "cube", "giant", "focus", "commencal", "santa_cruz", "yt"])
    assert.ok(!t(id).split("\n").some(l => /sprzedaż PL/.test(l) && /\bWh\b|Bosch|Shimano E|EP8|SyncDrive|Brose/.test(l)), `wpis marki bez cen e-MTB: ${id}`);
  for (const [id, x] of [["emtb_focus", "2021 6.8 Nine / Bosch | AL; Bosch CX gen.4 (BES2), 75/85 Nm; 625 Wh; Fox 34 Rhythm; damper Fox DPS; XT / SLX 12 | sprzedaż PL ~7 200 zł (widełki 6 300–8 100 zł) ≈1660 € (≈1450–1860 €)"],
    ["emtb_trek", "- 2018–2019 (np. Powerfly 5) | AL; Bosch CX gen.2, 75 Nm; 500 Wh; RS Judy Silver Air; Deore 10 | sprzedaż PL ~2 600 zł"], ["emtb_cube", "- 2020 | AL; Bosch CX gen.4 (BES2), 75/85 Nm; 500 Wh; Suntour XCM34, sprężyna; Deore | sprzedaż PL ~4 200 zł"],
    ["emtb_specialized", "Levo HT (hardtail"], ["emtb_specialized", "Kenevo SL, 2022–2023"], ["emtb_focus", "Thron² 6.7 / 6.8 / 6.9 (2020–2024)"], ["emtb_giant", "Stance E+ 1 / E+ 2 / bez podanej wersji | SyncDrive Sport"], ["emtb_giant", "Stance E+ 0 Pro / E+ 1 Pro | SyncDrive Pro"], ["emtb_cube", "Stereo Hybrid ONE44 / ONE77 (2025+"]]) assert.ok(t(id).includes(x), `${id}: ${x}`);
  assert.ok(!/Rail — e-MTB[\s\S]*profil: 5: 625 Wh/.test(t("emtb_trek")), "dawne wiersze Raila usunięte");
  assert.ok(t("ghost").includes("E-Riot Essential") && t("rocky_mountain").includes("Powerplay Alloy"), "marki bez katalogu e-MTB zachowują swoje ceny");
});

// ── 2. Rozpoznawanie e-MTB ──
await test("Rozpoznawanie e-MTB: Jam², Sam², Thron², Neuron ON, Render, E-Riot i silnik dopiero w opisie → katalog e-MTB; rowery bez silnika — nie", () => {
  const code = src.slice(src.indexOf("const KB = {"), src.indexOf("const kbChunksText")) + src.match(/const EMOTOR_TEXT_RE = .*\n/)[0];
  const pick = new Function(`${code}\nreturn selectKbChunkIds;`)();
  for (const [title, desc, want] of [["Focus Jam² 6.8 Nine 2021", "", "emtb_focus"], ["Focus JAM2 6.8", "", "emtb_focus"], ["Focus Sam² 6.9", "", "emtb_focus"], ["Focus Thron² 6.8 EQP", "", "emtb_focus"], ["Canyon Neuron ON 7 2021", "", "emtb_canyon"],
    ["Radon Render 9.0", "", "emtb_core"], ["Ghost E-Riot Trail", "", "emtb_core"], ["Cube Stereo 140 HPC Race", "Bosch Performance CX Motor, 625 Wh Akku, 1200 km", "emtb_cube"], ["Specialized Comp Carbon Fully", "Turbo mit 700Wh Akku", "emtb_specialized"]]) {
    const ids = pick([title, "", desc.slice(0, 600)], "full", desc);
    assert.ok(ids.includes(want) && ids.includes("emtb_core"), `${title}: ${ids}`);
  }
  for (const [title, desc] of [["Focus Jam 6.8 Nine 2022", "Top Zustand"], ["Focus Sam 2.0 C", ""], ["Canyon Spectral 29 AL 6", "Verkaufe wegen Umstieg auf ein E-Bike"], ["YT Izzo Core 2", "Kein E-Bike!"], ["Ghost Riot AM", ""]])
    assert.ok(!pick([title, "", desc], "full", desc).some(id => id.startsWith("emtb_")), `bez katalogu e-MTB: ${title}`);
});

// ── 3. Polecenia ──
await test("Polecenie: analiza i weryfikacja dostają zasady półek; weryfikacja sprawdza półkę; ściąga Clash", async () => {
  const C = { id: "5700000011", title: "Commencal Clash Essential 2021", price: 900 };
  await twoPhase({ cards: [C], world: { ai: (b) => b.action ? {} : ofTitle(b, C.title) ? geminiResp(analysisJson({ cena_zakupu_eur: 900, szacowana_sprzedaz_eur: 1500, przewidywany_zysk: 530, decyzja: "tak" })) : NO() } }, async (app) => {
    await app.waitUntil(() => genReqs(app.st).some(b => isVer(b) && ofTitle(b, C.title)), 30000, "weryfikacja");
    const mine = genReqs(app.st).filter(b => ofTitle(b, C.title)), first = promptOf(mine.find(b => !isVer(b))), ver = promptOf(mine.find(isVer));
    for (const p of [first, ver]) {
      assert.ok(p.includes("PÓŁKI CENOWE — modele z cenami") && p.includes("najpierw wybierz generację i półkę według zasad PÓŁKI CENOWE"), "zasady półek");
      assert.ok(p.includes("- V2 (od 2021, nowa rama — wygląda prawie tak samo) | sprzedaż PL: słaba (Origin / Ride) 5600–6200 zł"), "wiersz Clash V2");
    }
    assert.ok(ver.includes("i półkę cenową (zasady PÓŁKI CENOWE; półki nie da się ustalić → słaba)"));
    assert.ok(ver.includes("ŚCIĄGA GENERACJI — Commencal Clash") && !first.includes("ŚCIĄGA GENERACJI — "), "ściąga tylko w weryfikacji");
  });
});

// ── 4. Weryfikacja przez klucz Anthropic: Haiku 5.5, extra high ──
const RM = (ver = "claude-haiku-5-5") => ({ apiduck: { an: "", ver: "" }, cheapdev: { an: "gpt-6.1-terra", ver: "gpt-6.2-sol" }, anthropic: { an: "claude-haiku-5-5", ver }, freemodel: { an: "", ver: "" } });
const RELAY = { geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test", cheapdevKey: "cd-test", relayModels: RM(), relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"] };
const okAi = (b) => b.action ? {} : geminiResp(analysisJson());
const T = { id: "5700000021", title: "Canyon Torque CF Xhigh", price: 900 };

await test("Klucz Anthropic pierwszy: analiza Haiku jak dotąd, weryfikacja Haiku „extra high” z limitem 64 000 tokenów; widać to w logu", async () => {
  await twoPhase({ cards: [T], cfg: { ...RELAY, relayOrder: ["anthropic", "cheapdev", "apiduck", "freemodel"] }, world: { ai: okAi } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const g = genReqs(app.st).filter(b => ofTitle(b, T.title)), an = g.filter(b => !isVer(b)), ver = g.filter(isVer);
    assert.deepEqual(ver.map(hop), ["anthropic:claude-haiku-5-5"]);
    assert.equal(ver[0].generationConfig.claudeEffort, "xhigh"); assert.equal(ver[0].generationConfig.maxOutputTokens, 64000);
    assert.ok(an.every(b => ["low", "medium", "high"].includes(b.generationConfig.claudeEffort)), "analiza bez extra high");
    await app.waitLog(/🕵️ Weryfikacja okazji — adwokat diabła \(claude-haiku-5-5, myślenie extra high/);
    await app.waitLog(/💲 claude-haiku-5-5 \(extra high\) \[weryfikacja\]/);
  });
});

await test("CheapDev pierwszy: weryfikuje Sol na „high”; po awarii CheapDev — Haiku „extra high” przez klucz Anthropic", async () => {
  await twoPhase({ cards: [T], cfg: RELAY, world: { ai: okAi } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const ver = genReqs(app.st).filter(isVer);
    assert.deepEqual(ver.map(hop), ["cheapdev:gpt-6.2-sol"]); assert.equal(ver[0].generationConfig.reasoningEffort, "high");
    await app.waitLog(/adwokat diabła \(gpt-6\.2-sol, myślenie high/);
  });
  await twoPhase({ cards: [T], cfg: RELAY, world: { ai: (b) => b.action ? {} : routeOf(b) === "cheapdev" ? { __status: 503, __json: { error: { message: "CheapDev HTTP 503 service unavailable", code: 503 } } } : geminiResp(analysisJson()) } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    const ver = genReqs(app.st).filter(isVer).filter(b => routeOf(b) === "anthropic");
    assert.deepEqual(ver.map(b => [b.model, b.generationConfig.claudeEffort]), [["claude-haiku-5-5", "xhigh"]]);
  });
});

await test("Haiku przez pośrednika i Sonnet przez klucz Anthropic zostają na „high”", async () => {
  for (const [cfg, want] of [
    [{ relayModels: { ...RM(), cheapdev: { an: "gpt-6.1-terra", ver: "claude-haiku-5-5" } } }, "cheapdev:claude-haiku-5-5"],
    [{ relayModels: RM("claude-sonnet-5-5"), relayOrder: ["anthropic", "cheapdev", "apiduck", "freemodel"] }, "anthropic:claude-sonnet-5-5"]]) {
    await twoPhase({ cards: [T], cfg: { ...RELAY, ...cfg }, world: { ai: okAi } }, async (app) => {
      await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
      const ver = genReqs(app.st).filter(isVer);
      assert.deepEqual(ver.map(hop), [want]); assert.equal(ver[0].generationConfig.claudeEffort, "high");
    });
  }
});

await test("Ustawienia: wiersz „Klucz Anthropic” raz przestawiony na Haiku (także z „nie używaj”), późniejszy wybór zostaje; dopisek „extra high” tylko tam", async () => {
  for (const [flag, before, want] of [[undefined, "claude-sonnet-5-5", "claude-haiku-5-5"], [undefined, "", "claude-haiku-5-5"], [true, "claude-sonnet-5-5", "claude-sonnet-5-5"]]) {
    const app = await openApp({ cfg: { ...RELAY, relayModels: RM(before), verV657: flag }, world: { search: () => [], ai: () => ({}) } });
    try {
      if (!flag) await app.waitLog(before ? /⚙️ Ustawienia po aktualizacji do v6\.\d+: weryfikacja przez klucz Anthropic na Haiku 5\.5 z myśleniem extra high \(było Sonnet 5\.5\)/ : /na Haiku 5\.5 z myśleniem extra high \(było „nie używaj”\)/, 5000);
      else assert.equal(await app.countLogs(/⚙️ Ustawienia po aktualizacji/), 0);
      const c = JSON.parse(await app.ls("ddf_cfg"));
      if (!flag) { assert.equal(c.verV657, true); assert.equal(c.relayModels.anthropic.ver, "claude-haiku-5-5"); }
      await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
      const sel = app.page.getByLabel("Klucz Anthropic — weryfikacja");
      assert.equal(await sel.inputValue(), want);
      assert.deepEqual(await sel.locator("option").allInnerTexts(), ["— nie używaj —", "Haiku 5.5 · extra high", "Sonnet 5.5"]);
      assert.ok(!(await app.page.getByLabel("Klucz Anthropic — analiza").locator("option").allInnerTexts()).some(x => /extra high/.test(x)));
      assert.ok(!(await app.page.getByLabel("CheapDev — weryfikacja").locator("option").allInnerTexts()).some(x => /extra high/.test(x)));
      assert.equal(await app.page.getByLabel("CheapDev — weryfikacja").inputValue(), "gpt-6.2-sol", "inni dostawcy bez zmian");
      assert.equal(await app.page.getByLabel("Klucz Anthropic — analiza").inputValue(), "claude-haiku-5-5");
    } finally { await app.close(); }
  }
});

await test("Koszt: polecenie Haiku ponad 100 tys. tokenów liczone po 5× wyższej stawce, krótsze jak dotąd", async () => {
  const usage = (n) => ({ promptTokenCount: n, cachedContentTokenCount: 0, cacheWriteTokenCount: 0, candidatesTokenCount: 10000, thoughtsTokenCount: 0 });
  await twoPhase({ cards: [T], cfg: { ...RELAY, relayOrder: ["anthropic", "cheapdev", "apiduck", "freemodel"] }, world: { ai: (b) => b.action ? {} : { ...geminiResp(analysisJson()), usageMetadata: usage(isVer(b) ? 120000 : 90000) } } }, async (app) => {
    // 90 000 × 0,10 $ + 10 000 × 0,50 $ = 0,014 $ = 5,32 gr; 120 000 × 0,50 $ + 10 000 × 2,50 $ = 0,085 $ = 32,30 gr
    await app.waitLog(/\[weryfikacja\]: wejście 120000 tok.*→ 32\.30 gr/, 30000);
    await app.waitLog(/\[analiza\]: wejście 90000 tok.*→ 5\.32 gr/, 5000);
  });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
