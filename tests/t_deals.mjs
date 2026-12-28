// v6.61: karta okazji — przyciski statusów, transport, sprawdzanie ogłoszenia, przypomnienie po dobie, limity wiadomości Discorda.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService, TRANSPORT_COMMAND, USTAW_COMMAND } from "../lib/discord-service.mjs";
import { CHECKS, MESSAGE_FIELD, NEGO_PER_DAY, fitEmbed, followUpText, negoOffer, outOfNight } from "../lib/deals.mjs";
import { readAdState } from "../lib/ad-state.mjs";
import { SEED } from "../lib/carriers.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-deal-"));
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LID = "3600933629", LINK = `https://www.kleinanzeigen.de/s-anzeige/specialized-enduro/${LID}-217-1234`;
const GUILD = "123456789012345678", DEAL = "223456789012345678", NEAR = "323456789012345678", UNC = "423456789012345678", MSG = "523456789012345678";
const CFG = { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL, near: NEAR, uncertain: UNC };
const OWNER = { user: { id: "700000000000000001", username: "wlasciciel" }, nick: "Szef", permissions: "32" };
const MATE = { user: { id: "700000000000000002", username: "kolega" }, permissions: "0" };
const MATE2 = { user: { id: "700000000000000003", username: "drugi" }, permissions: "0" };
const text = (custom_id, value) => ({ component: { type: 4, custom_id, value } });
const adPage = ({ price = "1.200 €", deleted = false, paused = false } = {}) => `<link rel="canonical" href="${LINK}"/><script>showPausedVeil: ${paused}, showDeletedVeil: ${deleted}</script><h1 id="viewad-title">Specialized Enduro</h1><h2 class="x" id="viewad-price">${price}</h2><p id="viewad-description-text">Opis</p>`;
const EMBED = { title: "🚲 OKAZJA: Specialized Enduro", url: LINK, color: 0x22c55e, fields: [{ name: "💰 Cena z ogłoszenia", value: "**1200€**", inline: true }, { name: "📍 Lokalizacja", value: "74906 Bad Rappenau", inline: true }, { name: MESSAGE_FIELD, value: "```\nHallo\n```" }] };

// Serwis z atrapą Discorda, stron ogłoszeń i zegara
async function setup({ page = adPage(), t0 = Date.UTC(2026, 11, 23, 11, 0) } = {}) {
  const w = { t: t0, calls: [], page, status: 200, pages: 0, discord: () => null, dir: tmp() };
  const fetchImpl = async (url, opts = {}) => {
    const c = { url: String(url).replace("https://discord.com/api/v10", ""), method: opts.method, body: typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body };
    w.calls.push(c);
    const r = w.discord(c) || (c.url === "/users/@me/channels" ? { status: 403 } : null) /* v6.90: wyłączone wiadomości prywatne, więc wszystko zostaje na kanale; rozmowę na priv sprawdza t_notify.mjs */ || { status: 200, json: c.method === "POST" && /\/messages$/.test(c.url) ? { id: MSG, channel_id: c.url.split("/")[2] } : {} };
    return { ok: r.status < 300, status: r.status, headers: new Headers(), json: async () => r.json ?? {} };
  };
  class WS { constructor() {} send() {} close() {} }
  const make = () => createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: WS, log: (m) => (w.logs ||= []).push(m), now: () => w.t, statsTickMs: 0, dealsGapMs: 0,
    scrape: async (url) => { w.pages++; w.lastUrl = url; return { status: w.status, text: w.page }; } });
  w.svc = make(); w.restart = () => { w.svc.stop(); w.svc = make(); return w.svc; };
  await w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "instant", town: " Testowo ", name: "Jan" } });
  w.publish = (o = {}) => w.svc.bridge({ action: "publish", category: "deal", noticeId: "deal-1", payload: { embeds: [EMBED] }, deal: { location: "74906 Bad Rappenau", ebike: false },
    evaluation: { url: LINK, title: "Specialized Enduro", verdict: "approved", model: "m", reason: "r", category: "full", priceEur: 1200 }, ...o });
  // kliknięcie: zwraca odpowiedź wysłaną do Discorda
  w.click = async (custom_id, member = OWNER, extra = {}) => {
    const n = w.calls.length;
    await w.svc.handleInteraction({ id: "i" + n, token: "tok", application_id: "app", type: 3, guild_id: GUILD, channel_id: DEAL, member, data: { custom_id, ...(extra.data || {}) }, message: { id: MSG, flags: 0, ...(extra.message || {}) } });
    return w.calls.slice(n).find((c) => /\/callback$/.test(c.url)).body;
  };
  w.submit = async (custom_id, fields, member = OWNER) => {
    const n = w.calls.length;
    await w.svc.handleInteraction({ id: "m" + n, token: "tok", application_id: "app", type: 5, guild_id: GUILD, channel_id: DEAL, member, data: { custom_id, components: Object.entries(fields).map(([k, v]) => text(k, v)) } });
    return w.calls.slice(n).find((c) => /\/callback$/.test(c.url)).body;
  };
  w.command = async (data, member = OWNER) => { const n = w.calls.length; await w.svc.handleInteraction({ id: "c" + n, token: "tok", application_id: "app", type: 2, guild_id: GUILD, channel_id: DEAL, member, data }); return w.calls.slice(n).find((c) => /\/callback$/.test(c.url)).body; };
  w.patches = () => w.calls.filter((c) => c.method === "PATCH" && c.url === `/channels/${DEAL}/messages/${MSG}`);
  w.lastView = () => w.patches().at(-1).body;
  w.rec = () => w.svc.deals.get(LID);
  return w;
}
const fieldOf = (view, name) => view.embeds[0].fields.find((f) => f.name === name)?.value;
const ids = (row) => row.components.map((c) => c.custom_id);

await test("Stan ogłoszenia ze strony: wisi, zarezerwowane, usunięte, inne oferty zamiast ogłoszenia, blokada, awaria", () => {
  assert.deepEqual(readAdState({ status: 200, text: adPage() }), { state: "live", price: 1200 });
  assert.equal(readAdState({ status: 200, text: adPage({ paused: true }) }).state, "paused");
  assert.equal(readAdState({ status: 200, text: adPage({ deleted: true }) }).state, "gone");
  assert.equal(readAdState({ status: 410 }).state, "gone");
  assert.equal(readAdState({ status: 200, text: `<link rel="canonical" href="https://www.kleinanzeigen.de/s-fahrraeder/c217"/><a href="/s-anzeige/x/1-2">Mähroboter</a>` }).state, "gone");
  for (const s of [402, 403, 429]) assert.equal(readAdState({ status: s }).state, "blocked");
  assert.equal(readAdState({ status: 200, text: "<body>Bitte Captcha lösen</body>" }).state, "blocked");
  assert.equal(readAdState({ status: 504, text: "{}" }).state, "unknown"); assert.equal(readAdState({ status: 200, text: "" }).state, "unknown");
});

