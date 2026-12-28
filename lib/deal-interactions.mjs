// v6.61: kliknięcia pod okazjami i wszystko o przewoźnikach. Zwraca odpowiedź dla Discorda albo null, gdy przycisk nie jest stąd.
// Typy odpowiedzi: 4 = nowa wiadomość (flags 64: widzi ją tylko klikający), 7 = zmiana wiadomości z przyciskiem, 9 = okienko do wpisania.
// Na odpowiedź są 3 sekundy, dlatego tu wszystko liczy się z pamięci; edycja wiadomości z okazją idzie potem w tle (after).
import { button, buttonRow, NO_MENTIONS } from "./discord-bot.mjs";
import { LOST_REASONS, NEAR_BIKES_KM, followUpText, sellerText } from "./deals.mjs";
import { CASH, cashMessage, cashPost, cashQuestion, facebookPost, findPhones, fmtPhone, inquiryText, parseAd, paysCash, receiptText, tripStats, transportMessage } from "./carriers.mjs";
import { findPlaces, parseLocation } from "./plz.mjs";
import { faultMessage, faultQuestion, faultsOf } from "./faults.mjs";

const EPHEMERAL = 64;
const note = (content, extra = {}) => ({ type: 4, data: { content: content.slice(0, 2000), flags: EPHEMERAL, allowed_mentions: NO_MENTIONS, ...extra } });
// v6.64: sam tekst do wklejenia, bez ramki i bez dopisków — na iPhonie „Kopiuj tekst” bierze całą wiadomość (4 = bez podglądu linków)
const copyable = (content) => ({ type: 4, data: { content: content.slice(0, 2000), flags: EPHEMERAL | 4, allowed_mentions: NO_MENTIONS } });
const change = (data) => ({ type: 7, data: { allowed_mentions: NO_MENTIONS, ...data } });
const input = (label, custom_id, { value, style = 1, max = 100, required = false, placeholder } = {}) => ({ type: 18, label, component: { type: 4, custom_id, style, max_length: max, required, ...(value ? { value: String(value).slice(0, max) } : {}), ...(placeholder ? { placeholder: placeholder.slice(0, 100) } : {}) } });
const modal = (custom_id, title, components) => ({ type: 9, data: { custom_id, title: title.slice(0, 45), components } });
export function field(data, id) {
  for (const row of data?.components ?? []) {
    const c = row.component ?? row.components?.find((x) => x.custom_id === id);
    if (c?.custom_id === id && typeof c.value === "string") return c.value.trim();
  }
  return "";
}
const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const nameOf = (i) => String(i.member?.nick || i.member?.user?.global_name || i.member?.user?.username || "ktoś").slice(0, 60);
const euro = (s) => { const n = Number(String(s || "").replace(/[^\d,.]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };

const short = (t) => (String(t || "").length > 80 ? String(t).slice(0, 79) + "…" : String(t || ""));
const carrierLine = (c, trips, brief = false) => { // brief: na liście 10 firm w jednej wiadomości (limit 2000 znaków)
  const cities = brief && (c.cities || "").length > 70 ? c.cities.slice(0, 70).replace(/,?\s*[^,]*$/, "") + "…" : c.cities;
  const s = tripStats(trips, c.id);
  return [`**${md(c.name)}**`, ...(c.phones || []).map(fmtPhone), c.email, cities ? `trasa: ${md(cities)}` : null, c.whole && !/ca[łl]e/i.test(c.cities || "") ? "całe Niemcy" : null, c.back ? `z Niemiec: ${md(c.back)}` : null,
    c.price ? `cena: ${md(c.price)}` : null, s ? `${s.bad ? "👎" : "✅"} przywiózł ${s.n}` : null,
    CASH[c.cash] ? `${CASH[c.cash].icon} ${CASH[c.cash].short}` : c.money ? "💰 wozi gotówkę" : null, c.askedAt && !c.answered ? "📨 zapytany" : null].filter(Boolean).join(" · ");
};
// v6.74: drugi rząd = co firma powiedziała o zapłaceniu sprzedawcy
const cashRow = (c) => buttonRow(...[["front", "💶 Wykłada swoje"], ["mine", "💵 Płaci moimi"], ["no", "🚫 Nie płaci"], ["wait", "📨 Zapytany"]].map(([v, label]) => button(`tr:cash-set:${c.id}:${v}`, label, c.cash === v ? 1 : 2)));
const carrierActions = (id, c = null) => [...(c ? [cashRow(c)] : []), buttonRow(button(`tr:edit:${id}`, "✏️ Popraw"), button(`tr:del:${id}`, "🗑 Usuń z listy", 4))];

// v6.74: strona zaczyna się od numeru firmy, a nie od numeru strony. Mieści najwyżej 10 firm i 1800 znaków, żeby limit Discorda (2000) nie uciął ostatniej.
export function carriersMessage(carriers, from = 0) {
  const trips = carriers.trips(), all = carriers.list().map((c) => ({ c, line: ("• " + carrierLine(c, trips, true)).slice(0, 1800) }));
  const run = (list) => { let size = 0, n = 0; for (const x of list) { if (n >= 10 || (n && size + x.line.length + 1 > 1800)) break; size += x.line.length + 1; n++; } return n; };
  const start = Math.max(0, Math.min(from, all.length - 1)), n = run(all.slice(start)), part = all.slice(start, start + n), next = start + n, back = Math.max(0, start - run(all.slice(0, start).reverse()));
  return {
    content: [`🚚 **Przewoźnicy** (${all.length})${n < all.length ? ` · ${start + 1}–${next}` : ""}`, ...(carriers.warning?.() ? [`⚠️ ${carriers.warning()}`] : []), ...(n ? part.map((x) => x.line) : ["Lista jest pusta."])].join("\n"),
    components: [
      ...(n ? [{ type: 1, components: [{ type: 3, custom_id: "tr:pick", placeholder: "Wybierz, żeby poprawić albo usunąć", options: part.map(({ c }) => ({ label: c.name.slice(0, 100), value: c.id, description: (c.phones?.[0] ? fmtPhone(c.phones[0]) : c.email || "bez numeru").slice(0, 100) })) }] }] : []),
      buttonRow(button("tr:add", "➕ Dodaj przewoźnika", 1), button("tr:cash", "💶 Kto zapłaci gotówką?"), ...(start > 0 ? [button(`tr:list:${back}`, "◀ Poprzednie")] : []), ...(next < all.length ? [button(`tr:list:${next}`, "Następne ▶")] : [])),
    ],
  };
}

// ── v6.64: rowery w pobliżu ──
const NEAR_KIND = { bought: "✅ kupiony", talk: "💬 w rozmowie", free: "🆓 wolny" };
const seen = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;
const nearLineOf = ({ rec, kind, km }) => [
  `${NEAR_KIND[kind]}: [${md(String(rec.title).slice(0, 80))}](${rec.url})`, rec.ad?.price || rec.price ? `${rec.ad?.price || rec.price} €` : null, md(rec.location), km ? `${km} km` : null,
  kind === "bought" && rec.transport ? `transport: ${md(rec.transport.who)}` : null, kind === "free" ? `widziany ${seen(rec.ad?.at || rec.sentAt)}` : null,
].filter(Boolean).join(" · ");
export function nearMessage(rec, list) {
  const head = `🧭 **W pobliżu** (${md(rec.location)}, do ${NEAR_BIKES_KM} km w linii prostej)`;
  const lines = []; let size = head.length;
  for (const x of list) { const l = "• " + nearLineOf(x); if (size + l.length > 1850) break; lines.push(l); size += l.length + 1; }
  return { content: [head, ...lines, ...(lines.length < list.length ? [`i jeszcze ${list.length - lines.length}`] : []), ...(list.length ? [] : ["Nie ma teraz drugiego roweru w tej okolicy."])].join("\n"), flags: EPHEMERAL | 4, allowed_mentions: NO_MENTIONS };
}
// /odbiory — które rowery da się zabrać jednym kursem
export function pickupsMessage(groups) {
  const embed = { title: "🧭 Odbiory: co leży blisko siebie", color: 0x3b82f6, fields: [], footer: { text: `Odległości w linii prostej, do ${NEAR_BIKES_KM} km od pierwszego roweru` } };
  const buttons = [];
  for (const [i, g] of groups.slice(0, 5).entries()) {
    const lines = []; let size = 0;
    for (const x of g) { const l = nearLineOf(x); if (size + l.length > 960) break; lines.push(l); size += l.length + 1; }
    embed.fields.push({ name: `${i + 1}. ${g[0].rec.city ? `Okolice: ${g[0].rec.city}` : g[0].rec.location || "Niemcy"} · ${g.length} ${g.length === 1 ? "rower" : g.length < 5 ? "rowery" : "rowerów"}`.slice(0, 256), value: (lines.join("\n") + (lines.length < g.length ? `\ni jeszcze ${g.length - lines.length}` : "")).slice(0, 1024) });
    buttons.push(button(`tr:new:${g[0].rec.lid}`, `🚚 ${i + 1}. Transport`));
  }
  if (!groups.length) embed.description = "Żadne dwa rowery z ostatnich alertów nie leżą teraz blisko siebie, a kupionego do odebrania nie ma.";
  return { embeds: [embed], components: buttons.length ? [buttonRow(...buttons)] : [], flags: EPHEMERAL, allowed_mentions: NO_MENTIONS };
}

// v6.74: trasa z komendy /transport, żeby „Następni” i post na Facebooka jej nie gubiły. Klucz ma 13 cyfr (czas), numery ogłoszeń mają 10
const asks = new Map();
const rememberAsk = (ask) => { let k = Date.now(); while (asks.has(String(k))) k++; asks.set(String(k), ask); if (asks.size > 100) asks.delete(asks.keys().next().value); return String(k); };

export function dealInteraction(interaction, { deals, carriers, manager, after = () => {}, follow = () => {}, stock = null }) {
  if (!deals || !carriers) return null;
  const id = interaction.data?.custom_id ?? "", type = interaction.type;
  const user = { id: String(interaction.member.user.id), name: nameOf(interaction), manager };
  const may = manager || deals.allowed(user.id), mine = (rec) => may || (interaction.dm === true && deals.dmLead(rec, user.id)); // v6.90: na priv swój rower prowadzi też ten, kto dostał uprawnienia z roli
  const NO_RIGHT = "Statusy i transport ustawia właściciel albo osoba dodana komendą `/ustaw osoba`.";
  const refresh = (rec) => { if (rec) after(() => deals.push(rec)); };
  // ten sam rower zgłoszony drugi raz: kliknięcie pod starszą wiadomością zmienia ją od razu, a nowszą — w tle
  const syncNewer = (rec) => { if (rec?.messageId && interaction.message?.id && String(interaction.message.id) !== String(rec.messageId)) refresh(rec); };
  const card = (rec) => (interaction.dm ? deals.dmView(rec, user.id) : deals.view(rec));
  // v6.90: po „Biorę”, „Napisałem”, „Odpisał” i „Kupiłem” karta roweru idzie na priv i tam jest dalsza rozmowa
  const toDm = (rec) => {
    if (interaction.dm) return;
    const own = rec.by?.id === user.id; if (own) deals.grant(user.id); // zarządzający może kliknąć „Odpisał” za kogoś: karta idzie wtedy do tamtej osoby
    after(async () => {
      const how = await deals.syncDm(rec);
      if (own && (how === "new" || how === "off")) follow({ content: how === "new" ? "📬 Kartę tego roweru masz teraz na priv. Tam zmieniasz status, tłumaczysz rozmowę i tam przyjdzie przypomnienie, gdy sprzedawca nie odpisze."
      : "Nie mogę napisać do Ciebie na priv, bo masz wyłączone wiadomości prywatne z tego serwera. Włączysz je tak: nazwa serwera → Ustawienia prywatności → Wiadomości prywatne. Do tego czasu wszystko zostaje na kanale." });
    });
  };

  // ── Komendy: /transport skad:… [dokad:…], /przewoznicy i /odbiory ──
  if ((type === 2 && interaction.data?.name === "odbiory") || (type === 3 && id === "near:all")) return { type: 4, data: pickupsMessage(deals.pickups()) };
  if (type === 2 && interaction.data?.name === "przewoznicy") return { type: 4, data: { ...carriersMessage(carriers), flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } };
  if (type === 2 && interaction.data?.name === "transport") {
    const opt = (n) => String((interaction.data.options || []).find((o) => o.name === n)?.value || "").trim();
    const loc = parseLocation(opt("skad")), region = loc.region || findPlaces(opt("skad")).regions[0] || null;
    const b = deals.buyer(), ask = { from: loc.text || opt("skad"), region, city: loc.city || findPlaces(opt("skad")).labels[0] || loc.place, to: opt("dokad") || b.town };
    const msg = transportMessage({ list: carriers.list(), trips: carriers.trips(), ...ask, name: b.name, pay: b.pay, id: rememberAsk(ask), canBook: false });
    return { type: 4, data: { ...msg, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } };
  }

  // ── Statusy okazji ──
  const deal = /^deal:(take|wrote|replied|bought|lost|why|bought-save|text|nudge):(\d{6,15})(?::(\w+))?$/.exec(id);
  if (deal) {
    const [, action, lid, arg] = deal, rec = deals.get(lid);
    // tekst z TEJ wiadomości, pod którą kliknięto: starszy alert może mieć inną kwotę niż późniejszy „do negocjacji”
    if (type === 3 && action === "text") { const t = sellerText({ embed: interaction.message?.embeds?.[0] || null, content: interaction.message?.content }) || (rec && sellerText(rec)); return t ? copyable(t) : note("Nie mam już treści tej wiadomości (pamiętam ją 16 dni)."); }
    if (!rec) return note("Nie mam już zapisanej tej okazji (pamiętam ostatnie miesiące).");
    if (type === 3 && action === "nudge") return copyable(followUpText(deals.buyer()));
    if (!mine(rec)) return note(NO_RIGHT);
    const taken = rec.by && rec.by.id !== user.id && ["take", "wrote", "replied", "bought"].includes(rec.status) && !manager;
    if (type === 3 && ["bought", "lost"].includes(action) && taken) return note(deals.act(lid, action, user).error);
    if (type === 3 && action === "bought") return modal(`deal:bought-save:${lid}`, "Kupiłem", [input("Za ile? (euro, może zostać puste)", "price", { value: rec.ad?.price || rec.price || "", max: 12 })]);
    if (type === 3 && action === "lost") return note("Dlaczego odpadło?", { components: [buttonRow(...Object.entries(LOST_REASONS).map(([k, label]) => button(`deal:why:${lid}:${k}`, label)))] });
    if (type === 3 && action === "why") {
      const r = deals.act(lid, "lost", user, { reason: Object.hasOwn(LOST_REASONS, arg) ? arg : null });
      if (!r.ok) return change({ content: r.error, components: [] });
      refresh(r.rec);
      return change({ content: `❌ Zapisane: ${LOST_REASONS[arg] || "odpadło"}.`, components: [] });
    }
    if (type === 5 && action === "bought-save") {
      const r = deals.act(lid, "bought", user, { price: euro(field(interaction.data, "price")) });
      if (r.ok) {
        syncNewer(r.rec); toDm(r.rec);
        // v6.67: potwierdzamy to, co naprawdę jest w magazynie
        if (stock) follow({ content: stock.get(lid) ? `${stock.warning() ? `⚠️ ${stock.warning()}\n` : ""}📦 Rower jest już w magazynie. Gdy będzie gotowy, wystawiony albo sprzedany, kliknij „📦 Magazyn” pod okazją albo wpisz \`/magazyn\`. Policzę zysk i przypomnę, gdy będzie stał.` : `⚠️ Nie udało się dopisać roweru do magazynu. ${stock.error() || "Dodaj go przyciskiem „➕ Dodaj rower” w `/magazyn`."}` });
      }
      return r.ok ? change(card(r.rec)) : note(r.error);
    }
    if (type === 3) {
      const r = deals.act(lid, action, user);
      if (r.ok) { syncNewer(r.rec); toDm(r.rec); }
      return r.ok ? change(card(r.rec)) : note(r.error);
    }
    return null;
  }

  // ── Ściąga usterek ──
  const fix = /^fix:(show|ask):(\d{6,15})$/.exec(id);
  if (fix && type === 3) {
    const rec = deals.get(fix[2]);
    if (!faultsOf(rec?.faults).length) return note("Nie mam już zapisanych usterek tego roweru.");
    return fix[1] === "show" ? { type: 4, data: faultMessage(rec) } : copyable(faultQuestion(rec, deals.buyer().name));
  }

  // ── Rowery w pobliżu ──
  const near = /^near:show:(\d{6,15})$/.exec(id);
  if (near && type === 3) {
    const rec = deals.get(near[1]);
    return rec ? { type: 4, data: nearMessage(rec, deals.nearby(rec)) } : note("Nie mam już zapisanej tej okazji.");
  }

  // ── Transport do konkretnej okazji ──
  const open = /^tr:(open|new|text|fb|book|book-save|here|rate|receipt):(\d{1,15})(?::(\d{1,4}))?$/.exec(id);
  if (open) {
    const [, action, lid, arg] = open, rec = deals.get(lid), b = deals.buyer(), ask = rec ? null : asks.get(lid) || null;
    // v6.64: kupione rowery z tej samej okolicy, którym nikt jeszcze nie załatwił transportu, wchodzą do jednego zapytania
    const around = rec ? deals.nearby(rec) : [], others = around.filter((x) => x.kind === "bought" && !x.rec.transport).slice(0, 3).map((x) => ({ from: x.rec.location, km: x.km, ebike: x.rec.ebike === true, title: x.rec.title }));
    const about = { from: rec?.location || ask?.from || "", to: ask?.to || b.town, ebike: rec?.ebike === true, pay: b.pay, others };
    if (action === "text" && type === 3) { // to samo zapytanie, które widać nad przyciskiem
      const shown = /```\n?([\s\S]*?)\n?```/.exec(interaction.message?.embeds?.[0]?.description || "")?.[1]; if (shown) return copyable(shown);
    }
    if (!rec && !ask && lid.length > 12 && action !== "receipt") return note("Nie pamiętam już tej trasy. Wpisz `/transport` jeszcze raz.");
    if (action === "fb" && type === 3) {
      follow({ content: "To post do wklejenia na grupy z przewozami Niemcy–Polska. Gdy ktoś się odezwie albo znajdziesz pasujące ogłoszenie, kliknij „➕ Dodaj przewoźnika” i wklej jego treść.", components: [buttonRow(button("tr:add", "➕ Dodaj przewoźnika"))] });
      return copyable(facebookPost(about));
    }
    if (action === "text" && type === 3) return copyable(inquiryText({ ...about, name: b.name }));
    if (action === "receipt" && type === 3) { // v6.74
      follow({ content: "🧾 To pokwitowanie po niemiecku dla kierowcy, który płaci gotówką. Prześlij mu je przed odbiorem. Niech porówna numer ramy, da kartkę sprzedawcy do podpisu i przyśle Ci jej zdjęcie razem ze zdjęciem roweru, zanim zapłaci." });
      return copyable(receiptText({ title: rec?.title, price: rec?.buyPrice || rec?.ad?.price || rec?.price, name: b.name }));
    }
    if (ask && action === "open" && type === 3) return change(transportMessage({ ...about, list: carriers.list(), trips: carriers.trips(), region: ask.region, city: ask.city, name: b.name, offset: Number(arg) || 0, id: lid, canBook: false }));
    if (!rec) return note("Nie mam już zapisanej tej okazji. Użyj komendy `/transport skad:` z kodem pocztowym.");
    if ((action === "open" || action === "new") && type === 3) {
      const offset = Number(arg) || 0, talk = around.filter((x) => x.kind === "talk").slice(0, 3);
      const hint = [others.length ? `🧭 Zapytanie obejmuje też: ${others.map((o) => `**${md(short(o.title))}** (${o.km} km)`).join(", ")}.` : null,
        talk.length ? `🧭 W tej okolicy jest jeszcze w rozmowie: ${talk.map((x) => `**${md(short(x.rec.title))}** (${x.km} km)`).join(", ")}.` : null].filter(Boolean).join("\n") || null;
      const msg = transportMessage({ ...about, list: carriers.list(), trips: carriers.trips(), region: rec.region, city: rec.city, title: rec.title, name: b.name, offset, id: lid, canBook: mine(rec), hint, price: rec.buyPrice || rec.ad?.price || rec.price || null });
      // „Następni” zmienia tę samą prywatną wiadomość; pierwsze kliknięcie (pod okazją) otwiera nową
      return action === "open" && (interaction.message?.flags & EPHEMERAL) ? change(msg) : { type: 4, data: { ...msg, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } };
    }
    if (!mine(rec)) return note(NO_RIGHT);
    if (action === "book" && type === 3) return modal(`tr:book-save:${lid}`, "Transport umówiony", [
      input("Kto wiezie?", "who", { value: rec.transport?.who, max: 60, required: true, placeholder: "nazwa firmy albo numer telefonu" }),
      input("Za ile?", "price", { value: rec.transport?.price, max: 40, placeholder: "np. 250 zł" }),
      input("Kiedy odbiór?", "when", { value: rec.transport?.when, max: 40, placeholder: "np. niedziela 28.12" }),
    ]);
    if (action === "book-save" && type === 5) {
      const who = field(interaction.data, "who"); if (!who) return note("Wpisz, kto wiezie rower.");
      const c = carriers.findByName(who);
      const r = deals.setTransport(lid, { who: c?.name || who.slice(0, 60), carrierId: c?.id || null, price: field(interaction.data, "price").slice(0, 40) || null, when: field(interaction.data, "when").slice(0, 40) || null }, user);
      refresh(r);
      return note(`✅ Zapisane przy okazji: ${md(r.transport.who)}${r.transport.price ? `, ${md(r.transport.price)}` : ""}.${c ? "" : " Nie ma go na liście przewoźników. Dodaj go, a następnym razem bot podpowie numer."}\nGdy rower dojedzie, kliknij pod okazją „📦 Dojechał”.`, c ? {} : { components: [buttonRow(button("tr:add", "➕ Dodaj przewoźnika"))] });
    }
    if (action === "here" && type === 3) {
      if (!rec.transport) return note("Przy tej okazji nie ma umówionego transportu.");
      return note(`Rower dojechał. Polecasz przewoźnika **${md(rec.transport.who)}**?`, { components: [buttonRow(button(`tr:rate:${lid}:1`, "👍 Polecam", 3), button(`tr:rate:${lid}:0`, "👎 Nie polecam", 4))] });
    }
    if (action === "rate" && type === 3) {
      // po błędzie dysku rower jest już oznaczony, a w książce go nie ma: drugie kliknięcie dopisuje sam przejazd
      if (rec.transport?.arrivedAt && carriers.trips().some((t) => t.lid === lid)) return change({ content: "To już zapisane.", components: [] });
      const done = rec.transport?.arrivedAt ? { rec, days: Math.max(0, Math.round((rec.transport.arrivedAt - rec.transport.at) / 864e5)) } : deals.setArrived(lid, arg === "1", user);
      if (!done) return change({ content: "Przy tej okazji nie ma umówionego transportu.", components: [] });
      const t = done.rec.transport;
      const saved = carriers.addTrip({ carrierId: t.carrierId, who: t.who, lid, title: done.rec.title, from: done.rec.location, price: t.price, days: done.days, ok: arg === "1" });
      refresh(done.rec);
      if (!saved) return change({ content: `📦 Przy okazji zapisane, że rower dojechał, ale nie udało się dopisać przewoźnika **${md(t.who)}** do książki (błąd dysku). Kliknij jeszcze raz za chwilę.` });
      return change({ content: `📦 Zapisane w książce: ${md(t.who)}${t.price ? `, ${md(t.price)}` : ""}, ${done.days} dni od umówienia, ${arg === "1" ? "polecasz" : "nie polecasz"}.`, components: [] });
    }
    return null;
  }

  // ── v6.74: kto zapłaci sprzedawcy gotówką ──
  if (type === 3 && (id === "tr:cash" || id === "tr:cash-text" || id === "tr:cash-fb" || /^tr:cash-(?:page|wait):\d{1,3}$/.test(id))) {
    const b = deals.buyer(), about = { to: b.town, name: b.name };
    if (id === "tr:cash-text") return copyable(cashQuestion(about));
    if (id === "tr:cash-fb") {
      follow({ content: "To post na grupy z przewozami Niemcy–Polska. Gdy ktoś się zgłosi, kliknij „➕ Dodaj przewoźnika”, wklej jego odpowiedź i zaznacz, czy płaci sprzedawcy.", components: [buttonRow(button("tr:add", "➕ Dodaj przewoźnika"))] });
      return copyable(cashPost(about));
    }
    const msg = cashMessage({ list: carriers.list(), ...about, pay: b.pay, offset: Number(id.split(":")[2]) || 0, wait: id.startsWith("tr:cash-wait"), info: carriers.warning?.() ? `⚠️ ${carriers.warning()}` : null });
    return id === "tr:cash" ? { type: 4, data: { ...msg, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } } : change(msg);
  }
  const asked = /^tr:cash-asked:(\d{1,3})$/.exec(id);
  if (type === 3 && asked) {
    if (!may) return note("Listę przewoźników poprawia właściciel albo osoba dodana komendą `/ustaw osoba`.");
    const done = (interaction.data?.values || []).slice(0, 25).filter((v) => { const c = carriers.get(v); return c && !c.answered && carriers.setCash(v, "wait"); }); // stare menu nie kasuje odpowiedzi, która przyszła później
    if (!done.length) return note("Nic nie zapisałem: te firmy już odpowiedziały albo dysk nie przyjął zapisu. Otwórz listę jeszcze raz przyciskiem „💶 Kto zapłaci gotówką?”.");
    const b = deals.buyer(), n = done.length; // zapytane znikają z tej listy, więc na ich miejsce wchodzą następne
    return change(cashMessage({ list: carriers.list(), to: b.town, name: b.name, pay: b.pay, offset: Number(asked[1]) || 0, info: `✅ Zapisane, zapytane: ${done.map((v) => `**${md(carriers.get(v).name)}**`).join(", ")}. Gdy ${n === 1 ? "odpowie, znajdziesz ją" : "odpowiedzą, znajdziesz je"} pod „📨 Zapytane”.` }));
  }
  const set = /^tr:cash-set:([\w-]{1,40}):(front|mine|no|wait)$/.exec(id);
  if (type === 3 && set) {
    if (!may) return note("Listę przewoźników poprawia właściciel albo osoba dodana komendą `/ustaw osoba`.");
    if (!carriers.get(set[1])) return note("Nie ma już tego przewoźnika na liście.");
    if (!carriers.setCash(set[1], set[2])) return note("Nie udało się zapisać odpowiedzi na dysku. Spróbuj jeszcze raz.");
    const c = carriers.get(set[1]), n = carriers.list().filter(paysCash).length;
    return change({ content: [`${set[2] === "wait" ? "📨 Zapisane: czekasz na odpowiedź." : `✅ Zapisane: ${CASH[set[2]].line}.`}`, carrierLine(c, carriers.trips()),
      paysCash(c) && deals.buyer().pay !== "cash" ? `${n === 1 ? "To pierwsza firma, która płaci" : `Masz już ${n} firm${n < 5 ? "y, które płacą" : ", które płacą"}`} sprzedawcy gotówką. Gdy chcesz, żeby każda wiadomość po niemiecku obiecywała gotówkę, ustaw w skanerze Ustawienia → „Jak płacisz sprzedawcy” → „gotówka od kierowcy”.` : null].filter(Boolean).join("\n"),
    components: carrierActions(c.id, c) });
  }

  // ── Lista przewoźników ──
  if (type === 3 && id === "tr:add") return modal("tr:add-save", "Dodaj przewoźnika", [
    input("Wklej ogłoszenie albo wpisz numer i trasę", "ad", { style: 2, max: 2000, required: true, placeholder: "np. treść posta z Facebooka. Numer telefonu, miasta i dni wyciągnę sam." }),
    input("Nazwa (może zostać pusta)", "name", { max: 60 }),
  ]);
  if (type === 5 && id === "tr:add-save") {
    const parsed = parseAd(field(interaction.data, "ad"), field(interaction.data, "name"));
    const r = carriers.add(parsed, { fill: !may }); // kto nie może poprawiać listy, dopisuje do znanej firmy tylko to, czego brakuje
    if (!r.ok) return note(r.error?.includes("telefonu") ? `${r.error} Wklej jeszcze raz razem z numerem.` : r.error || "Nie udało się zapisać na dysku. Spróbuj jeszcze raz.", { components: [buttonRow(button("tr:add", "➕ Spróbuj jeszcze raz"))] });
    return note(`✅ ${r.merged ? "Uzupełniony" : "Dodany"}: ${carrierLine(r.carrier, carriers.trips())}${parsed.de.length || parsed.whole ? "" : "\nNie znalazłem miast w Niemczech. Kliknij „Popraw” i dopisz trasę, wtedy bot podpowie go przy właściwych rowerach."}`, { components: carrierActions(r.carrier.id, carriers.get(r.carrier.id)) });
  }
  const list = /^tr:list:(\d{1,3})$/.exec(id);
  if (type === 3 && list) return change(carriersMessage(carriers, Number(list[1])));
  if (type === 3 && (id === "tr:pick" || id === "tr:cash-pick")) {
    const c = carriers.get(interaction.data?.values?.[0]);
    return c ? note(carrierLine(c, carriers.trips()) + (c.note ? `\n${md(c.note)}` : "") + "\nCo mówi o zapłaceniu sprzedawcy gotówką?", { components: carrierActions(c.id, c) }) : note("Nie ma już tego przewoźnika na liście.");
  }
  const one = /^tr:(edit|edit-save|del):([\w-]{1,40})$/.exec(id);
  if (one) {
    const c = carriers.get(one[2]);
    if (!c) return note("Nie ma już tego przewoźnika na liście.");
    if (!may) return note("Listę przewoźników poprawia właściciel albo osoba dodana komendą `/ustaw osoba`.");
    if (one[1] === "edit" && type === 3) return modal(`tr:edit-save:${c.id}`, "Popraw przewoźnika", [
      input("Nazwa", "name", { value: c.name, max: 60, required: true }),
      input("Telefon i e-mail", "contact", { value: [...(c.phones || []).map(fmtPhone), c.email].filter(Boolean).join(", "), max: 160, required: true }),
      input("Gdzie jeździ w Niemczech?", "de", { value: c.cities, max: 200, placeholder: "np. Stuttgart, Monachium, Bawaria albo całe Niemcy" }),
      input("Kiedy wraca z Niemiec?", "back", { value: c.back, max: 100, placeholder: "np. środa, niedziela" }),
      input("Cena i uwagi", "note", { value: [c.price, c.note].filter(Boolean).join("; "), style: 2, max: 300 }),
    ]);
    if (one[1] === "edit-save" && type === 5) {
      const contact = field(interaction.data, "contact"), phones = findPhones(contact), email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(contact)?.[0]?.toLowerCase() || null;
      if (!phones.length && !email) return note("Zostaw telefon albo e-mail, bez tego nie da się zapytać o cenę. Nic nie zmieniłem.");
      const de = field(interaction.data, "de"), places = findPlaces(de), n = field(interaction.data, "note");
      // „rower od 150 zł albo 35 €; uwagi” — do pierwszego średnika jest cena w całości, a bez średnika sama kwota
      const same = n.trim() === [c.price, c.note].filter(Boolean).join("; ").slice(0, 300).trim(); // nietknięte pole zostaje, jak było
      const AMOUNT = /(?:od\s+)?\d{2,4}\s?(?:zł|zl|pln|€|eur\b|euro)/i, head = n.split(";")[0].trim(), whole = n.includes(";") || n.trim() === String(c.price || "").trim();
      const price = whole && head.length <= 60 && AMOUNT.test(head) ? head : AMOUNT.exec(n)?.[0] || null;
      const sameDe = de === String(c.cities || ""); // nietknięta trasa — zostają regiony z listy startowej
      const ok = carriers.update(c.id, { name: field(interaction.data, "name") || c.name, phones, email, cities: de || null, ...(sameDe ? {} : { de: places.regions, whole: places.whole }), back: field(interaction.data, "back") || null,
        ...(same ? { price: c.price, note: c.note } : { price, note: n.replace(price || "\u0000", "").replace(/^[;,\s]+/, "").trim() || null }) });
      if (!ok) return note("Nie udało się zapisać poprawki na dysku. Spróbuj jeszcze raz.");
      return note(`✅ Poprawiony: ${carrierLine(carriers.get(c.id), carriers.trips())}`, { components: carrierActions(c.id, carriers.get(c.id)) });
    }
    if (one[1] === "del" && type === 3) { if (!carriers.remove(c.id)) return note("Nie udało się usunąć: dysk nie przyjął zapisu. Spróbuj jeszcze raz."); return change({ content: `🗑 Usunięty z listy: ${md(c.name)}.`, components: [] }); }
  }
  return null;
}
