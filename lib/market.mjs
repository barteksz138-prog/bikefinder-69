// v6.72 (etap 4 planu: monitor OLX): własny zapis rynku fulli i dirtówek w Polsce — ile rowerów wisi, po ile, jak długo i jak szybko znikają.
// • Czyta zwykłe strony wyników OLX, tylko osoby prywatne: „Rowery górskie” i „Rowery elektryczne” z amortyzacją przód i tył (1500–10 000 zł) oraz szukanie „dirt” (od 1000 zł).
//   Jedna strona co kilka minut między 7:00 a 23:00, ok. 160 stron na pełny spis, jeden spis na dobę. Adresy z filtrami dopuszcza robots.txt OLX (24.12.2026). Strona ma w sobie dane ogłoszeń,
//   także datę dodania (na liście widać tylko „Odświeżono”) i dzień, do którego ogłoszenie jest ważne.
// • Regulamin OLX zabrania zbierania danych po to, żeby udostępniać je innym. Dlatego monitor jest wyłączony, dopóki właściciel nie włączy go w /rynek, dane zostają
//   w data/rynek na laptopie, wyniki widzi tylko zarządzający serwerem, a w repo nie ma żadnych danych z OLX.
// • OLX nie wpuszcza (403, 429, strona bez danych) albo strona nie zgadza się z pytaniem (inna budowa, filtr nie działa) → przerwa do jutra i wiadomość;
//   trzy takie dni z rzędu → monitor sam się wyłącza. Niczego nie obchodzi.
// • Z ogłoszenia zostaje tytuł, cena z historią, daty, stan, rozmiar, koła, materiał, kolor i rocznik. Bez opisu, nazwy i telefonu; sprzedawca to skrót z losową solą,
//   potrzebny tylko do rozpoznania, że ten sam rower wystawiono jeszcze raz („nowe ogłoszenie nie znaczy, że rower stoi od wczoraj”).
// • Zniknięcie: ogłoszenia nie było w dwóch pełnych spisach z rzędu. Zdjęte ponad dobę przed końcem ważności = „schodzi” (zwykle sprzedane), widoczne do końca = wygasło,
//   a gdy nie da się tego rozstrzygnąć, „nie wiadomo”. Pomyłka (ogłoszenie przeskoczyło między stronami w dwóch spisach) cofa się sama, gdy ogłoszenie znów się pokaże.
// • Dwa pliki: spis.json (stan i ogłoszenia aktywne, zawsze razem) i zniknely.json. Bez udanego zapisu monitor nie pyta OLX o następną stronę.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { jsonFile } from "./json-file.mjs";
import { coloursOf, groupOf, hasMotor, isDirt, nameOf, notBike, sameBike, sizeOf, yearOf } from "./market-text.mjs";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const FROM_HOUR = 7, TO_HOUR = 23, GAP = 6 * MIN, GAP_MIN = 3 * MIN, PER_PAGE = 40, VISIBLE_MAX = 1000, PAGES_MAX = 25, PRICE_MIN = 1500, PRICE_MAX = 10000;
const BLOCKS_MAX = 3, RETRIES = 4, GONE_KEEP = 400 * DAY, RELIST = 60 * DAY;
const DIRT = "q-dirt", START = [["rowery-gorskie", PRICE_MIN, PRICE_MAX], ["rowery-elektryczne", 2500, PRICE_MAX], [DIRT, 1000, PRICE_MAX]];
const HOUR_PL = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", hourCycle: "h23" }), DAY_PL = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" });
const hourPl = (t) => Number(HOUR_PL.format(t)), dayPl = (t) => DAY_PL.format(t);
const limits = (cat) => { const b = START.find((x) => x[0] === cat); return b ? [b[1], b[2]] : [PRICE_MIN, PRICE_MAX]; };
// Następny ranek (8:00 w Polsce) po chwili t
const nextMorning = (t) => { let x = t + 6 * HOUR; while (dayPl(x) === dayPl(t) || hourPl(x) !== 8) x += HOUR; return x - (x % HOUR); };