await test("Okazja wychodzi z przyciskami statusu i transportu, „na granicy” też; niepewna i test bez nich", async () => {
  const w = await setup();
  const [, ok] = await w.publish(); assert.equal(ok.ok, true);
  const sent = w.calls.find((c) => c.method === "POST" && c.url === `/channels/${DEAL}/messages`).body;
  assert.deepEqual(ids(sent.components[0]), ["take", "wrote", "replied", "bought", "lost"].map((k) => `deal:${k}:${LID}`));
  assert.deepEqual(ids(sent.components[1]).slice(0, 2), [`deal:text:${LID}`, `tr:open:${LID}:0`]); assert.match(ids(sent.components[1])[2], /^bike:correct:/); // v6.64: najpierw wiadomość do skopiowania
  assert.equal(sent.embeds[0].fields.length, EMBED.fields.length, "na początku bez pól statusu");
  assert.equal(w.rec().region, "74"); assert.equal(w.rec().messageId, MSG); assert.equal(w.rec().price, 1200);
  await w.publish({ category: "near", evaluation: { url: LINK.replace(LID, "3593321535"), title: "Neuron", verdict: "near", model: "m", reason: "r", priceEur: 950 } });
  assert.equal(w.calls.at(-1).body.components.length, 2); assert.equal(w.svc.deals.get("3593321535").near, null, "stara karta skanera nie podaje kwot");
  await w.publish({ category: "near", noticeId: "near-2", deal: { location: "", offer: 830, maxPrice: 900, profit: 210 }, evaluation: { url: LINK.replace(LID, "3593321535"), title: "Neuron", verdict: "near", model: "m", reason: "r", priceEur: 950 } });
  assert.deepEqual(w.svc.deals.get("3593321535").near, { offer: 830, maxPrice: 900, profit: 210 }); assert.equal(w.rec().near, null);
  await w.publish({ category: "uncertain", evaluation: { url: LINK.replace(LID, "3593321536"), title: "?", verdict: "uncertain", model: "m", reason: "r", priceEur: 950 }, payload: { content: "?" } });
  assert.equal(w.calls.at(-1).body.components.length, 1, "niepewna: tylko „Popraw ocenę”"); assert.equal(w.svc.deals.get("3593321536"), null);
  await w.publish({ test: true, payload: { content: "test" } }); assert.ok(!w.calls.at(-1).body.components);
  const raw = fs.readFileSync(path.join(w.dir, "okazje.json"), "utf8"); assert.ok(raw.includes("Bad Rappenau") && !raw.includes("tttttttt"), "bez tokenu bota");
});

await test("Bot sprzed v6.61 / stara karta: brak danych o miejscu — bierze je z pola „Lokalizacja”", async () => {
  const w = await setup(); await w.publish({ deal: undefined }); assert.equal(w.rec().location, "74906 Bad Rappenau");
});

await test("Biorę → status w wiadomości; kolega bez uprawnień i drugi chętny dostają prywatną odmowę; drugie kliknięcie zwalnia", async () => {
  const w = await setup(); await w.publish();
  const no = await w.click(`deal:take:${LID}`, MATE); assert.equal(no.type, 4); assert.equal(no.data.flags, 64); assert.match(no.data.content, /\/ustaw osoba/); assert.equal(w.rec().status, null);
  const r = await w.click(`deal:take:${LID}`); assert.equal(r.type, 7, "zmienia tę samą wiadomość");
  assert.match(fieldOf(r.data, "📌 Status"), /Bierze \*\*Szef\*\* · <t:\d+:R>/); assert.equal(r.data.embeds[0].fields[0].name, "📌 Status", "status na górze");
  assert.equal(r.data.components[0].components[0].style, 3); assert.equal(r.data.components[1].components.find((c) => /^tr:open/.test(c.custom_id)).style, 1, "transport podświetlony, gdy ktoś bierze rower");
  assert.ok(fieldOf(r.data, MESSAGE_FIELD), "wiadomość do sprzedawcy zostaje");
  const perm = await w.command({ name: "ustaw", options: [{ name: "osoba", type: 1, options: [{ name: "kto", value: MATE.user.id }] }] }); assert.match(perm.data.content, /może klikać/);
  const taken = await w.click(`deal:wrote:${LID}`, MATE); assert.equal(taken.type, 4); assert.match(taken.data.content, /prowadzi już \*\*Szef\*\*/); assert.equal(w.rec().status, "take");
  await w.click(`deal:take:${LID}`); assert.equal(w.rec().status, null); assert.equal(w.rec().by, null);
  await w.click(`deal:take:${LID}`, MATE); assert.equal(w.rec().by.name, "kolega");
  const boss = await w.click(`deal:wrote:${LID}`); assert.equal(boss.type, 7, "zarządzający może przejąć"); assert.equal(w.rec().by.name, "Szef");
  await w.command({ name: "ustaw", options: [{ name: "osoba", type: 1, options: [{ name: "kto", value: MATE.user.id }, { name: "moze", value: false }] }] });
  assert.equal((await w.click(`deal:take:${LID}`, MATE)).type, 4);
  assert.match((await w.command({ name: "ustaw", options: [{ name: "osoba", type: 1, options: [{ name: "kto", value: MATE.user.id }] }] }, MATE)).data.content, /Zarządzanie serwerem/);
});

await test("Kupiłem z ceną, Odpadło z powodem; nieznana okazja", async () => {
  const w = await setup(); await w.publish();
  const m = await w.click(`deal:bought:${LID}`); assert.equal(m.type, 9); assert.equal(m.data.components[0].component.value, "1200");
  const b = await w.submit(`deal:bought-save:${LID}`, { price: "1.100 €" }); assert.equal(b.type, 7); assert.match(fieldOf(b.data, "📌 Status"), /Kupiony za \*\*1100 €\*\*/); assert.equal(w.rec().nextCheckAt, null, "kupionego nie sprawdzamy");
  const w2 = await setup(); await w2.publish();
  const q = await w2.click(`deal:lost:${LID}`); assert.equal(q.data.flags, 64); assert.equal(q.data.components[0].components.length, 5);
  const a = await w2.click(`deal:why:${LID}:sold`, OWNER, { message: { flags: 64 } }); assert.equal(a.type, 7); assert.match(a.data.content, /sprzedany/);
  assert.match(fieldOf(w2.lastView(), "📌 Status"), /Odpadło: sprzedany · Szef/); assert.equal(w2.lastView().embeds[0].color, 0x6b7280);
  assert.match((await w2.click("deal:take:9999999999")).data.content, /Nie mam już zapisanej/);
});

