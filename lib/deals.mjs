// v6.61 (plan rozbudowy, etap 1): karta okazji — co się dzieje z rowerem PO alercie.
// • Przyciski pod okazją i „na granicy”: Biorę / Napisałem / Odpisał / Kupiłem / Odpadło, 🚚 Transport, Dojechał. Status widać w tej samej
//   wiadomości, więc koledzy z Discorda nie piszą do sprzedawcy drugi raz.
// • Bot zagląda do ogłoszenia po 15 min, 1 h, 6 h i 24 h i dopisuje: wisi / zarezerwowane / usunięte (potem co 12 h, póki ktoś go prowadzi).
//   Ok. 24 alerty dziennie × 4 = ok. 100 stron na dobę, po kolei, z przerwą po blokadzie.
// • Doba po „Napisałem” bez „Odpisał” → jedno przypomnienie z gotowym ponowieniem po niemiecku (nie w nocy i nie, gdy ogłoszenie zniknęło).
// • v6.62: lista do negocjacji — oferta „na granicy”, której nikt nie prowadzi i która dalej wisi, wraca po 3, 7 i 14 dniach od alertu,
//   najwyżej 5 dziennie od 8:00, z kwotą rosnącą od propozycji do „opłaca się do”. Bez AI: wycena jest z alertu, cena i stan ze strony ogłoszenia.
// • v6.64: rowery w pobliżu (do 60 km w linii prostej) — kupiony i prowadzony widać przy sąsiednich okazjach, a `/odbiory` układa grupy na jeden kurs.
// • v6.65: „🔧 Usterki” — ściąga możliwych przyczyn z kosztem (lib/faults.mjs), gdy w wycenie jest jakaś usterka.
// Stan: data/okazje.json na laptopie (repo jest publiczne). Zegar jest w serwerze, więc działa też przy zamkniętej karcie skanera.
import fs from "node:fs";
import path from "node:path";
import { NO_MENTIONS, button, buttonRow, correctionButton } from "./discord-bot.mjs";
import { parseLocation, plzDistance } from "./plz.mjs";
import { faultsOf } from "./faults.mjs";
import { readAdState } from "./ad-state.mjs";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const CHECKS = [15 * MIN, HOUR, 6 * HOUR, DAY];
export const ACTIVE_CHECK_EVERY = 12 * HOUR;
const ACTIVE_CHECK_FOR = 7 * DAY;
export const REMIND_AFTER = DAY;
const BLOCK_PAUSE = 30 * MIN;
export const NEGO_GAPS = [3 * DAY, 4 * DAY, 7 * DAY]; // od alertu albo poprzedniego powrotu: 3., 7. i 14. dzień
export const NEGO_PER_DAY = 5;
const NEGO_PAGES = 15;           // tyle stron ogłoszeń dziennie na szukanie tych pięciu (co minutę jedna)
const NEGO_FROM = 8, NEGO_TO = 20;
const NEGO_LATE = 7 * DAY;       // oferta, która nie zmieściła się w piątce przez tydzień, wypada z listy
const MAX_DEALS = 1500;          // wpisy bez treści wiadomości są małe, a po miesiącach pokażą, które wyceny były trafne
const KEEP_MESSAGE = 16 * DAY;   // potem treść alertu wypada z pamięci (chyba że ktoś prowadzi rower)
const MAX_PER_TICK = 3;
export const BUTTONS = [["take", "🙋 Biorę"], ["wrote", "✉️ Napisałem"], ["replied", "💬 Odpisał"], ["bought", "✅ Kupiłem"], ["lost", "❌ Odpadło"]];
export const LOST_REASONS = { sold: "sprzedany", price: "cena", condition: "stan roweru", transport: "transport", silent: "brak odpowiedzi" };
const ACTIVE = new Set(["take", "wrote", "replied"]);
const LEADS = new Set(["take", "wrote", "replied", "bought"]); // ktoś prowadzi ten rower
const F_STATUS = "📌 Status", F_AD = "👀 Ogłoszenie", F_TRANSPORT = "🚚 Transport", F_NEAR = "🧭 W pobliżu";
export const NEAR_BIKES_KM = 60; // jeden kurs przewoźnika: tyle od odbioru to jeszcze ta sama okolica
const FREE_FOR = 10 * DAY;       // wolny rower bez sprawdzenia dłużej niż tyle dni raczej już zszedł
export const MESSAGE_FIELD = "✉️ Wiadomość do sprzedawcy (skopiuj)";

