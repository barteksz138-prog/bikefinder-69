import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.94 (właściciel 29.12.2026: „tak” na pytanie, czy po spóźnieniu pytać CheapDev jeszcze raz, zamiast zgłaszać awarię): zapas bez środków to brak zapasu, więc liczy się to,
// co stało się u CheapDev. Chwilowa porażka = to samo pytanie jeszcze raz; alarm dopiero, gdy naprawdę nikt nie odpowiada, i z prawdziwym powodem.
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`), isVer = (b) => promptOf(b).includes("TRYB WERYFIKACJI");
const viaOf = (b) => b.provider === "cheapdev-openai" ? "cheapdev" : b.provider === "freemodel-gpt" || b.relay === "freemodel" ? "freemodel" : "anthropic";
const HOOK = "https://discord.com/api/webhooks/9/status", DS = "deepseek-v4.1-flash", HAIKU = "claude-haiku-5-5", HEL = "gemini-4-helium", SOL = "gpt-6.2-sol";
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const ERR = (code, message) => ({ __status: code, __json: { error: { message, code } } });
const DOWN = ERR(503, "CheapDev HTTP 503 service unavailable"), KEY = ERR(401, "Claude HTTP 401 authentication_error: invalid x-api-key");
const FREE0 = ERR(402, "Freemodel HTTP 402 permission_error: The account has insufficient available balance."), CLAUDE0 = ERR(400, "Claude HTTP 400 invalid_request_error: Your credit balance is too low to access the Anthropic API.");
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 })), YES = () => geminiResp(analysisJson());
const LATE = () => ({ __delay: 2500, __json: NO() }), FAST = { aiTimeoutMs: 1000, aiRetryMs: 300 }; // odpowiedź po limicie czasu
const CFG = { geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test", cheapdevKey: "cd-test", freemodelKey: "", statusWebhook: HOOK, nightCheckEnabled: false, aiParallel: false, profitTiers: [35, 35, 35, 35],
  relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver: HEL }, freemodel: { an: "gpt-6.1-terra", ver: "" }, anthropic: { an: HAIKU, ver: HAIKU } }, relayOrder: ["cheapdev", "freemodel", "anthropic", "apiduck"] };
const A = { id: "6940000001", title: "Canyon Torque AL alt", price: 1000 }, T = (n) => ({ id: `694000001${n}`, title: `Canyon Torque CF Nr${n}`, price: 900, loc: `1${n}115 Ort${n}` });
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 700)}`); } }
// ai: co odpowiada każdy dostawca (b, które z kolei zapytanie do niego), zmieniane w trakcie; asked: kolejne zapytania o nowe rowery, reqs: całe zapytania
const run = async ({ ai, cfg = {}, testCfg = FAST }, check) => {
  const cards = [], asked = [], reqs = [];
  const app = await openApp({ cfg: { ...CFG, ...cfg }, test: testCfg, world: { detail: (id) => ({ desc: `${GOOD} Nr. ${id.slice(-3)} ${"abcdefghij"[id.at(-1)].repeat(40)}`, seller: `9${id.slice(-3)}`, images: 2, imgSet: `s${id.slice(-3)}` }), // każdy rower inny, bo podobne idą po kolei
    search: (k) => k === "torque" ? [A, ...cards] : [],
    ai: (b) => { if (b.action) return {}; if (ofTitle(b, A.title)) return NO(); const via = viaOf(b); asked.push(via); reqs.push(b); return (ai[via] || NO)(b, asked.filter(x => x === via).length); } } });
  const status = () => app.st.discord.filter(d => d.webhookUrl === HOOK).map(d => d.payload.content);
  const deals = () => app.st.discord.filter(d => d.payload?.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
  const done = async (t) => { await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === t.id && x.analysis?.typ_roweru === "full"), 40000, `ocena: ${t.title}`); await app.waitQueueEmpty(); };
  const job = async (t) => JSON.parse(await app.ls("ddf_pending") || "[]").find(j => j.listing.listingId === t.id);
  const quiet = async () => { await app.page.waitForTimeout(500); assert.deepEqual(status(), [], "bez komunikatu na Discordzie"); assert.equal(await app.countLogs(/⛔/), 0, "oceny nie stanęły"); };
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); await check({ app, cards, asked, reqs, status, deals, done, job, quiet }); }
  finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("CheapDev spóźnia się raz, a zapas nie ma środków: to samo pytanie idzie do niego jeszcze raz i rower jest oceniony, bez alarmu i bez zatrzymania ocen", async () => {
  await run({ ai: { cheapdev: (b, n) => n === 1 ? LATE() : NO(), freemodel: () => FREE0, anthropic: () => CLAUDE0 }, cfg: { freemodelKey: "fm-test" } }, async ({ app, cards, asked, done, quiet }) => {
    cards.push(T(1)); await app.waitLog(/⏳ CheapDev nie odpowiedział w 1 s, a zapas nie ma środków \(Freemodel, klucz Anthropic\) — pytam jeszcze raz za \d+ s \(próba 2\/3\) — Canyon Torque CF Nr1/, 20000);
    await done(T(1)); assert.deepEqual(asked, ["cheapdev", "freemodel", "anthropic", "cheapdev"]); await quiet();
  });
});

