import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.60 (decyzje właściciela 23.12.2026), v6.89 (Qwen zniknął z CheapDev): weryfikacja okazji przez CheapDev na Helium, po 180 s bez odpowiedzi (albo po błędzie) ta sama
// oferta idzie do Sola u tego samego dostawcy; czas każdej weryfikacji w dzienniku; osobne pytanie do AI o tylny amortyzator (hardtaile).
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const genReqs = (st) => st.aiReqs.filter(b => !b.action);
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const routeOf = (b) => b.relay || (b.provider === "cheapdev-openai" ? "cheapdev" : b.provider === "freemodel-gpt" ? "freemodel" : "anthropic");
const hop = (b) => `${routeOf(b)}:${b.model}`;
const deals = (st) => st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const HEL = "gemini-4-helium", QWEN = "qwen3.8-max", SOL = "gpt-6.2-sol", DS = "deepseek-v4.1-flash";
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "6000000001", title: "Canyon Torque AL alt", price: 1000 };
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const YES = (o) => geminiResp(analysisJson(o));
const RM = (ver = HEL) => ({ apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver }, anthropic: { an: "claude-haiku-5-5", ver: "claude-haiku-5-5" }, freemodel: { an: "", ver: "" } });
const RELAY = { geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test", cheapdevKey: "cd-test", relayModels: RM(), relayOrder: ["cheapdev", "anthropic", "apiduck", "freemodel"] };
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const twoPhase = async ({ cards, cfg = {}, world = {}, testCfg }, check) => {
  let phase = 1;
  const app = await openApp({ cfg: { excludeElektryk: false, nightCheckEnabled: false, profitTiers: [35, 35, 35, 35], nearWebhook: "https://discord.com/api/webhooks/3/z", ...cfg },
    world: { detail: () => ({ desc: GOOD, images: 3 }), ...world, ai: (b) => b.action ? {} : ofTitle(b, A.title) ? NO() : world.ai(b), search: (k) => k === "torque" ? (phase >= 2 ? [A, ...cards] : [A]) : [] } });
  if (testCfg) await app.page.evaluate((t) => { window.__DDF_TEST = t; }, testCfg);
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); }
  finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};
const resOf = async (app, id) => {
  await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === id), 40000, "wynik analizy");
  await app.waitQueueEmpty();
  return JSON.parse(await app.ls("ddf_results")).find(x => x.listing.listingId === id).analysis;
};
const T = (n, extra = {}) => ({ id: `600000002${n}`, title: `Canyon Torque CF Qw${n}`, price: 900, ...extra });