export const pageUrl = ({ cat, from, to, page }) => `https://www.olx.pl/sport-hobby/rowery/${cat}/?search%5Bprivate_business%5D=private&search%5Bfilter_float_price:from%5D=${from}&search%5Bfilter_float_price:to%5D=${to}${cat === DIRT ? "" : "&search%5Bfilter_enum_amortisation%5D%5B0%5D=front-and-back"}&search%5Border%5D=created_at:desc${page > 1 ? `&page=${page}` : ""}`;

// Dane ogłoszeń ze strony wyników: window.__PRERENDERED_STATE__ = "…JSON w napisie…". null = strona bez nich (blokada albo zmiana na OLX).
export function parsePage(html) {
  const i = html.indexOf("__PRERENDERED_STATE__"); if (i < 0) return null;
  const from = html.indexOf('"', i); let end = from;
  const escaped = (k) => { let n = 0; while (html[k - 1 - n] === "\\") n++; return n % 2 === 1; }; // napis ma kilka milionów znaków, więc szukam końca krok po kroku, a nie wyrażeniem
  do end = html.indexOf('"', end + 1); while (end > 0 && escaped(end));
  if (from < 0 || end < 0) return null;
  try {
    const L = JSON.parse(JSON.parse(html.slice(from, end + 1)))?.listing?.listing;
    if (!L || !Array.isArray(L.ads)) return null;
    const visible = Number(L.visibleElements) || 0; return { ads: L.ads, visible, pages: Math.max(1, Number(L.totalPages) || Math.ceil(Math.min(visible, VISIBLE_MAX) / PER_PAGE)) };
  } catch { return null; }
}
const PARAMS = new Map([["state", "s"], ["framesize", "z"], ["wheelsize", "w"], ["framematerial", "m"], ["brand", "b"]]);
const priceOf = (ad) => Number(ad?.price?.regularPrice?.value);
const readable = (ad) => Number(ad?.id) > 0 && priceOf(ad) > 0 && ad.price.regularPrice.currencyCode === "PLN" && Number.isFinite(Date.parse(ad.createdTime)) && String(ad.title || "").trim() !== "";
const NAMES = { "rowery-gorskie": "górskie", "rowery-elektryczne": "elektryczne", [DIRT]: "dirt" };
const CODE = { "rowery-gorskie": "g", "rowery-elektryczne": "e", [DIRT]: "q" };
// Ogłoszenie z OLX → krótki zapis (bez opisu i danych osoby); null, gdy nie ma ceny, to firma albo wynik szukania „dirt”, który dirtówką nie jest
export function toRecord(ad, { cat, salt, now }) {
  if (!readable(ad) || ad.isBusiness) return null;
  const title = String(ad.title).replace(/\s+/g, " ").trim().slice(0, 100); if (cat === DIRT && !isDirt(title)) return null;
  const desc = String(ad.description || "").replace(/<[^>]*>/g, " "), r = { id: Number(ad.id), t: title, p: Math.round(priceOf(ad)), c: Date.parse(ad.createdTime), l: now, f: now, d: CODE[cat] };
  const until = Date.parse(ad.validToTime); if (Number.isFinite(until)) r.v = until;
  const link = /\/d\/oferta\/([\w-]+)\.html/.exec(String(ad.url || "")); if (link) r.u = link[1];
  if (ad.price.regularPrice.negotiable) r.n = 1;
  let colours = new Set();
  for (const p of Array.isArray(ad.params) ? ad.params : []) if (p?.key === "colorfashion") colours = coloursOf(p.value); else if (PARAMS.has(p?.key) && p.normalizedValue && !/^others?$/.test(p.normalizedValue)) r[PARAMS.get(p.key)] = String(p.normalizedValue).slice(0, 30);
  // Rozmiar i kolor też z tekstu: bez nich dwa różne rowery tej samej osoby wyglądałyby na jeden wystawiony od nowa
  const size = sizeOf(title) ?? sizeOf(desc, false); if (size) r.zt = size;
  if (!colours.size) colours = coloursOf(title); if (colours.size) r.k = [...colours].join(" ");
  const y = yearOf(title, desc, now), x = notBike(title, desc); if (y) r.y = y; if (x) r.x = x;
  if (cat === "rowery-elektryczne" || hasMotor(title, desc)) r.e = 1;
  const [low, high] = limits(cat); if (r.p < low * 1.1 || r.p > high * 0.93) r.i = 1; // przy krawędzi zakresu: zniknięcie może znaczyć tylko zmianę ceny
  if (ad.user?.id) r.q = crypto.createHash("sha256").update(`${salt}:${ad.user.id}`).digest("base64url").slice(0, 12);
  return r;
}
export const asBike = (r) => ({ title: r.t, year: r.y ?? null, size: r.zt ?? null, box: r.z ?? null, motor: Boolean(r.e), price: r.p, colours: r.k ? new Set(r.k.split(" ")) : null });
const same = (a, b) => { try { return sameBike(asBike(a), asBike(b)); } catch { return false; } }; // jeden dziwny tytuł nie może zatrzymać całego spisu
export const adUrl = (r) => (r.u ? `https://www.olx.pl/d/oferta/${r.u}.html` : null);
export const firstDay = (r) => r.c0 ?? r.c; // od pierwszego ogłoszenia tego roweru