await test("Awaria CheapDev (503) i pusty zapas: druga próba omija przerwę dla CheapDev, a gdy odpowie, przerwa się kończy; tak samo, gdy zapas ma zły klucz", async () => {
  await run({ ai: { cheapdev: (b, n) => n === 1 ? DOWN : NO(), anthropic: () => CLAUDE0 } }, async ({ app, cards, asked, done, quiet }) => {
    cards.push(T(1)); await app.waitLog(/⏳ CheapDev ma awarię \(CheapDev HTTP 503 service unavailable\), a zapas nie ma środków \(klucz Anthropic\) — pytam jeszcze raz/, 20000);
    await done(T(1)); assert.deepEqual(asked, ["cheapdev", "anthropic", "anthropic", "cheapdev"]);
    cards.push(T(2)); await done(T(2)); assert.deepEqual(asked.slice(4), ["cheapdev"], "następny rower od razu do CheapDev"); await quiet();
  });
  await run({ ai: { cheapdev: (b, n) => n === 1 ? DOWN : NO(), anthropic: () => KEY } }, async ({ app, cards, asked, done, quiet }) => {
    cards.push(T(1)); await app.waitLog(/⏳ CheapDev ma awarię \(.*\), a klucz Anthropic odrzuca zapytania \(Claude HTTP 401 authentication_error: invalid x-api-key\) — pytam jeszcze raz/, 20000);
    await done(T(1)); assert.deepEqual(asked, ["cheapdev", "anthropic", "anthropic", "cheapdev"]); await quiet();
  });
});

await test("Dwie oceny naraz, obie spóźnione: każda dostaje drugie pytanie, bez przerwy i bez alarmu", async () => {
  await run({ ai: { cheapdev: (b, n) => n <= 2 ? LATE() : NO(), anthropic: () => CLAUDE0 }, cfg: { aiParallel: true } }, async ({ app, cards, asked, done, quiet }) => {
    cards.push(T(1), T(2)); await done(T(1)); await done(T(2)); assert.equal(asked.filter(x => x === "cheapdev").length, 4); assert.equal(await app.countLogs(/⏸/), 0); await quiet();
  });
});

await test("CheapDev milczy cały czas: po trzy pytania na rower, żadnego „idzie od razu do zapasu” i jeden alarm z prawdziwym powodem; oferty zostają w kolejce", async () => {
  await run({ ai: { cheapdev: LATE, anthropic: () => CLAUDE0 } }, async ({ app, cards, asked, status, job }) => {
    cards.push(T(1), T(2)); await app.waitUntil(() => status().length === 1, 40000, "alarm");
    assert.match(status()[0], /⏸️ Analizy AI nie działają \(2 nieudane pod rząd\): CheapDev nie odpowiedział w 1 s, a zapas nie ma środków \(klucz Anthropic\) — przerwa 10 min, oferty czekają w kolejce i nie przepadną\./);
    assert.deepEqual(asked, Array(6).fill(["cheapdev", "anthropic"]).flat()); assert.equal(await app.countLogs(/od razu do zapasu|⛔/), 0);
    for (const t of [T(1), T(2)]) assert.equal((await job(t))?.attempts, 1); await app.page.waitForTimeout(1500); assert.equal(status().length, 1);
  });
});