// ── 1. Kolejka: Helium → Sol (ten sam dostawca) → następni dostawcy ──
await test("Helium odpowiada: weryfikacja jednym zapytaniem na „high”; czas w dzienniku, w koszcie i na liście dostawców", async () => {
  await twoPhase({ cards: [T(1)], cfg: RELAY, world: { ai: () => YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const g = genReqs(app.st).filter(b => ofTitle(b, T(1).title)), ver = g.filter(isVer);
    assert.deepEqual(ver.map(hop), [`cheapdev:${HEL}`]);
    assert.equal(ver[0].provider, "cheapdev-openai");
    assert.equal(ver[0].generationConfig.reasoningEffort, "high"); assert.equal(ver[0].generationConfig.maxOutputTokens, 32000);
    assert.ok(g.filter(b => !isVer(b)).every(b => b.model === DS), "analiza dalej DeepSeekiem");
    await app.waitLog(/🕵️ Weryfikacja okazji — adwokat diabła \(gemini-4-helium, myślenie high/);
    await app.waitLog(/💲 gemini-4-helium przez CheapDev \[weryfikacja\]: wejście 9000 tok.*, czas \d+ s → 11\.78 gr/); // (9000 + 800) × 3,16 $ / mln = 0,031 $ = 11,78 gr
    await app.waitLog(/⏱ Weryfikacja: Gemini 4 Helium przez CheapDev — odpowiedź po \d+ s/);
    assert.ok(JSON.parse(await app.ls("ddf_events")).some(e => /^⏱ Weryfikacja: Gemini 4 Helium/.test(e.msg)), "zostaje w dzienniku po odświeżeniu");
  });
});

await test("Helium milczy → po limicie czasu ta sama oferta idzie do Sola przez CheapDev; po 2. razie z rzędu przez 10 min od razu Sol, DeepSeek działa dalej", async () => {
  await twoPhase({ cards: [T(1), T(2), T(3)], cfg: RELAY, testCfg: { aiTimeoutMs: 1200 },
    world: { ai: (b) => b.model === HEL ? { __delay: 2500, __json: YES() } : YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 3, 60000, "trzy okazje");
    const reqs = genReqs(app.st).filter(b => !ofTitle(b, A.title));
    assert.deepEqual(reqs.filter(isVer).map(hop), [`cheapdev:${HEL}`, `cheapdev:${SOL}`, `cheapdev:${HEL}`, `cheapdev:${SOL}`, `cheapdev:${SOL}`]);
    assert.ok(reqs.filter(b => !isVer(b)).every(b => hop(b) === `cheapdev:${DS}`), "CheapDev bez przerwy dla analizy");
    await app.waitLog(/⚠️ CheapDev \(gemini-4-helium\) nie odpowiedział \(signal timed out po \d+ s\) — ponawiam gpt-6\.2-sol przez CheapDev/);
    assert.equal(await app.countLogs(/⏸ CheapDev: model gemini-4-helium 2 razy z rzędu nie odpowiedział w czasie/), 1);
    await app.waitLog(/⏱ Weryfikacja: GPT-6\.2 Sol przez CheapDev/);
  });
});

await test("Limit dla Heliuma to 180 s, a Sol i pozostali mają swoje dotychczasowe limity", async () => {
  await twoPhase({ cards: [T(1)], cfg: RELAY, world: { ai: (b) => b.model === HEL ? { __status: 404, __json: { error: { message: "CheapDev HTTP 404 model_not_found: нет модели", code: 404 } } } : YES() } }, async (app) => {
    await app.page.evaluate(() => { window.__timeouts = []; const t = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => { window.__timeouts.push(ms); return t(ms); }; });
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), [`cheapdev:${HEL}`, `cheapdev:${SOL}`], "inny błąd niż awaria → też od razu Sol");
    const ts = await app.page.evaluate(() => window.__timeouts);
    if (ts.length) assert.ok(ts.includes(180000), `limity: ${ts}`);
  });
});

await test("Awaria tylko Heliuma (503) → Sol przez CheapDev bez przerwy dla całego dostawcy; awaria obu → Haiku przez klucz Anthropic i przerwa dla CheapDev", async () => {
  const E503 = { __status: 503, __json: { error: { message: "CheapDev HTTP 503 service unavailable", code: 503 } } };
  await twoPhase({ cards: [T(1), T(2)], cfg: RELAY, world: { ai: (b) => b.model === HEL ? E503 : YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 2, 40000, "dwie okazje");
    const reqs = genReqs(app.st).filter(b => !ofTitle(b, A.title));
    assert.deepEqual(reqs.filter(isVer).map(hop), [`cheapdev:${HEL}`, `cheapdev:${SOL}`, `cheapdev:${SOL}`], "drugi raz od razu Sol");
    assert.ok(reqs.filter(b => !isVer(b)).every(b => hop(b) === `cheapdev:${DS}`));
    await app.waitLog(/⏸ CheapDev: model gemini-4-helium ma awarię — przez 10 min weryfikuje od razu gpt-6\.2-sol/);
    assert.equal(await app.countLogs(/⏸ CheapDev (nie odpowiada w czasie|ma awarię)/), 0);
  });
  await twoPhase({ cards: [T(1)], cfg: RELAY, world: { ai: (b) => [HEL, SOL].includes(b.model) ? E503 : YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), [`cheapdev:${HEL}`, `cheapdev:${SOL}`, "anthropic:claude-haiku-5-5"]);
    await app.waitLog(/⏸ CheapDev ma awarię/);
  });
});