await test("Ogłoszenie sprawdzane po 15 min, 1 h, 6 h i 24 h; zmiana ceny, rezerwacja i usunięcie widoczne w wiadomości; potem spokój", async () => {
  const w = await setup(); await w.publish(); const t0 = w.t;
  await w.svc.deals.tick(); assert.equal(w.pages, 0, "przed czasem nic");
  w.t = t0 + CHECKS[0]; await w.svc.deals.tick(); assert.equal(w.pages, 1); assert.equal(w.lastUrl, LINK); assert.match(fieldOf(w.lastView(), "👀 Ogłoszenie"), /wisi · sprawdzone <t:\d+:R>$/);
  await w.svc.deals.tick(); assert.equal(w.pages, 1, "drugi raz dopiero po godzinie");
  w.page = adPage({ price: "1.000 €" }); w.t = t0 + CHECKS[1]; await w.svc.deals.tick(); assert.match(fieldOf(w.lastView(), "👀 Ogłoszenie"), /teraz \*\*1000 €\*\* \(było 1200 €\)/);
  w.page = adPage({ paused: true, price: "1.000 €" }); w.t = t0 + CHECKS[2]; await w.svc.deals.tick(); assert.match(fieldOf(w.lastView(), "👀 Ogłoszenie"), /zarezerwowane albo wstrzymane/);
  w.page = adPage({ deleted: true }); w.t = t0 + CHECKS[3]; await w.svc.deals.tick(); assert.match(fieldOf(w.lastView(), "👀 Ogłoszenie"), /usunięte · zauważone/); assert.equal(w.lastView().embeds[0].color, 0x6b7280);
  w.t += 30 * DAY; await w.svc.deals.tick(); assert.equal(w.pages, 4, "usuniętego nie sprawdzamy"); assert.equal(w.rec().adHistory.length, 4);
});

await test("Prowadzony rower sprawdzany dalej co 12 h (do 7 dni), nieprowadzony po dobie już nie; zegar przeżywa restart i sen laptopa", async () => {
  const w = await setup(); await w.publish(); const t0 = w.t;
  w.t = t0 + 3 * DAY; w.restart(); await w.svc.deals.tick(); assert.equal(w.pages, 1, "po długim śnie jedno zajrzenie, nie cztery"); assert.equal(w.rec().nextCheckAt, null);
  await w.click(`deal:take:${LID}`); w.t += 12 * HOUR; await w.svc.deals.tick(); assert.equal(w.pages, 2);
  w.t += 12 * HOUR; await w.svc.deals.tick(); assert.equal(w.pages, 3);
  w.t += 8 * DAY; await w.svc.deals.tick(); assert.equal(w.pages, 4); assert.equal(w.rec().nextCheckAt, null, "po tygodniu koniec");
});

await test("Blokada Kleinanzeigen wstrzymuje sprawdzanie na 30 min; awaria strony → ponowienie po 10 min; Discord 500 → druga próba, 404 → koniec", async () => {
  const w = await setup(); await w.publish(); const t0 = w.t;
  w.status = 403; w.t = t0 + CHECKS[0]; await w.svc.deals.tick(); await w.svc.deals.tick(); assert.equal(w.pages, 1); assert.equal(w.rec().ad, null, "blokada to nie „usunięte”");
  w.status = 504; w.t += 31 * MIN; await w.svc.deals.tick(); assert.equal(w.pages, 2); assert.equal(w.rec().ad, null);
  w.status = 200; w.t += 10 * MIN; w.discord = (c) => c.method === "PATCH" ? { status: 500 } : null; await w.svc.deals.tick(); assert.equal(w.rec().ad.state, "live"); assert.equal(w.rec().dirty, true);
  w.discord = () => null; await w.svc.deals.tick(); assert.equal(w.rec().dirty, false); assert.equal(w.patches().length, 2);
  w.discord = (c) => c.method === "PATCH" ? { status: 404 } : null; await w.click(`deal:take:${LID}`); w.t += 12 * HOUR; await w.svc.deals.tick(); assert.equal(w.rec().messageId, null); const n = w.pages; w.t += DAY; await w.svc.deals.tick(); assert.equal(w.pages, n);
});

await test("Napisałem → po dobie jedno przypomnienie z ponowieniem i oznaczeniem tylko tej osoby; „Odpisał” je kasuje; usunięte ogłoszenie nie przypomina", async () => {
  const reminders = (w) => w.calls.filter((c) => c.method === "POST" && c.url === `/channels/${DEAL}/messages` && c.body.message_reference);
  const w = await setup(); await w.publish(); await w.click(`deal:wrote:${LID}`); assert.equal(w.rec().pay, "instant");
  w.t += 23 * HOUR; await w.svc.deals.tick(); assert.equal(reminders(w).length, 0);
  w.t += HOUR; await w.svc.deals.tick(); const m = reminders(w); assert.equal(m.length, 1);
  assert.match(m[0].body.content, /<@700000000000000001> minęła doba/); assert.ok(m[0].body.content.includes(followUpText({ name: "Jan", pay: "instant" }))); assert.deepEqual(m[0].body.allowed_mentions, { parse: [], users: [OWNER.user.id] }); assert.equal(m[0].body.message_reference.message_id, MSG);
  w.t += 3 * DAY; await w.svc.deals.tick(); assert.equal(reminders(w).length, 1, "tylko raz");
  const w2 = await setup(); await w2.publish(); await w2.click(`deal:wrote:${LID}`); w2.t += 5 * HOUR; await w2.click(`deal:replied:${LID}`); assert.equal(w2.rec().repliedAfterH, 5); w2.t += 2 * DAY; await w2.svc.deals.tick(); assert.equal(reminders(w2).length, 0);
  const w3 = await setup(); await w3.publish(); await w3.click(`deal:wrote:${LID}`); w3.page = adPage({ deleted: true }); w3.t += DAY; await w3.svc.deals.tick(); assert.equal(reminders(w3).length, 0); assert.match(fieldOf(w3.lastView(), "👀 Ogłoszenie"), /usunięte/);
  // bot bez prawa „Czytanie historii wiadomości” nie może odpowiadać na wiadomość (HTTP 400) → zwykła wiadomość; trwały błąd → 5 prób i koniec
  const w4 = await setup(); await w4.publish(); await w4.click(`deal:wrote:${LID}`); w4.t += DAY; w4.discord = (c) => c.body?.message_reference ? { status: 400 } : null; await w4.svc.deals.tick(); assert.match(w4.calls.filter((c) => c.method === "POST").at(-1).body.content, /minęła doba/); assert.equal(w4.rec().remindAt, null);
  const w5 = await setup(); await w5.publish(); await w5.click(`deal:wrote:${LID}`); w5.t += DAY; w5.discord = (c) => c.method === "POST" && /messages$/.test(c.url) ? { status: 500 } : null; const n5 = w5.calls.length;
  for (let i = 0; i < 20; i++) { await w5.svc.deals.tick(); w5.t += 30 * MIN; } assert.equal(w5.calls.slice(n5).filter((c) => c.method === "POST" && /messages$/.test(c.url)).length, 5); assert.equal(w5.rec().remindAt, null);
  const night = Date.UTC(2026, 11, 23, 22, 30); assert.equal(new Date(outOfNight(night)).getUTCHours(), 7, "23:30 w Polsce → przypomnienie rano o 8:30");
  assert.equal(outOfNight(Date.UTC(2026, 11, 23, 11, 0)), Date.UTC(2026, 11, 23, 11, 0));
  assert.equal(followUpText({ pay: "self" }), "Hallo,\nich wollte nur kurz nachfragen, ob das Rad noch zu haben ist. Ich hätte weiterhin Interesse.\nViele Grüße"); // v6.63: jednakowo dla każdej płatności
});

