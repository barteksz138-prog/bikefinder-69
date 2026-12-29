import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.93 (właściciel 29.12.2026: powiadomienie na Discordzie, gdy w pakiecie CheapDev zabraknie tokenów): ostrzeżenie o końcówce (409), komunikat o pustym pakiecie (402)
// z tym, kto przejął oceny, osobny komunikat, gdy zapas też nie ma środków, szybki powrót po doładowaniu i jedno „działa znowu”.
const promptOf = (b) => (b.messages?.[0]?.parts || []).map(p => p.text || "").join("\n") || b.messages?.[0]?.content || "";
const ofTitle = (b, t) => promptOf(b).includes(`Tytuł: ${t}`);
const viaOf = (b) => b.provider === "cheapdev-openai" ? "cheapdev" : b.provider === "freemodel-gpt" || b.relay === "freemodel" ? "freemodel" : "anthropic";
const HOOK = "https://discord.com/api/webhooks/9/status", DS = "deepseek-v4.1-flash", HAIKU = "claude-haiku-5-5";
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const ERR = (code, message) => ({ __status: code, __json: { error: { message, code } } });
const LOW = ERR(409, "CheapDev HTTP 409 QUOTA_EXHAUSTED: Недостаточно свободных токенов в пакете."), EMPTY = ERR(402, "CheapDev HTTP 402 QUOTA_EXHAUSTED: На балансе аккаунта не хватает токенов.");
const FREE0 = ERR(402, "Freemodel HTTP 402 permission_error: The account has insufficient available balance."), CLAUDE0 = ERR(400, "Claude HTTP 400 invalid_request_error: Your credit balance is too low to access the Anthropic API.");
const NO = () => geminiResp(analysisJson({ decyzja: "nie", cena_zakupu_eur: 1000, szacowana_sprzedaz_eur: 900, przewidywany_zysk: -170 }));
const CFG = { geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test", cheapdevKey: "cd-test", freemodelKey: "", statusWebhook: HOOK, nightCheckEnabled: false, parallelAi: false,
  relayModels: { apiduck: { an: "", ver: "" }, cheapdev: { an: DS, ver: "gemini-4-helium" }, freemodel: { an: "gpt-6.1-terra", ver: "" }, anthropic: { an: HAIKU, ver: HAIKU } }, relayOrder: ["cheapdev", "freemodel", "anthropic", "apiduck"] };