await test("Brak salda w CheapDev (402) → Sol z tego samego salda pominięty, od razu następny dostawca", async () => {
  await twoPhase({ cards: [T(1)], cfg: RELAY, world: { ai: (b) => b.model === HEL ? { __status: 402, __json: { error: { message: "CheapDev HTTP 402 insufficient_balance: недостаточно", code: 402 } } } : YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), [`cheapdev:${HEL}`, "anthropic:claude-haiku-5-5"]);
    await app.waitLog(/💸 CheapDev: brak salda/);
  });
});

// ── 2. Ustawienia ──
await test("Ustawienia: zapisany Qwen (v6.89: nie ma go już w CheapDev) raz przestawiony na Sola w weryfikacji i DeepSeeka w analizie; inne wybory zostają; na listach go nie ma", async () => {
  for (const [an, before, want, said] of [[DS, QWEN, SOL, /⚙️ Ustawienia po aktualizacji do v6\.\d+: weryfikacja przez CheapDev na GPT-6\.2 Sol, bo Qwen3\.8 Max już tam nie ma\. Możesz to zmienić/],
    [QWEN, HEL, HEL, /⚙️ Ustawienia po aktualizacji do v6\.\d+: analiza przez CheapDev na DeepSeek V4\.1 Flash, bo Qwen3\.8 Max już tam nie ma\./], [DS, SOL, SOL], [DS, HEL, HEL], [DS, "claude-haiku-5-5", "claude-haiku-5-5"], [DS, "", ""]]) {
    for (const flag of [undefined, true]) {
      const app = await openApp({ cfg: { ...RELAY, relayModels: { ...RM(before), cheapdev: { an, ver: before } }, verV660: flag }, world: { search: () => [], ai: () => ({}) } });
      try {
        if (said) { await app.waitLog(said, 5000); const c = JSON.parse(await app.ls("ddf_cfg")); assert.deepEqual(c.relayModels.cheapdev, { an: DS, ver: want }); assert.equal(c.verV660, true); }
        else assert.equal(await app.countLogs(/⚙️ Ustawienia po aktualizacji/), 0, `bez wpisu: ${flag} ${before}`);
        await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
        const sel = app.page.getByLabel("CheapDev — weryfikacja"), opts = await sel.locator("option").allInnerTexts(), ans = app.page.getByLabel("CheapDev — analiza");
        assert.equal(await sel.inputValue(), want); assert.equal(await ans.inputValue(), DS);
        assert.ok(opts.includes("Gemini 4 Helium · zapas Sol") && opts.includes("GPT-6.2 Sol"), opts.join("|"));
        assert.ok(![...opts, ...await ans.locator("option").allInnerTexts()].some(x => /Qwen/.test(x)), "Qwena nie da się wybrać");
      } finally { await app.close(); }
    }
  }
});

await test("Wybrany ręcznie Sol działa jak dotąd: bez zapasu u tego samego dostawcy, przy awarii Haiku", async () => {
  await twoPhase({ cards: [T(1)], cfg: { ...RELAY, relayModels: RM(SOL) }, world: { ai: (b) => b.model === SOL ? { __status: 503, __json: { error: { message: "CheapDev HTTP 503", code: 503 } } } : YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 40000, "okazja");
    assert.deepEqual(genReqs(app.st).filter(isVer).map(hop), [`cheapdev:${SOL}`, "anthropic:claude-haiku-5-5"]);
  });
});

// ── 3. Tylny amortyzator ──
const EF = { rocznik: 2021, rocznik_zrodlo: "podany", e_bike: true, sprzedawca: "prywatny", stan: "uzywany", cena_nowego_eur: null, kompletny_rower: true };
const EB = "Verkaufe mein E-Bike mit 29 Zoll Bereifung, 188 km, Rahmen und Lack wie neu, Größe S, Ladegerät inklusive. Abholung in Berlin.";
const LEVO = { id: "6000000031", title: "Specialized Turbo Levo Torque Test", price: 700 };
const eb = (o = {}) => YES({ typ_roweru: "elektryk_gorski", hardtail: false, cena_zakupu_eur: 700, szacowana_sprzedaz_eur: 1290, przewidywany_zysk: 520, fakty: EF, ...o });
const GDZIE_NIE = { jest: "nie", gdzie: "zdj. 1: rurki przyspawane do rury podsiodłowej" }, GDZIE_TAK = { jest: "tak", gdzie: "zdj. 2: pod rurą górną, napis RockShox" };

