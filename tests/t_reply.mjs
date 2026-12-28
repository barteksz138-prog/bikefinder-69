// v6.64: tłumacz rozmowy ze sprzedawcą, wiadomości do skopiowania na telefonie, rowery w pobliżu i /odbiory.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService, PICKUPS_COMMAND } from "../lib/discord-service.mjs";
import { MESSAGE_FIELD, followUpText, sellerText } from "../lib/deals.mjs";
import { REPLY_STATES, checkReply, createReplies, redact, replyMessage, restore, scamSigns } from "../lib/reply.mjs";
import { REGIONS, plzDistance, plzPoint } from "../lib/plz.mjs";
import { facebookPost, inquiryText, waText } from "../lib/carriers.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const ODP = JSON.parse(fs.readFileSync(new URL("./dane/odpowiedzi.json", import.meta.url), "utf8")); // 30 zmyślonych odpowiedzi
const HOUR = 3600e3, DAY = 24 * HOUR;
const GUILD = "123456789012345678", DEAL = "223456789012345678", NEAR = "323456789012345678";
const OWNER = { user: { id: "700000000000000001", username: "wlasciciel" }, nick: "Szef", permissions: "32" };
const MATE = { user: { id: "700000000000000002", username: "kolega" }, permissions: "0" };
const A = "3600933629", B = "3600933630", C = "3600933631"; // Bad Rappenau, Stuttgart (51 km), Hamburg
const link = (lid) => `https://www.kleinanzeigen.de/s-anzeige/rower/${lid}-217-1234`;
const page = (lid, { deleted = false } = {}) => `<link rel="canonical" href="${link(lid)}"/><script>showPausedVeil: false, showDeletedVeil: ${deleted}</script><h1 id="viewad-title">Rower</h1><h2 id="viewad-price">900 €</h2><p id="viewad-description-text">Opis</p>`;
const MSG_TEXT = "Hallo,\nist das Rad noch zu haben?\nViele Grüße\nJan";
const embedOf = (title, lid, place) => ({ title: `🚲 ${title}`, url: link(lid), color: 1, fields: [{ name: "📍 Lokalizacja", value: place, inline: true }, { name: MESSAGE_FIELD, value: "```\n" + MSG_TEXT + "\n```" }] });

async function setup() {
  const w = { t: Date.UTC(2026, 11, 23, 11, 0), calls: [], n: 0, dir: fs.mkdtempSync(path.join(os.tmpdir(), "ddf-reply-")), gone: new Set() };
  const fetchImpl = async (url, o = {}) => {
    const c = { url: String(url).replace("https://discord.com/api/v10", ""), method: o.method, body: typeof o.body === "string" ? JSON.parse(o.body) : o.body };
    w.calls.push(c);
    const special = w.discord?.(c) || (c.url === "/users/@me/channels" ? { status: 403 } : null); if (special) /* v6.90: wyłączone wiadomości prywatne; rozmowę na priv sprawdza t_notify.mjs */ return { ok: special.status < 300, status: special.status, headers: new Headers(), json: async () => special.json ?? {} };
    const json = c.method === "POST" && /^\/channels\/\d+\/messages$/.test(c.url) ? { id: String(523456789012345600n + BigInt(++w.n)), channel_id: c.url.split("/")[2] } : {};
    return { ok: true, status: 200, headers: new Headers(), json: async () => json };
  };
  class WS { send() {} close() {} }
  w.svc = createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: WS, log: (m) => (w.logs ||= []).push(m), now: () => w.t, statsTickMs: 0, dealsGapMs: 0,
    scrape: async (url) => ({ status: 200, text: page(/(\d{10})-217/.exec(url)[1], { deleted: w.gone.has(/(\d{10})-217/.exec(url)[1]) }) }) });
  await w.svc.bridge({ action: "config", setup: { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL, near: NEAR }, buyer: { pay: "instant", town: "Testowo", name: "Jan" } });
  w.publish = (lid, title, place, o = {}) => w.svc.bridge({ action: "publish", category: "deal", noticeId: "d-" + lid, payload: { embeds: [embedOf(title, lid, place)] },
    evaluation: { url: link(lid), title, verdict: "approved", model: "m", reason: "r", category: "full", priceEur: 900 }, ...o, deal: { location: place, ebike: false, limit: 960, ...(o.deal || {}) } });
  const send = async (type, data, member, message) => {
    const n = w.calls.length;
    await w.svc.handleInteraction({ id: "i" + n, token: "tok", application_id: "app", type, guild_id: GUILD, channel_id: DEAL, member, data, message });
    const mine = w.calls.slice(n);
    return { body: mine.find((c) => /\/callback$/.test(c.url)).body, edit: mine.find((c) => /@original$/.test(c.url))?.body, follow: mine.find((c) => c.url === "/webhooks/app/tok")?.body, calls: mine };
  };
  w.click = (custom_id, member = OWNER, flags = 0, message = {}) => send(3, { custom_id }, member, { id: "9".repeat(18), flags, ...message });
  w.command = (name, member = OWNER) => send(2, { name }, member);
  w.submit = (custom_id, fields, member = OWNER) => send(5, { custom_id, components: Object.entries(fields).map(([k, v]) => ({ type: 18, component: { type: 4, custom_id: k, value: v } })) }, member);
  // atrapa karty skanera: bierze zlecenie i oddaje odpowiedź AI
  w.card = (answer) => { w.jobs = []; return (async () => { const job = await w.svc.replies.wait(5000); w.jobs.push(job); if (job) w.handed = await w.svc.bridge({ action: "reply-done", id: job.id, lease: job.lease, ...(typeof answer === "function" ? answer(job) : { reply: answer }) }); })(); };
  w.view = (lid) => { const r = w.svc.deals.get(lid); return w.svc.deals.view(r); };
  return w;
}
const ids = (row) => (row?.components || []).map((c) => c.custom_id);
const fieldOf = (view, name) => view.embeds[0].fields.find((f) => f.name === name)?.value;
const AI = { stan: "inna_cena", cena_eur: 940, sens: "Chce 940 €. Prosi o telefon pod [telefon 1].", uwagi: [], brakuje: ["czy przyjmujesz 940 €"], odpowiedz_de: "Danke, ich überlege es mir und melde mich.\n\nViele Grüße\nIhr Käufer", odpowiedz_pl: "Dziękuję, przemyślę to i dam znać." };