await test("Transport: prywatna wiadomość z firmami, umówienie widać przy okazji, „Dojechał” trafia do książki i podnosi firmę na liście", async () => {
  const w = await setup(); await w.publish(); await w.click(`deal:take:${LID}`);
  const m = await w.click(`tr:open:${LID}:0`, MATE); assert.equal(m.type, 4); assert.equal(m.data.flags, 64); assert.match(m.data.embeds[0].description, /Odbiór: 74906 Bad Rappenau\nDostawa: Testowo/); assert.match(m.data.embeds[0].description, /Jan/);
  assert.ok(!JSON.stringify(m.data.components).includes("tr:book"), "bez uprawnień nie widać „Umówiony”");
  const own = await w.click(`tr:open:${LID}:0`); assert.ok(JSON.stringify(own.data.components).includes(`tr:book:${LID}`));
  const page2 = await w.click(`tr:open:${LID}:6`, OWNER, { message: { flags: 64 } }); assert.equal(page2.type, 7, "„Następni” zmienia tę samą prywatną wiadomość");
  assert.equal((await w.click(`tr:book:${LID}`, MATE)).type, 4); assert.equal((await w.click(`tr:book:${LID}`)).type, 9);
  const saved = await w.submit(`tr:book-save:${LID}`, { who: "waldii bus", price: "250 zł", when: "niedziela" }); assert.match(saved.data.content, /WaldiiBus, 250 zł/);
  assert.match(fieldOf(w.lastView(), "🚚 Transport"), /umówiony: \*\*WaldiiBus\*\*, 250 zł · odbiór niedziela/); assert.ok(ids(w.lastView().components[1]).includes(`tr:here:${LID}`));
  w.t += 4 * DAY; const ask = await w.click(`tr:here:${LID}`); assert.match(ask.data.content, /Polecasz/);
  const done = await w.click(`tr:rate:${LID}:1`, OWNER, { message: { flags: 64 } }); assert.match(done.data.content, /WaldiiBus, 250 zł, 4 dni/); assert.match(fieldOf(w.lastView(), "🚚 Transport"), /dojechał/);
  assert.match((await w.click(`tr:rate:${LID}:0`, OWNER, { message: { flags: 64 } })).data.content, /już zapisane/); assert.equal(w.svc.carriers.trips().length, 1);
  const again = await w.click(`tr:open:${LID}:0`); assert.match(again.data.embeds[0].fields[0].name, /^1\. WaldiiBus/); assert.match(again.data.embeds[0].fields[0].value, /Przywiózł już 1 rower/);
  const other = await w.submit(`tr:book-save:${LID}`, { who: "Kuzyn Marka", price: "", when: "" }); assert.match(other.data.content, /Nie ma go na liście/);
});

await test("Przewoźnicy: dodanie z wklejonego ogłoszenia, poprawka, usunięcie, lista i komenda /transport", async () => {
  const w = await setup(); await w.publish();
  assert.equal((await w.click("tr:add", MATE)).type, 9);
  const bad = await w.submit("tr:add-save", { ad: "zapraszam na paczki", name: "" }, MATE); assert.match(bad.data.content, /Nie znalazłem telefonu/);
  const ok = await w.submit("tr:add-save", { ad: "Jan-Trans\nHeilbronn, Stuttgart, wracam w środę, rowery\n600 123 456", name: "" }, MATE); assert.match(ok.data.content, /Dodany: \*\*Jan-Trans\*\* · \+48 600 123 456 · trasa: /);
  const cid = w.svc.carriers.list()[0].id;
  assert.equal((await w.click(`tr:edit:${cid}`, MATE)).type, 4, "poprawia tylko uprawniony");
  const form = await w.click(`tr:edit:${cid}`); assert.equal(form.data.components.length, 5); assert.equal(form.data.components[1].component.value, "+48 600 123 456");
  await w.submit(`tr:edit-save:${cid}`, { name: "Jan-Trans", contact: "600 123 456", de: "Berlin", back: "piątek", note: "od 180 zł; dzwonić po 18" });
  const c = w.svc.carriers.get(cid); assert.deepEqual(c.de, ["10"]); assert.equal(c.price, "od 180 zł"); assert.equal(c.note, "dzwonić po 18"); assert.equal(c.back, "piątek");
  assert.match((await w.submit(`tr:edit-save:${cid}`, { name: "x", contact: "brak", de: "", back: "", note: "" })).data.content, /Nic nie zmieniłem/);
  await w.click("tr:edit:polonia-bus"); await w.submit("tr:edit-save:polonia-bus", { name: "Polonia Bus", contact: "889 541 888, poloniabus@gmail.com", de: SEED[0].cities, back: "sobota", note: "" }); assert.deepEqual(w.svc.carriers.get("polonia-bus").de, SEED[0].de, "nietknięta trasa nie gubi regionów");
  const list = await w.command({ name: "przewoznicy" }); assert.equal(list.data.flags, 64); assert.equal(list.data.components[0].components[0].options.length, 10); assert.ok(list.data.content.length <= 2000);
  const pick = await w.click("tr:pick", OWNER, { data: { values: [cid] } }); assert.deepEqual(ids(pick.data.components[0]), ["front", "mine", "no", "wait"].map((v) => `tr:cash-set:${cid}:${v}`), "v6.74"); assert.deepEqual(ids(pick.data.components[1]), [`tr:edit:${cid}`, `tr:del:${cid}`]);
  await w.click(`tr:del:${cid}`); assert.equal(w.svc.carriers.get(cid), null);
  const cmd = await w.command({ name: "transport", options: [{ name: "skad", value: "10115 Berlin" }, { name: "dokad", value: "Innowo" }] }, MATE2); assert.match(cmd.data.embeds[0].description, /Odbiór: 10115 Berlin\nDostawa: Innowo/); assert.ok(!JSON.stringify(cmd.data.components).includes("tr:book"));
  const city = await w.command({ name: "transport", options: [{ name: "skad", value: "Stuttgart" }] }); assert.match(city.data.embeds[0].fields[0].value, /jeździ przez: Stuttgart/);
  const fb = await w.click(`tr:fb:${LID}`); assert.match(fb.data.content, /Szukam transportu roweru z Niemiec do Polski\.\nOdbiór: 74906 Bad Rappenau/);
  assert.ok((await w.click("tr:fb:0")).data.content.includes("[kod pocztowy i miasto]"), "z komendy /transport — bez okazji też działa");
});