const at = (ms, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`; // Discord pokazuje „5 minut temu” i sam odświeża
const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const hourPl = (t) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", hourCycle: "h23" }).format(t));
const dayPl = (t) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(t);
export const outOfNight = (t) => { let x = t; for (let i = 0; i < 12 && (hourPl(x) >= 22 || hourPl(x) < 8); i++) x += HOUR; return x; };

// Ponowienie po dobie bez odpowiedzi: krótko, bez pieniędzy i transportu (to było w pierwszej wiadomości)
export const followUpText = ({ name } = {}) => ["Hallo,", "ich wollte nur kurz nachfragen, ob das Rad noch zu haben ist. Ich hätte weiterhin Interesse.", "Viele Grüße", ...(name ? [name] : [])].join("\n");

export function statusLine(rec) {
  const who = md(rec.by?.name || "ktoś"), t = rec.statusAt;
  if (rec.status === "take") return `🙋 Bierze **${who}** · ${at(t)}`;
  if (rec.status === "wrote") return `✉️ **${who}** napisał do sprzedawcy · ${at(t)}`;
  if (rec.status === "replied") return `💬 Sprzedawca odpisał · prowadzi **${who}** · ${at(t)}`;
  if (rec.status === "bought") return `✅ Kupiony${rec.buyPrice ? ` za **${rec.buyPrice} €**` : ""} · **${who}** · ${at(t, "d")}`;
  if (rec.status === "lost") return `❌ Odpadło${rec.reason ? `: ${LOST_REASONS[rec.reason] || md(rec.reason)}` : ""}${rec.lostBy ? ` · ${md(rec.lostBy)}` : ""} · ${at(t, "d")}`;
  return null;
}
export function adLine(rec) {
  const a = rec.ad; if (!a) return null;
  const price = a.price && rec.price && a.price !== rec.price ? ` · teraz **${a.price} €** (było ${rec.price} €)` : "";
  if (a.state === "gone") return `🗑 usunięte · zauważone ${at(a.since)}`;
  if (a.state === "paused") return `⏸ zarezerwowane albo wstrzymane · od ${at(a.since)}${price}`;
  return `🟢 wisi · sprawdzone ${at(a.at)}${price}`;
}
export function transportLine(rec) {
  const t = rec.transport; if (!t) return null;
  const how = [`**${md(t.who)}**`, t.price ? md(t.price) : null].filter(Boolean).join(", ");
  return t.arrivedAt ? `📦 dojechał ${at(t.arrivedAt, "d")} · ${how}` : `umówiony: ${how}${t.when ? ` · odbiór ${md(t.when)}` : ""}`;
}
const colorOf = (rec) => rec.status === "bought" ? 0xa855f7 : rec.status === "lost" || rec.ad?.state === "gone" ? 0x6b7280 : rec.status ? 0x3b82f6 : rec.embed?.color ?? 0x22c55e;

// Limity Discorda: 25 pól i 6000 znaków w jednej wiadomości. Najpierw wypadają pola powtarzające tytuł, potem skracamy długie opisy AI;
// wiadomości do sprzedawcy nie ruszamy.
export function fitEmbed(embed) {
  const e = { ...embed, fields: [...(embed.fields || [])] };
  for (const drop of ["🔎 Wyszukiwanie", "🔗 Link do ogłoszenia", "🕒 Dodano", "🕵️ Weryfikacja"]) if (e.fields.length > 25) e.fields = e.fields.filter((f) => f.name !== drop);
  e.fields = e.fields.slice(0, 25);
  const size = () => (e.title || "").length + (e.description || "").length + (e.footer?.text || "").length + e.fields.reduce((n, f) => n + String(f.name).length + String(f.value).length, 0);
  for (const max of [600, 300, 120]) {
    if (size() <= 5900) break;
    e.fields = e.fields.map((f) => f.name !== MESSAGE_FIELD && String(f.value).length > max ? { ...f, value: String(f.value).slice(0, max - 1) + "…" } : f);
  }
  return e;
}

// Kwota przy kolejnym powrocie: 1/3, 2/3 i cała droga od propozycji do „opłaca się do”, w dół do 10 €, nigdy ponad obecną cenę
export function negoOffer({ near, nego = 0 }, price) {
  const x = near.offer + (near.maxPrice - near.offer) * [1 / 3, 2 / 3, 1][Math.min(nego, 2)];
  return Math.min(Math.max(near.offer, Math.floor(x / 10) * 10), price || Infinity);
}
// Alert „na granicy” przerobiony na „do negocjacji”: nowa kwota w wiadomości do sprzedawcy (powody i sposób płatności zostają) i w polu „Proponuj”
export function negoMessage(rec, offer, price, days) {
  const zl = (e) => (rec.near.pln > 0 ? ` (≈ ${Math.round(e * rec.near.pln).toLocaleString("pl-PL").replace(/\u00a0/g, " ")} zł)` : "");
  const last = rec.near.asked ?? rec.near.offer, swap = (t) => String(t || "").replace(new RegExp(`(?<!\\d)${last} €`, "g"), `${offer} €`);
  const profit = Number.isFinite(rec.near.profit) ? rec.near.profit - (offer - rec.near.offer) : null;
  const title = `🤝 DO NEGOCJACJI · dalej wisi po ${days} ${days === 1 ? "dniu" : "dniach"}: ${rec.title}`.slice(0, 256);
  const proposal = `**${offer}€**${zl(offer)}${profit != null ? ` (zysk ~${profit}€${zl(profit)} po transporcie${rec.near.repair ? " i naprawie" : ""})` : ""}${offer !== last ? ` · ostatnio proponowane ${last}€` : ""}`;
  if (!rec.embed) return { embed: null, content: `**${title}**\n${rec.url}\n🤝 Proponuj ${proposal}, opłaca się do ${rec.near.maxPrice}€\n${swap(rec.content).split("\n").slice(2).join("\n")}`.slice(0, 1900) };
  const fields = (rec.embed.fields || []).filter((f) => f.name !== "🕒 Dodano").map((f) => (f.name === MESSAGE_FIELD ? { ...f, value: swap(f.value) }
    : f.name === "🤝 Proponuj" ? { ...f, value: proposal }
      : f.name === "💰 Cena z ogłoszenia" && price && price !== rec.price ? { ...f, value: `**${price}€**${zl(price)} (w alercie ${rec.price}€)` } : f));
  return { embed: { ...rec.embed, title, fields }, content: null };
}

// Gotowa wiadomość do sprzedawcy wyjęta z alertu (pole ramki albo blok w wersji tekstowej). Na iPhonie Discord nie kopiuje tekstu z ramki,
// dlatego przycisk „📋 Wiadomość” wysyła ją jeszcze raz zwykłym tekstem.
export function sellerText(rec) {
  const raw = rec.embed ? (rec.embed.fields || []).find((f) => f.name === MESSAGE_FIELD)?.value : /✉️ [^\n]*\n(```\n[\s\S]*?\n```)/.exec(rec.content || "")?.[1];
  return /```\n?([\s\S]*?)\n?```/.exec(raw || "")?.[1]?.trim() || null;
}

export function componentsFor(rec, nearby = 0) {
  const row1 = buttonRow(...BUTTONS.map(([k, label]) => button(`deal:${k}:${rec.lid}`, label, rec.status === k ? (k === "lost" ? 4 : 3) : 2)));
  const talk = ["wrote", "replied", "bought"].includes(rec.status);
  const more = [
    ...(!talk && rec.status !== "lost" && sellerText(rec) ? [button(`deal:text:${rec.lid}`, "📋 Wiadomość")] : []),
    ...(talk ? [button(`say:open:${rec.lid}`, "🔤 Przetłumacz")] : []),
    ...(rec.status !== "lost" && faultsOf(rec.faults).length ? [button(`fix:show:${rec.lid}`, "🔧 Usterki")] : []),
    ...(rec.status === "bought" ? [button(`mag:open:${rec.lid}`, "📦 Magazyn")] : []), // v6.67
    button(`tr:open:${rec.lid}:0`, "🚚 Transport", LEADS.has(rec.status) && !rec.transport ? 1 : 2),
    ...(rec.transport && !rec.transport.arrivedAt ? [button(`tr:here:${rec.lid}`, "📦 Dojechał", 3)] : []),
    ...(nearby > 0 ? [button(`near:show:${rec.lid}`, `🧭 W pobliżu (${nearby})`)] : []),
    ...(rec.evaluationId ? [correctionButton(rec.evaluationId)] : []),
  ];
  // wiadomość ALBO tłumacz, usterki, transport, dojechał, w pobliżu, popraw — w rzędzie mieści się 5, szósty idzie niżej
  return [row1, buttonRow(...more.slice(0, 5)), ...(more.length > 5 ? [buttonRow(...more.slice(5))] : [])];
}
// nearby: { line, count } z createDeals — opis i liczba rowerów w okolicy (dealView sam nie zna innych okazji)
export function dealView(rec, nearby = null) {
  const extra = [[F_STATUS, statusLine(rec)], [F_AD, adLine(rec)], [F_TRANSPORT, transportLine(rec)], [F_NEAR, nearby?.line]].filter(([, v]) => v).map(([name, value]) => ({ name, value: String(value).slice(0, 1024), inline: false }));
  const components = componentsFor(rec, nearby?.count || 0);
  if (rec.embed) {
    const fields = [...extra, ...(rec.embed.fields || []).filter((f) => ![F_STATUS, F_AD, F_TRANSPORT, F_NEAR].includes(f.name))];
    return { ...(rec.content ? { content: rec.content } : {}), embeds: [fitEmbed({ ...rec.embed, color: colorOf(rec), fields })], components, allowed_mentions: NO_MENTIONS };
  }
  const head = extra.map((f) => `**${f.name}:** ${f.value}`).join("\n");
  return { content: [head, String(rec.content || rec.title || "")].filter(Boolean).join("\n").slice(0, 2000), components, allowed_mentions: NO_MENTIONS };
}

// onChange (v6.67): wołane po zmianie statusu i transportu — kupiony rower trafia do magazynu, a ogłoszenie do wzorców
export function createDeals({ dataDir, rest, scrape, log = () => {}, now = Date.now, gapMs = 4000, onChange = () => {} }) {
  const file = path.join(dataDir, "okazje.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  st = { deals: st.deals && typeof st.deals === "object" ? st.deals : {}, allowed: Array.isArray(st.allowed) ? st.allowed : [], buyer: st.buyer && typeof st.buyer === "object" ? st.buyer : {}, nego: st.nego && typeof st.nego === "object" ? st.nego : null };
  let busy = false, pausedUntil = 0;
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify(st)); fs.renameSync(file + ".nowy", file); } catch (e) { log(`okazje: zapis — ${e.message}`); } };
  const all = () => Object.values(st.deals);
  const get = (lid) => st.deals[String(lid)] || null;
  const active = (rec) => ACTIVE.has(rec.status);

  // ── v6.64: rowery w pobliżu ──
  const plzOf = (rec) => rec.plz ?? parseLocation(rec.location).plz;
  const kindOf = (r) => (r.status === "bought" ? "bought" : active(r) ? "talk" : "free");
  // Czy ten rower może jeszcze pojechać tym samym kursem: kupiony i w drodze nic nie ma, prowadzony, albo wolny i niedawno widziany
  const pickable = (r) => {
    if (r.status === "bought") return !r.transport?.arrivedAt && now() - r.statusAt < 60 * DAY;
    if (r.status === "lost" || r.ad?.state === "gone") return false;
    return active(r) ? now() - r.statusAt < 21 * DAY : now() - (r.ad?.at || r.sentAt) < FREE_FOR;
  };
  const RANK = { bought: 0, talk: 1, free: 2 };
  const nearby = (rec, km = NEAR_BIKES_KM) => {
    const from = plzOf(rec); if (!from) return [];
    return all().filter((r) => r.lid !== rec.lid && pickable(r)).map((r) => ({ rec: r, kind: kindOf(r), km: plzDistance(from, plzOf(r)) }))
      .filter((x) => x.km != null && x.km <= km).sort((x, y) => RANK[x.kind] - RANK[y.kind] || x.km - y.km);
  };
  // Pod okazją: rowery kupione i prowadzone (zmieniają opłacalność, bo jadą tym samym kursem); wolne tylko wtedy, gdy ten rower sami prowadzimy
  const nearOf = (rec) => {
    if (rec.status === "lost" || (rec.ad?.state === "gone" && !LEADS.has(rec.status)) || rec.transport?.arrivedAt) return null;
    const list = nearby(rec).filter((x) => x.kind !== "free" || LEADS.has(rec.status));
    if (!list.length) return null;
    const word = { bought: "kupiony", talk: "w rozmowie", free: "wolny" };
    const line = list.slice(0, 3).map((x) => `${word[x.kind]}: [${md(String(x.rec.title).slice(0, 60))}](${x.rec.url}), ${x.km} km`).join("\n") + (list.length > 3 ? `\ni jeszcze ${list.length - 3}` : "");
    return { line, count: list.length };
  };
  const view = (rec) => dealView(rec, nearOf(rec));
  // Zmiana stanu tego roweru (kupiony, zwolniony, dojechał) zmienia opis sąsiadów — poprawi ich zegar
  const touchNear = (rec) => { for (const x of nearby(rec).slice(0, 15)) if (x.rec.messageId && (x.rec.embed || x.rec.content)) x.rec.dirty = true; };
  // Grupy na jeden kurs: najpierw wokół kupionych, potem prowadzonych, na końcu wolnych. Rower trafia tylko do jednej grupy.
  const pickups = () => {
    const used = new Set(), groups = [];
    const seeds = all().filter((r) => pickable(r) && plzOf(r)).sort((a, b) => RANK[kindOf(a)] - RANK[kindOf(b)] || b.sentAt - a.sentAt);
    for (const s of seeds) {
      if (used.has(s.lid)) continue;
      const list = nearby(s).filter((x) => !used.has(x.rec.lid));
      if (!list.length && s.status !== "bought") continue;
      const group = [{ rec: s, kind: kindOf(s), km: 0 }, ...list];
      for (const x of group) used.add(x.rec.lid);
      groups.push(group);
    }
    return groups;
  };

  // Następne zajrzenie do ogłoszenia: pierwszy termin z CHECKS, który jeszcze nie minął; potem co 12 h, dopóki ktoś prowadzi rower
  const schedule = (rec) => {
    const t = now();
    if (rec.ad?.state === "gone" || rec.status === "bought" || rec.status === "lost") { rec.nextCheckAt = null; return; }
    const next = CHECKS.map((c) => rec.sentAt + c).find((x) => x > t);
    if (next) rec.nextCheckAt = active(rec) ? Math.min(next, t + ACTIVE_CHECK_EVERY) : next;
    else rec.nextCheckAt = active(rec) && t - rec.statusAt < ACTIVE_CHECK_FOR ? t + ACTIVE_CHECK_EVERY : null;
  };

  // Nowy alert. Ten sam rower drugi raz (np. po obniżce) → nowa wiadomość, ale status, transport i historia zostają.
  // „Odpadło” się nie liczy: skoro skaner znów zgłasza ten rower, to nowa szansa.
  const track = (d) => {
    const lid = String(d.lid || ""); if (!/^\d{6,15}$/.test(lid) || !d.messageId || !d.channelId) return null;
    const old = get(lid), loc = parseLocation(d.location);
    const rec = {
      history: [], status: null, by: null, ...(old || {}), ...(old?.status === "lost" ? { status: null, by: null, reason: null, lostBy: null } : {}),
      lid, evaluationId: d.evaluationId || null, url: d.url, title: String(d.title || `Ogłoszenie ${lid}`).slice(0, 256), price: Number.isFinite(d.price) ? d.price : null,
      location: loc.text || null, plz: loc.plz, region: loc.region, city: loc.city, ebike: d.ebike === true, category: d.category || null,
      limit: Number.isFinite(d.limit) && d.limit > 0 ? Math.round(d.limit) : null, // v6.64: najwyższa cena, przy której rower z alertu jeszcze daje próg zysku
      near: Number.isFinite(d.offer) && Number.isFinite(d.maxPrice) ? { offer: d.offer, maxPrice: d.maxPrice, profit: Number.isFinite(d.profit) ? d.profit : null, ...(d.pln > 0 ? { pln: d.pln } : {}), ...(d.repair === true ? { repair: true } : {}) } : null, // kwoty z „na granicy”
      est: Number.isFinite(d.est) && d.est > 0 ? Math.round(d.est) : old?.est ?? null, broken: d.broken === true, // v6.67: do magazynu — wycena sprzedaży z alertu w zł i czy to rower do naprawy
      faults: faultsOf(d.faults), nego: 0, negoAt: null, negoTry: null, alertAt: now(),
      channelId: d.channelId, messageId: d.messageId, sentAt: now(), embed: d.embed || null, content: d.content || null, ad: null, tries: 0, dirty: false,
    };
    st.deals[lid] = rec;
    schedule(rec);
    if (rec.status || rec.transport || nearOf(rec)) rec.dirty = true; // nowa wiadomość ma od razu pokazać dawny status i rowery w pobliżu
    for (const r of all()) if ((r.embed || r.content) && !LEADS.has(r.status) && now() - r.sentAt > KEEP_MESSAGE) { r.embed = null; r.content = null; r.messageId = null; r.nextCheckAt = null; }
    const ids = Object.keys(st.deals);
    if (ids.length > MAX_DEALS) ids.sort((a, b) => st.deals[a].sentAt - st.deals[b].sentAt).filter((id) => !LEADS.has(st.deals[id].status)).slice(0, ids.length - MAX_DEALS).forEach((id) => delete st.deals[id]);
    save();
    return rec;
  };

  const push = async (rec) => {
    if (!rec.messageId) { rec.dirty = false; return true; }
    try {
      const r = await rest("PATCH", `/channels/${rec.channelId}/messages/${rec.messageId}`, view(rec));
      if (r.ok) { rec.dirty = false; return true; }
      if (r.status === 404) { rec.messageId = null; rec.dirty = false; rec.nextCheckAt = null; return false; } // wiadomość skasowana na Discordzie
      rec.dirty = r.status === 429 || r.status >= 500; // spróbujemy przy następnym przejściu zegara
      log(`okazje: Discord HTTP ${r.status} przy aktualizacji wiadomości`);
    } catch (e) { rec.dirty = true; log(`okazje: aktualizacja wiadomości — ${e?.message || e}`); }
    return false;
  };

  // Kliknięcie przycisku. user: { id, name, manager }. Zwraca { ok, rec } albo { ok: false, error }.
  const act = (lid, action, user, extra = {}) => {
    const rec = get(lid);
    if (!rec) return { ok: false, error: "Nie mam już zapisanej tej okazji (pamiętam ostatnie miesiące)." };
    if (LEADS.has(rec.status) && rec.by && rec.by.id !== user.id && !user.manager) return { ok: false, error: `Ten rower prowadzi już **${md(rec.by.name)}**. Niech kliknie „Biorę” jeszcze raz, żeby go zwolnić.` };
    const t = now(), me = { id: user.id, name: user.name }, before = LEADS.has(rec.status) ? kindOf(rec) : null;
    let next = action;
    if (action === "take" && rec.status === "take") next = null; // drugie kliknięcie zwalnia rower
    if (next === "take" || next === "wrote") rec.by = me;
    else if (next === null) rec.by = null;
    else if (!rec.by && next !== "lost") rec.by = me;
    rec.status = next; rec.statusAt = t;
    rec.reason = next === "lost" ? extra.reason || null : null;
    rec.lostBy = next === "lost" ? user.name : null;
    if (next === "bought") rec.buyPrice = Number.isFinite(extra.price) && extra.price > 0 ? extra.price : null;
    if (next === "wrote") { rec.wroteAt = t; rec.remindAt = outOfNight(t + REMIND_AFTER); rec.remindedAt = null; rec.remindTries = 0; rec.pay = st.buyer.pay || "instant"; }
    else rec.remindAt = null;
    if (next === "replied" && rec.wroteAt) rec.repliedAfterH = Math.round((t - rec.wroteAt) / HOUR * 10) / 10;
    rec.history = [...(rec.history || []), { at: t, s: next || "wolny", by: user.name, ...(rec.reason ? { reason: rec.reason } : {}), ...(next === "bought" && rec.buyPrice ? { price: rec.buyPrice } : {}) }].slice(-30);
    schedule(rec);
    if ((LEADS.has(rec.status) ? kindOf(rec) : null) !== before) touchNear(rec);
    save(); onChange(rec);
    return { ok: true, rec };
  };

  const setTransport = (lid, t, user) => {
    const rec = get(lid); if (!rec) return null;
    rec.transport = t ? { ...t, by: user?.name || null, at: now() } : null;
    rec.history = [...(rec.history || []), { at: now(), s: t ? "transport" : "bez transportu", by: user?.name || null }].slice(-30);
    save(); onChange(rec);
    return rec;
  };
  const setArrived = (lid, ok, user) => {
    const rec = get(lid); if (!rec?.transport) return null;
    rec.transport = { ...rec.transport, arrivedAt: now(), ok };
    rec.history = [...(rec.history || []), { at: now(), s: "dojechał", by: user?.name || null }].slice(-30);
    touchNear(rec);
    save(); onChange(rec);
    return { rec, days: Math.max(0, Math.round((now() - rec.transport.at) / DAY)) };
  };

  // Zajrzenie do ogłoszenia. Zwraca stan albo "blocked" / "unknown".
  const check = async (rec) => {
    let r;
    try { r = readAdState(await scrape(rec.url)); } catch (e) { r = { state: "unknown", error: e?.message }; }
    const t = now();
    if (r.state === "blocked") { pausedUntil = t + BLOCK_PAUSE; log(`okazje: Kleinanzeigen nie wpuszcza (HTTP ${r.status}) — sprawdzanie ogłoszeń wstrzymane na 30 min`); return "blocked"; }
    if (r.state === "unknown") {
      rec.tries = (rec.tries || 0) + 1;
      if (rec.tries >= 5) { rec.tries = 0; schedule(rec); } else rec.nextCheckAt = t + 10 * MIN;
      return "unknown";
    }
    const prev = rec.ad;
    rec.tries = 0;
    rec.ad = { state: r.state, at: t, price: r.price ?? prev?.price ?? null, since: prev?.state === r.state ? prev.since : t };
    if (prev?.state !== r.state || (r.price && prev?.price && r.price !== prev.price)) rec.adHistory = [...(rec.adHistory || []), { at: t, state: r.state, price: r.price ?? null }].slice(-20);
    schedule(rec);
    rec.dirty = true;
    return r.state;
  };
  const remind = async (rec) => {
    if (now() - (rec.ad?.at || 0) > 5 * MIN) { const s = await check(rec); if (s === "blocked" || s === "unknown") { rec.remindAt = now() + 30 * MIN; return; } } // bez pewności, że wisi, nie przypominamy — spróbujemy za pół godziny
    if (rec.ad?.state === "gone") { rec.remindedAt = now(); rec.remindAt = null; return; } // status „usunięte” widać w wiadomości
    const paused = rec.ad?.state === "paused";
    const content = [`⏰ <@${rec.by.id}> minęła doba od wiadomości w sprawie **${md(rec.title)}**, a pod okazją nie ma „Odpisał”.`,
      paused ? "Ogłoszenie jest teraz zarezerwowane albo wstrzymane." : "Ogłoszenie dalej wisi. Ponowienie do skopiowania:\n```\n" + followUpText(st.buyer) + "\n```",
      "Gdy sprzedawca odpisze albo rower odpadnie, kliknij to pod okazją."].join("\n");
    // v6.64: na iPhonie kopiuje się tylko cała wiadomość, więc samo ponowienie daje przycisk
    const body = { content: content.slice(0, 2000), ...(paused ? {} : { components: [buttonRow(button(`deal:nudge:${rec.lid}`, "📋 Ponowienie"))] }), allowed_mentions: { parse: [], users: /^\d{5,20}$/.test(rec.by.id) ? [rec.by.id] : [] } };
    let r = await rest("POST", `/channels/${rec.channelId}/messages`, rec.messageId ? { ...body, message_reference: { message_id: rec.messageId, fail_if_not_exists: false } } : body);
    if (r.status === 400 && rec.messageId) r = await rest("POST", `/channels/${rec.channelId}/messages`, body); // bot bez prawa „Czytanie historii” nie może odpowiadać na wiadomość — wyślij zwykłą
    rec.remindTries = (rec.remindTries || 0) + 1;
    if (r.ok || r.status === 403 || r.status === 404 || rec.remindTries >= 5) { rec.remindedAt = now(); rec.remindAt = null; rec.remindTries = 0; } // brak dostępu do kanału — nie próbujemy bez końca
    else { rec.remindAt = now() + 30 * MIN; log(`okazje: przypomnienie — Discord HTTP ${r.status}, ponowię za 30 min`); }
  };

  // Lista do negocjacji: jedna strona ogłoszenia na przejście zegara (co minutę), najpierw oferty najbliższe opłacalności
  const negoDue = (t) => all().filter((r) => {
    const k = r.nego || 0, since = t - (r.negoAt || r.sentAt);
    return r.near && !r.status && r.messageId && r.ad?.state !== "gone" && k < NEGO_GAPS.length && since >= NEGO_GAPS[k] && since <= NEGO_GAPS[k] + NEGO_LATE && r.negoTry !== dayPl(t);
  }).sort((a, b) => b.near.maxPrice / (b.ad?.price || b.price || 1e9) - a.near.maxPrice / (a.ad?.price || a.price || 1e9) || (b.near.profit || 0) - (a.near.profit || 0));
  const negotiate = async () => {
    const t = now(), h = hourPl(t), day = dayPl(t);
    if (st.buyer.nego === false || h < NEGO_FROM || h >= NEGO_TO) return false;
    if (st.nego?.day !== day) st.nego = { day, sent: 0, pages: 0 };
    if (st.nego.sent >= NEGO_PER_DAY || st.nego.pages >= NEGO_PAGES) return false;
    const rec = negoDue(t)[0];
    if (!rec) return false;
    rec.negoTry = day; st.nego.pages++;
    const s = await check(rec);
    if (s !== "live") { if (rec.dirty) await push(rec); return true; } // usunięte albo zarezerwowane widać w starej wiadomości
    const price = rec.ad.price || rec.price, offer = negoOffer(rec, price), days = Math.max(1, Math.round((t - (rec.alertAt || rec.sentAt)) / DAY));
    const msg = negoMessage(rec, offer, price, days), next = { ...rec, ...msg };
    const r = await rest("POST", `/channels/${rec.channelId}/messages`, view(next));
    const info = r.ok ? await r.json().catch(() => null) : null;
    if (!info?.id) { log(`okazje: lista do negocjacji — Discord HTTP ${r.status}`); return true; }
    Object.assign(rec, msg, { messageId: info.id, nego: (rec.nego || 0) + 1, negoAt: t, dirty: false, near: { ...rec.near, asked: offer } });
    rec.history = [...(rec.history || []), { at: t, s: "do negocjacji", offer }].slice(-30);
    st.nego.sent++;
    return true;
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tick = async () => {
    if (busy) return; busy = true;
    let touched = false;
    try {
      for (const rec of all().filter((r) => r.dirty).slice(0, 5)) { await push(rec); touched = true; }
      if (now() < pausedUntil || !scrape) return;
      for (const rec of all().filter((r) => r.status === "wrote" && r.remindAt && r.remindAt <= now() && r.by).slice(0, 2)) { await remind(rec); if (rec.dirty) await push(rec); touched = true; if (now() < pausedUntil) return; }
      if (await negotiate()) touched = true;
      if (now() < pausedUntil) return;
      const due = all().filter((r) => r.nextCheckAt && r.nextCheckAt <= now()).sort((a, b) => a.nextCheckAt - b.nextCheckAt).slice(0, MAX_PER_TICK);
      for (const [i, rec] of due.entries()) {
        if (i && gapMs) await sleep(gapMs);
        const s = await check(rec); touched = true;
        if (s === "blocked") return;
        if (rec.dirty) await push(rec);
      }
    } catch (e) { log(`okazje: ${e?.message || e}`); } finally { if (touched) save(); busy = false; }
  };

  return {
    track, get, act, setTransport, setArrived, push: async (rec) => { const ok = await push(rec); save(); return ok; }, tick, view, check, nearby, pickups,
    allowed: (id) => st.allowed.includes(String(id)),
    mark(lid, patch) { const rec = get(lid); if (!rec) return null; Object.assign(rec, patch); save(); return rec; }, // v6.67: dopisek bez zmiany statusu
    bought: () => all().filter((r) => r.status === "bought"), // v6.67
    setAllowed(id, on) { id = String(id); st.allowed = st.allowed.filter((x) => x !== id); if (on) st.allowed.push(id); save(); return st.allowed.length; },
    buyer: () => ({ pay: "instant", town: "", name: "", nego: true, ...st.buyer }),
    setBuyer(b) {
      const next = { pay: ["instant", "prepay", "cash", "self"].includes(b?.pay) ? b.pay : "instant", town: String(b?.town || "").replace(/\s+/g, " ").trim().slice(0, 60), name: String(b?.name || "").replace(/\s+/g, " ").trim().slice(0, 40), nego: b?.nego !== false };
      if (JSON.stringify(next) === JSON.stringify(st.buyer)) return false;
      st.buyer = next; save(); return true;
    },
    list: () => all().sort((a, b) => b.sentAt - a.sentAt).map(({ embed, content, ...r }) => r), // dla /api/okazje — bez całych wiadomości
    paused: () => pausedUntil,
  };
}