await test("Dane kontaktowe: telefon, e-mail, konto, ulica i link znikają przed wysłaniem do AI i wracają po odpowiedzi; ceny, daty i części zostają", () => {
  const t = "Lindenweg 5, 74906 Bad Rappenau, Tel. +49 151 / 123 45 67 oder 07264-12345, mail test@example.com, IBAN DE89 3704 0044 0532 0130 00";
  const r = redact(t);
  assert.equal(r.text, "[adres 1], 74906 Bad Rappenau, Tel. [telefon 1] oder [telefon 2], mail [e-mail 1], IBAN [konto 1]");
  assert.equal(restore(r.text, r.map), t);
  assert.equal(redact("schau hier https://zahlung.example.com/x?token=abc oder www.kleinanzeigen.de/s-anzeige/x/1-2").text, "schau hier [link do zahlung.example.com] oder [link do kleinanzeigen.de]");
  for (const same of ["Am 24.12.2026 ab 09:30, 1.150 € VB", "gern 01.01.2026", "Federweg 160, Kettenstrebe 450 mm", "Rahmennr. WSBC602123456789", "Laufzeit 0 bis 5 Jahre, 700 Euro", "das Rad ist weg 5 min zu spät"]) assert.equal(redact(same).text, same);
  assert.equal(redact("0151 0000000 oder 0151 0000000").text, "[telefon 1] oder [telefon 1]", "ten sam numer = ten sam znacznik");
  const a = redact("Tel 0151 0000000"), b = redact("mój numer 600 000 000, jego 0151 0000000", a.map); assert.equal(b.text, "mój numer [telefon 2], jego [telefon 1]", "numery obu osób się nie mylą"); assert.deepEqual(b.map, { "[telefon 1]": "0151 0000000", "[telefon 2]": "600 000 000" });
  assert.equal(redact("1 150 000 zł, 100 200 300 €").text, "1 150 000 zł, 100 200 300 €");
  assert.equal(redact("tel. 600700800, odbiór ul. Polna 5/2, os. Leśne 12 m. 4, tel.600 70 08 00, ul. 3 maja 12, Rahmennr. 602123456789").text, "tel. [telefon 1], odbiór [adres 1], [adres 2], tel.[telefon 2], [adres 3], Rahmennr. 602123456789", "v6.68: polski numer bez spacji i polski adres"); for (const same of ["Al 6061", "os. 20 mm", "aluminium 7005"]) assert.equal(redact(same).text, same);
  // przypadki znalezione w przeglądzie przez ChatGPT i Gemini
  for (const [a, b] of [["Termin 01.02.2027\n0176 12345678", "Termin 01.02.2027\n[telefon 1]"], ["0176 12345678 01.02.2027", "[telefon 1] 01.02.2027"], ["Kontakt 0176/123 45 67 oder 07264.12345", "Kontakt [telefon 1] oder [telefon 2]"], ["Abholung Schulweg 7, 10115 Berlin", "Abholung [adres 1], 10115 Berlin"], ["Abholung Am Markt 7, 10115 Berlin", "Abholung [adres 1], 10115 Berlin"],
    ["An der Kirche 12", "[adres 1]"], ["berliner allee 45", "[adres 1]"], ["hauptstr 12a", "[adres 1]"], ["wohne Mühlenberg 5, 74906", "wohne [adres 1], 74906"], ["max at gmx punkt de", "[e-mail 1]"], ["max [at] gmx [dot] de", "[e-mail 1]"], ["de89 3704 0044 0532 0130 00", "[konto 1]"]]) { const x = redact(a); assert.equal(x.text, b); assert.equal(restore(x.text, x.map), a); }
  for (const same of ["Am Samstag 14 Uhr", "am Samstag 14 oder 15 Uhr", "Im Dezember 2026", "Am Rahmen 2 Kratzer, sonst top", "An der Gabel 160 mm Federweg", "geht nicht weg 500 will ich haben", "Zum Preis 650, sonst nicht", "Bikepark Winterberg 2025", "Im Umkreis 20 km", "650 VB, 27,5 Zoll, 160/150 mm", "Rahmengröße L 180-190 cm", "XT 12-fach 10-51", "ca20 euro mehr oder weniger geht auch noch", "am besten 24.12.2026 oder 27.12."]) assert.equal(redact(same).text, same);
});