// ── Liczby dla grupy ogłoszeń ──
const mid = (xs, q = 0.5) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), k = (s.length - 1) * q, i = Math.floor(k); return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (k - i); };
const days = (ms) => Math.max(0, ms / DAY); // dokładnie; zaokrąglam dopiero przy wyświetlaniu
export const lowered = (r) => { const top = Math.max(r.p, r.hi || 0, ...(r.h || []).map((x) => x[1])); return (1 - r.p / top) * 100; }; // o ile procent taniej niż na początku
// Szansa, że ogłoszenie zejdzie w 30 dni, liczona ze wszystkich dni obserwacji (też tych rowerów, które dalej wiszą albo wygasły). Sam czas sprzedanych zawsze
// wygląda lepiej, bo nie ma w nim rowerów, które stoją i nie schodzą.
const SHARE_MIN = 3, EXPOSURE_MIN = 60;
const share30 = (rs, sold, now) => { const seen = rs.reduce((n, r) => n + Math.max(0, (r.g ?? Math.min(now, r.l)) - r.f - (r.gap || 0)) / DAY, 0); return sold >= SHARE_MIN && seen >= EXPOSURE_MIN ? 1 - Math.exp((-30 * sold) / seen) : null; };
export function numbers(active, gone, now) {
  const a = active.filter((r) => !r.x), g = gone.filter((r) => !r.x && !r.again), sold = g.filter((r) => r.a === "schodzi"), cut = a.map(lowered).filter((x) => x >= 2);
  const up = (xs) => xs.sort((x, y) => x - y), ages = up(a.map((r) => days(now - firstDay(r)))), prices = up(a.map((r) => r.p)), time = up(sold.map((r) => days(r.g - firstDay(r)))), ends = (xs) => [xs[0] ?? null, xs.at(-1) ?? null];
  const [min, max] = ends(prices), [ageMin, ageMax] = ends(ages), [soldFrom, soldTo] = ends(time);
  return { in30: share30([...a, ...gone.filter((r) => !r.x)], sold.length, now), n: a.length, min, max, q1: mid(prices, 0.25), med: mid(prices), q3: mid(prices, 0.75), age: mid(ages), ageMin, ageMax, old: ages.filter((d) => d > 60).length,
    cut: cut.length, cutBy: mid(cut), sold: sold.length, soldMed: mid(sold.map((r) => r.p)), soldDays: mid(time), soldFrom, soldTo, expired: g.filter((r) => r.a === "wygaslo").length, dropped: active.length - a.length };
}

// ── Podobne ogłoszenia ── od najdokładniejszego dopasowania; wygrywa pierwsze, które ma dość sztuk
const ENOUGH = 5;
export function similar(list, title, { year = null, motor = null, enough = ENOUGH } = {}) {
  const q = nameOf(title), y = year ?? yearOf(title), words = [...q.words], has = (r, ws) => { const n = r._n || (r._n = nameOf(`${r.t} ${r.b && r.b !== "other" ? r.b.replace(/-/g, " ") : ""}`)); return ws.every((w) => n.words.has(w)); };
  if (!words.length) return { level: null, ads: [] };
  const pool = list.filter((r) => (motor == null || Boolean(r.e) === motor) && has(r, words)), nums = [...q.nums], ver = (r) => nums.every((x) => r._n.nums.has(x)), near = (r, d) => y == null || (r.y != null && Math.abs(r.y - y) <= d);
  const steps = [[y == null ? "ten model i wersja" : "ten model, wersja i rocznik", (r) => ver(r) && near(r, 0), nums.length > 0], ["ten model i rocznik", (r) => near(r, 0), y != null], ["ten model, rocznik ±1", (r) => near(r, 1), y != null], ["ten model, wszystkie roczniki", () => true, true]].filter((s) => s[2]);
  let best = { level: null, ads: [] };
  for (const [level, ok] of steps) { const ads = pool.filter(ok); if (ads.length > best.ads.length) best = { level, ads }; if (ads.filter((r) => !r.x).length >= enough) return { level, ads }; }
  return best;
}