await test("CheapDev odrzuca jedno ogłoszenie (400), a zapas jest pusty: nie udaje się tylko ta ocena, następne idą dalej", async () => {
  await run({ ai: { cheapdev: (b) => ofTitle(b, T(1).title) ? ERR(400, "CheapDev HTTP 400 invalid_request_error: image could not be processed") : NO(), anthropic: () => CLAUDE0 } }, async ({ app, cards, asked, done, job, quiet }) => {
    cards.push(T(1)); await app.waitLog(/⚠️ Błąd DeepSeek \(deepseek-v4\.1-flash\): CheapDev: CheapDev HTTP 400 invalid_request_error/, 20000); cards.push(T(2));
    await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === T(2).id), 40000, "drugi rower"); assert.deepEqual(asked, ["cheapdev", "anthropic", "cheapdev"]);
    assert.equal((await job(T(1)))?.attempts, 1); await quiet();
  });
});

await test("CheapDev odrzuca klucz (401), a zapas jest pusty: oceny stają, ale komunikat podaje CheapDev, a nie brak środków na koncie Anthropic", async () => {
  await run({ ai: { cheapdev: () => ERR(401, "CheapDev HTTP 401 invalid_api_key: ключ не найден"), anthropic: () => CLAUDE0 } }, async ({ app, cards, status, job }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 1, 30000, "komunikat"); assert.match(status()[0], /⛔ Analizy AI wstrzymane — DeepSeek \(deepseek-v4\.1-flash\): CheapDev: CheapDev HTTP 401 invalid_api_key/); assert.doesNotMatch(status()[0], /credit balance/);
    assert.ok(!(await job(T(1)))?.attempts, "bez zużywania prób");
  });
});

await test("Weryfikacja okazji: Helium i Sol spóźnione, zapas pusty: pytanie wraca do Heliuma i okazja idzie na Discord, a pierwsza analiza nie jest powtarzana", async () => {
  let v = 0;
  await run({ ai: { cheapdev: (b) => isVer(b) && ++v <= 2 ? LATE() : YES(), anthropic: () => CLAUDE0 } }, async ({ app, cards, reqs, deals, quiet }) => {
    cards.push(T(1)); await app.waitUntil(() => deals().length === 1, 40000, "okazja");
    assert.deepEqual(reqs.filter(isVer).map(b => b.model), [HEL, SOL, HAIKU, HEL]); assert.equal(reqs.filter(b => !isVer(b)).length, 1); await quiet();
  });
});

await test("Zapas ma środki: spóźnienie przejmuje on, jak dotąd; po doładowaniu w trakcie też od razu", async () => {
  const ai = { cheapdev: (b, n) => n === 2 ? NO() : LATE(), anthropic: () => CLAUDE0 };
  await run({ ai }, async ({ app, cards, asked, done, quiet }) => {
    cards.push(T(1)); await done(T(1)); assert.deepEqual(asked, ["cheapdev", "anthropic", "cheapdev"]);
    ai.anthropic = NO; cards.push(T(2)); await done(T(2)); assert.deepEqual(asked.slice(3), ["cheapdev", "anthropic"]); await app.waitLog(/💲 claude-haiku-5-5/, 5000); await quiet();
  });
});

