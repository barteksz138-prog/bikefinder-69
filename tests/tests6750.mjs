import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createScanner } from "../lib/scanner.mjs";
import { openLaptop } from "./laptop.mjs";
// v6.75: jedno skanujące okno na cały laptop (blokada na serwerze) i podgląd stanu skanera w drugim oknie
const GOOD = "Sehr gepflegtes Bike, Gabel und Bremsen top, regelmäßig gewartet, Rechnung vorhanden, kleine Kratzer am Rahmen, sonst top. Abholung in Berlin.";
const A = { id: "1000000001", title: "Canyon Torque AL alt", price: 1000 }, N = { id: "2000000675", title: "Canyon Torque CF Okno", price: 900 };
const deals = (st) => st.discord.filter(d => d.payload.embeds && /OKAZJA/.test(d.payload.embeds[0].title));
const ai = (o = {}) => (b) => b.action ? {} : geminiResp(analysisJson(o), { imagesAttached: b.imageUrls?.length || 0 });
const FAST = { scannerKeepMs: 250, scannerStateMs: 400, scannerWatchedMs: 200, viewEveryMs: 300, scannerRetryMs: 100, autostartRetryMs: 700 };
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const results = [];
async function test(name, fn) { const t0 = Date.now(); try { await fn(); results.push(`✅ ${name}`); if (process.env.CZAS) console.log(Math.round((Date.now() - t0) / 1000), "s", name.slice(0, 60)); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 600)}`); } }
// Dwa okna (dwa profile przeglądarki) z jednym serwerem
const mk = () => {
  const w = { t: 0, phase: 1, scanner: null, down: false };
  w.scanner = createScanner({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "ddf-okna-")), now: () => Date.now() + w.t });
  w.world = { scanner: w.scanner, scannerDown: () => w.down, detail: () => ({ desc: GOOD, images: 4 }), ai: ai(), search: (k) => k === "torque" ? [A, ...(w.phase >= 2 ? [N] : [])] : [] };
  w.open = (o = {}) => openApp({ test: FAST, ...o, world: { ...w.world, ...(o.world || {}) } });
  return w;
};
const close = async (...apps) => { for (const a of apps) { if (await a.page.getByRole("button", { name: "⏹ Stop", exact: true }).count().catch(() => 0)) { await a.stop().catch(() => {}); await a.waitStopped(5000).catch(() => {}); } await a.close(); } }; // bez czekania 30 s na przycisk, którego nie ma
const seen = (app, id) => app.page.getByTestId(id);

await test("Drugie okno nie skanuje: odmowa, jeden alert, a w podglądzie dziennik, wyniki i kolejka tamtego; po STOP może przejąć", async () => {
  const w = mk(), a = await w.open(); let b = null;
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); b = await w.open();
    await seen(b, "view-only").waitFor(); assert.match(await seen(b, "view-only").innerText(), /Podgląd: skaner działa w innym profilu Chrome od/); assert.equal(await b.page.getByRole("button", { name: /Start — skanuj/ }).count(), 0, "bez przycisku Start");
    assert.match(await seen(b, "other-tab").innerText(), /w innym profilu Chrome/); await b.waitLog(/Cykl #1 zakończony/); w.phase = 2;
    await a.waitUntil(() => deals(a.st).length >= 1, 20000, "okazja z okna A"); await b.waitLog(/Wysłano na Discord: Canyon Torque CF Okno/, 10000);
    await b.waitUntil(async () => /działa w innym oknie · cykl #\d/.test(await seen(b, "status-card").innerText()), 5000, "stan"); await b.page.getByRole("button", { name: "📋 Wyniki" }).click();
    await b.waitUntil(async () => /Wyniki \([1-9]\d*\) — z działającego skanera[\s\S]*Canyon Torque CF Okno/.test(await b.text()), 8000, "wyniki w podglądzie"); assert.equal(await b.page.getByRole("button", { name: "🗑 Wyczyść" }).count(), 0);
    await b.page.getByRole("button", { name: "⚙️ Ustawienia" }).click(); assert.match(await seen(b, "view-settings").innerText(), /ma własne ustawienia/); await b.page.getByRole("button", { name: "🔍 Skaner" }).click();
    assert.equal(b.st.aiReqs.filter(x => !x.action).length, 0); assert.equal(Object.keys(b.st.searchCalls).length, 0, "podgląd niczego nie pobiera"); assert.deepEqual(JSON.parse((await b.ls("ddf_results")) || "[]"), [], "cudzych wyników nie zapisuje u siebie");
    await a.stop(); await a.waitStopped(); await b.page.getByRole("button", { name: /Start — skanuj/ }).waitFor({ timeout: 8000 }); await b.start(); await b.waitLog(/Cykl #1 zakończony/, 20000);
    await seen(a, "view-only").waitFor({ timeout: 8000 }); assert.equal(deals(a.st).length, 1);
  } finally { await close(a, ...(b ? [b] : [])); }
});

await test("Autostart w drugiej przeglądarce nie rusza obok działającego skanera i nie próbuje w kółko", async () => {
  const w = mk(), a = await w.open(); let b = null;
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); b = await w.open({ cfg: { discordBot: BOT }, ls: { ddf_autorun: "1" }, test: { ...FAST, viewEveryMs: 60000 } });
    await b.page.waitForTimeout(6500); const takes = () => (b.st.scannerCalls || []).filter(c => c.action === "take").length; await b.waitUntil(() => takes() === 2, 4000, "druga próba sprawdza, czy tamto okno żyje"); await b.page.waitForTimeout(2200); assert.equal(takes(), 2, "żyje, więc koniec prób"); assert.equal(Object.keys(b.st.searchCalls).length, 0); assert.equal(b.st.discord.length, 0, "okno, które nie dostało blokady, nie wysyła ustawień bota");
    await b.page.getByRole("button", { name: "Pokaż dziennik tej karty" }).click(); await b.waitLog(/⛔ Skaner już działa w innym profilu Chrome, więc tu nie uruchamiam/); assert.equal(await b.countLogs(/⛔ Skaner już działa/), 1); assert.equal(await b.ls("ddf_autorun"), "1", "po zamknięciu tamtego okna i odświeżeniu ruszy");
    assert.equal((b.st.heartbeats || []).filter(h => h.running).length <= 2, true); assert.equal((b.st.heartbeats || []).at(-1).running, true); assert.ok((b.st.heartbeats || []).every(h => /^[\w-]{8,64}$/.test(h.okno)));
  } finally { await close(a, ...(b ? [b] : [])); }
});

await test("Okno, które straciło blokadę (np. spało ponad 3 min), samo się zatrzymuje i nie wznawia", async () => {
  const w = mk(), a = await w.open({ test: { ...FAST, scannerKeepMs: 1500, scannerWatchedMs: 1500, viewEveryMs: 60000 } });
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); for (let i = 0; i < 20; i++) { w.t += 10000; w.scanner.beat(); } // 200 s bez odnowienia
    assert.equal(w.scanner.take({ id: "inne-okno-1", kind: "tlo" }).ok, true); await a.waitLog(/⛔ Skanowanie przejęło inne okno \(w tle\), więc tu się zatrzymuje/, 8000); await a.waitStopped(); assert.equal(await a.ls("ddf_autorun"), null); assert.equal(w.scanner.holder().kind, "tlo", "zatrzymane okno nie zwalnia cudzej blokady");
  } finally { await close(a); }
});

await test("Bot: alert idzie z numerem okna; gdy serwer odpowie, że skanuje inne, okno staje i nic więcej nie wysyła; podgląd nie zmienia ustawień bota", async () => {
  const w = mk(); let lost = false; const pubs = [], discord = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : b.action === "publish" && lost ? { ok: false, status: 409, lost: true, error: "Skanuje teraz inne okno, więc to nic nie wysyła." } : { ok: true, status: 200 };
  const a = await w.open({ cfg: { discordBot: BOT }, world: { discord } }); let b = null;
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); b = await w.open({ cfg: { discordBot: { ...BOT, deal: "999999999999999999" } }, world: { discord } }); await b.page.waitForTimeout(1500);
    assert.equal(b.st.discord.filter(x => x.action === "config").length, 0, "stare ustawienia z podglądu nie nadpisują bota"); lost = true; w.phase = 2; await a.waitLog(/⛔ Skanowanie przejęło inne okno, więc tu się zatrzymuje/, 20000); await a.waitStopped();
    pubs.push(...a.st.discord.filter(x => x.action === "publish")); assert.equal(pubs.length, 1, "jedna próba"); assert.equal(pubs[0].okno, a.st.scannerCalls[0].id); assert.match(pubs[0].alert, /^approved\|2000000675\|900$/); assert.equal(await a.ls("ddf_autorun"), null);
  } finally { await close(a, ...(b ? [b] : [])); }
});

await test("Wznowienie, gdy tamto okno zniknęło bez pożegnania: karta czeka i rusza, gdy blokada wygaśnie", async () => {
  const w = mk(); w.scanner.take({ id: "okno-padniete", kind: "karta", browser: "Edge" }); const tick = (n) => { for (let i = 0; i < n; i++) { w.t += 10000; w.scanner.beat(); } }; tick(2); const a = await w.open({ ls: { ddf_autorun: "1" } }); // padło przed chwilą, więc wygląda jeszcze na żywe
  try {
    await a.waitUntil(async () => JSON.parse((await a.ls("ddf_autorun")) || "0") === 1 && (await a.page.getByRole("button", { name: /Nie wznawiaj/ }).count()) + (await seen(a, "view-only").count()) > 0, 5000, "podgląd"); await a.page.waitForTimeout(6000); assert.equal(Object.keys(a.st.searchCalls).length, 0); await a.waitUntil(() => (a.st.scannerCalls || []).filter(c => c.action === "take").length >= 3, 4000, "próbuje dalej"); assert.equal(await a.countLogs(/⛔/), 0); tick(17);
    await a.waitUntil(() => (a.st.searchCalls.torque || 0) > 0, 8000, "skanowanie po wygaśnięciu"); assert.equal(w.scanner.holder().browser, "Chrome");
  } finally { await close(a); }
});

await test("Dwie karty tej samej przeglądarki: druga widzi stan pierwszej, a po jej zatrzymaniu wczytuje się od nowa i skanuje na wspólnej pamięci, z wynikami pierwszej", async () => {
  const w = mk(); const N2 = { id: "2000000676", title: "Canyon Torque CF Okno B", price: 950 }; w.world.search = (k) => k === "torque" ? [A, ...(w.phase >= 2 ? [N] : []), ...(w.phase >= 3 ? [N2] : [])] : [];
  w.world.detail = (id) => ({ desc: `${GOOD} ${id}`, images: 4, imgSet: id.slice(-2), seller: id }); const a = await w.open(); let b = null;
  try {
    b = await w.open({ keepContext: a.ctx }); await a.start(); await a.waitLog(/Cykl #1 zakończony/); await seen(b, "view-only").waitFor(); assert.match(await seen(b, "view-only").innerText(), /w innej karcie tej przeglądarki/); w.phase = 2;
    await a.waitUntil(() => deals(a.st).length >= 1, 20000, "okazja"); await a.waitQueueEmpty(); await a.waitUntil(async () => JSON.parse((await a.ls("ddf_results")) || "[]").some(r => r.listing.listingId === N.id), 5000, "zapis wyników"); await a.stop(); await a.waitStopped(); await b.page.getByRole("button", { name: /Start — skanuj/ }).waitFor({ timeout: 8000 });
    const loads = b.st.pageLoads; await b.start(); await b.waitUntil(() => b.st.pageLoads === loads + 1, 8000, "wczytanie od nowa"); await b.waitLog(/Cykl #1 zakończony/, 20000); assert.equal(deals(b.st).length, 0, "bez powtórki"); w.phase = 3; await b.waitUntil(() => deals(b.st).length >= 1, 20000, "nowa okazja w drugiej karcie"); await b.page.waitForTimeout(1300);
    assert.deepEqual(JSON.parse(await b.ls("ddf_results")).filter(r => r.analysis.decyzja === "tak").map(r => r.listing.listingId).sort(), [N.id, N2.id], "wyniki pierwszej karty zostały"); assert.equal(b.st.pageLoads, loads + 1, "tylko jedno odświeżenie");
  } finally { if (b) await close(b); await a.close(); }
});

await test("Prawdziwy serwer: odświeżona karta wznawia, zamknięta oddaje blokadę od razu, Chrome po zawieszeniu nie czeka 3 min, restart serwera niczego nie zatrzymuje", async () => {
  const w = mk(), lap = await openLaptop({ world: w.world, test: FAST });
  try {
    const a = await lap.tab(), on = async () => (await lap.get("/api/skaner")).holder; await a.start(); await a.waitLog(/Cykl #1 zakończony/); const me = await a.page.evaluate(() => localStorage.getItem("okno_profil")), first = await on(); assert.equal((await lap.get(`/api/skaner?profil=${me}`)).holder.sameBrowser, true);
    await a.page.reload(); await a.waitLog(/Cykl #1 zakończony/, 20000); assert.ok((await on()).since > first.since); assert.equal(await a.countLogs(/⛔/), 0);
    const b = await lap.tab(); await b.page.getByTestId("view-only").waitFor(); await b.waitLog(/Cykl #1 zakończony/); await a.page.close(); await lap.wait(async () => (await on()) === null, 3000, "blokada wolna"); await b.page.getByRole("button", { name: /Start — skanuj/ }).waitFor({ timeout: 5000 });
    assert.equal((await lap.post("/api/skaner", { action: "take", id: "okno-zawieszone", profile: me, kind: "karta", browser: "Chrome" })).ok, true); // ta sama przeglądarka, okno zniknęło bez pożegnania
    const c = await lap.tab({ ctx: a.ctx, keep: true }); await c.page.getByRole("button", { name: "⏹ Stop", exact: true }).waitFor({ timeout: 12000 }); assert.equal((await on()).browser, "Chrome"); assert.match(await (await fetch(`${lap.base}/api/log?co=skaner`)).text(), /Z 🚀 Uruchamiam skanowanie/); assert.ok(!/api\/skaner/.test(await (await fetch(`${lap.base}/api/log?lines=500`)).text()), "odnawianie nie zapełnia logu serwera");
    await lap.stop(); await lap.start(); await lap.wait(async () => (await on())?.browser === "Chrome", 3000, "blokada po restarcie serwera"); await lap.wait(async () => (await lap.get("/api/skaner")).state?.cycle >= 1, 5000, "stan po restarcie"); assert.equal(await c.countLogs(/⛔/), 0); await b.page.close(); await c.page.close();
  } finally { await lap.close(); }
});

await test("Prawdziwy serwer: karta odświeżona w trakcie wysyłania alertu nie wysyła go drugi raz, a okno bez blokady nie wyśle nic przez webhook", async () => {
  const w = mk(); let slow = 0; w.world.discord = async (b) => { if (b.payload.embeds) { slow++; await new Promise(r => setTimeout(r, 7000)); } return { ok: true, status: 204, retryAfter: null, error: null }; };
  const lap = await openLaptop({ world: w.world, test: FAST });
  try {
    const a = await lap.tab(); await a.start(); await a.waitLog(/Cykl #1 zakończony/); w.phase = 2; await lap.wait(() => slow === 1, 20000, "alert w drodze"); await a.page.reload(); await a.waitLog(/Ten alert był już na Discordzie, nie powtarzam: Canyon Torque CF Okno/, 25000); assert.equal(deals(lap.st).length, 1); await lap.wait(async () => JSON.parse(await a.ls("ddf_outbox")).length === 0, 5000, "kolejka pusta");
    const hook = { webhookUrl: "https://discord.com/api/webhooks/1/x", payload: { content: "x" } }, r = await lap.post("/api/discord", { ...hook, okno: "obce-okno-0001", alert: "approved|1|2" }); assert.deepEqual([r.ok, r.lost, r.status], [false, true, 409]); assert.equal((await lap.post("/api/discord", hook)).ok, true, "próba webhooka z Ustawień działa z każdej karty"); await a.page.close();
  } finally { await lap.close(); }
});

await test("Serwer nie odpowiada: ręczny start mówi dlaczego, wznowienie próbuje co minutę do skutku; przerwa w trakcie skanowania niczego nie psuje", async () => {
  const w = mk(); w.down = true; const a = await w.open(); let broken = true; const c = await w.open({ world: { scannerDown: () => false, scannerFail: () => broken } });
  try {
    await c.start(); await c.waitLog(/❌ Program na laptopie nie pozwala skanować \(Moduł blokady niedostępny\.\), więc nie uruchamiam/, 8000); assert.equal(Object.keys(c.st.searchCalls).length, 0, "awaria blokady to nie zgoda"); broken = false; await c.close();
    await a.start(); await a.waitLog(/❌ Program na laptopie nie odpowiada, więc nie uruchamiam skanowania\. Sprawdź/, 8000); assert.equal(await a.countLogs(/Uruchamiam skanowanie/), 0);
    await a.page.evaluate(() => localStorage.setItem("ddf_autorun", "1")); await a.page.reload(); await a.waitLog(/spróbuję za minutę/, 12000); w.down = false; await a.waitLog(/Uruchamiam skanowanie/, 8000); await a.waitLog(/Cykl #1 zakończony/, 15000);
    w.down = true; await a.page.waitForTimeout(1500); w.down = false; const n = a.st.scannerCalls.length; await a.waitUntil(() => a.st.scannerCalls.length > n + 2, 5000, "odnawia dalej"); assert.equal(await a.countLogs(/⛔|Zatrzymano/), 0);
  } finally { await close(a); }
});

await test("Blokada bez potwierdzenia od ponad 2 minut: okno robi przerwę i samo wraca; STOP w trakcie odzyskiwania blokady zostawia ją wolną", async () => {
  const w = mk(); let broken = (b) => false; const a = await w.open({ test: { ...FAST, scannerUnsureMs: 800 }, world: { scannerFail: (b) => broken(b) } });
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); broken = () => true; await a.waitLog(/⏸️ Program na laptopie od ponad 2 minut nie potwierdza, że to okno może skanować \(Moduł blokady niedostępny\.\)/, 8000); await a.waitLog(/nie pozwala skanować .* — spróbuję za minutę/, 8000); const n = a.st.searchCalls.torque; await a.page.waitForTimeout(1500); assert.equal(a.st.searchCalls.torque, n, "bez zgody nie skanuje"); assert.equal(await a.ls("ddf_autorun"), "1");
    broken = () => false; await a.waitUntil(async () => (await a.countLogs(/Uruchamiam skanowanie/)) >= 2, 8000, "wraca samo"); await a.waitUntil(() => a.st.searchCalls.torque > n, 8000, "skanuje"); assert.equal(await a.countLogs(/⛔/), 0);
    broken = (b) => b?.action === "take"; w.scanner.free({ id: a.st.scannerCalls.at(-1).id }); await a.page.waitForTimeout(500); await a.stop(); broken = () => false; await a.waitStopped(); await a.page.waitForTimeout(600); assert.equal(w.scanner.holder(), null, "zatrzymana karta nie trzyma blokady"); assert.equal(w.scanner.take({ id: "nastepne-okno", kind: "karta" }).ok, true); w.scanner.free({ id: "nastepne-okno" });
  } finally { await close(a); }
});

await test("Wyniki zostają przy szybkim STOP i przejęciu przez drugą kartę oraz przy zamknięciu karty między odnowieniami", async () => {
  const N2 = { id: "2000000676", title: "Canyon Torque CF Okno B", price: 950 }, w = mk(); w.world.search = (k) => k === "torque" ? [A, ...(w.phase >= 2 ? [N] : []), ...(w.phase >= 3 ? [N2] : [])] : []; w.world.detail = (id) => ({ desc: `${GOOD} ${id}`, images: 4, imgSet: id.slice(-2), seller: id });
  const lap = await openLaptop({ world: w.world, test: { ...FAST, scannerKeepMs: 60000, scannerWatchedMs: 60000 } }), ids = async (x) => JSON.parse((await x.ls("ddf_results")) || "[]").map(r => r.listing.listingId);
  try {
    const a = await lap.tab(), b = await lap.tab({ ctx: a.ctx, keep: true }); await a.start(); await a.waitLog(/Cykl #1 zakończony/); w.phase = 2; await a.waitLog(/Wysłano na Discord: Canyon Torque CF Okno/, 20000); await a.stop(); await a.waitStopped(); await b.page.evaluate(() => [...document.querySelectorAll("button")].find(x => /Start — skanuj/.test(x.textContent))?.click()); await b.start().catch(() => {}); await b.waitLog(/Cykl #1 zakończony/, 25000); await b.page.waitForTimeout(1300); assert.ok((await ids(b)).includes(N.id), "szybki STOP");
    const c = await lap.tab({ ctx: a.ctx, keep: true }); await c.page.waitForTimeout(1200); w.phase = 3; await b.waitLog(/Wysłano na Discord: Canyon Torque CF Okno B/, 20000); await b.page.waitForTimeout(1300); await b.page.close(); await lap.wait(async () => (await lap.get("/api/skaner")).holder === null, 3000, "blokada wolna"); await a.page.close();
    await c.page.getByRole("button", { name: /Start — skanuj/ }).waitFor({ timeout: 65000 }).catch(() => {}); if (await c.page.getByRole("button", { name: /Start — skanuj/ }).count()) await c.start(); await c.waitLog(/Cykl #1 zakończony/, 25000); await c.page.waitForTimeout(1300); assert.deepEqual((await ids(c)).filter(x => x !== A.id).sort(), [N.id, N2.id], "zamknięcie między odnowieniami"); assert.equal(deals(lap.st).length, 2);
  } finally { await lap.close(); }
});

await test("Stan dla podglądu nie zawiera kluczy, webhooków ani tokenu, nawet gdy błąd AI wypisze klucz", async () => {
  const w = mk(), keys = { claudeKey: "tajny-klucz-anthropic-0001", cheapdevKey: "cd.0002~klucz+z/dziwnymi=znakami", groqClassifierKey: "groqA-klucz-0003,groqB-klucz-0004", discordWebhook: "https://discord.com/api/webhooks/123/ABCdef-0005", statusWebhook: "https://discord.com/api/webhooks/124/ABCdef-0006" };
  const a = await w.open({ cfg: { ...keys, discordBot: { on: false, token: "token-bota-klucz-0007", guild: "1" } }, world: { groq: () => ({ choices: [{ message: { content: "powód\nfull" }, finish_reason: "stop" }] }), ai: (b) => b.action ? {} : { __status: 401, __json: { error: { message: `Incorrect API key provided: ${b.apiKey || keys.claudeKey}. ${"x".repeat(125)} ${b.apiKey || keys.claudeKey}` } } } } });
  try {
    await a.start(); await a.waitLog(/Cykl #1 zakończony/); w.phase = 2; await a.waitLog(/Incorrect API key provided/, 20000); await a.page.waitForTimeout(1200);
    const sent = JSON.stringify(a.st.scannerCalls), kept = JSON.stringify(w.scanner.view()); assert.match(kept, /Incorrect API key provided: \[klucz\]/); assert.ok(!kept.includes(keys.claudeKey.slice(0, 13)) && !sent.includes(keys.claudeKey.slice(0, 13)), "klucz ucięty przy skracaniu komunikatu też znika");
    for (const x of [keys.claudeKey, keys.cheapdevKey, "groqA-klucz-0003", "groqB-klucz-0004", "ABCdef-0005", "ABCdef-0006", "token-bota-klucz-0007"]) { assert.ok(!sent.includes(x), `wysłane: ${x}`); assert.ok(!kept.includes(x), `w stanie: ${x}`); }
    const last = a.st.scannerCalls.filter(c => c.state).at(-1).state; assert.ok(last.seen >= 1 && last.app.startsWith("v6.") && last.jobs.length >= 1); const ns = a.st.scannerCalls.flatMap(c => (c.log || []).map(l => l.n)); assert.equal(new Set(ns).size, ns.length, "każda linia dziennika raz"); assert.ok(a.st.scannerCalls.filter(c => c.results).length <= 4, "wyniki tylko po zmianie");
    assert.ok(!(await a.ls("ddf_events")).includes(keys.claudeKey), "w dzienniku zdarzeń też bez klucza"); assert.ok(!JSON.stringify(a.st.discord).includes(keys.claudeKey), "ani na Discordzie"); // zmiana klucza: stary dalej jest wycinany
    await a.page.getByRole("button", { name: "⚙️ Ustawienia" }).click(); const field = a.page.locator(`input[value="${keys.claudeKey}"]`).first(); await field.fill("nowy-klucz-anthropic-0009"); await a.page.waitForTimeout(900); await a.page.getByRole("button", { name: "🔍 Skaner" }).click(); await a.stop(); await a.waitStopped(); await a.page.waitForTimeout(400);
    const after = JSON.stringify(w.scanner.view()) + JSON.stringify(a.st.scannerCalls) + (await a.ls("ddf_events")); assert.ok(!after.includes(keys.claudeKey)); assert.ok(!after.includes("nowy-klucz-anthropic-0009"));
  } finally { await close(a); }
});

console.log(results.join("\n"));
await closeBrowser();
process.exit(results.some(r => r.startsWith("❌")) ? 1 : 0);