await test("e-MTB: pole „hardtail” = false, ale AI nie widzi amortyzatora → e-hardtail: wycena najwyżej 1030 €, „nie”, nic na Discordzie", async () => {
  await twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB, images: 3 }), ai: (b) => eb(isVer(b) ? { tylny_amortyzator: GDZIE_NIE } : { tylny_amortyzator: GDZIE_TAK }) } }, async (app) => {
    const r = await resOf(app, LEVO.id);
    assert.equal(r.hardtail, true); assert.equal(r.szacowana_sprzedaz_eur, 1030); assert.equal(r.decyzja, "nie");
    await app.waitLog(/ℹ️ e-MTB: Gemini nie widzi tylnego amortyzatora \(zdj\. 1: rurki przyspawane do rury podsiodłowej\) — liczę jak e-hardtail/);
    assert.equal(app.st.discord.filter(d => JSON.stringify(d.payload).includes(LEVO.title)).length, 0);
  });
});

await test("e-MTB: „nie” tylko w pierwszej analizie → rozstrzyga weryfikacja (widzi amortyzator → okazja; nie udała się → „niepewne” z ostrzeżeniem); bez „na granicy”", async () => {
  const run = (first, ver, check) => twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB, images: 3 }), ai: (b) => isVer(b) ? ver : eb({ tylny_amortyzator: GDZIE_NIE, ...first }) } }, check);
  await run({}, eb({ tylny_amortyzator: GDZIE_TAK }), async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.ok(promptOf(genReqs(app.st).find(isVer)).includes("2a. TYLNY AMORTYZATOR — wcześniejsza analiza go NIE widzi (zdj. 1: rurki przyspawane do rury podsiodłowej) — rozstrzygnij."));
    await app.waitLog(/ℹ️ e-MTB: DeepSeek nie widzi tylnego amortyzatora .* — możliwy e-hardtail, rozstrzygnie weryfikacja/);
    assert.ok(!JSON.stringify(deals(app.st)[0].payload).includes("nie widać tylnego amortyzatora"));
  });
  await run({}, geminiResp("to nie jest JSON"), async (app) => {
    const r = await resOf(app, LEVO.id);
    assert.equal(r.decyzja, "niepewne"); assert.match(r.krotki_opis, /NIEZWERYFIKOWANA/);
    assert.match(r.ostrzezenia, /^nie widać tylnego amortyzatora — sprawdź, czy to nie hardtail/);
  });
  // AI sama zaznaczyła hardtaila → jak dotąd od razu e-hardtail, bez weryfikacji
  await run({ hardtail: true }, eb({ tylny_amortyzator: GDZIE_TAK }), async (app) => {
    const r = await resOf(app, LEVO.id);
    assert.equal(r.hardtail, true); assert.equal(r.decyzja, "nie"); assert.equal(genReqs(app.st).filter(isVer).length, 0);
  });
  // zysk tuż pod progiem → bez hardtaila poszłoby „na granicy”
  for (const [shock, n] of [[GDZIE_NIE, 0], [GDZIE_TAK, 1]]) await run({ decyzja: "nie", szacowana_sprzedaz_eur: 980, przewidywany_zysk: 210, tylny_amortyzator: shock }, eb(), async (app) => {
    assert.equal((await resOf(app, LEVO.id)).decyzja, "nie");
    await app.waitUntil(() => app.st.discord.filter(d => /NA GRANICY/i.test(JSON.stringify(d.payload)) && JSON.stringify(d.payload).includes(LEVO.title)).length === n, 8000, `na granicy: ${n}`);
  });
});