// Strona się wczytała, ale nie zgadza się z pytaniem: OLX zmienił budowę danych albo nie zna już filtra. Lepiej stanąć niż uznać, że cały rynek się sprzedał.
const strange = ({ ads, visible }, job) => {
  const most = (test) => { const n = ads.filter(test).length; return ads.length >= 4 ? n > ads.length / 2 : n >= 2 && n === ads.length; };
  if (most((a) => !readable(a) || !a.user?.id || !Number.isFinite(Date.parse(a.validToTime)))) return "ogłoszenia na stronie OLX są zapisane inaczej niż dotąd";
  if (most((a) => priceOf(a) < job.from || priceOf(a) > job.to)) return "OLX pokazuje ogłoszenia spoza wybranych cen";
  if (job.cat !== DIRT && most((a) => !(Array.isArray(a?.params) && a.params.some((p) => p?.key === "amortisation" && p.normalizedValue === "front-and-back")))) return "OLX pokazuje rowery bez tylnego amortyzatora";
  if (job.page === 1 && !ads.length && visible > 0) return `strona OLX jest pusta, choć ogłoszeń ma być ${visible}`;
  if (job.page === 1 && job.n >= 20 && (visible < job.n * 0.4 || visible > job.n * 2.5 + 50)) return `OLX pokazuje nagle ${visible} ogłoszeń zamiast ok. ${job.n}`;
  return null;
};