await test("v6.74: „Kto zapłaci gotówką?” — pytanie, odpowiedź firmy, uprawnienia, pokwitowanie", async () => {
  const w = await setup(); await w.publish();
  const list = await w.command({ name: "przewoznicy" }); assert.ok(JSON.stringify(list.data.components).includes('"tr:cash"'));
  const ask = await w.click("tr:cash", MATE); assert.equal(ask.type, 4); assert.equal(ask.data.flags, 64); assert.match(ask.data.embeds[0].description, /dostawa: Testowo/);
  const first = ask.data.components[0].components[0].options[0].value, page = ids(ask.data.components.at(-1)).find((x) => /^tr:cash-page:/.test(x));
  const next = await w.click(page, OWNER, { message: { flags: 64 } }); assert.equal(next.type, 7, "następna strona w tej samej wiadomości"); assert.ok(!/```/.test(next.data.embeds[0].description), "pytanie tylko na pierwszej");
  const q = await w.click("tr:cash-text"); assert.match(q.data.content, /^Dzień dobry,\nkupuję w Niemczech używane rowery/); assert.ok(!q.data.content.includes("```")); assert.match((await w.click("tr:cash-fb")).data.content, /^Szukam stałego kierowcy/);
  const pick = await w.click("tr:cash-pick", OWNER, { data: { values: [first] } }); assert.match(pick.data.content, /Co mówi o zapłaceniu sprzedawcy gotówką\?/);
  assert.match((await w.click(`tr:cash-set:${first}:front`, MATE)).data.content, /poprawia właściciel/); assert.equal(w.svc.carriers.get(first).cash ?? null, null);
  const some = ask.data.components[1].components[0].options.slice(1, 4).map((o) => o.value), multi = (user) => w.click(ask.data.components[1].components[0].custom_id, user, { message: { flags: 64 }, data: { values: [...some, "nieznana"] } });
  assert.match((await multi(MATE)).data.content, /poprawia właściciel/); const marked = await multi(OWNER); assert.equal(marked.type, 7); assert.match(marked.data.embeds[0].description, /^✅ Zapisane, zapytane: \*\*/); assert.ok(some.every((id) => w.svc.carriers.get(id).askedAt), "wszystkie zaznaczone zapisane");
  assert.ok(!marked.data.components[0].components[0].options.some((o) => some.includes(o.value)), "zapytane zeszły z listy"); assert.ok(ids(marked.data.components.at(-1)).includes("tr:cash-wait:0"));
  const waiting = await w.click("tr:cash-wait:0", OWNER, { message: { flags: 64 } }); assert.equal(waiting.type, 7); assert.deepEqual(waiting.data.components[0].components[0].options.map((o) => o.value).sort(), some.slice().sort());
  const wait = await w.click(`tr:cash-set:${first}:wait`); assert.equal(wait.type, 7); assert.match(wait.data.content, /czekasz na odpowiedź/); assert.ok(w.svc.carriers.get(first).askedAt);
  const set = await w.click(`tr:cash-set:${first}:front`); assert.match(set.data.content, /✅ Zapisane: 💶 wykłada gotówkę/); assert.match(set.data.content, /„gotówka od kierowcy”/); assert.equal(set.data.components[0].components[0].style, 1, "zaznaczona odpowiedź");
  const t = await w.click(`tr:open:${LID}:0`), all = JSON.stringify(t.data.embeds); assert.match(decodeURIComponent(all.replace(/%(?![0-9A-F]{2})/g, "%25")), /zapłacić sprzedawcy gotówką, ok\. 1200 €/); assert.match(all, /Der Fahrer bezahlt/);
  const r = await w.click(`tr:receipt:${LID}`); assert.match(r.data.content, /^Quittung\nFahrrad: Specialized Enduro\n/); assert.match(r.data.content, /Preis: 1200 €/); assert.match(r.data.content, /Käufer: Jan/); assert.match((await w.click("tr:receipt:0")).data.content, /Preis: _+ €/, "z komendy /transport — bez okazji");
  assert.equal((await w.click("tr:cash-set:nieznana:front")).data.content, "Nie ma już tego przewoźnika na liście.");
  w.restart(); assert.equal(w.svc.carriers.get(first).cash, "front", "po restarcie dalej zapisane");
});

await test("v6.74 po przeglądzie: stare menu nie kasuje odpowiedzi, obcy nie nadpisuje firmy, /transport ma następne strony, błąd dysku widać, długa lista nie gubi firm", async () => {
  const w = await setup(), eph = { message: { flags: 64 } }, file = path.join(w.dir, "przewoznicy.json");
  const menu = (values, user = OWNER) => w.click("tr:cash-asked:0", user, { ...eph, data: { values } }); await w.click("tr:cash-set:bolobus:front");
  assert.match((await menu(["bolobus"])).data.content, /już odpowiedziały/); assert.equal(w.svc.carriers.get("bolobus").cash, "front"); assert.equal((await menu(["bolobus", "gptrans"])).type, 7); assert.equal(w.svc.carriers.get("bolobus").cash, "front"); assert.ok(w.svc.carriers.get("gptrans").askedAt);
  await w.submit("tr:add-save", { ad: "889 541 888, przewóz gotówki, wracam w piątek, rower 999 zł, test@example.org", name: "" }, MATE2); assert.equal(w.svc.carriers.get("polonia-bus").email, "poloniabus@gmail.com"); assert.equal(w.svc.carriers.get("polonia-bus").back, "codziennie");
  // /transport: ta sama trasa na następnej stronie i w poście
  const cmd = await w.command({ name: "transport", options: [{ name: "skad", value: "10115 Berlin" }, { name: "dokad", value: "Innowo" }] }), all = cmd.data.components.flatMap((r) => ids(r)), next = all.find((x) => /^tr:open:\d{13}:\d+$/.test(x)), fb = all.find((x) => x?.startsWith("tr:fb:"));
  const page = await w.click(next, OWNER, eph); assert.equal(page.type, 7); assert.match(page.data.embeds[0].description, /10115 Berlin.*Innowo/); assert.match(page.data.embeds[0].fields[0].name, /^7\. /); assert.match((await w.click(fb)).data.content, /Odbiór: 10115 Berlin\nDostawa: Innowo/); assert.match((await w.click(all.find((x) => x?.startsWith("tr:text:")), OWNER, { message: { flags: 64, embeds: cmd.data.embeds } })).data.content, /Odbiór: 10115 Berlin/);
  for (const x of ["tr:open:1798000000000:6", "tr:fb:1798000000000", "tr:text:1798000000000"]) assert.match((await w.click(x, OWNER, eph)).data.content, /Wpisz `\/transport` jeszcze raz/, x);
  // cena z kilku słów przeżywa poprawkę samej nazwy
  const g = w.svc.carriers.get("gptrans"), form = (await w.click("tr:edit:gptrans")).data.components.map((x) => x.component || x.components?.[0]), noteValue = form.find((x) => x.custom_id === "note").value; await w.submit("tr:edit-save:gptrans", { name: "GPTrans Nowy", contact: "607 055 043, przewozy@gptrans.eu", de: g.cities, back: "", note: noteValue });
  assert.equal(w.svc.carriers.get("gptrans").price, g.price); assert.equal(w.svc.carriers.get("gptrans").note, g.note); assert.equal(w.svc.carriers.get("gptrans").money, g.money); assert.equal(w.svc.carriers.get("gptrans").name, "GPTrans Nowy");
  fs.mkdirSync(file + ".nowy"); assert.match((await w.click("tr:del:bolobus")).data.content, /Nie udało się usunąć/); assert.match((await w.submit("tr:edit-save:bolobus", { name: "Nowa", contact: "669 984 436", de: "Berlin", back: "", note: "" })).data.content, /Nie udało się zapisać poprawki/); assert.match((await w.click("tr:cash-set:bolobus:no")).data.content, /na dysku/); fs.rmdirSync(file + ".nowy");
  w.restart(); assert.equal(w.svc.carriers.get("bolobus").name, "BoloBus"); assert.equal(w.svc.carriers.get("bolobus").cash, "front");
  // sama nazwa zmieniona, więc „gotówka 120 zł” z notatki nie robi się ceną roweru
  const kid = w.svc.carriers.add({ name: "Bus", phones: ["+48600222333"], note: "Przewóz gotówki 120 zł, Berlin", money: "120 zł" }).carrier.id, kf = (await w.click(`tr:edit:${kid}`)).data.components.map((x) => x.component || x.components?.[0]).find((x) => x.custom_id === "note").value;
  await w.submit(`tr:edit-save:${kid}`, { name: "Bus nowy", contact: "600 222 333", de: "", back: "", note: kf }); assert.deepEqual([w.svc.carriers.get(kid).name, w.svc.carriers.get(kid).price, w.svc.carriers.get(kid).note], ["Bus nowy", null, "Przewóz gotówki 120 zł, Berlin"]);
  // przejazd: po błędzie dysku drugie kliknięcie dopisuje go do książki, trzecie już nic
  await w.publish(); await w.click(`deal:take:${LID}`); await w.submit(`tr:book-save:${LID}`, { who: "Vico Transport", price: "240 zł", when: "" }); fs.mkdirSync(file + ".nowy"); assert.match((await w.click(`tr:rate:${LID}:1`)).data.content, /nie udało się dopisać/); assert.equal(w.svc.carriers.trips().length, 0); fs.rmdirSync(file + ".nowy");
  assert.match((await w.click(`tr:rate:${LID}:1`)).data.content, /Zapisane w książce: Vico Transport, 240 zł/); assert.match((await w.click(`tr:rate:${LID}:1`)).data.content, /To już zapisane/); assert.deepEqual(w.svc.carriers.trips().map((x) => [x.carrierId, x.price, x.ok]), [["vico", "240 zł", true]]);
  // każda firma na dokładnie jednej stronie, w całości
  for (let i = 1; i <= 12; i++) { const r = w.svc.carriers.add({ name: `Firma ${i} ${"x".repeat(45)}`, phones: [`+48700000${String(i).padStart(3, "0")}`, `+48701000${String(i).padStart(3, "0")}`, `+48702000${String(i).padStart(3, "0")}`], email: `${"e".repeat(60)}${i}@example.pl`, cities: "Stuttgart, ".repeat(18), back: "środa", price: "od 150 zł" }); w.svc.carriers.setCash(r.carrier.id, "no"); }
  const seen = []; let m = await w.command({ name: "przewoznicy" });
  for (let i = 0; i < 20; i++) { assert.ok(m.data.content.length <= 2000); const opts = m.data.components[0].components[0].options, lines = m.data.content.split("\n").slice(1); assert.equal(lines.length, opts.length); for (const [k, l] of lines.entries()) { const c = w.svc.carriers.get(opts[k].value); assert.ok(l.includes(c.name.slice(0, 20))); if (c.cash === "no") assert.match(l, /🚫 nie płaci sprzedawcy$/); } seen.push(...opts.map((o) => o.value));
    const n = m.data.components.at(-1).components.find((b) => b.label === "Następne ▶"); if (!n) break; m = await w.click(n.custom_id, OWNER, eph); }
  assert.deepEqual(seen, w.svc.carriers.list().map((c) => c.id));
  // skrócony wpis między kliknięciami nie przesuwa następnej strony, a „Poprzednie” niczego nie pomija
  const p1 = await w.command({ name: "przewoznicy" }), shown = p1.data.components[0].components[0].options.map((o) => o.value), nextId = p1.data.components.at(-1).components.find((b) => b.label === "Następne ▶").custom_id; w.svc.carriers.update(shown[0], { cities: "Ulm", email: null });
  const p2 = await w.click(nextId, OWNER, eph); assert.equal(p2.data.components[0].components[0].options[0].value, seen[shown.length]); const prev = await w.click(p2.data.components.at(-1).components.find((b) => b.label === "◀ Poprzednie").custom_id, OWNER, eph); assert.ok(prev.data.components[0].components[0].options.some((o) => o.value === seen[shown.length - 1]), "żadna firma nie wypada między stronami");
});

// v6.62: lista do negocjacji
const NEAR_EMBED = { title: "🤏 NA GRANICY: Canyon Neuron 7", url: LINK, color: 0xf59e0b, fields: [{ name: "💰 Cena z ogłoszenia", value: "**1100€**", inline: true }, { name: "✅ Opłaca się do", value: "**1000€**", inline: true }, { name: "🤝 Proponuj", value: "**880€** (zysk ~400€)", inline: true },
  { name: "🕒 Dodano", value: "2 godz. temu", inline: true }, { name: MESSAGE_FIELD, value: "```\nHallo,\nEs ist noch etwas zu machen (Kette rostig), daher würde ich Ihnen 880 € anbieten.\nViele Grüße\nJan\n```" }] };
const nearOf = (w, lid, o = {}) => w.svc.bridge({ action: "publish", category: "near", noticeId: "near-" + lid, payload: { embeds: [NEAR_EMBED] }, deal: { location: "74906 Bad Rappenau", offer: 880, maxPrice: 1000, profit: 400, pln: 4.3, ...o },
  evaluation: { url: LINK.replace(LID, lid), title: "Canyon Neuron " + lid.slice(-2), verdict: "near", model: "m", reason: "r", category: "full", priceEur: o.price || 1100 } });
const POSTS = (w, from = 0) => w.calls.slice(from).filter((c) => c.method === "POST" && /\/messages$/.test(c.url));
// 23.12.2026 12:00 w Polsce; unikalne numery wiadomości
const negoSetup = async (page = adPage({ price: "1.100 €" })) => { const w = await setup({ page }); let n = 0; w.discord = (c) => (c.method === "POST" && /\/messages$/.test(c.url) ? { status: 200, json: { id: String(700000000000000000n + BigInt(++n)), channel_id: c.url.split("/")[2] } } : null); return w; };

await test("Lista do negocjacji: „na granicy”, która dalej wisi, wraca po 3, 7 i 14 dniach z rosnącą kwotą, potem spokój", async () => {
  const w = await negoSetup(); await nearOf(w, LID); const t0 = w.t; const before = w.rec().messageId;
  w.t = t0 + DAY; await w.svc.deals.tick(); w.t = t0 + 3 * DAY - HOUR; await w.svc.deals.tick(); assert.equal(POSTS(w).length, 1, "przed trzecim dniem nic");
  w.t = t0 + 3 * DAY; await w.svc.deals.tick(); const p = POSTS(w); assert.equal(p.length, 2); assert.equal(p[1].url, `/channels/${NEAR}/messages`);
  const e = p[1].body.embeds[0]; assert.match(e.title, /^🤝 DO NEGOCJACJI · dalej wisi po 3 dniach: Canyon Neuron/);
  assert.match(fieldOf(p[1].body, MESSAGE_FIELD), /\(Kette rostig\), daher würde ich Ihnen 920 € anbieten\./, "powody zostają, kwota rośnie"); assert.ok(!fieldOf(p[1].body, MESSAGE_FIELD).includes("880"));
  assert.match(fieldOf(p[1].body, "🤝 Proponuj"), /^\*\*920€\*\* \(≈ 3 ?956 zł\) \(zysk ~360€ .*po transporcie\) · ostatnio proponowane 880€$/); assert.equal(fieldOf(p[1].body, "🕒 Dodano"), undefined); assert.match(fieldOf(p[1].body, "👀 Ogłoszenie"), /wisi/);
  assert.deepEqual(ids(p[1].body.components[0]).slice(0, 2), [`deal:take:${LID}`, `deal:wrote:${LID}`]); assert.notEqual(w.rec().messageId, before, "statusy idą do nowej wiadomości");
  for (let i = 0; i < 5; i++) { w.t += HOUR; await w.svc.deals.tick(); } assert.equal(POSTS(w).length, 2, "raz dziennie");
  w.t = t0 + 7 * DAY + MIN; await w.svc.deals.tick(); assert.match(fieldOf(POSTS(w).at(-1).body, MESSAGE_FIELD), /Ihnen 960 € anbieten/); assert.match(POSTS(w).at(-1).body.embeds[0].title, /po 7 dniach/);
  w.t = t0 + 14 * DAY + 2 * MIN; await w.svc.deals.tick(); assert.match(fieldOf(POSTS(w).at(-1).body, MESSAGE_FIELD), /Ihnen 1000 € anbieten/); assert.equal(POSTS(w).length, 4);
  for (let i = 0; i < 10; i++) { w.t += DAY; await w.svc.deals.tick(); } assert.equal(POSTS(w).length, 4, "po trzech razach koniec");
});

await test("Lista do negocjacji: nie w nocy, nie gdy ktoś prowadzi, usunięte i zarezerwowane odpadają, wyłącznik w Ustawieniach, okazje się nie liczą", async () => {
  const at = async (page, prep, days = 3, hourShift = 0) => { const w = await negoSetup(); await nearOf(w, LID); await prep?.(w); w.page = page; w.t += days * DAY + hourShift; const n = w.calls.length; await w.svc.deals.tick(); return { w, posts: POSTS(w, n).length }; };
  const live = adPage({ price: "1.100 €" });
  assert.equal((await at(live, null, 3, 9 * HOUR)).posts, 0, "21:00"); assert.equal((await at(live, null, 3, 19 * HOUR)).posts, 0, "7:00"); assert.equal((await at(live, null, 3, 20 * HOUR)).posts, 1, "8:00");
  assert.equal((await at(live, (w) => w.click(`deal:wrote:${LID}`))).w.calls.filter((c) => /NEGOCJACJI/.test(JSON.stringify(c.body || ""))).length, 0, "ktoś już pisze");
  const gone = await at(adPage({ deleted: true })); assert.equal(gone.posts, 0); assert.equal(gone.w.rec().ad.state, "gone"); assert.match(gone.w.calls.at(-1).body.embeds[0].fields[0].value, /usunięte/, "widać w starej wiadomości");
  const res = await at(adPage({ paused: true })); assert.equal(res.posts, 0); res.w.page = live; res.w.t += DAY; await res.w.svc.deals.tick(); assert.equal(POSTS(res.w).length, 2, "zwolnione — wraca następnego dnia");
  assert.equal((await at(live, (w) => w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "instant", town: "", name: "", nego: false } }))).posts, 0, "wyłączona");
  assert.equal((await at(live, null, 11)).posts, 0, "zaległa ponad tydzień — odpada");
  const d = await negoSetup(); await d.publish(); d.t += 3 * DAY; const n = d.calls.length; await d.svc.deals.tick(); assert.equal(POSTS(d, n).length, 0, "okazja to nie „na granicy”");
  const cheaper = await at(adPage({ price: "950 €" })); const b = POSTS(cheaper.w).at(-1).body; assert.match(fieldOf(b, "💰 Cena z ogłoszenia"), /^\*\*950€\*\*.*w alercie 1100€/); assert.match(fieldOf(b, "👀 Ogłoszenie"), /teraz \*\*950 €\*\*/);
  assert.equal(negoOffer({ near: { offer: 880, maxPrice: 1000 }, nego: 2 }, 950), 950, "nigdy ponad obecną cenę"); assert.equal(negoOffer({ near: { offer: 505, maxPrice: 511 } }, 600), 505, "nigdy poniżej poprzedniej");
});