await test("Sygnały oszustwa: wszystkie 4 z 30 zmyślonych odpowiedzi i żadna zwykła", () => {
  for (const r of ODP) assert.equal(scamSigns(r.tekst).length > 0, r.oszustwo, `nr ${r.id}: ${r.tekst}`);
  assert.match(scamSigns(ODP[22].tekst).join(" "), /PayPal dla znajomych.*zaliczki/); assert.match(scamSigns(ODP[23].tekst).join(" "), /danych karty.*link do example\.com/);
  assert.match(scamSigns(ODP[24].tekst).join(" "), /kod/); assert.match(scamSigns(ODP[25].tekst).join(" "), /z góry.*kuriera/);
  for (const bad of ["50 € Anzahlung, sonst nicht", "ohne Anzahlung reservier ich nix", "Vorkasse per Überweisung bitte", "schick mir den Code aus der SMS", "Paypal an Freunde bitte", "Bitte das Geld vorab überweisen", "Erst Überweisung vorab, dann Übergabe"]) assert.ok(scamSigns(bad).length, bad);
  for (const ok of ["Kein Paypal Freunde, nur bar oder Käuferschutz.", "Kann dir vorab noch 2 Bilder schicken, Zahlung bar bei Abholung.", "Bitte keine hohe Anzahlung nötig.", "Keine 50 € Anzahlung.", "Bitte keine Vorkasse, nur Barzahlung.", "Vorkasse mach ich nicht", "Schick mir dann den Code vom Fahrradschloss", "Ich schicke dir den Code für die Garage", "Ich habe einen eigenen Kurier beauftragt, Bezahlung bar bei Übergabe.", "Per PayPal mit Käuferschutz geht auch, Familie freut sich",
    "Anzahlung nicht nötig", "ohne Anzahlung reservier ich", "PayPal geht auch, mit Käuferschutz", "Den Code fürs Schloss kriegt der Fahrer", "Du kannst vorab gern anrufen", "Zahlung vorab geht auch, wie du willst", "Hier die Anzeige: www.kleinanzeigen.de/s-anzeige/x/1-2"]) assert.deepEqual(scamSigns(ok), [], ok);
  assert.equal(scamSigns("Bitte vorher überweisen, dann kann der Fahrer kommen").length, 1);
  assert.equal(scamSigns("Bitte vorher überweisen, dann kann der Fahrer kommen", { pay: "prepay" }).length, 0, "przy przelewie przed odbiorem to własny wybór kupującego");
});