export function createMarket({ dataDir, fetchImpl = (...a) => fetch(...a), log = () => {}, now = Date.now, rand = Math.random, notify = async () => {} }) {
  const dir = path.join(dataDir, "rynek"); fs.mkdirSync(dir, { recursive: true });
  const isObj = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x), rows = (x) => Array.isArray(x) && x.every((r) => isObj(r) && r.id);
  const passFile = jsonFile({ file: path.join(dir, "spis.json"), valid: (x) => isObj(x) && rows(x.active), empty: () => ({ active: [] }), copies: 3, log, now }), goneFile = jsonFile({ file: path.join(dir, "zniknely.json"), valid: rows, empty: () => [], copies: 3, log, now });
  let st = {}, active = new Map(), gone = [], loaded = false, dirtyGone = false, busy = false, probedAt = 0;
  let safe = false, broken = null, retryAt = 0, later = null; // safe = to, co w pamięci, jest też na dysku (po starcie sprawdza to pierwszy zapis); broken = ostatni zapis się nie udał
  const returned = new Map(); // wróciły po zniknięciu, a spis z nimi nie jest jeszcze zapisany: do tego czasu zostają też w pliku zniknięć
  const load = () => {
    if (loaded) return true;
    try {
      const s = passFile.load(), g = goneFile.load(); if (!s || !g) return false; // plik chwilowo zablokowany (antywirus): spróbuję później, zamiast zacząć od pustej historii
      const { active: list, ...rest } = s.data; st = rest; st.salt ||= crypto.randomBytes(16).toString("hex"); st.passes ||= []; active = new Map(list.map((r) => [r.id, r]));
      // Zapis przerwany między plikami: ogłoszenie jest na obu listach. Liczy się aktywne; zniknie jeszcze raz, ale policzy się tylko raz.
      gone = [...new Map(g.data.map((r) => [r.id, r])).values()].filter((r) => !active.has(r.id) && now() - r.g < GONE_KEEP); dirtyGone = gone.length < g.data.length;
      const known = new Set(gone.map((r) => r.id)); for (const r of gone) if (r.again && !known.has(r.again) && !active.has(r.again)) { delete r.again; dirtyGone = true; } // następca nie zdążył się zapisać
      return (loaded = true);
    } catch (e) { log(`rynek: odczyt — ${e?.message || e}`); return false; }
  };
  const bare = (rs) => rs.map((r) => { const { _n, _g, ...x } = r; return x; }); // _n, _g = policzone z tytułu, nie zapisuję
  // Najpierw zniknięte, potem spis. false = nie zapisane: monitor czeka z następną stroną, bo po restarcie pytałby OLX od nowa, nawet mimo blokady albo wyłączenia
  const persist = () => {
    if (dirtyGone) { const ids = new Set(gone.map((r) => r.id)); if (goneFile.save(bare([...gone, ...[...returned.values()].filter((r) => !ids.has(r.id))]))) dirtyGone = false; }
    safe = !dirtyGone && passFile.save({ ...st, active: bare([...active.values()]) }); if (safe) returned.clear(); broken = safe ? null : "Nie udało się zapisać danych rynku na dysku laptopa (brak miejsca albo zablokowany plik). Monitor czeka.";
    return safe;
  };

  // r przejmuje historię ceny po poprzednim zapisie tego samego roweru; hi = najwyższa cena od początku (h trzyma tylko 12 ostatnich zmian)
  const peak = (r, other) => { const hi = Math.max(r.hi || 0, other.hi || 0, other.p); if (hi > r.p) r.hi = hi; };
  const inherit = (r, old, at) => {
    const first = r.h?.[0]?.[1] ?? r.p, h = [...(old.h || []), ...(old.p !== first ? [[at, old.p]] : []), ...(r.h || [])].slice(-12);
    if (h.length) r.h = h; peak(r, old);
  };
  // Zniknięte g to ten sam rower co r, które dalej wisi: g nie jest sprzedażą, a r liczy się od pierwszego z nich i pamięta najwyższą cenę
  const absorb = (r, g) => { g.again = r.id; dirtyGone = true; peak(r, g); const first = Math.min(firstDay(r), firstDay(g)); if (first < r.c) { r.c0 = first; r.o ??= g.id; } };
  // Ten sam rower w nowym ogłoszeniu tej samej osoby: przechodzi też historia ceny
  const link = (prev, r) => { absorb(r, prev); r.o = prev.id; inherit(r, prev, r.c); };
  // Jedno ogłoszenie ze strony: znane, wracające po zniknięciu (np. przedłużone po czasie) albo nowe
  const see = (r) => {
    const back = active.has(r.id) ? null : gone.find((g) => g.id === r.id), old = active.get(r.id) || back;
    if (old) {
      inherit(r, old, r.l); r.f = old.f; if (old.v && !r.v) r.v = old.v; if (old.c0) { r.c0 = old.c0; r.o = old.o; }
      const gap = (old.gap || 0) + (back ? r.l - back.l : 0); if (gap > 0) r.gap = gap; // kiedy go nie było, nie liczy się do tempa sprzedaży
      if (back) {
        gone.splice(gone.indexOf(back), 1); returned.set(back.id, back);
        // W międzyczasie ten rower był w innym ogłoszeniu tej osoby, które też już zniknęło: rower dalej jest do kupienia, więc tamto to nie sprzedaż
        for (const g of gone) if (!g.again && r.q && g.q === r.q && r.l - g.g < RELIST && (g.o === r.id || same(g, r))) absorb(r, g);
      }
    } else if (r.q) { const prev = gone.filter((g) => g.q === r.q && (!g.again || g.again === r.id) && r.l - g.g < RELIST && same(g, r)).sort((a, b) => b.g - a.g)[0]; if (prev) link(prev, r); }
    active.set(r.id, r);
  };
  // Koniec pełnego spisu. Kogo nie było pierwszy raz, dostaje datę (miss); kogo nie było drugi raz z rzędu, ten zniknął
  const finish = (t) => {
    const p = st.pass, holes = p.holes || [], unread = (r) => holes.some(([cat, from, to]) => CODE[cat] === r.d && r.p >= from && r.p <= to); let left = 0;
    for (const r of [...active.values()]) {
      if (r.l >= p.at || unread(r)) continue; // zakres cen z nieprzeczytaną stroną nie mówi, kogo nie ma
      if (!r.miss || t - r.miss < 12 * HOUR) { r.miss ||= t; continue; } // po awarii sieci dwa spisy mogą się skończyć zaraz po sobie
      active.delete(r.id); left++; dirtyGone = true;
      // Zdjęte gdzieś między ostatnim widzeniem (l) a końcem pierwszego spisu bez niego (miss). Termin ważności w tej przerwie albo nieznany, cena przy krawędzi zakresu → nie wiadomo
      r.g = Math.round((r.l + r.miss) / 2); r.a = r.v && r.l >= r.v - DAY ? "wygaslo" : !r.v || r.i || r.miss >= r.v - DAY ? "nie wiadomo" : "schodzi"; delete r.miss;
      gone.push(r);
      // Ten sam rower tej osoby dalej wisi w innym ogłoszeniu → to nie sprzedaż; nowszemu przechodzi czas stania i historia ceny
      const twins = r.q ? [...active.values()].filter((x) => x.q === r.q && same(r, x)).sort((a, b) => a.c - b.c) : [], next = twins.find((x) => !x.o && x.c > r.c && x.c > r.l - 3 * DAY);
      if (next) link(r, next); else if (twins.length) absorb(twins[0], r);
    }
    st.passes = [...st.passes, { at: p.at, end: t, read: p.read, ads: active.size, left, ...(holes.length ? { holes: holes.length } : {}) }].slice(-60);
    if (holes.length) { st.partial = (st.partial || 0) + 1; if (st.partial === 3) later = `trzeci spis z rzędu bez części stron (${[...new Set(holes.map(([cat, from, to]) => `${NAMES[cat]} ${from}–${to} zł`))].slice(0, 3).join(", ")}). Reszta działa, ale w tej części nie wiem, co zniknęło.`; } else { st.full = t; delete st.partial; }
    st.pass = null; st.bands = p.bands;
    log(`rynek: ${holes.length ? `spis OLX niepełny (nieprzeczytane strony: ${holes.length})` : "pełny spis OLX"}: ${p.read} stron, ${active.size} ogłoszeń, zniknęło ${left}`);
  };
  const startPass = (t) => {
    const known = st.bands || [], bands = [...known, ...START.filter((b) => !known.some((k) => k[0] === b[0]))], recent = t - (st.passes.at(-1)?.end || 0) < 14 * DAY; // liczbę ogłoszeń porównuję tylko z niedawnym spisem
    st.pass = { at: t, todo: bands.map(([cat, from, to, n]) => ({ cat, from, to, page: 1, ...(recent && n ? { n } : {}) })), bands: [], read: 0 };
  };
  const tell = (text) => notify(`📊 Monitor OLX: ${text}`).catch(() => {});
  const blocked = async (t, why) => {
    if (st.blockDay !== dayPl(t)) st.blocks = st.blockDay === dayPl(t - DAY) ? (st.blocks || 0) + 1 : 1; // dni z rzędu, także gdy część stron danego dnia doszła
    st.blockDay = dayPl(t); st.pausedUntil = nextMorning(t); st.why = why;
    const off = st.blocks >= BLOCKS_MAX; if (off) { st.on = false; st.blocks = 0; }
    persist(); log(`rynek: ${why} — ${off ? "wyłączam monitor" : "przerwa do jutra"}`);
    await tell(`${why}. ${off ? "To trzeci dzień z rzędu, więc go wyłączyłem. Włączysz go z powrotem w `/rynek`." : "Robię przerwę do jutra do 8:00."}`);
  };
  const fetchPage = async (job) => { // html = null: strona nie doszła; pusty napis to już odpowiedź OLX
    let html = null, status = 0;
    try { const r = await fetchImpl(pageUrl(job), { headers: { "User-Agent": "Mozilla/5.0 (compatible; bikefinder; uzytek wlasny)", "Accept-Language": "pl", Accept: "text/html" }, signal: AbortSignal.timeout(45000) }); status = r.status; if (r.ok) html = await r.text(); } catch (e) { log(`rynek: strona nie doszła — ${e?.message || e}`); }
    return { html, status, page: html == null ? null : parsePage(html) };
  };
  // Brak internetu albo awaria OLX: ta sama strona za 10 minut, po kilku próbach na koniec kolejki. Pomijam ją dopiero, gdy inne doszły,
  // a ona została sama albo spis ciągnie się trzeci dzień; jej zakres cen nie liczy wtedy zniknięć. Gdy nie dochodzi nic, monitor czeka i pyta co pół godziny.
  const saved = async () => { const text = later; later = null; persist(); if (text) await tell(text); };
  const missed = async (t, p, job) => {
    job.tries = (job.tries || 0) + 1; st.fails = (st.fails || 0) + 1; st.failSince ||= t; st.nextAt = t + (st.fails < 2 * RETRIES ? 10 : 30) * MIN;
    if (job.tries >= RETRIES) {
      p.todo.shift();
      if (p.read && job.late && (!p.todo.length || t - p.at > 2 * DAY)) { (p.holes ||= []).push([job.cat, job.from, job.to]); if (job.page === 1) p.bands.push([job.cat, job.from, job.to, job.n]); if (!p.todo.length) finish(t); }
      else p.todo.push({ ...job, tries: 0, late: true });
    }
    const long = !st.failTold && st.fails >= 6 && t - st.failSince > DAY; if (long) st.failTold = true;
    await saved(); if (long) await tell("od wczoraj nie doszła żadna strona (brak internetu na laptopie albo awaria OLX). Próbuję dalej, a ceny w `/rynek` mogą być nieaktualne.");
  };
  const step = async (t) => {
    if (!st.pass) { const last = st.passes.at(-1); if (last && dayPl(last.at) === dayPl(t)) return; startPass(t); }
    const p = st.pass, job = p.todo[0]; if (!job) { finish(t); return saved(); }
    const { html, status, page } = await fetchPage(job), why = [401, 403, 429].includes(status) ? `OLX odpowiedział HTTP ${status}` : html == null ? null : page ? strange(page, job) : "strona OLX nie ma danych ogłoszeń (blokada albo zmiana strony)";
    if (why) return blocked(t, why);
    if (!page) return missed(t, p, job);
    for (const k of ["why", "fails", "failSince", "failTold"]) delete st[k];
    for (const ad of page.ads) try { const r = toRecord(ad, { cat: job.cat, salt: st.salt, now: t }); if (r) see(r); } catch (e) { log(`rynek: ogłoszenie pominięte — ${e?.message || e}`); }
    const next = [], add = (o) => next.push({ cat: job.cat, from: job.from, to: job.to, page: 1, ...o });
    if (job.page > 1) { if (job.last && page.pages > job.page && job.page < PAGES_MAX) add({ page: job.page + 1, last: true }); } // w trakcie doszły nowe ogłoszenia i zepchnęły najstarsze na następną stronę
    else if (page.visible > VISIBLE_MAX && job.to > job.from) { const half = Math.floor((job.from + job.to) / 2); add({ to: half }); add({ from: half + 1 }); } // OLX pokazuje najwyżej 25 stron, więc dzielę zakres cen
    else {
      if (page.visible > VISIBLE_MAX) (p.holes ||= []).push([job.cat, job.from, job.to]); // ponad 1000 ogłoszeń za tę samą cenę: reszty nie widać
      const last = Math.min(page.pages, PAGES_MAX); p.bands.push([job.cat, job.from, job.to, page.visible]); for (let i = 2; i <= last; i++) add({ page: i, ...(i === last ? { last: true } : {}) });
    }
    p.read++; p.todo = [...next, ...p.todo.slice(1)]; if (!p.todo.length) finish(t);
    const day = (TO_HOUR - FROM_HOUR) * HOUR, planned = Math.max(st.passes.at(-1)?.read || 160, p.read + p.todo.length);
    st.nextAt = t + Math.round((st.passes.length ? Math.min(GAP, Math.max(GAP_MIN, day / planned)) : GAP_MIN) * (0.7 + rand() * 0.6)); // pierwszy spis co 3 minuty, żeby ceny były jeszcze tego samego dnia
    await saved();
  };
  const pause = (t) => (st.pausedUntil > t ? st.pausedUntil : null);

  return {
    error: () => { if (broken) persist(); return passFile.error() || goneFile.error() || broken; }, // dysk mógł już wrócić
    isOn: () => load() && st.on === true,
    // false = nie udało się zapisać: włączenie wtedy nie działa, a wyłączenie działa tylko do restartu serwera. Przerwy po odmowie OLX włączenie nie skraca.
    turn(on, t = now()) {
      if (!load()) return false;
      if (st.on === on) return safe || persist();
      const { on: was, bands, since, nextAt } = st; st.on = on;
      if (on) { st.since ||= t; st.nextAt = t; st.bands = bands?.map((b) => b.slice(0, 3)); if (st.pass) st.pass.todo = st.pass.todo.map(({ n, ...job }) => job); } // właściciel włącza od nowa: nowa liczba ogłoszeń jest w porządku
      const ok = persist(); if (!ok && on) Object.assign(st, { on: was, bands, since, nextAt });
      log(`rynek: monitor ${st.on ? "włączony" : "wyłączony"}${ok ? "" : " (nie zapisane)"}`); return ok;
    },
    async tick() {
      if (busy) return; busy = true;
      try {
        if (!load()) return;
        const t = now(), h = hourPl(t);
        if (!safe && (st.on || broken) && t >= retryAt && !persist()) retryAt = t + 10 * MIN; // także w przerwie i po wyłączeniu: inaczej po restarcie nikt by o nich nie wiedział
        if (!safe || !st.on || h < FROM_HOUR || h >= TO_HOUR || t < (st.nextAt || 0) || pause(t)) return;
        await step(t);
      } catch (e) { await blocked(now(), `nieoczekiwany błąd (${String(e?.message || e).slice(0, 120)})`).catch(() => {}); } finally { busy = false; } // bez pytania OLX w kółko o tę samą stronę
    },
    // Jedna strona na próbę, bez zapisu: czy OLX w ogóle wpuszcza ten serwer. Najwyżej raz na minutę i nie w czasie przerwy po odmowie.
    async probe() {
      const t = now(); if (busy || t - probedAt < MIN) return { ok: false, error: "Próba najwyżej raz na minutę." };
      if (load() && pause(t)) return { ok: false, error: `Przerwa: ${st.why || "OLX nie wpuścił"}.` };
      probedAt = t; const { html, status, page } = await fetchPage({ cat: "rowery-gorskie", from: 5001, to: 6000, page: 1 }), good = (page?.ads || []).map((ad) => toRecord(ad, { cat: "rowery-gorskie", salt: "proba", now: t })).filter(Boolean);
      return { ok: good.length > 0, status, size: html?.length || 0, ads: good.length, visible: page?.visible ?? null, years: good.filter((r) => r.y).length, skipped: good.filter((r) => r.x).length, sizes: good.filter((r) => r.z || r.zt).length, colours: good.filter((r) => r.k).length };
    },
    status() { load(); const p = st.pass, passes = st.passes || []; return { on: st.on === true, since: st.since || null, active: active.size, gone: gone.length, passes: passes.length, last: passes.at(-1) || null, full: st.full || null, now: p ? { at: p.at, read: p.read, left: p.todo.length } : null, nextAt: st.nextAt || null, pausedUntil: pause(now()), why: st.why || null, failSince: st.failSince || null }; },
    find(title, o = {}) { load(); const all = [...active.values()], hit = similar([...all, ...gone], title, o); return { level: hit.level, ads: hit.ads.filter((r) => !r.g), gone: hit.ads.filter((r) => r.g) }; },
    // Wszystkie modele, które widać na rynku (marka i model z tytułu), osobno z silnikiem i bez
    models() {
      load(); const t = now(), groups = new Map();
      for (const r of [...active.values(), ...gone]) { if (r._g === undefined) r._g = groupOf(r.t); if (!r._g) continue; const key = `${r._g}${r.e ? " (silnik)" : ""}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
      return [...groups].map(([label, rs]) => ({ label, ...numbers(rs.filter((r) => !r.g), rs.filter((r) => r.g), t) })).filter((m) => m.n + m.sold > 0).sort((x, y) => y.n - x.n);
    },
    dump: () => { load(); return { state: { ...st, salt: undefined }, active: [...active.values()].map((r) => ({ ...r, _n: undefined, _g: undefined, q: undefined })), gone: gone.map((r) => ({ ...r, _n: undefined, _g: undefined, q: undefined })) }; },
  };
}