await test("Lista do negocjacji: najwyżej 5 dziennie, najbliższe opłacalności pierwsze, reszta w następne dni; stan przeżywa restart", async () => {
  const w = await negoSetup(); const lids = Array.from({ length: 8 }, (_, i) => String(3500000001 + i));
  for (const [i, lid] of lids.entries()) await nearOf(w, lid, { maxPrice: 900 + i * 20 }); // im dalej, tym bliżej ceny
  w.t += 3 * DAY; const n = w.calls.length, pages = w.pages; for (let i = 0; i < 12; i++) { await w.svc.deals.tick(); w.t += MIN; if (i === 2) w.restart(); }
  const sent = POSTS(w, n).map((c) => /Neuron (\d+)$/.exec(c.body.embeds[0].title)[1]); assert.equal(sent.length, NEGO_PER_DAY); assert.deepEqual(sent, ["08", "07", "06", "05", "04"]); assert.ok(w.pages - pages >= 5);
  w.t += DAY; const m = w.calls.length; for (let i = 0; i < 6; i++) { await w.svc.deals.tick(); w.t += MIN; } assert.deepEqual(POSTS(w, m).map((c) => /Neuron (\d+)$/.exec(c.body.embeds[0].title)[1]), ["03", "02", "01"]);
});

await test("Po 16 dniach treść alertu wypada z pamięci, a statusy i ceny zostają; prowadzony rower zostaje cały", async () => {
  const w = await negoSetup(); await nearOf(w, LID); await nearOf(w, "3500000009"); await w.click("deal:take:3500000009"); w.t += 17 * DAY; await nearOf(w, "3500000010");
  assert.equal(w.rec().embed, null); assert.equal(w.rec().price, 1100); assert.deepEqual(w.rec().near.maxPrice, 1000); assert.ok(w.svc.deals.get("3500000009").embed);
  const r = await w.click(`deal:lost:${LID}`); assert.equal(r.type, 4, "stare przyciski dalej odpowiadają");
});

