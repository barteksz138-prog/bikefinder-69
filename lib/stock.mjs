// v6.67 (plan rozbudowy, etap 4): magazyn — co się dzieje z rowerem PO kupnie.
// • „Kupiłem” pod okazją zakłada wpis sam (cena, transport i data z karty okazji); rower kupiony gdzie indziej dodaje się w /magazyn.
//   Cena i koszty idą za kartą, dopóki ktoś nie wpisze własnych (buyTyped, costsTyped). Cofnięte kupno odkłada rower do kosza, ponowne „Kupiłem” go zabiera.
// • Daty: kupiony → gotowy → wystawiony → sprzedany. Po sprzedaży liczy zysk, marżę (zysk / koszt, jak w arkuszu) i dni, a wycenę z alertu porównuje z prawdziwą ceną.
// • Przypomnienia: 14 dni od kupna albo dojazdu bez „Wystawiony” (potem co tydzień) i 60 dni od wystawienia bez „Sprzedany” (potem co miesiąc),
//   najwyżej 4 na jeden etap, od 8:00 do 21:00, po każdej zmianie wpisu tydzień spokoju, po nowej cenie miesiąc. Na kanale nie ma kwot.
// • v6.68: 27 dni po wystawieniu osobne przypomnienie, że OLX zdejmie ogłoszenie po 30 dniach (raz na okres, da się wyłączyć przy autoprzedłużeniu).
// Stan: data/magazyn.json na laptopie (repo jest publiczne). Odczyt dla Claude: GET /api/magazyn.
import path from "node:path";
import { button, buttonRow } from "./discord-bot.mjs";
import { jsonFile } from "./json-file.mjs";
import { OLX_DAYS, OLX_WARN, bandLine } from "./olx.mjs";

const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
export const LIST_AFTER = 14 * DAY, LIST_AGAIN = 7 * DAY, SELL_AFTER = 60 * DAY, SELL_AGAIN = 30 * DAY, REMIND_MAX = 4;
export const DEFAULT_RATE = 4.3, PAGE = 25;
const PER_TICK = 2, QUIET = 7 * DAY, ROAD_MAX = 30 * DAY; // ROAD_MAX: „w drodze” bez kliknięcia „Dojechał” dłużej niż miesiąc = rower pewnie już stoi
const RETRY = 3 * 60 * 1000, TRASH_MAX = 200, IMPORT_MAX = 200, MONEY_MAX = 200000;

const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const hourPl = (t) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", hourCycle: "h23" }).format(t));
export const dayPl = (t) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(t);
export const plDate = (t) => dayPl(t).split("-").reverse().join(".");
export const zl = (n) => `${Math.round(n).toLocaleString("pl-PL").replace(/\u00a0/g, " ")} zł`;
export const daysTxt = (n) => `${n} ${n === 1 ? "dzień" : "dni"}`;
const bikesTxt = (n) => `${n} ${n === 1 ? "rower" : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? "rowery" : "rowerów"}`;
const ago = (n) => (n === 0 ? "dziś" : n === 1 ? "wczoraj" : `${n} dni temu`);
export const daysBetween = (a, b) => Math.max(0, Math.round((Date.parse(dayPl(b)) - Date.parse(dayPl(a))) / DAY));

// ── Wpisy ręką ──
// Kwota: „900 €”, „3 500 zł”, „3,5 tys”, „1.200 eur”, „ok. 900”. Bez waluty: poniżej 1600 to euro (limit zakupu skanera to 1400 €), wyżej złotówki.
// Cały tekst musi być jedną kwotą — „2x150” albo „-200” wracają do poprawy, zamiast po cichu wejść do zysku jako 2 zł.
const UNIT = "€|eur[a-z]*|zł[a-ząćęłńóśźż]*|zl|pln", TH = "tys\\.?|tyś\\.?|tysi[a-ząćęłńóśźż]*|k";
// Liczba: „3500”, „3 500”, „1.200”, „1 250,50”, a przed „tys” także „3,5”. Spacja i kropka dzielą tylko pełne trójki, więc „7700 1.12” to nie kwota.
const MONEY_RE = new RegExp(`^(${UNIT})?\\s*(?:(\\d+(?:[.,]\\d+)?)\\s*(?:${TH})|(\\d{1,3}(?:[ .,]\\d{3})+|\\d+)([.,]\\d{1,2})?)\\s*(${UNIT})?\\s*\\.?$`);
function amount(text, fallback) {
  const s = String(text || "").toLowerCase().replace(/[\u00a0\u202f\u2009]/g, " ").trim().replace(/^(?:(?:ok|około|za|jakieś)(?:\.|\s|(?=\d))|~|≈)\s*/, "");
  const m = MONEY_RE.exec(s); if (!m) return null;
  const n = m[2] ? Number(m[2].replace(",", ".")) * 1000 : Number(m[3].replace(/[ .,]/g, "") + (m[4] || "").replace(",", ".")), unit = m[5] || m[1];
  return Number.isFinite(n) ? { n, cur: unit ? (/^(€|eur)/.test(unit) ? "eur" : "pln") : fallback || (n < 1600 ? "eur" : "pln") } : null;
}
const whole = (n) => { const r = Math.round(n); return r > 0 && r <= MONEY_MAX ? r : null; };
export function parseMoney(text, fallback = null) { const a = amount(text, fallback), n = a && whole(a.n); return n ? { [a.cur]: n } : null; }
// Złotówki z pola, gdzie waluta jest oczywista; euro przeliczamy, żeby „200 €” za transport nie zostało 200 zł. „450+120” sumuje, zaokrągla na końcu.
export function parsePln(text, rate = DEFAULT_RATE) {
  const parts = String(text || "").split("+").map((x) => amount(x, "pln"));
  return parts.every(Boolean) ? whole(parts.reduce((a, x) => a + (x.cur === "eur" ? x.n * rate : x.n), 0)) : null;
}