await test("Pusty pakiet CheapDev, chwilowa awaria Freemodel i puste konto Anthropic: jak w v6.93, oferta czeka na doładowanie bez zużywania prób", async () => {
  await run({ ai: { cheapdev: () => ERR(402, "CheapDev HTTP 402 QUOTA_EXHAUSTED: На балансе аккаунта не хватает токенов."), freemodel: () => ERR(503, "Freemodel HTTP 503 service unavailable"), anthropic: () => CLAUDE0 }, cfg: { freemodelKey: "fm-test" }, testCfg: { ...FAST, noMoneyRetryMs: 60000 } }, async ({ app, cards, asked, status, job }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 1, 30000, "komunikat"); assert.match(status()[0], /⛔ Skaner nie ocenia rowerów: w CheapDev brakuje tokenów, a zapas też nie ma środków \(klucz Anthropic\)\./);
    assert.deepEqual(asked, ["cheapdev", "freemodel", "anthropic"]); assert.ok(await job(T(1)) && !(await job(T(1))).attempts, "bez zużywania prób");
  });
});

await test("Helium ma przerwę po awarii, a Sol mówi, że pakiet jest pusty: Heliuma nie ma już po co pytać", async () => {
  let sol = 0;
  await run({ ai: { cheapdev: (b) => !isVer(b) ? YES() : b.model === HEL ? DOWN : ++sol > 1 ? ERR(402, "CheapDev HTTP 402 QUOTA_EXHAUSTED: На балансе аккаунта не хватает токенов.") : YES(), anthropic: () => CLAUDE0 }, testCfg: { ...FAST, noMoneyRetryMs: 60000 } }, async ({ app, cards, reqs, deals, status }) => {
    cards.push(T(1)); await app.waitUntil(() => deals().length === 1, 40000, "pierwsza okazja"); cards.push(T(2)); await app.waitUntil(() => status().length === 1, 30000, "komunikat");
    assert.match(status()[0], /w CheapDev brakuje tokenów/); assert.deepEqual(reqs.filter(isVer).map(b => b.model), [HEL, SOL, SOL, HAIKU]);
  });
});

await test("Cały CheapDev ma przerwę po awarii, a zapytany na końcu mówi, że pakiet jest pusty: drugi jego model nie dostaje już pytania", async () => {
  let v = 0;
  await run({ ai: { cheapdev: (b) => !isVer(b) ? YES() : ++v <= 2 ? DOWN : ERR(402, "CheapDev HTTP 402 QUOTA_EXHAUSTED: На балансе аккаунта не хватает токенов."), anthropic: () => CLAUDE0 }, testCfg: { ...FAST, noMoneyRetryMs: 60000 } }, async ({ app, cards, reqs, status }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 1, 40000, "komunikat"); await app.page.waitForTimeout(500);
    assert.match(status()[0], /w CheapDev brakuje tokenów/); assert.deepEqual(reqs.filter(isVer).map(b => b.model), [HEL, SOL, HAIKU, HAIKU, HEL]); await app.waitLog(/⏸ CheapDev ma awarię/, 5000);
  });
});

await test("Jedno ogłoszenie, z którym CheapDev sobie nie radzi, trzy razy z rzędu: bez alarmu, na końcu idzie do sprawdzenia ręcznie; milczenie CheapDev przy jednym rowerze to alarm", async () => {
  await run({ ai: { cheapdev: () => ERR(400, "CheapDev HTTP 400 invalid_request_error: image could not be processed"), anthropic: () => CLAUDE0 }, testCfg: { ...FAST, aiAgainMs: 300 } }, async ({ app, cards, asked, quiet }) => {
    cards.push(T(1)); await app.waitLog(/⚠️ Analiza nie powiodła się 3× — przenoszę do niepewnych: Canyon Torque CF Nr1/, 40000); assert.equal(asked.filter(x => x === "cheapdev").length, 3); await quiet();
  });
  await run({ ai: { cheapdev: LATE, anthropic: () => CLAUDE0 }, testCfg: { ...FAST, aiAgainMs: 300 } }, async ({ app, cards, status, job }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 1, 40000, "alarm"); assert.match(status()[0], /Analizy AI nie działają \(2 nieudane pod rząd\): CheapDev nie odpowiedział w 1 s/); assert.equal((await job(T(1)))?.attempts, 2);
  });
});

console.log(results.join("\n"));
await closeBrowser();