await test("Ten sam rower zgłoszony ponownie: status zostaje, a „Odpadło” zaczyna od nowa", async () => {
  const w = await setup(); await w.publish(); await w.click(`deal:wrote:${LID}`); w.t += HOUR;
  await w.publish({ noticeId: "deal-2" }); assert.equal(w.rec().status, "wrote"); const sent = w.calls.filter((c) => c.method === "POST" && c.url === `/channels/${DEAL}/messages`).at(-1).body; assert.equal(sent.components[0].components[1].style, 3);
  await w.svc.deals.tick(); assert.match(fieldOf(w.lastView(), "📌 Status"), /napisał do sprzedawcy/, "nowa wiadomość pokazuje dawny status");
  // kliknięcie pod starszą wiadomością: ta zmienia się od razu, a nowsza chwilę później
  const n0 = w.patches().length; await w.click(`deal:replied:${LID}`); assert.equal(w.patches().length, n0, "kliknięta jest tą zapisaną — bez drugiej zmiany");
  await w.click(`deal:wrote:${LID}`, OWNER, { message: { id: "623456789012345678" } }); assert.equal(w.patches().length, n0 + 1); assert.match(fieldOf(w.lastView(), "📌 Status"), /napisał/);
  await w.click(`deal:why:${LID}:price`, OWNER, { message: { flags: 64 } }); await w.publish({ noticeId: "deal-3" }); assert.equal(w.rec().status, null); assert.ok(w.rec().history.length >= 2, "historia zostaje");
});