await test("Wynik AI sprawdzony: cena tylko z rozmowy, obca kwota oznaczona, bez linków, jedno pożegnanie z podpisem", () => {
  const base = { text: "340 wär mein letzter preis", want: "", known: [300], name: "Jan" };
  const r = checkReply({ stan: "inna_cena", cena_eur: 340, sens: "Chce 340 €.", odpowiedz_de: "Okay, 320 € wären für mich möglich. Mehr hier: https://x.example/y\nMit freundlichen Grüßen\nMax", odpowiedz_pl: "x" }, base);
  assert.equal(r.cena, 340); assert.deepEqual(r.strange, [320]); assert.ok(!/https?:/.test(r.de)); assert.match(r.de, /\n\nViele Grüße\nJan$/); assert.equal((r.de.match(/Grüße/g) || []).length, 1); assert.ok(!/Max/.test(r.de));
  assert.equal(checkReply({ stan: "zgoda", cena_eur: 300, sens: "x" }, { text: "Einverstanden", known: [300] }).cena, 300, "zgoda bez kwoty: tylko moja propozycja");
  assert.equal(checkReply({ stan: "zgoda", cena_eur: 299, sens: "x" }, { text: "Einverstanden", known: [300] }).cena, null, "kwoty zmyślonej przez AI nie pokazuję");
  assert.equal(checkReply({ stan: "inna_cena", cena_eur: 1150, sens: "x" }, { text: "bei 1.150 € treffen?" }).cena, 1150);
  const loose = checkReply({ stan: " Inna cena ", cena_eur: "1.150 €", sens: "x" }, { text: "bei 1.150 € treffen?" }); assert.deepEqual([loose.state, loose.cena], ["inna_cena", 1150], "drobne odstępstwa od formatu");
  assert.equal(checkReply({ stan: "cokolwiek", sens: "x" }, { text: "hm" }).state, "niejasne"); assert.equal(checkReply({ sens: "", odpowiedz_de: "Hallo" }, { text: "", want: "napisz" }).state, null);
  assert.equal(checkReply({ odpowiedz_de: "Geht klar, 500 €." }, { text: "ok", want: "zgoda na 500", name: "" }).strange.length, 0); assert.match(checkReply({ odpowiedz_de: "Danke." }, { text: "ok" }).de, /Danke\.\n\nViele Grüße$/);
  const cena = (v, text) => checkReply({ stan: "inna_cena", cena_eur: v, sens: "x" }, { text }).cena;
  assert.deepEqual([cena(176, "ruf an 0176 12345678"), cena(650.99, "650,99 € letzter Preis"), cena(1200, "Preis ist 1,2k"), cena(1150, "1150.- VB"), cena(1150, "1.150,- FP")], [null, 650, 1200, 1150, 1150], "numer telefonu to nie cena; grosze, skrót k i myślnik");
  assert.deepEqual(checkReply({ odpowiedz_de: "Ok, 1150.- € passt" }, { text: "hm" }).strange, [1150]);
  for (const [a, b] of [["Danke!\nViele Grüße, Max", "Danke!"], ["Danke! LG", "Danke!"], ["Danke und viele Grüße!", "Danke"], ["Viel Erfolg", "Viel Erfolg"], ["Danke, schöne Grüße an deine Frau", "Danke, schöne Grüße an deine Frau"]]) assert.equal(checkReply({ odpowiedz_de: a }, { text: "x", name: "Jan" }).de, `${b}\n\nViele Grüße\nJan`);
  assert.deepEqual(checkReply(null, { text: "ok" }).de, ""); assert.equal(Object.keys(REPLY_STATES).length, 8);
});

await test("Kolejka: karta czeka na zlecenie, wynik wraca; zamknięta karta, limit osoby, dzierżawa i zwrot zlecenia", async () => {
  let t = 1e6; const q = createReplies({ now: () => t, rateMs: 5000 });
  assert.equal(q.alive(), false);
  const waiting = q.wait(5000); assert.equal(q.alive(), true);
  const asked = q.ask({ text: "a" }, "u1"); const job = await waiting; assert.equal(job.text, "a");
  assert.match((await q.ask({ text: "b" }, "u1")).error, /chwila/); assert.equal(q.done(job.id, "zla-dzierzawa", {}), false); assert.equal(q.done(job.id, job.lease, { reply: 1 }), true); assert.deepEqual(await asked, { reply: 1 });
  t += 6000; const p2 = q.ask({ text: "c" }, "u1"), j2 = await q.wait(5); assert.equal(await q.wait(5), null, "to samo zlecenie nie idzie dwa razy"); t += 131e3; const j2b = await q.wait(5); assert.equal(j2b.id, j2.id, "karta padła w trakcie → zlecenie bierze następna");
  q.release(j2b.id, j2b.lease); const j2c = await q.wait(5); assert.notEqual(j2c.lease, j2b.lease); q.done(j2c.id, j2c.lease, { reply: 2 }); assert.deepEqual(await p2, { reply: 2 });
  const stop = new AbortController(), w = q.wait(5000, stop.signal); stop.abort(); assert.equal(await w, null); t += 5000; assert.equal(q.alive(), true, "odświeżenie karty trwa kilka sekund"); t += 5000; assert.equal(q.alive(), false, "a potem karta jest zamknięta");
  const slow = createReplies({ expiresMs: 20 }); assert.match((await slow.ask({}, "x")).error, /nie odpowiedziała/);
  const key = q.remember({ lid: "1", text: "x", want: "" }); assert.equal(q.recall(key).text, "x"); t += 61 * 60e3; assert.equal(q.recall(key), null, "rozmowa znika po godzinie, także bez następnej");
  // dwie otwarte karty: spóźniona pierwsza oddaje dobre tłumaczenie → liczy się; jej błąd nie przerywa drugiej
  t += 6000; const p3 = q.ask({ text: "d" }, "u1"), a = await q.wait(5); t += 131e3; const b = await q.wait(5); assert.equal(q.done(a.id, a.lease, { error: "x" }), false); assert.equal(q.done(a.id, a.lease, { reply: 3 }), true); assert.deepEqual(await p3, { reply: 3 }); assert.equal(q.done(b.id, b.lease, { reply: 4 }), false);
});