await test("e-MTB: amortyzator wskazany na zdjęciu → okazja bez ostrzeżenia; „nie widać” (albo „tak” bez wskazania miejsca) → okazja z ostrzeżeniem o hardtailu", async () => {
  for (const [shock, warn] of [[GDZIE_TAK, false], [{ jest: "nie_widac", gdzie: null }, true], [{ jest: "tak", gdzie: "" }, true], [undefined, false]]) {
    await twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB, images: 3 }), ai: () => eb({ tylny_amortyzator: shock }) } }, async (app) => {
      await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
      const f = Object.fromEntries(deals(app.st)[0].payload.embeds[0].fields.map(x => [x.name, x.value]));
      assert.equal(/nie widać tylnego amortyzatora — sprawdź, czy to nie hardtail/.test(f["⚠️ Do sprawdzenia"] || ""), warn, JSON.stringify(shock));
    });
  }
  // w tekście „Fully” → bez ostrzeżenia, choć zdjęcia nic nie pokazują
  await twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB + " Fully mit 150 mm.", images: 3 }), ai: () => eb({ tylny_amortyzator: { jest: "nie_widac", gdzie: null } }) } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.ok(!JSON.stringify(deals(app.st)[0].payload).includes("nie widać tylnego amortyzatora"));
  });
});

await test("e-MTB: wskazany amortyzator ma pierwszeństwo przed luźną uwagą AI, ale nie przed nazwą samego hardtaila; gdy odpowiada zapasowy Sol, log podaje jego", async () => {
  for (const [title, o, ht] of [[LEVO.title, { tylny_amortyzator: GDZIE_TAK, ostrzezenia: "możliwe, że to e-hardtail" }, false], [LEVO.title, { tylny_amortyzator: { jest: "nie_widac" }, ostrzezenia: "możliwe, że to e-hardtail" }, true],
    ["Cube Reaction Hybrid Torque 750", { tylny_amortyzator: GDZIE_TAK }, true]]) {
    await twoPhase({ cards: [{ ...LEVO, title }], cfg: RELAY, world: { detail: () => ({ desc: EB, images: 3 }), ai: () => eb(o) } }, async (app) => { assert.equal((await resOf(app, LEVO.id)).hardtail, ht, `${title} ${JSON.stringify(o)}`); });
  }
  await twoPhase({ cards: [LEVO], cfg: RELAY, testCfg: { aiTimeoutMs: 1200 }, world: { detail: () => ({ desc: EB, images: 3 }), ai: (b) => b.model === HEL ? { __delay: 2500, __json: eb() } : eb(isVer(b) ? { tylny_amortyzator: GDZIE_NIE } : {}) } }, async (app) => {
    assert.equal((await resOf(app, LEVO.id)).hardtail, true);
    assert.ok(promptOf(genReqs(app.st).find(isVer)).includes("Nie ma go → to hardtail: e-MTB wyceń z pasma e-hardtaili."));
    await app.waitLog(/ℹ️ e-MTB: GPT nie widzi tylnego amortyzatora/);
  });
});