await test("Wersja tekstowa (Discord odrzucił embed) też pokazuje status; dane kupującego sprawdzone; stan przeżywa restart", async () => {
  const w = await setup(); await w.publish({ payload: { content: "🚲 **OKAZJA:** Enduro\n" + LINK } });
  const r = await w.click(`deal:take:${LID}`); assert.ok(!r.data.embeds); assert.match(r.data.content, /📌 Status:\*\* 🙋 Bierze \*\*Szef\*\*[\s\S]*OKAZJA/);
  await w.svc.bridge({ action: "config", setup: CFG, buyer: { pay: "złe", town: "x".repeat(200), name: "Jan" } }); assert.equal(w.svc.deals.buyer().pay, "instant"); assert.equal(w.svc.deals.buyer().town.length, 60);
  w.restart(); assert.equal(w.rec().status, "take"); assert.equal(w.svc.deals.buyer().name, "Jan");
});

await test("Limity Discorda: najwyżej 25 pól i 6000 znaków, wiadomość do sprzedawcy bez skracania", () => {
  const msg = { name: MESSAGE_FIELD, value: "```\n" + "a".repeat(900) + "\n```" };
  const e = fitEmbed({ title: "t".repeat(256), fields: [...Array.from({ length: 23 }, (_, i) => ({ name: "pole " + i, value: "x".repeat(400) })), msg, { name: "🔎 Wyszukiwanie", value: "w" }, { name: "🔗 Link do ogłoszenia", value: "l" }, { name: "📝 Krótki opis", value: "o".repeat(1024) }] });
  const size = e.title.length + e.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
  assert.ok(e.fields.length <= 25 && size <= 6000, `${e.fields.length} pól, ${size} znaków`); assert.equal(e.fields.find((f) => f.name === MESSAGE_FIELD).value, msg.value);
  for (const c of [USTAW_COMMAND, TRANSPORT_COMMAND]) for (const o of [c, ...c.options, ...c.options.flatMap((x) => x.options || [])]) { assert.match(o.name, /^[\p{Ll}\d_-]{1,32}$/u); assert.ok(o.description.length <= 100, o.description); }
});

console.log(results.join("\n"));
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