// Data: „12.12”, „12.12.2026”, „2026-12-12”, „1 grudnia”, „dziś”, „wczoraj”, „3 dni temu”. Zwraca południe tego dnia; null = nie rozumiem albo przyszłość.
const MONTHS = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
export function parseDay(text, now = Date.now()) {
  const s = String(text || "").toLowerCase().replace(/[\u00a0\u202f\u2009]/g, " ").trim(), noon = (iso) => Date.parse(`${iso}T11:00:00Z`), today = noon(dayPl(now));
  if (!s || /^dzi[sś](?:iaj)?$/.test(s)) return today;
  if (s === "wczoraj") return today - DAY;
  if (s === "przedwczoraj") return today - 2 * DAY;
  let y = null, m, d, x;
  if ((x = /^(?:(\d{1,3})\s+)?(dni|dzień|tydzień|tygodni[ea]?)\s+temu$/.exec(s))) return today - (x[1] === undefined ? 1 : Number(x[1])) * (x[2][0] === "d" ? 1 : 7) * DAY;
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = x.slice(1).map(Number);
  else if ((x = /^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{4}|\d{2}))?\.?(?:\s*r\.?)?$/.exec(s))) { [d, m] = [Number(x[1]), Number(x[2])]; y = x[3] ? Number(x[3].length === 2 ? "20" + x[3] : x[3]) : null; }
  else if ((x = /^(\d{1,2})\s+([a-ząćęłńóśźż]{3})[a-ząćęłńóśźż]*\.?(?:\s+(\d{4}))?(?:\s*r\.?)?$/.exec(s))) { d = Number(x[1]); m = MONTHS.indexOf(x[2].replace("paz", "paź")) + 1; y = x[3] ? Number(x[3]) : null; } else return null;
  const at = (yy) => { const iso = `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, t = noon(iso); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? t : null; };
  if (y !== null) { const t = at(y); return t && t <= today && y >= 2015 ? t : null; }
  const thisYear = Number(dayPl(now).slice(0, 4)), t = at(thisYear);
  if (t && t <= today) return t;
  return t && t - today < 60 * DAY ? null : at(thisYear - 1); // „20.12” wpisane w styczniu to grudzień zeszłego roku, ale „za tydzień” to pomyłka
}
// Czy daty idą po kolei; zwraca zdanie z błędem albo null
export function wrongOrder({ boughtAt, listedAt, soldAt }) {
  const before = (a, b) => a && b && dayPl(a) < dayPl(b);
  if (before(listedAt, boughtAt)) return `Data wystawienia (${plDate(listedAt)}) jest wcześniejsza niż data kupna (${plDate(boughtAt)}). Popraw jedną z nich.`;
  if (before(soldAt, boughtAt)) return `Data sprzedaży (${plDate(soldAt)}) jest wcześniejsza niż data kupna (${plDate(boughtAt)}). Popraw jedną z nich.`;
  if (before(soldAt, listedAt)) return `Data sprzedaży (${plDate(soldAt)}) jest wcześniejsza niż data wystawienia (${plDate(listedAt)}). Popraw jedną z nich.`;
  return null;
}

// ── Liczenie ──
export const buyPln = (b) => b.pln ?? (b.eur != null ? Math.round(b.eur * (b.rate || DEFAULT_RATE)) : null);
export const costPln = (b) => { const buy = buyPln(b); return buy == null ? null : buy + (b.costs || 0); };
export function result(b) {
  const cost = costPln(b), out = { days: b.soldAt ? daysBetween(b.boughtAt, b.soldAt) : null };
  if (cost != null && b.sold) Object.assign(out, { profit: b.sold - cost, pct: cost > 0 ? Math.round(((b.sold - cost) / cost) * 100) : null });
  if (b.est && b.sold) out.off = (b.est / b.sold - 1) * 100; // o ile % wycena z alertu była wyższa od prawdziwej ceny (zaokrągla dopiero wiadomość)
  return out;
}
const onTheWay = (b, now) => Boolean(b.waiting) && !b.readyAt && !b.listedAt && now - (b.transportAt || b.boughtAt) < ROAD_MAX;
const buyTxt = (b) => b.eur != null ? `${b.eur} €` : b.pln != null ? zl(b.pln) : null;
// Nazwa na kanał: rower z alertu ma tytuł ogłoszenia (i tak wisi na kanale), z ręcznie wpisanej nazwy znikają kwoty: z walutą, w tysiącach
// i same liczby od 1000, które nie są rocznikiem ani częścią nazwy modelu (E1700 zostaje)
const NUM = "\\d+(?:[ .,]\\d{3})*(?:[.,]\\d+)?", PRICE_RE = new RegExp(`(?:${UNIT})\\s*${NUM}|${NUM}\\s*(?:(?:${TH})(?![a-ząćęłńóśźż])\\s*)?(?:${UNIT})(?![a-z])|${NUM}\\s*(?:${TH})(?![a-ząćęłńóśźż])`, "gi");
export const publicName = (b) => b.ad || String(b.title || "").replace(PRICE_RE, "…").replace(/(?<![\p{L}\d.,-])\d{1,3}(?:[ .]\d{3})+(?!\d)|(?<![\p{L}\d.,-])\d{4,6}(?![\p{L}\d])/gu, (x) => (/^(?:199|20[0-3])\d$/.test(x) ? x : "…"));

export function bikeLine(b, now, { withTitle = true } = {}) {
  const parts = [withTitle ? `**${md(b.title)}**` : null];
  if (b.soldAt) {
    const r = result(b);
    parts.push(`💰 sprzedany ${plDate(b.soldAt)} za ${zl(b.sold)}`, r.profit != null ? `zysk **${zl(r.profit)}**${r.pct != null ? ` (${r.pct}%)` : ""}` : "zysk nieznany, brak ceny kupna", `${daysTxt(r.days)} od kupna`);
    return parts.filter(Boolean).join(" · ");
  }
  parts.push(`kupiony ${ago(daysBetween(b.boughtAt, now))}${buyTxt(b) ? ` za ${buyTxt(b)}` : ""}${b.costs ? ` + ${zl(b.costs)}` : ""}`);
  if (b.listedAt) {
    const cost = costPln(b);
    parts.push(`📢 wystawiony ${ago(daysBetween(b.listedAt, now))}${b.ask ? ` za ${zl(b.ask)}` : ""}`, b.ask && cost ? `przy tej cenie zysk ${zl(b.ask - cost)} (${Math.round(((b.ask - cost) / cost) * 100)}%)` : null);
  } else if (b.readyAt) parts.push("🔧 gotowy, jeszcze nie wystawiony");
  else if (onTheWay(b, now)) parts.push("🚚 w drodze");
  return parts.filter(Boolean).join(" · ");
}

// Lista w prywatnej wiadomości: rowery w magazynie albo sprzedane, po 25 na stronę (tyle mieści lista wyboru Discorda)
export function stockMessage(all, now, { sold = false, page = 0, note = null } = {}) {
  const list = all.filter((b) => Boolean(b.soldAt) === sold).sort((a, b) => (sold ? b.soldAt - a.soldAt : a.boughtAt - b.boughtAt) || String(a.id).localeCompare(String(b.id)));
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), p = Math.min(Math.max(0, page), pages - 1), part = list.slice(p * PAGE, (p + 1) * PAGE), kind = sold ? "sold" : "list";
  const lines = []; let size = 0;
  for (const b of part) { const l = `• ${bikeLine(b, now)}`; if (size + l.length > 1400) break; lines.push(l); size += l.length + 1; }
  const more = part.length > lines.length ? [`… i ${part.length - lines.length} na liście wyboru niżej`] : [];
  const known = sold ? [] : list.map(costPln).filter((x) => x != null);
  const head = sold ? [`💰 **Sprzedane** (${list.length})`, ...summary(list, now)]
    : [`📦 **Magazyn** · ${bikesTxt(list.length)}${known.length ? ` · włożone ok. ${zl(known.reduce((a, x) => a + x, 0))}${known.length < list.length ? ` (bez ${list.length - known.length} bez ceny)` : ""}` : ""}`];
  const empty = sold ? "Nic jeszcze nie sprzedałeś przez magazyn." : "Magazyn jest pusty. „Kupiłem” pod okazją doda rower sam, a kupiony gdzie indziej dodasz przyciskiem.";
  return {
    content: [...(note ? [`⚠️ ${note}`] : []), ...head, ...(lines.length ? lines : [empty]), ...more].join("\n").slice(0, 2000),
    components: [
      ...(part.length ? [{ type: 1, components: [{ type: 3, custom_id: "mag:pick", placeholder: sold ? "Wybierz, żeby poprawić" : "Wybierz rower: gotowy, wystawiony, sprzedany", options: part.map((b) => ({ label: b.title.slice(0, 100), value: b.id })) }] }] : []),
      ...(pages > 1 ? [buttonRow(...(p > 0 ? [button(`mag:${kind}:${p - 1}`, "◀ Poprzednie")] : []), ...(p < pages - 1 ? [button(`mag:${kind}:${p + 1}`, `Następne ▶ (${p + 1} z ${pages})`)] : []))] : []),
      buttonRow(button("mag:add", "➕ Dodaj rower", 1), sold ? button("mag:list", "📦 W magazynie") : button("mag:sold", "💰 Sprzedane"), button("mag:csv", "📄 Plik CSV")),
    ],
  };
}
export function summary(sold, now) {
  if (!sold.length) return [];
  const all = sold.map((b) => ({ b, r: result(b) })), done = all.filter((x) => x.r.profit != null), est = all.filter((x) => x.r.off != null);
  const month = dayPl(now).slice(0, 7), sum = (l) => l.reduce((a, x) => a + x.r.profit, 0), avg = (l, f) => Math.round(l.reduce((a, x) => a + f(x), 0) / l.length) || 0;
  const span = (key) => { const l = done.filter((x) => dayPl(x.b.soldAt).startsWith(key)); return l.length ? `${zl(sum(l))} zysku (${l.length})` : "nic"; };
  const spent = done.reduce((a, x) => a + costPln(x.b), 0), off = est.length ? avg(est, (x) => x.r.off) : 0;
  return [
    `W tym miesiącu: ${span(month)} · w tym roku: ${span(month.slice(0, 4))}${done.length < all.length ? ` · bez ceny kupna: ${all.length - done.length}` : ""}`,
    `Średnio ${daysTxt(avg(all, (x) => x.r.days))} od kupna do sprzedaży${spent > 0 ? ` · marża ${Math.round((sum(done) / spent) * 100)}%` : ""}`,
    ...(est.length >= 3 ? [`Wyceny z alertów (${est.length}): przeciętna pomyłka ${avg(est, (x) => Math.abs(x.r.off))}%${off ? `, średnio ${Math.abs(off)}% ${off > 0 ? "za wysoko" : "za nisko"}` : ""}`] : []),
  ];
}
// Jeden rower: stan i przyciski
export function bikeMessage(b, now, info = null) {
  const r = b.soldAt ? result(b) : null, off = r?.off == null ? null : Math.round(r.off);
  const lines = [
    info ? `ℹ️ ${info}` : null,
    `**${md(b.title)}**${b.url ? ` · [ogłoszenie](<${b.url}>)` : ""}`,
    bikeLine(b, now, { withTitle: false }),
    bandLine(b.olx, b.soldAt ? null : b.ask), // v6.68
    b.olxOff && !b.soldAt ? "OLX: przedłuża się samo, nie przypominam." : null,
    b.est ? `Wycena z alertu: ${zl(b.est)}${off != null ? ` (${off === 0 ? "trafiona" : `${Math.abs(off)}% ${off > 0 ? "za wysoka" : "za niska"}`})` : ""}` : null,
    r?.profit != null && r.days ? `Zysk na dzień: ${zl(r.profit / r.days)}` : null,
    b.note ? `Uwagi: ${md(b.note)}` : null,
  ].filter(Boolean);
  return {
    content: lines.join("\n").slice(0, 2000),
    components: [
      b.soldAt ? buttonRow(button(`mag:edit:${b.id}`, "✏️ Popraw"), button(`mag:unsell:${b.id}`, "↩️ Cofnij sprzedaż"), button("mag:sold", "◀ Sprzedane"))
        : buttonRow(...(b.readyAt || b.listedAt ? [] : [button(`mag:ready:${b.id}`, "🔧 Gotowy")]), button(`mag:ask:${b.id}`, b.listedAt ? "📢 Nowa cena" : "📢 Wystawiony", b.listedAt ? 2 : 1), button(`mag:sell:${b.id}`, "💰 Sprzedany", 3), button(`mag:edit:${b.id}`, "✏️ Popraw")),
      ...(b.soldAt ? [] : [buttonRow(button(`mag:olx:${b.id}`, "📝 Ogłoszenie"), ...(b.olxOff && b.listedAt ? [button(`mag:olxon:${b.id}`, "🔔 Przypominaj o OLX")] : []), button(`mag:del:${b.id}`, "🗑 Usuń", 4), button("mag:list", "◀ Magazyn"))]),
    ],
  };
}

// Plik do Excela i do arkusza „Dziennik sprzedaży rowerów”: pierwsze 11 kolumn w tej samej kolejności co w arkuszu, reszta dalej.
// Średnik i BOM, bo polski Excel inaczej nie rozdzieli kolumn.
const BROKEN_RE = /(?<!bez )(?:pękni|pęk\.|uszkodz)|zepsut|na części/i;
export function stockCsv(list, now = Date.now()) {
  const cell = (v) => { let s = v == null ? "" : String(v); if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s) && !/^-\d+%$/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const day = (t) => (t ? dayPl(t) : "");
  const rows = [...list].sort((a, b) => a.boughtAt - b.boughtAt).map((b) => {
    const r = result(b);
    return [b.title, costPln(b), b.sold, r.profit, r.pct == null ? null : `${r.pct}%`, r.days ?? daysBetween(b.boughtAt, now), b.soldAt ? "Sprzedany" : "Na stanie", b.broken || BROKEN_RE.test(b.title) ? "Zepsuty" : "Czysty",
      day(b.boughtAt), day(b.soldAt), b.note, b.eur, buyPln(b), b.costs, day(b.readyAt), day(b.listedAt), b.ask, b.est, b.url];
  });
  const head = ["Rower", "Koszt (wszystko)", "Sprzedaż", "Zysk", "Marża", "Dni do sprzedaży", "Status", "Rodzaj", "Data zakupu", "Data sprzedaży", "Uwagi",
    "Kupno €", "Kupno zł", "Koszty zł", "Gotowy", "Wystawiony", "Cena w ogłoszeniu", "Wycena z alertu", "Ogłoszenie"];
  return "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

// ── Stan ──
// dealOf(lid) i boughtDeals(): karty okazji; defaultChannel(): kanał okazji (przypomnienia o rowerach dodanych ręcznie i po skasowaniu kanału)
// notify (v6.90): „OLX wygasa”, „rower stoi” i „długo wisi” mają własne kanały (lib/notify.mjs)
export function createStock({ dataDir, rest = null, log = () => {}, now = Date.now, defaultChannel = () => null, dealOf = () => null, boughtDeals = () => [], notify = null }) {
  const obj = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
  const store = jsonFile({ file: path.join(dataDir, "magazyn.json"), valid: (x) => obj(x) && obj(x.bikes), empty: () => ({ bikes: {} }), copies: 14, log, now });
  let st = null, notice = null, unsaved = false, busy = false; const retryAt = new Map(); // retryAt: rower, przy którym Discord miał awarię, ustępuje na chwilę następnym
  // Pierwszy odczyt i ponowna próba, gdy plik był zablokowany. false = magazyn chwilowo niedostępny
  const ready = () => {
    if (st) return true;
    const r = store.load(); if (!r) return false;
    const map = (x) => (obj(x) ? x : {}), good = (b) => obj(b) && typeof b.title === "string" && Number.isFinite(b.boughtAt);
    st = { bikes: map(r.data.bikes), trash: map(r.data.trash), removed: map(r.data.removed), bad: map(r.data.bad), seq: Number(r.data.seq) || 0, rate: r.data.rate > 3 && r.data.rate < 7 ? r.data.rate : DEFAULT_RATE };
    for (const k of ["bikes", "trash"]) for (const [id, b] of Object.entries(st[k])) { if (!good(b)) { st.bad[id] = b; delete st[k][id]; log(`magazyn: niepełny wpis ${id} odłożony`); } else st.seq = Math.max(st.seq, Number(/^[mx](\d+)$/.exec(id)?.[1]) || 0); }
    notice = r.note || null;
    if (r.note) save(); // odzyskane z kopii od razu wraca na swoje miejsce
    for (const b of Object.values(st.bikes)) { const rec = b.lid && dealOf(b.lid); if (rec && rec.status !== "bought") syncDeal(rec); } // kupno cofnięte, gdy magazyn był niedostępny
    for (const rec of boughtDeals()) syncDeal(rec); // kupione, zanim powstał magazyn albo gdy był niedostępny
    return true;
  };
  const save = () => { unsaved = !store.save(st); return !unsaved; }; // nieudany zapis: zmiana zostaje w pamięci, zegar ponawia co minutę, a wiadomość to mówi
  const own = (o, id) => (Object.hasOwn(o, String(id)) ? o[String(id)] : null);
  const get = (id) => (ready() ? own(st.bikes, id) : null);
  const hist = (b, s, by, extra = {}) => { b.history = [...(b.history || []), { at: now(), s, ...(by?.name ? { by: by.name } : {}), ...extra }].slice(-40); };
  const who = (u) => (u?.id ? { id: String(u.id), name: String(u.name || "").slice(0, 60) } : null);
  // Kiedy następne przypomnienie: liczone od kupna / dojazdu / wystawienia albo od poprzedniego, ale nigdy w „ciszy” po zmianie wpisu
  const since = (b) => b.listedAt || Math.max(b.arrivedAt || 0, b.boughtAt);
  // Daty dalej w przyszłości, niż to możliwe, to ślad po źle ustawionym zegarze laptopa — nie blokują przypomnień
  const sane = (t, max) => (t && t - now() <= max ? t : 0);
  const dueAt = (b) => Math.max(since(b) + (b.listedAt ? SELL_AFTER : LIST_AFTER), sane(b.last, DAY) && b.last + (b.listedAt ? SELL_AGAIN : LIST_AGAIN), sane(b.quiet, SELL_AGAIN + DAY));
  const hush = (b, ms) => { b.quiet = Math.max(sane(b.quiet, SELL_AGAIN + DAY), now() + ms); };
  const newStage = (b, ms = QUIET) => { b.last = null; b.reminds = 0; b.quiet = now() + ms; };
  const toTrash = (b) => {
    st.trash[b.id] = { ...b, removedAt: now() }; delete st.bikes[b.id];
    if (b.lid) st.removed[b.lid] = b.event || 1; // które „Kupiłem” usunięto; osobno od kosza, więc karta nie założy go drugi raz, nawet gdy kosz się przepełni
    const old = Object.values(st.trash).sort((x, y) => x.removedAt - y.removedAt); for (const x of old.slice(0, Math.max(0, old.length - TRASH_MAX))) delete st.trash[x.id];
  };
  const fromTrash = (id) => { const b = own(st.trash, id); if (!b) return null; delete st.trash[id]; delete b.removedAt; if (b.lid) delete st.removed[b.lid]; st.bikes[id] = b; return b; };

  // Karta okazji → magazyn. Woła się po każdej zmianie statusu i transportu oraz przy starcie bota.
  function syncDeal(rec) {
    if (!rec?.lid || !ready()) return null;
    const lid = String(rec.lid); let b = own(st.bikes, lid), fresh = false;
    if (b?.soldAt) return b; // sprzedany to już historia — karta niczego w nim nie zmienia
    if (rec.status !== "bought") {
      if (b && !b.kept) { hist(b, "kupno cofnięte", rec.by); toTrash(b); save(); }
      return null;
    }
    if (!b) {
      if (own(st.removed, lid) === (rec.statusAt || 1)) return null; // to samo „Kupiłem”, które ktoś usunął: wraca tylko po „Przywróć” albo nowym „Kupiłem”
      fresh = true;
      const old = own(st.trash, lid);
      if (old && rec.by?.id && old.by?.id && String(rec.by.id) !== old.by.id) { const x = `x${++st.seq}`; st.trash[x] = { ...old, id: x, lid: null }; delete st.trash[lid]; } // kupił ktoś inny: cudze kwoty i uwagi zostają w koszu
      const removedAt = own(st.trash, lid)?.removedAt; b = fromTrash(lid);
      if (b) {
        // szybka poprawka pomyłkowego kliknięcia zostawia daty; „Kupiłem” po dłuższej przerwie to nowy zakup
        if (rec.statusAt - removedAt > DAY) { b.boughtAt = rec.statusAt; b.readyAt = b.listedAt = b.ask = b.costs = null; b.buyTyped = b.costsTyped = false; }
        newStage(b);
      } else {
        delete st.removed[lid];
        const title = String(rec.title || `Ogłoszenie ${lid}`).slice(0, 120);
        b = st.bikes[lid] = { id: lid, lid, url: rec.url || null, title, ad: title, boughtAt: rec.statusAt || now(), eur: null, pln: null, rate: st.rate, costs: null, est: null, reminds: 0, quiet: now() + QUIET, history: [] };
      }
      hist(b, "kupiony", rec.by);
    }
    const key = () => JSON.stringify([b.eur, b.costs, b.waiting, b.arrivedAt]), was = key(), before = JSON.stringify(b);
    delete b.kept; b.event = rec.statusAt || 1;
    if (!b.buyTyped) { b.eur = rec.buyPrice || null; b.pln = null; }
    if (!b.costsTyped) b.costs = parsePln(rec.transport?.price, b.rate); // sam przewóz; własna kwota wpisana w magazynie ma pierwszeństwo
    if (b.est == null && rec.est) b.est = rec.est;
    if (rec.broken) b.broken = true;
    b.by = b.by || who(rec.by); b.channelId = rec.channelId && rec.channelId !== b.deadChannel ? rec.channelId : null;
    b.waiting = Boolean(rec.transport && !rec.transport.arrivedAt); b.transportAt = rec.transport?.at || null; b.arrivedAt = rec.transport?.arrivedAt || null;
    if (key() !== was && !fresh) hush(b, QUIET);
    if (fresh || JSON.stringify(b) !== before) save(); // przy starcie bota bez zmian nic nie zapisujemy
    return b;
  }

  const DOWN = () => `Nie mogę teraz odczytać magazynu: ${store.error() || "nieznany błąd"}. Spróbuj za minutę.`;
  const add = (d, user) => {
    if (!ready()) return { ok: false, error: DOWN() };
    const title = String(d.title || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!title) return { ok: false, error: "Wpisz nazwę roweru." };
    const b = { id: `m${++st.seq}`, lid: null, url: null, title, boughtAt: d.boughtAt || now(), eur: d.eur ?? null, pln: d.pln ?? null, rate: st.rate, costs: d.costs ?? null, est: null,
      listedAt: d.listedAt || null, ask: d.ask || null, soldAt: d.soldAt || null, sold: d.sold || null, note: d.note || null, by: who(user), channelId: null, reminds: 0, quiet: now() + QUIET, history: [] };
    const wrong = wrongOrder(b); if (wrong) return { ok: false, error: wrong };
    hist(b, "dodany", user);
    st.bikes[b.id] = b; save();
    return { ok: true, bike: b };
  };
  // Zmiana wpisu; pola nieobecne w d zostają. Na nowym etapie i przy nowej cenie przypomnienia liczą się od zera.
  const update = (id, d, user, what) => {
    const b = get(id); if (!b) return null; const was = b.listedAt;
    const stage = () => `${Boolean(b.listedAt)}${Boolean(b.soldAt)}`, before = stage(), newPrice = Boolean(d.ask && b.ask && d.ask !== b.ask), other = (k) => k in d && (d[k] ?? null) !== (b[k] ?? null);
    if (other("eur") || other("pln")) b.buyTyped = true;
    if (other("costs")) b.costsTyped = true;
    if (newPrice) b.asks = [...(b.asks || []), { at: now(), zl: b.ask }].slice(-10);
    for (const k of ["title", "boughtAt", "eur", "pln", "costs", "readyAt", "listedAt", "ask", "soldAt", "sold", "note"]) if (k in d) b[k] = d[k];
    if (b.readyAt) b.readyAt = Math.max(b.boughtAt, Math.min(b.readyAt, b.listedAt || Infinity, b.soldAt || Infinity)); // „Gotowy” kliknięty po fakcie nie psuje kolejności dat
    if (was !== b.listedAt) { b.olxAt = b.olxSent = null; b.olxOff = false; } // inna data wystawienia to nowe ogłoszenie: nowe 30 dni, a autoprzedłużenie trzeba w OLX włączyć od nowa
    if (stage() !== before) newStage(b); else if (newPrice) newStage(b, SELL_AGAIN); else hush(b, QUIET);
    hist(b, what || "poprawiony", user);
    save();
    return b;
  };
  const remove = (id, user) => { const b = get(id); if (!b) return null; hist(b, "usunięty", user); toTrash(b); save(); return b; };
  const restore = (id, user) => {
    if (!ready()) return null;
    const b = fromTrash(String(id)); if (!b) return get(id);
    b.last = null; b.reminds = 0; hush(b, QUIET); hist(b, "przywrócony", user);
    const rec = b.lid ? dealOf(b.lid) : null;
    if (rec?.status === "bought") syncDeal(rec); else if (b.lid) b.kept = true; // kupno na karcie jest cofnięte, ale ktoś chce ten rower w magazynie
    save();
    return b;
  };
  // v6.68: ogłoszenie z AI zostaje przy rowerze (da się je pokazać jeszcze raz bez pytania AI); „Przedłużone” zaczyna następne 30 dni
  // askNo(): numer pytania do AI (rosnący czas) — odpowiedź na starsze pytanie nie przykryje nowszej. saveAd: "ok", "old" (jest już nowsze) albo null (roweru nie ma albo jest sprzedany)
  let lastAsk = 0; const askNo = () => (lastAsk = Math.max(now(), lastAsk + 1));
  const saveAd = (id, ad, user) => { const b = get(id); if (!b || b.soldAt) return null; if (b.olx?.asked > ad.asked) return "old"; b.olx = ad; hist(b, "ogłoszenie napisane", user); save(); return "ok"; };
  // what: "ok" = przedłużone ręcznie, "auto" = OLX przedłuża samo, "on" = przypominaj znowu. Zwraca zdanie dla klikającego.
  // period: okres z przycisku — dawne przypomnienie nie zmienia nowego ogłoszenia, a drugie kliknięcie nie przesuwa terminu
  const olxPeriod = (b) => Math.round(olxFrom(b) / DAY).toString(36);
  const olxRenewed = (id, what, user, period = null) => {
    const b = get(id); if (!b?.listedAt) return "nie jest teraz wystawiony"; const from = olxFrom(b), month = OLX_DAYS * DAY;
    if (period && period !== olxPeriod(b)) return "to już zapisane";
    b.olxOff = what === "auto";
    if (what === "ok") b.olxAt = Math.max(from + month, now()); // przed końcem: następne 30 dni od końca, po terminie: od dziś
    if (what === "on") { b.olxAt = from + Math.max(0, Math.floor((now() - from) / month)) * month; b.olxSent = null; } // OLX przedłużał sam co 30 dni
    hist(b, { ok: "przedłużone na OLX", auto: "OLX przedłuża się samo", on: "przypominaj o końcu na OLX" }[what], user); save();
    return { ok: "przedłużone, przypomnę przed następnym końcem", auto: "nie przypominam już o przedłużaniu", on: "znowu przypominam o końcu ogłoszenia na OLX" }[what];
  };
  // „Za tydzień” / „Za miesiąc”: o tyle odkłada i daje jeszcze jedno przypomnienie, nawet po czterech
  const snooze = (id, user) => { const b = get(id); if (!b) return null; hush(b, b.listedAt ? SELL_AGAIN : LIST_AGAIN); b.reminds = Math.min(b.reminds || 0, REMIND_MAX - 1); hist(b, "później", user); save(); return dueAt(b); };

  // Które przypomnienie jest na czasie: „list” (stoi bez ogłoszenia) albo „sell” (długo wisi)
  const channelOf = (b) => b.channelId || defaultChannel() || null;
  // v6.68: okres ogłoszenia na OLX — od wystawienia albo od „Przedłużone”
  const olxFrom = (b) => b.olxAt || b.listedAt;
  const olxDue = (b, t) => Boolean(b.listedAt && !b.olxOff && b.olxSent !== olxFrom(b) && t >= olxFrom(b) + OLX_WARN * DAY && t < olxFrom(b) + SELL_AFTER); // potem i tak pyta przypomnienie „długo wisi”
  const due = (b, t = now()) => {
    if (b.soldAt || onTheWay(b, t) || !channelOf(b)) return null;
    if (!((b.reminds || 0) >= REMIND_MAX || t < dueAt(b))) return { kind: b.listedAt ? "sell" : "list", days: daysBetween(since(b), t) };
    return olxDue(b, t) ? { kind: "olx", days: daysBetween(olxFrom(b), t) } : null;
  };
  // nonce: gdy odpowiedź Discorda zginie po drodze, ponowienie tej samej wiadomości nie wyśle jej drugi raz
  const reminder = (b, { kind, days }) => ({
    nonce: `${b.id}-${kind[0]}${kind === "olx" ? Math.round(olxFrom(b) / DAY) : b.reminds || 0}`.slice(-25), enforce_nonce: true,
    content: `📦 ${b.by ? `<@${b.by.id}> ` : ""}**${md(publicName(b))}** ${kind === "list" ? `stoi od ${days} dni i nie jest wystawiony.` : kind === "olx" ? (days < OLX_DAYS ? `wisi od ${days} dni, a OLX zdejmuje ogłoszenie po ${OLX_DAYS}. Kliknij w OLX „Przedłuż” albo włącz Autoprzedłużenie.` : `wystawiony ${days} dni temu, a OLX zdejmuje ogłoszenie po ${OLX_DAYS}. Sprawdź, czy dalej wisi.`) : `wisi od ${days} dni. Może pora zejść z ceny albo odświeżyć ogłoszenie?`}`.slice(0, 2000),
    components: [buttonRow(...(kind === "olx" ? [button(`mag:olxok:${b.id}:${olxPeriod(b)}`, "✅ Przedłużone", 3), button(`mag:olxauto:${b.id}:${olxPeriod(b)}`, "🔁 Przedłuża się samo"), button(`mag:sell:${b.id}`, "💰 Sprzedany")] : kind === "list" ? [button(`mag:ask:${b.id}`, "📢 Wystawiony", 1), button(`mag:sell:${b.id}`, "💰 Sprzedany", 3), button(`mag:later:${b.id}`, "😴 Za tydzień")] : [button(`mag:sell:${b.id}`, "💰 Sprzedany", 3), button(`mag:ask:${b.id}`, "📢 Nowa cena"), button(`mag:later:${b.id}`, "😴 Za miesiąc")]))],
    allowed_mentions: { parse: [], users: b.by && /^\d{5,20}$/.test(b.by.id) ? [b.by.id] : [] },
  });
  const flush = () => { if (ready() && unsaved) save(); }; // także bez połączenia z Discordem
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      flush();
      if (!st || unsaved || !rest) return;
      let sent = 0;
      for (const id of Object.keys(st.bikes)) {
        const h = hourPl(now()); if (sent >= PER_TICK || h < 8 || h >= 21) break;
        const b = st.bikes[id], d = b && !(retryAt.get(id) > now()) && due(b); if (!d) continue; // stan z tej chwili: rower mógł zostać sprzedany, gdy szło poprzednie przypomnienie
        // Termin i licznik zapisujemy PRZED wysłaniem: restart w złej chwili nie powtórzy wiadomości, a zmiana wpisu w trakcie wysyłki ma pierwszeństwo
        const olx = d.kind === "olx", old = olx ? { olxSent: b.olxSent ?? null } : { last: b.last ?? null, reminds: b.reminds || 0 }, mine = olx ? olxFrom(b) : now(), channel = channelOf(b);
        if (olx) b.olxSent = mine; else { b.last = mine; b.reminds = old.reminds + 1; }
        sent++;
        if (!save()) { Object.assign(b, old); return; }
        // v6.90: kanał tego rodzaju przypomnienia (d.kind = „list”, „sell” albo „olx”); used = dokąd poszła ostatnia próba
        let r, used = channel; try { if (notify) ({ r, channelId: used } = await notify.send(d.kind, reminder(b, d), channel)); else r = await rest("POST", `/channels/${channel}/messages`, reminder(b, d)); } catch (e) { r = { ok: false, status: 0, error: e?.message || String(e) }; }
        if (r.ok) { retryAt.delete(id); continue; }
        log(`magazyn: przypomnienie — ${r.error || `Discord HTTP ${r.status}`}`);
        const mineStill = (olx ? b.olxSent : b.last) === mine, busyNow = !r.status || r.status === 429 || r.status >= 500;
        if (mineStill) Object.assign(b, old);
        if (busyNow) retryAt.set(id, now() + RETRY); // spróbujemy za kilka minut, a następne przejście zegara zacznie od innego roweru
        else { if (r.status !== 400 && b.channelId === channel && used === channel) { b.channelId = null; b.deadChannel = channel; } if (olx) retryAt.set(id, now() + DAY); else hush(b, DAY); } // kanału już nie ma albo ta jedna wiadomość jest zła: jutro znowu, na kanał okazji
        save();
        if (busyNow) return;
      }
    } catch (e) { log(`magazyn: ${e?.message || e}`); } finally { busy = false; }
  };

  // Rowery z arkusza (POST /api/magazyn z karty skanera): daty jako tekst, kwoty jako liczba albo tekst; każdy pominięty wiersz wraca z powodem
  const importBikes = (rows) => {
    if (!ready()) return { ok: false, error: DOWN(), added: [], skipped: [] };
    if (!Array.isArray(rows) || rows.length > IMPORT_MAX) return { ok: false, error: `Najwyżej ${IMPORT_MAX} rowerów naraz.`, added: [], skipped: [] };
    const out = { ok: true, added: [], skipped: [] };
    for (const x of rows) {
      const title = String(x?.title || "").replace(/\s+/g, " ").trim().slice(0, 120), bad = [];
      const day = (k) => { if (!x?.[k]) return null; const t = parseDay(x[k], now()); if (!t) bad.push(k); return t; };
      const num = (k, cur) => { const v = x?.[k]; if (v == null || v === "" || Number(v) === 0) return null; const m = parseMoney(typeof v === "number" ? String(Math.round(v)) : v, cur); if (!m?.[cur]) { bad.push(k); return null; } return m[cur]; };
      const d = { title, boughtAt: day("bought"), listedAt: day("listed"), soldAt: day("soldOn"), eur: num("eur", "eur"), pln: num("pln", "pln"), costs: num("costs", "pln"), ask: num("ask", "pln"), sold: num("sold", "pln"), note: String(x?.note || "").trim().slice(0, 300) || null };
      if (d.eur) d.pln = null;
      const same = [...Object.values(st.bikes), ...Object.values(st.trash)].some((b) => b.title.toLowerCase() === title.toLowerCase() && d.boughtAt && dayPl(b.boughtAt) === dayPl(d.boughtAt) && (b.eur ?? null) === d.eur && (b.pln ?? null) === d.pln);
      const why = !title ? "brak nazwy" : bad.length ? `złe pole: ${bad.join(", ")}` : !d.boughtAt ? "brak daty kupna" : Boolean(d.soldAt) !== Boolean(d.sold) ? "sprzedaż bez daty albo bez ceny" : same ? "już jest w magazynie albo w koszu" : null;
      const r = why ? null : add(d);
      if (r?.ok) out.added.push(r.bike.id); else out.skipped.push({ title: title || "?", why: why || r.error });
    }
    return unsaved ? { ...out, ok: false, error: "Rowery są w pamięci, ale zapis na dysku się nie udał. Bot spróbuje za minutę." } : out;
  };

  return {
    syncDeal, add, update, remove, restore, snooze, askNo, saveAd, olxRenewed, get, due, tick, flush, importBikes, dueAt,
    ready, error: () => (ready() ? null : DOWN()),
    trashed: (id) => (ready() ? own(st.trash, id) : null),
    list: () => (ready() ? Object.values(st.bikes) : []),
    warning: () => (unsaved ? "Zapis na dysku się nie udał, spróbuję za minutę." : notice),
    seen: () => { notice = null; },
    rate: () => st?.rate ?? DEFAULT_RATE,
    setRate(r) { r = Number(r); if (!(r > 3 && r < 7) || !ready() || r === st.rate) return; st.rate = r; save(); },
  };
}