await test("Full bez silnika: pierwsza analiza nie widzi amortyzatora → rozstrzyga weryfikacja (tak → okazja, nie → odrzucony jako hardtail); bez „na granicy”", async () => {
  const E = { id: "6000000051", title: "Specialized Epic Torque Test", price: 900 }; // Epic ma też wersję hardtail
  const run = (verShock, check, first = {}) => twoPhase({ cards: [E], cfg: RELAY, world: { ai: (b) => YES(isVer(b) ? { tylny_amortyzator: verShock } : { tylny_amortyzator: GDZIE_NIE, ...first }) } }, check);
  await run(GDZIE_TAK, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    const v = promptOf(genReqs(app.st).find(isVer));
    assert.ok(v.includes("2a. TYLNY AMORTYZATOR — wcześniejsza analiza go NIE widzi (zdj. 1: rurki przyspawane do rury podsiodłowej) — rozstrzygnij."));
    assert.ok(v.includes('Nie ma go → to hardtail: rower bez silnika odrzuć ("typ_roweru": "inny", decyzja "nie").'));
    await app.waitLog(/ℹ️ DeepSeek nie widzi tylnego amortyzatora .* — możliwy hardtail, rozstrzygnie weryfikacja/);
  });
  await run(GDZIE_NIE, async (app) => {
    const r = await resOf(app, E.id);
    assert.equal(r.decyzja, "nie"); assert.equal(r.typ_roweru, "inny");
    assert.match(r.krotki_opis, /^Hardtail, a nie full — na zdjęciach nie ma tylnego amortyzatora \(zdj\. 1: rurki przyspawane do rury podsiodłowej\) — odrzucone\./);
    assert.equal(app.st.discord.filter(d => JSON.stringify(d.payload).includes(E.title)).length, 0);
  });
  // zysk tuż pod progiem → bez hardtaila poszłoby „na granicy”
  const NEAR = { decyzja: "nie", szacowana_sprzedaz_eur: 1230, przewidywany_zysk: 260 };
  for (const [shock, n] of [[GDZIE_NIE, 0], [GDZIE_TAK, 1]]) await run(GDZIE_TAK, async (app) => {
    const r = await resOf(app, E.id);
    assert.equal(r.decyzja, "nie");
    await app.waitUntil(() => app.st.discord.filter(d => /NA GRANICY/i.test(JSON.stringify(d.payload)) && JSON.stringify(d.payload).includes(E.title)).length === n, 8000, `na granicy: ${n}`);
  }, { ...NEAR, tylny_amortyzator: shock });
});

const isAsk = (b) => promptOf(b).includes("Odpowiedz na jedno pytanie: czy ten rower ma TYLNY AMORTYZATOR (damper)?");
const ASK = (o) => geminiResp(JSON.stringify(o), { imagesAttached: 3 });
const imgsOf = (b) => (b.imageUrls || []).length;

await test("Krótkie pytanie o amortyzator przed weryfikacją Levo: Helium na „low”, najwyżej 8 zdjęć; „nie” + „tak” z weryfikacji → „niepewne”, zgodne „nie” → e-hardtail", async () => {
  const run = (ask, ver, check, images = 12) => twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB, images }), ai: (b) => isAsk(b) ? ask : eb({ tylny_amortyzator: isVer(b) ? ver : GDZIE_TAK }) } }, check);
  await run(ASK(GDZIE_NIE), GDZIE_TAK, async (app) => {
    const r = await resOf(app, LEVO.id), g = genReqs(app.st), q = g.filter(isAsk), v = g.filter(isVer);
    assert.equal(r.decyzja, "niepewne"); assert.equal(r.hardtail, false);
    assert.match(r.krotki_opis, /możliwy hardtail: osobne sprawdzenie zdjęć nie widzi tylnego amortyzatora \(zdj\. 1: rurki przyspawane do rury podsiodłowej\)/);
    assert.deepEqual(q.map(hop), [`cheapdev:${HEL}`]); assert.equal(q[0].generationConfig.reasoningEffort, "low"); assert.equal(imgsOf(q[0]), 8);
    assert.ok(promptOf(q[0]).startsWith("Na zdjęciach (8) jest rower z ogłoszenia.")); assert.ok(!promptOf(q[0]).includes("Levo"), "bez nazwy modelu — żeby nie podpowiadać");
    assert.equal(v.length, 1);
    assert.ok(promptOf(v[0]).includes("2a. TYLNY AMORTYZATOR — osobne sprawdzenie samych zdjęć mówi, że go NIE MA (zdj. 1: rurki przyspawane do rury podsiodłowej) — rozstrzygnij."));
    assert.equal(deals(app.st).length, 0);
    await app.waitLog(/🔩 Tylny amortyzator — krótkie pytanie do Gemini: nie ma \(zdj\. 1/);
    assert.equal(await app.countLogs(/⏱ Weryfikacja:/), 1, "czas tylko dla samej weryfikacji");
  });
  await run(ASK(GDZIE_NIE), GDZIE_NIE, async (app) => { const r = await resOf(app, LEVO.id); assert.equal(r.hardtail, true); assert.equal(r.decyzja, "nie"); assert.equal(app.st.discord.filter(d => JSON.stringify(d.payload).includes(LEVO.title)).length, 0); });
});