await test("Pod prowadzoną okazją: okienko, tekst do AI bez danych, wynik po polsku i osobna wiadomość z samym niemieckim; status „Odpisał” sam", async () => {
  const w = await setup(); await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau");
  assert.ok(!ids(w.view(A).components[1]).some((x) => /^say:/.test(x)), "wolna okazja: najpierw wiadomość, tłumacz dopiero po napisaniu");
  await w.click(`deal:wrote:${A}`); assert.ok(ids(w.view(A).components[1]).includes(`say:open:${A}`)); assert.ok(!ids(w.view(A).components[1]).includes(`deal:text:${A}`));
  const form = (await w.click(`say:open:${A}`)).body; assert.equal(form.type, 9); assert.equal(form.data.components.length, 2); for (const c of form.data.components) assert.ok(c.label.length <= 45 && c.component.placeholder.length <= 100 && c.component.required === false);
  const seller = "Hi, 900 ist zu wenig. 940 und wir sind uns einig. Ruf an 0151 0000000";
  const off = await w.submit(`say:go:${A}`, { text: seller, want: "" }); assert.match(off.body.data.content, /Karta skanera na laptopie nie odpowiada/);
  assert.match((await w.submit(`say:go:${A}`, { text: "", want: "" })).body.data.content, /Wklej wiadomość/);
  const card = w.card(AI), r = await w.submit(`say:go:${A}`, { text: seller, want: "" }); await card;
  assert.equal(r.body.type, 5); assert.equal(r.body.data.flags, 64);
  assert.equal(w.jobs[0].text, "Hi, 900 ist zu wenig. 940 und wir sind uns einig. Ruf an [telefon 1]"); assert.deepEqual(w.jobs[0].deal, { title: "Specialized Enduro", price: 900, offer: null }); assert.equal(w.jobs[0].pay, "instant"); assert.ok(!/0151|Testowo|Jan/.test(JSON.stringify(w.jobs[0])));
  assert.match(r.edit.content, /^💶 Podaje inną cenę · \*\*940 €\*\* Opłaca się: Twój limit to 960 €\./); assert.match(r.edit.content, /0151 0000000/); assert.match(r.edit.content, /Uzupełnij sam: czy przyjmujesz 940 €/); assert.match(r.edit.content, /Zaznaczyłem przy okazji „Odpisał”/); assert.match(r.edit.content, /Odpowiedź niżej znaczy:\*\* Dziękuję/);
  assert.deepEqual(r.follow, { allowed_mentions: { parse: [] }, flags: 68, content: "Danke, ich überlege es mir und melde mich.\n\nViele Grüße\nJan" });
  assert.equal(w.svc.deals.get(A).status, "replied"); assert.equal(w.svc.deals.get(A).remindAt, null, "przypomnienie skasowane"); assert.ok(r.calls.some((c) => c.method === "PATCH" && /^\/channels/.test(c.url)), "wiadomość z okazją zmieniona w tle");
  // „Zmień odpowiedź”: okienko z tym samym tekstem
  const again = ids(r.edit.components[0])[0]; assert.match(again, /^say:again:/); const f2 = (await w.click(again)).body; assert.equal(f2.data.custom_id, `say:go:${A}`); assert.equal(f2.data.components[0].component.value, seller);
  assert.match((await w.click("say:again:00000000-0000")).body.data.content, /już nie pamiętam/);
});