const A = { id: "6930000001", title: "Canyon Torque AL alt", price: 1000 }, T = (n) => ({ id: `693000001${n}`, title: `Canyon Torque CF Nr${n}`, price: 1000, loc: `1${n}115 Ort${n}` });
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 700)}`); } }
// ai: co odpowiada każdy dostawca (b, które z kolei zapytanie do niego), zmieniane w trakcie; asked: kolejne zapytania o nowe rowery
const run = async ({ ai, cfg = {}, testCfg = {} }, check) => {
  const cards = [], asked = [];
  const app = await openApp({ cfg: { ...CFG, ...cfg }, test: testCfg, world: { detail: (id) => ({ desc: `${GOOD} Nr. ${id.slice(-3)} ${"abcdefghij"[id.at(-1)].repeat(40)}`, seller: `9${id.slice(-3)}`, images: 2, imgSet: `s${id.slice(-3)}` }), // każdy rower inny, bo podobne idą po kolei
    search: (k) => k === "torque" ? [A, ...cards] : [],
    ai: (b) => { if (b.action) return {}; if (ofTitle(b, A.title)) return NO(); const via = viaOf(b); asked.push(via); return (ai[via] || NO)(b, asked.filter(x => x === via).length); } } });
  const status = () => app.st.discord.filter(d => d.webhookUrl === HOOK).map(d => d.payload.content);
  const done = async (t) => { await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === t.id && x.analysis?.typ_roweru === "full"), 40000, `ocena: ${t.title}`); await app.waitQueueEmpty(); };
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); await check({ app, cards, asked, status, done }); }
  finally { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); }
};

await test("Końcówka pakietu (409): jedno ostrzeżenie, choć odmowy są dwie; rower ocenia zapas, a następny znowu CheapDev", async () => {
  const ai = { cheapdev: () => LOW };
  await run({ ai }, async ({ app, cards, asked, status, done }) => {
    cards.push(T(1)); await done(T(1)); cards.push(T(2)); await done(T(2));
    assert.deepEqual(asked, ["cheapdev", "anthropic", "cheapdev", "anthropic"], "bez przerwy dla CheapDev, bo zaraz może odpowiedzieć");
    assert.equal(status().length, 1); assert.match(status()[0], /🪫 W CheapDev kończą się tokeny: odmówił zapytania, bo w pakiecie brakuje wolnych\. Doładuj teraz, klucza nie trzeba zmieniać\./);
    ai.cheapdev = NO; cards.push(T(3)); await done(T(3)); assert.equal(asked.at(-1), "cheapdev"); assert.equal(status().length, 1, "bez „działa znowu”, bo nic nie stało");
  });
});

await test("Końcówka pakietu przy dwóch analizach naraz: odmówione zapytanie czeka na swoją kolej i idzie jeszcze raz do CheapDev, a nie do droższego zapasu", async () => {
  await run({ ai: { cheapdev: async (b, n) => { if (n === 2) return LOW; await new Promise(r => setTimeout(r, 1500)); return NO(); } } }, async ({ app, cards, asked, status, done }) => {
    cards.push(T(1), T(2)); await app.waitLog(/⏸ CheapDev: odmowa przy dwóch zapytaniach naraz \(CheapDev HTTP 409 QUOTA_EXHAUSTED/, 20000); await done(T(1)); await done(T(2)); assert.deepEqual(asked, ["cheapdev", "cheapdev", "cheapdev"]);
    assert.equal(status().length, 1); assert.match(status()[0], /kończą się tokeny/);
  });
});

await test("Analiza zaczęta przed odmową kończy się po niej: to jeszcze nie „działa znowu”", async () => {
  await run({ ai: { cheapdev: async (b, n) => { if (n > 1) return EMPTY; await new Promise(r => setTimeout(r, 4000)); return NO(); } } }, async ({ app, cards, asked, status, done }) => {
    cards.push(T(1), T(2)); await app.waitUntil(() => status().length === 1, 20000, "komunikat, gdy pierwsza analiza jeszcze trwa"); assert.equal(JSON.parse(await app.ls("ddf_results") || "[]").filter(x => x.listing?.listingId === T(1).id).length, 0);
    await done(T(1)); await done(T(2)); await app.page.waitForTimeout(1000); assert.deepEqual([...asked].sort(), ["anthropic", "cheapdev", "cheapdev"]);
    assert.equal(status().length, 1); assert.match(status()[0], /skończyły się tokeny/); assert.ok(JSON.parse(await app.ls("ddf_open_problems")).cheapdev_empty, "problem dalej otwarty");
  });
});

await test("Końcówka pakietu i pusty zapas: od razu wiadomo, że skaner stoi i że chodzi o CheapDev; tak samo, gdy zapas odrzuca zapytania z innego powodu", async () => {
  await run({ ai: { cheapdev: () => LOW, anthropic: () => CLAUDE0 }, testCfg: { noMoneyRetryMs: 2000 } }, async ({ app, cards, status }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 2, 30000, "dwa komunikaty"); assert.match(status()[0], /kończą się tokeny/); assert.match(status()[1], /Skaner nie ocenia rowerów: w CheapDev brakuje tokenów, a zapas też nie ma środków \(klucz Anthropic\)\./);
  });
  await run({ ai: { cheapdev: () => EMPTY, anthropic: () => ERR(401, "Claude HTTP 401 authentication_error: invalid x-api-key") }, testCfg: { noMoneyRetryMs: 2000 } }, async ({ app, cards, status }) => {
    cards.push(T(1)); await app.waitUntil(() => status().length === 1, 30000, "komunikat"); assert.match(status()[0], /w CheapDev brakuje tokenów, a zapas odrzuca zapytania \(.*invalid x-api-key.*\)\.\nOferty czekają w kolejce \(1\)/);
  });
});

await test("Pusty pakiet (402), zapas działa: jeden komunikat z tym, kto ocenia; CheapDev sprawdzany co 10 min, a nie co godzinę; po doładowaniu „działa znowu”", async () => {
  const ai = { cheapdev: () => EMPTY };
  await run({ ai, testCfg: { noBalancePauseMs: 6000 } }, async ({ app, cards, asked, status, done }) => {
    cards.push(T(1)); await done(T(1)); cards.push(T(2)); await done(T(2));
    assert.deepEqual(asked, ["cheapdev", "anthropic", "anthropic"], "w przerwie od razu zapas");
    await app.waitUntil(() => status().length === 1, 5000, "komunikat"); assert.match(status()[0], /🪫 W CheapDev skończyły się tokeny\. Rowery ocenia teraz Haiku 5\.5 przez klucz Anthropic, co kosztuje więcej, a modelu, widelca i kół skaner nie sprawdza osobno na zdjęciach\.\nDoładuj pakiet/);
    ai.cheapdev = NO; await app.page.waitForTimeout(6000); cards.push(T(3)); await done(T(3));
    assert.equal(asked.at(-1), "cheapdev"); await app.waitUntil(() => status().length === 2, 5000, "działa znowu"); assert.match(status()[1], /działa znowu[^\n]*\ntokeny w CheapDev — problem trwał/);
    assert.deepEqual(JSON.parse(await app.ls("ddf_open_problems")), {});
  });
  // długość przerwy bez skrótu testowego
  await run({ ai: { cheapdev: () => EMPTY } }, async ({ app, cards, done }) => {
    cards.push(T(1)); const t0 = Date.now(); await done(T(1)); await app.waitLog(/💸 CheapDev: brak salda — pomijam do (\d\d:\d\d)/);
    const ev = JSON.parse(await app.ls("ddf_events")).find(e => /💸 CheapDev: brak salda/.test(e.msg)).msg.match(/do (\d\d):(\d\d)/), now = new Date(t0), min = ((Number(ev[1]) * 60 + Number(ev[2])) - (now.getHours() * 60 + now.getMinutes()) + 1440) % 1440;
    assert.ok(min >= 9 && min <= 12, `przerwa ${min} min`);
  });
});

await test("Nikt nie ma środków: komunikat, że skaner nie ocenia, z listą pustych kont; oferta czeka bez zużywania prób; próba co chwilę od CheapDev i jedno „działa znowu” po doładowaniu", async () => {
  const ai = { cheapdev: () => EMPTY, freemodel: () => FREE0, anthropic: () => CLAUDE0 };
  await run({ ai, cfg: { freemodelKey: "fm-test" }, testCfg: { noMoneyRetryMs: 4000 } }, async ({ app, cards, asked, status }) => {
    cards.push(T(1)); await app.waitLog(/⛔ Analizy AI stoją: w CheapDev brakuje tokenów, a zapas też nie ma środków \(Freemodel, klucz Anthropic\)\. W kolejce: 1\./, 30000);
    const t0 = Date.now(), n0 = asked.length; assert.deepEqual(asked, ["cheapdev", "freemodel", "anthropic"]);
    await app.waitUntil(() => asked.length >= n0 + 4, 30000, "dwie następne próby"); assert.ok(Date.now() - t0 >= 7000, "co 4 s, a nie w każdym przeglądzie"); assert.deepEqual(asked.slice(n0, n0 + 4), ["cheapdev", "anthropic", "cheapdev", "anthropic"], "zawsze najpierw CheapDev");
    const job = JSON.parse(await app.ls("ddf_pending")).find(j => j.listing.listingId === T(1).id); assert.ok(job && !job.attempts, "bez zużywania prób");
    assert.equal(status().length, 1); assert.match(status()[0], /⛔ Skaner nie ocenia rowerów: w CheapDev brakuje tokenów, a zapas też nie ma środków \(Freemodel, klucz Anthropic\)\.\nOferty czekają w kolejce \(1\) i nie przepadną\. Doładuj CheapDev, klucza nie trzeba zmieniać\. Skaner sprawdza co 5 minut i ruszy sam\./);
    ai.cheapdev = NO; await app.waitUntil(async () => JSON.parse(await app.ls("ddf_results") || "[]").some(x => x.listing?.listingId === T(1).id), 30000, "ocena po doładowaniu");
    await app.waitUntil(() => status().length === 2, 5000, "działa znowu"); assert.match(status()[1], /działa znowu/); await app.page.waitForTimeout(1000); assert.equal(status().length, 2);
  });
});

await test("Zapas opróżnia się później: najpierw komunikat, kto ocenia, potem że skaner stoi; po doładowaniu jedno „działa znowu” na oba", async () => {
  const ai = { cheapdev: () => EMPTY };
  await run({ ai, testCfg: { noMoneyRetryMs: 3000 } }, async ({ app, cards, status, done }) => {
    cards.push(T(1)); await done(T(1)); ai.anthropic = () => CLAUDE0; cards.push(T(2)); await app.waitLog(/a zapas też nie ma środków \(klucz Anthropic\)/, 30000);
    await app.waitUntil(() => status().length === 2, 5000, "dwa komunikaty"); assert.match(status()[0], /Rowery ocenia teraz Haiku/); assert.match(status()[1], /Skaner nie ocenia rowerów/);
    ai.cheapdev = NO; await done(T(2)); await app.waitUntil(() => status().length === 3, 5000, "działa znowu"); assert.match(status()[2], /analizy AI \(klucz \/ saldo\), tokeny w CheapDev — problem trwał|tokeny w CheapDev, analizy AI/); await app.page.waitForTimeout(1000); assert.equal(status().length, 3);
  });
});

await test("Tylko CheapDev, pusty: „QUOTA_EXHAUSTED” to brak środków, a nie limit zapytań — oferta czeka, nie idzie do niepewnych", async () => {
  await run({ ai: { cheapdev: () => EMPTY }, cfg: { claudeKey: "" }, testCfg: { noMoneyRetryMs: 1500 } }, async ({ app, cards, asked, status }) => {
    cards.push(T(1)); await app.waitUntil(() => asked.length >= 4, 40000, "cztery próby"); assert.equal(await app.countLogs(/limit zapytań — czekam/), 0);
    const job = JSON.parse(await app.ls("ddf_pending")).find(j => j.listing.listingId === T(1).id); assert.ok(job && !job.attempts); assert.equal(status().length, 1); assert.match(status()[0], /Skaner nie ocenia rowerów: w CheapDev brakuje tokenów\.\n/);
  });
});

await test("Odświeżenie okna (nowa wersja) w trakcie problemu nie wysyła tego samego komunikatu drugi raz, a „działa znowu” i tak przychodzi", async () => {
  const ai = { cheapdev: () => EMPTY };
  await run({ ai, testCfg: { noBalancePauseMs: 500 } }, async ({ app, cards, asked, status, done }) => {
    cards.push(T(1)); await done(T(1)); await app.waitUntil(() => status().length === 1, 5000, "komunikat");
    await app.stop(); await app.waitStopped(); await app.page.reload(); await app.start(); cards.push(T(2)); await done(T(2)); assert.equal(asked.filter(x => x === "cheapdev").length >= 2, true); await app.page.waitForTimeout(500); assert.equal(status().length, 1);
    ai.cheapdev = NO; cards.push(T(3)); await done(T(3)); await app.waitUntil(() => status().length === 2, 8000, "działa znowu"); assert.match(status()[1], /działa znowu/);
  });
});

await test("v6.96: z botem komunikat o końcu tokenów niesie znacznik doładowania (bot woła wtedy osobę na kanale „wydatki”), a inne komunikaty nie", async () => {
  const bot = { on: true, token: "t".repeat(70), guild: "123456789012345678", deal: "223456789012345678" }, sent = [];
  await run({ ai: { cheapdev: () => EMPTY, anthropic: () => CLAUDE0 }, cfg: { discordBot: bot, statusWebhook: "" }, testCfg: { noMoneyRetryMs: 1500 } }, async ({ app, cards }) => {
    await app.page.route("**/api/discord-bridge", async (route) => { const b = JSON.parse(route.request().postData()); if (b.action === "publish") sent.push(b); await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, status: 200, connected: true, channels: {} }) }); });
    cards.push(T(1)); await app.waitUntil(() => sent.some((b) => b.topup === true), 40000, "komunikat ze znacznikiem");
    const b = sent.find((x) => x.topup); assert.equal(b.category, "status"); assert.match(b.payload.content, /brakuje tokenów|skończyły się tokeny/); assert.equal("topup" in b.payload, false, "znacznik nie trafia do wiadomości");
  });
});

console.log(results.join("\n"));
await closeBrowser();