await test("Krótkie pytanie: „tak” przy „nie” z weryfikacji → okazja z ostrzeżeniem; brak odpowiedzi, zepsuty JSON albo brak zdjęć → rozstrzyga sama weryfikacja", async () => {
  const run = (ask, ver, check, images = 3) => twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB, images }), ai: (b) => isAsk(b) ? ask : eb({ tylny_amortyzator: isVer(b) ? ver : GDZIE_TAK }) } }, check);
  await run(ASK(GDZIE_TAK), GDZIE_NIE, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.match(JSON.stringify(deals(app.st)[0].payload), /nie widać tylnego amortyzatora — sprawdź, czy to nie hardtail/);
    assert.ok(promptOf(genReqs(app.st).find(isVer)).includes("osobne sprawdzenie samych zdjęć go widzi (zdj. 2: pod rurą górną, napis RockShox) — potwierdź."));
  });
  for (const [ask, images, asks] of [[ASK(GDZIE_TAK), 3, 1], [geminiResp("nie wiem", { imagesAttached: 3 }), 3, 1], [geminiResp(JSON.stringify(GDZIE_NIE), { imagesAttached: 0 }), 3, 1], [ASK(GDZIE_NIE), 0, 0]]) await run(ask, GDZIE_TAK, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    assert.equal(genReqs(app.st).filter(isAsk).length, asks);
  }, images);
});

await test("Krótkie pytanie tylko tam, gdzie rower może być hardtailem: pewny full, AI już mówi „hardtail” i zwykłe „nie” — bez pytania", async () => {
  const run = async (card, desc, ai, asks) => twoPhase({ cards: [card], cfg: RELAY, world: { detail: () => ({ desc, images: 3 }), ai: (b) => isAsk(b) ? ASK(GDZIE_TAK) : ai(b) } }, async (app) => { await resOf(app, card.id); assert.equal(genReqs(app.st).filter(isAsk).length, asks, card.title); });
  await run(T(1), GOOD, () => YES({ tylny_amortyzator: GDZIE_TAK }), 0);
  await run({ id: "6000000054", title: "Specialized Epic Torque Test", price: 900 }, GOOD, () => YES({ tylny_amortyzator: GDZIE_TAK }), 1);
  await run(LEVO, EB + " Vollgefedert.", () => eb({ tylny_amortyzator: GDZIE_TAK }), 0);
  await run(LEVO, EB, () => eb({ tylny_amortyzator: GDZIE_NIE, hardtail: true }), 0);
  await run(LEVO, EB, () => eb({ tylny_amortyzator: GDZIE_TAK, decyzja: "nie", szacowana_sprzedaz_eur: 700, przewidywany_zysk: -70 }), 0);
});