await test("Inne wyniki: sprzedany → „Odpadło” jednym kliknięciem, zgoda → transport, oszustwo z ostrzeżeniem, za drogo, cudzy rower bez zmiany statusu, błąd AI", async () => {
  const w = await setup(); await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau"); await w.click(`deal:wrote:${A}`);
  const ask = async (text, reply, member = OWNER, lid = A) => { w.t += 10e3; const c = w.card(reply), r = await w.submit(`say:go:${lid}`, { text, want: "" }, member); await c; return r; };
  let r = await ask("Weg.", { stan: "sprzedany", sens: "Roweru już nie ma.", odpowiedz_de: "Danke!" }, MATE); assert.equal(w.svc.deals.get(A).status, "wrote", "kolega bez uprawnień nie zmienia statusu"); assert.ok(!ids(r.edit.components[0]).includes(`deal:why:${A}:sold`));
  r = await ask("Weg.", { stan: "sprzedany", sens: "Roweru już nie ma.", odpowiedz_de: "Danke!" }); assert.ok(ids(r.edit.components[0]).includes(`deal:why:${A}:sold`)); assert.equal(w.svc.deals.get(A).status, "wrote");
  r = await ask("passt, 900 ok", { stan: "zgoda", cena_eur: 900, sens: "Zgadza się na 900 €.", odpowiedz_de: "Super, danke!" }); const tr = ids(r.edit.components[0]).find((x) => /^tr:new:/.test(x)); assert.equal(tr, `tr:new:${A}`);
  const t = (await w.click(tr, OWNER, 64)).body; assert.equal(t.type, 4, "transport otwiera się obok, tłumaczenie zostaje"); assert.match(t.data.embeds[0].title, /Transport/);
  r = await ask("990 letzter Preis", { stan: "inna_cena", cena_eur: 990, sens: "Chce 990 €." }); assert.match(r.edit.content, /Za drogo: opłaca się do 960 €/); assert.equal(r.follow, undefined, "bez odpowiedzi AI nie ma drugiej wiadomości");
  r = await ask(ODP[22].tekst, { stan: "zgoda", cena_eur: 600, sens: "Chce zaliczki." }); assert.match(r.edit.content, /🚨 Chce PayPal dla znajomych/, "ostrzeżenie z programu, nawet gdy AI go nie widzi");
  r = await ask("hm", () => ({ error: "AI nie odpowiedziała. Spróbuj jeszcze raz za chwilę." })); assert.match(r.edit.content, /Nie udało się przetłumaczyć: AI nie odpowiedziała/);
  // Discord nie przyjął wyjaśnienia → sam niemiecki tekst też nie idzie; przy limicie (429) jedna powtórka
  w.discord = (c) => /@original$/.test(c.url) ? { status: 500 } : null; r = await ask("990 letzter Preis", { stan: "inna_cena", cena_eur: 990, sens: "Chce 990 €.", odpowiedz_de: "Danke!" }); assert.equal(r.follow, undefined);
  let tries = 0; w.discord = (c) => /@original$/.test(c.url) && ++tries === 1 ? { status: 429, json: { retry_after: 0.05 } } : null; r = await ask("990 letzter Preis", { stan: "inna_cena", cena_eur: 990, sens: "Chce 990 €.", odpowiedz_de: "Danke!" }); assert.equal(tries, 2); assert.match(r.follow.content, /^Danke!/); w.discord = null;
  // z panelu, bez okazji: tylko „napisz po niemiecku”
  w.t += 10e3; const c = w.card({ stan: "niejasne", sens: "", odpowiedz_de: "Wann passt es Ihnen?", odpowiedz_pl: "Kiedy Panu pasuje?" }); r = await w.submit("say:go:0", { text: "", want: "zapytaj, kiedy mu pasuje, mój numer 600 000 000" }, MATE); await c; assert.equal(w.jobs[0].want, "zapytaj, kiedy mu pasuje, mój numer [telefon 1]");
  assert.equal(w.jobs[0].deal, null); assert.match(r.edit.content, /^\**Odpowiedź niżej znaczy|Odpowiedź niżej znaczy/); assert.ok(!/Nie wiadomo, czego chce/.test(r.edit.content)); assert.match(r.follow.content, /^Wann passt es Ihnen\?/);
  assert.equal((await w.svc.bridge({ action: "reply-done", id: "x", lease: "y" }))[0], 400); assert.equal((await w.svc.bridge({ action: "reply-done", id: "00000000-0000-0000-0000-000000000000", lease: "00000000-0000-0000-0000-000000000000", reply: {} }))[0], 409);
});

await test("Teksty do skopiowania na telefonie: wiadomość do sprzedawcy, ponowienie, zapytanie i post jako sam tekst bez ramki", async () => {
  const w = await setup(); await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau");
  const sent = w.calls.find((c) => c.url === `/channels/${DEAL}/messages`).body; assert.equal(ids(sent.components[1])[0], `deal:text:${A}`);
  const m = (await w.click(`deal:text:${A}`, MATE)).body; assert.deepEqual([m.type, m.data.content, m.data.flags, m.data.embeds], [4, MSG_TEXT, 68, undefined]);
  // starszy alert ma inną kwotę niż późniejszy „do negocjacji”: kopiuje się tekst z klikniętej wiadomości, także gdy okazja wypadła już z pamięci
  const old = await w.click(`deal:text:${A}`, OWNER, 0, { embeds: [{ fields: [{ name: MESSAGE_FIELD, value: "```\nIch biete 600 €.\n```" }] }] }); assert.equal(old.body.data.content, "Ich biete 600 €."); assert.equal((await w.click("deal:text:1234567890", OWNER, 0, { content: "✉️ Wiadomość do sprzedawcy:\n```\nHallo\n```" })).body.data.content, "Hallo");
  assert.equal((await w.click(`tr:text:${A}`, OWNER, 64, { embeds: [{ description: "x\n```\ndwa rowery\n```" }] })).body.data.content, "dwa rowery", "zapytanie takie, jakie widać nad przyciskiem");
  assert.equal(sellerText({ content: "**tytuł**\n✉️ Wiadomość do sprzedawcy:\n```\nHallo\nda\n```\nreszta" }), "Hallo\nda"); assert.equal(sellerText({ embed: { fields: [] } }), null);
  assert.equal((await w.click(`deal:nudge:${A}`)).body.data.content, followUpText({ name: "Jan" }));
  const q = (await w.click(`tr:text:${A}`)).body.data.content; assert.match(q, /^Dzień dobry,\nszukam transportu roweru z Niemiec\.\nOdbiór: 74906 Bad Rappenau\nDostawa: Testowo\n/); assert.ok(!q.includes("```"));
  const fb = await w.click(`tr:fb:${A}`); assert.match(fb.body.data.content, /^Szukam transportu roweru/); assert.ok(!fb.body.data.content.includes("```")); assert.match(fb.follow.content, /Dodaj przewoźnika/); assert.equal(ids(fb.follow.components[0])[0], "tr:add");
  assert.ok(ids((await w.click(`tr:open:${A}:0`)).body.data.components[1]).includes(`tr:text:${A}`));
  // przypomnienie po dobie też ma przycisk z samym tekstem
  await w.click(`deal:wrote:${A}`); w.t += DAY + HOUR; await w.svc.deals.tick(); const rem = w.calls.filter((c) => c.method === "POST" && c.url === `/channels/${DEAL}/messages`).at(-1).body; assert.match(rem.content, /minęła doba/); assert.deepEqual(ids(rem.components[0]), [`deal:nudge:${A}`]);
});

await test("Kody pocztowe: odległości zgodne z mapą, każdy region ma swoje kody, nieznany kod → środek regionu", () => {
  for (const [a, b, km] of [["70173", "80331", 190], ["10115", "20095", 255], ["50667", "60311", 152], ["01067", "04109", 100]]) assert.ok(Math.abs(plzDistance(a, b) - km) <= 5, `${a}–${b}: ${plzDistance(a, b)} km`);
  assert.equal(plzDistance("74906", "70173"), 51); assert.equal(plzDistance("70173", "70173"), 0); assert.equal(plzDistance("70173", "abc"), null); assert.equal(plzDistance("70173", null), null);
  assert.deepEqual(plzPoint("99999"), REGIONS["99"]); assert.equal(plzPoint("00001"), null);
});

await test("Rowery w pobliżu: kupiony widać przy sąsiedniej okazji, dalekiego nie; po dojechaniu znika; /odbiory układa grupy", async () => {
  const w = await setup(); await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau"); await w.publish(B, "Cube [Stereo] 140", "70173 Baden-Württemberg - Stuttgart", { deal: { ebike: true } }); await w.publish(C, "Radon Slide", "20095 Hamburg");
  assert.equal(fieldOf(w.view(B), "🧭 W pobliżu"), undefined, "dwa wolne rowery: bez dopisku pod okazją");
  assert.equal((await w.command("odbiory")).body.data.embeds[0].fields.length, 1, "ale w /odbiory są razem");
  await w.click(`deal:take:${A}`); await w.svc.deals.act(A, "bought", { id: OWNER.user.id, name: "Szef", manager: true }, { price: 850 });
  assert.match(fieldOf(w.view(B), "🧭 W pobliżu"), /^kupiony: \[Specialized Enduro\]\(https:\/\/www\.kleinanzeigen\.de\/s-anzeige\/rower\/3600933629-217-1234\), 51 km$/); assert.ok(ids(w.view(B).components[1]).includes(`near:show:${B}`));
  assert.match(fieldOf(w.view(A), "🧭 W pobliżu"), /^wolny: \[Cube \\\[Stereo\\\] 140\]/, "przy prowadzonym widać też wolne"); assert.equal(fieldOf(w.view(C), "🧭 W pobliżu"), undefined);
  const before = w.calls.length; await w.svc.deals.tick(); assert.ok(w.calls.slice(before).some((c) => c.method === "PATCH" && c.body.embeds?.[0]?.fields.some((f) => f.name === "🧭 W pobliżu" && /kupiony/.test(f.value))), "wiadomość sąsiada poprawiona sama");
  const near = (await w.click(`near:show:${B}`, MATE)).body.data; assert.match(near.content, /✅ kupiony: \[Specialized Enduro\]/); assert.match(near.content, /74906 Bad Rappenau · 51 km/); assert.equal(near.flags, 68);
  const pick = (await w.command("odbiory", MATE)).body.data; assert.equal(pick.embeds[0].fields.length, 1); assert.match(pick.embeds[0].fields[0].name, /^1\. Okolice: Heilbronn · 2 rowery$/); assert.match(pick.embeds[0].fields[0].value, /✅ kupiony.*\n🆓 wolny.*51 km · widziany <t:\d+:R>/); assert.deepEqual(ids(pick.components[0]), [`tr:new:${A}`]);
  for (const row of [w.view(A), w.view(B)].flatMap((v) => v.components)) assert.ok(row.components.length <= 5);
  // dojechał → nie liczy się do okolicy
  await w.submit(`tr:book-save:${A}`, { who: "WaldiiBus", price: "250 zł", when: "jutro" }); await w.click(`tr:rate:${A}:1`); assert.equal(fieldOf(w.view(B), "🧭 W pobliżu"), undefined);
  const all = (await w.click("near:all")).body.data; assert.match(all.embeds[0].description, /Żadne dwa rowery/); assert.equal(PICKUPS_COMMAND.name, "odbiory");
});