await test("Pewny full (model tylko z pełnym zawieszeniem albo „Fully” w tekście): „nie” na zdjęciach nie odrzuca okazji, tylko dopisuje ostrzeżenie; e-MTB też", async () => {
  const WARN = /na zdjęciach nie widać tylnego amortyzatora — sprawdź, czy jest w komplecie/;
  const warnOf = (app) => Object.fromEntries(deals(app.st)[0].payload.embeds[0].fields.map(x => [x.name, x.value]))["⚠️ Do sprawdzenia"] || "";
  const run = async (card, desc, ai, check) => twoPhase({ cards: [card], cfg: RELAY, world: { detail: () => ({ desc, images: 3 }), ai } }, async (app) => { await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja"); await check(app); });
  await run(T(1), GOOD, () => YES({ tylny_amortyzator: GDZIE_NIE }), async (app) => {
    assert.match(warnOf(app), WARN);
    const v = promptOf(genReqs(app.st).find(isVer));
    assert.ok(v.includes("Ten rower jest fullem (wynika to z modelu albo z opisu), więc gdy zdjęcie pokazuje puste miejsce po amortyzatorze, to brak części"));
    assert.ok(!v.includes("Nie ma go → to hardtail"));
  });
  await run({ id: "6000000052", title: "Specialized Epic Torque Test", price: 900 }, GOOD + " Fully mit 120 mm.", () => YES({ tylny_amortyzator: GDZIE_NIE }), async (app) => assert.match(warnOf(app), WARN));
  // e-MTB: Trek Rail jest tylko fullem — nawet „hardtail”: true od AI nie ucina wyceny
  for (const title of ["Trek Rail 5 Torque Test", "Haibike AllTrail 3 Torque Test"]) await run({ id: "6000000053", title, price: 700 }, EB, () => eb({ tylny_amortyzator: GDZIE_NIE, hardtail: true }), async (app) => {
    const r = await resOf(app, "6000000053");
    assert.equal(r.hardtail, false); assert.equal(r.szacowana_sprzedaz_eur, 1290); assert.match(warnOf(app), WARN);
    await app.waitLog(/ℹ️ e-MTB: Gemini zaznaczył hardtaila, ale ten model jest tylko fullem — pomijam/);
  });
  // „Fully” o innym rowerze niczego nie dowodzi: Levo z „Umstieg auf ein Fully” dalej może być hardtailem
  await twoPhase({ cards: [LEVO], cfg: RELAY, world: { detail: () => ({ desc: EB + " Verkauf wegen Umstieg auf ein Fully.", images: 3 }), ai: (b) => eb({ tylny_amortyzator: isVer(b) ? GDZIE_NIE : GDZIE_TAK }) } }, async (app) => {
    const r = await resOf(app, LEVO.id); assert.equal(r.hardtail, true); assert.equal(r.decyzja, "nie");
  });
});

await test("Scott Genius (amortyzator schowany w ramie): „nie” na zdjęciach nie robi z niego hardtaila; dirt i odpowiedź bez pola — jak dotąd", async () => {
  const G = { id: "6000000041", title: "Scott Genius 930 Torque", price: 900 };
  await twoPhase({ cards: [G], cfg: RELAY, world: { ai: () => YES({ tylny_amortyzator: GDZIE_NIE }) } }, async (app) => { await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja Genius"); });
  await twoPhase({ cards: [T(2)], cfg: RELAY, world: { ai: () => YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja bez pola");
    assert.equal((await resOf(app, T(2).id)).tylny_amortyzator, null);
  });
  const D = { id: "6000000042", title: "Rose The Bruce 2 Torque", price: 300 };
  await twoPhase({ cards: [D], cfg: RELAY, world: { classify: () => "dirt", ai: () => YES({ typ_roweru: "dirt", cena_zakupu_eur: 300, szacowana_sprzedaz_eur: 860, przewidywany_zysk: 490, tylny_amortyzator: GDZIE_NIE, widelec: { model: "RockShox Pike DJ", zrodlo: "napis", sztywny: false }, dirt: { marka: "znana", wyglada_staro: false } }) } }, async (app) => {
    const r = await resOf(app, D.id);
    assert.equal(r.typ_roweru, "dirt"); assert.equal(r.decyzja, "tak");
  });
});

await test("Polecenie: zasada i pole w odpowiedzi w każdej analizie MTB, punkt 2a w weryfikacji fulla i e-MTB", async () => {
  await twoPhase({ cards: [T(1)], cfg: RELAY, world: { ai: () => YES() } }, async (app) => {
    await app.waitUntil(() => deals(app.st).length === 1, 30000, "okazja");
    for (const b of genReqs(app.st).filter(b => ofTitle(b, T(1).title))) {
      const p = promptOf(b);
      assert.ok(p.includes('=== TYLNY AMORTYZATOR (pole "tylny_amortyzator") ===') && p.includes('"tylny_amortyzator": TYLKO dla typów "full" i "elektryk_gorski"'));
      assert.equal(p.includes("2a. TYLNY AMORTYZATOR — wcześniejsza analiza mogła go założyć z nazwy modelu."), isVer(b));
    }
  });
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