await test("Usunięte, odpadłe i dawno niewidziane rowery nie wchodzą do okolicy; kupiony bez pary jest w /odbiory sam", async () => {
  const w = await setup(); await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau"); await w.publish(B, "Cube Stereo 140", "70173 Stuttgart");
  await w.click(`deal:wrote:${A}`); assert.equal(w.svc.deals.nearby(w.svc.deals.get(A)).length, 1);
  w.t += 11 * DAY; assert.equal(w.svc.deals.nearby(w.svc.deals.get(A)).length, 0, "wolny niewidziany od 11 dni"); assert.equal(w.svc.deals.nearby(w.svc.deals.get(B)).length, 1, "prowadzony dalej się liczy");
  await w.svc.deals.act(A, "lost", { id: OWNER.user.id, name: "Szef", manager: true }); assert.equal(w.svc.deals.nearby(w.svc.deals.get(B)).length, 0);
  const x = await setup(); await x.publish(A, "Specialized Enduro", "74906 Bad Rappenau"); await x.publish(B, "Cube Stereo 140", "70173 Stuttgart"); x.gone.add(B); x.t += HOUR; await x.svc.deals.tick(); assert.equal(x.svc.deals.get(B).ad.state, "gone"); assert.equal(x.svc.deals.pickups().length, 0);
  await x.svc.deals.act(A, "bought", { id: OWNER.user.id, name: "Szef", manager: true }, { price: 850 }); assert.equal(x.svc.deals.pickups().length, 1); assert.match((await x.command("odbiory")).body.data.embeds[0].fields[0].name, /1 rower$/);
});

await test("Transport dla kilku kupionych z okolicy: jedno zapytanie, teksty w liczbie mnogiej; umówiony i niekupiony nie wchodzą", async () => {
  const w = await setup(), boss = { id: OWNER.user.id, name: "Szef", manager: true };
  await w.publish(A, "Specialized Enduro", "74906 Bad Rappenau"); await w.publish(B, "Cube Stereo", "70173 Stuttgart", { deal: { ebike: true } });
  await w.svc.deals.act(A, "bought", boss, { price: 850 }); await w.svc.deals.act(B, "wrote", boss);
  let m = (await w.click(`tr:open:${A}:0`)).body.data; assert.match(m.embeds[0].description, /w rozmowie: \*\*Cube Stereo\*\* \(51 km\)/); assert.match(m.embeds[0].description, /szukam transportu roweru z Niemiec/);
  await w.svc.deals.act(B, "bought", boss, { price: 700 }); m = (await w.click(`tr:open:${A}:0`)).body.data; const d = m.embeds[0].description;
  assert.match(d, /Zapytanie obejmuje też: \*\*Cube Stereo\*\* \(51 km\)/); assert.match(d, /szukam transportu 2 rowerów z Niemiec jednym kursem\.\nOdbiór 1: 74906 Bad Rappenau\nOdbiór 2: 70173 Stuttgart \(ok\. 51 km od pierwszego\)\nDostawa: Testowo\nRowery: 2 sztuki, bez kartonów, w tym 1 elektryczny \(ok\. 25 kg\)\nNie trzeba nic płacić sprzedawcom\. Przelewam im/);
  assert.match(decodeURIComponent(JSON.stringify(m).replace(/%(?![0-9A-F]{2})/g, "%25")), /transportu 2 rowerów z Niemiec\. Odbiór: 74906 Bad Rappenau i 70173 Stuttgart/); assert.match((await w.click(`tr:fb:${A}`)).body.data.content, /Szukam transportu 2 rowerów/);
  w.svc.deals.setTransport(B, { who: "WaldiiBus" }, boss); m = (await w.click(`tr:open:${A}:0`)).body.data; assert.match(m.embeds[0].description, /szukam transportu roweru z Niemiec/);
  assert.match(inquiryText({ from: "a", others: [{ from: "b", km: 5 }, { from: "c", km: 9 }], pay: "cash" }), /3 sztuki, bez kartonów, ok\. 16 kg każdy\nCzy kierowca może zapłacić sprzedawcom gotówką/); assert.match(waText({ from: "a", ebike: true }), /Jeden rower elektryczny, bez kartonu/); assert.match(facebookPost({ from: "a", pay: "prepay", others: [{ from: "b", km: 5 }] }), /Rowery będą już opłacone/);
});

await test("Wiadomości mieszczą się w limitach Discorda", () => {
  const long = "ż".repeat(3000), res = checkReply({ stan: "niejasne", sens: long, uwagi: [long, long, long, long], brakuje: [long, long], odpowiedz_de: long, odpowiedz_pl: long }, { text: ODP[22].tekst, name: "Jan" });
  const m = replyMessage(res, { lid: A, key: "abc", deal: { limit: 900 }, status: "x", may: true }); assert.ok(m.content.length <= 2000 && m.follow.content.length <= 2000);
});

console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("❌")) ? 1 : 0);
