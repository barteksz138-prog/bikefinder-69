// v6.64 (plan rozbudowy, etap 2): tłumacz rozmowy ze sprzedawcą. Wklejasz jego wiadomość, dostajesz sens po polsku i gotową odpowiedź po niemiecku.
// Serwer: wycina dane kontaktowe, pilnuje sygnałów oszustwa, trzyma kolejkę i układa wiadomość dla Discorda.
// Karta skanera: pyta AI, bo klucze do AI są tylko w niej. Zlecenie bierze osobnym, długim zapytaniem („czekaj na zlecenie”), więc
// tłumaczenie nie stoi w kolejce za ocenami rowerów i działa też przy zatrzymanym skanowaniu.
import { randomUUID } from "node:crypto";
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";

export const TEXT_MAX = 1800, WANT_MAX = 500;
export const REPLY_STATES = {
  zgoda: "✅ Zgadza się", inna_cena: "💶 Podaje inną cenę", sprzedany: "🚫 Rower sprzedany", zarezerwowany: "⏸ Rower zarezerwowany",
  pytanie: "❓ Ma pytania", odmowa: "⛔ Odmawia", oszustwo: "🚨 Wygląda na oszustwo", niejasne: "🤔 Nie wiadomo, czego chce",
};

// ── Dane kontaktowe zostają na laptopie ── tekst idzie do pośrednika AI, więc telefony, e-maile, konta, ulice i linki zamieniam na znaczniki.
// Po odpowiedzi AI znaczniki wracają na swoje miejsce (oprócz linków: klikalny link od obcej osoby nie jest do niczego potrzebny).
const STREET = /(?<![\p{L}\d])(?:\p{Lu}[\p{L}.-]*(?:\s\p{Lu}[\p{L}.-]*)?\s?)?(?:[\p{L}-]{3,}(?:stra(?:ß|ss)e|str\.|gasse|weg|platz|allee|ring|damm|ufer)|[Ss]tra(?:ß|ss)e|[Ss]tr\.)\s?\d{1,4}(?:\s?[a-f](?![\p{L}]))?(?!\d)(?!\s?(?:€|euro?\b|km\b|min|uhr|%))/gu;
const HIDE = [
  ["e-mail", /[\p{L}\d._%+-]+\s?(?:@|[([]\s?at\s?[)\]])\s?[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/giu],
  ["link", /(?:https?:\/\/|www\.)[^\s<>"')]+|(?<![\p{L}\d@.-])[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:com|net|org|info|shop|xyz|online|site|top|app|io|me|eu|ru|pl|de|at|ch)(?:\/[^\s<>"')]*)/giu],
  ["konto", /(?<![A-Z\d])[A-Z]{2}\d{2}(?:\s?[A-Z\d]{4}){3,7}(?:\s?[A-Z\d]{1,3})?(?![A-Z\d])/g],
  ["telefon", /(?<![\d.,€+])(?:\+|\(?0|49\s?1(?=[5-7]))[\d\s()/.-]{6,20}\d(?!\d)|(?<![\d.,])\d{3}([ -])\d{3}\1\d{3}(?!\d|[.,]\d|\s?(?:€|eur))/g], // drugi wzór: polski numer bez kierunkowego
  ["adres", STREET],
];
const hostOf = (link) => /^(?:https?:\/\/)?(?:www\.)?([^/?#:\s]+)/i.exec(link)?.[1]?.toLowerCase() || "nieznana strona";
const isDate = (s) => /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(s.trim());
// known: znaczniki z poprzedniego tekstu tej samej rozmowy, żeby [telefon 1] nie znaczył dwóch różnych numerów
export function redact(text, known = {}) {
  const map = { ...known }, count = {};
  for (const k of Object.keys(map)) { const m = /^\[(\S+) (\d+)\]$/.exec(k); if (m) count[m[1]] = Math.max(count[m[1]] || 0, Number(m[2])); }
  let t = String(text || "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "");
  for (const [kind, re] of HIDE) t = t.replace(re, (m) => {
    if (kind === "telefon" && (m.replace(/\D/g, "").length < 8 || isDate(m))) return m;
    if (kind === "adres" && /(?:feder|hub|um|heim|schul|arbeits)weg|(?:park|stell|sitz)platz/i.test(m)) return m; // „Federweg 160” to skok, nie ulica
    if (kind === "link") return /(?:^|\.)kleinanzeigen\.de$/.test(hostOf(m)) ? "[link do kleinanzeigen.de]" : `[link do ${hostOf(m)}]`;
    const tail = /\s+$/.exec(m)?.[0] || "", value = m.trim();
    const known = Object.entries(map).find(([, v]) => v === value)?.[0];
    if (known) return known + tail;
    count[kind] = (count[kind] || 0) + 1;
    const key = `[${kind} ${count[kind]}]`;
    map[key] = value;
    return key + tail;
  });
  return { text: t, map };
}
export const restore = (text, map = {}) => Object.entries(map).reduce((t, [k, v]) => t.split(k).join(v), String(text || ""));

// ── Sygnały oszustwa ── niezależnie od AI, z samego tekstu sprzedawcy. Źródła: Verbraucherzentrale i Verbraucherzentrale Hamburg (odczyt 23.12.2026).
const SIGNS = [
  [/pay\s?pal[^.!?\n]{0,60}(?:freund|famil|friend|f\s?&\s?f)|(?:freunde?|famil\w*|friends)[^.!?\n]{0,30}pay\s?pal/i, "Chce PayPal dla znajomych. Przy takiej płatności nie ma ochrony kupującego."],
  [/(?<!\b(?:keine?|ohne)\s)(?:anzahl(?:ung|en|st)|angezahlt|reservierungsgeb(?:ü|ue)hr|kaution)(?![^.!?\n]{0,20}\b(?:nicht|nich|ned|net|unn(?:ö|oe)tig)\b)/i, "Chce zaliczki. Bezpieczniej zapłacić całość dopiero, gdy kierowca stoi przy rowerze."],
  [/(?:sms|best(?:ä|ae)tigungs|verifizierungs|sicherheits|stelligen?\s*)-?\s?(?:code|pin|tan)|\b(?:code|tan)\b[^.!?\n]{0,40}(?:schick|send|weiterleit|mitteil|durchgeb)|(?:schick|send|weiterleit)\w*[^.!?\n]{0,25}\b(?:code|tan)\b/i, "Prosi o kod. Nikomu nie podawaj kodu z SMS-a ani z banku."],
  [/bankdaten|kreditkart|kartendaten|online-?banking|zugangsdaten/i, "Chce danych karty albo banku. Do odbioru roweru nie są mu potrzebne."],
  [/western union|moneygram|paysafe|bitcoin|krypto|(?:amazon|google|steam|apple)[- ]?(?:gutschein|karte)|gutschein(?:karte|code)/i, "Chce zapłaty, której nie da się cofnąć ani sprawdzić."],
];
const UPFRONT = /vorkasse|vorab[^.!?\n]{0,60}(?:(?:ü|ue)berw|zahl|€|euro)|(?<!\b(?:nicht|nix|nichts|nich)\s)\bvorher[^.!?\n]{0,40}(?:(?:ü|ue)berw|bezahl)|(?:(?:ü|ue)berw\w*|zahl\w*|geld)[^.!?\n]{0,30}(?:vorab|im voraus|vorher)(?![^.!?\n]{0,25}\b(?:da ist|da w(?:ä|ae)r|geht auch|m(?:ö|oe)glich|auch ok)\b)/i;
const COURIER = [/kurier|abholservice|spedition|transportfirma/i, /(?:bestellt|beauftragt|organisiert|angemeldet)[^.!?\n]{0,40}(?:f(?:ü|ue)r dich|f(?:ü|ue)r sie)|(?:eigene[nr]?|unser\w*|partner)[- ]?(?:kurier|abholservice|spedition)/i, /(?:ü|ue)berweis|zahl|geb(?:ü|ue)hr|versicherung|€|euro/i];
export function scamSigns(raw, { pay = "instant" } = {}) {
  const text = String(raw || ""), out = SIGNS.filter(([re]) => re.test(text)).map(([, label]) => label);
  // Przy płatności „zwykły przelew przed odbiorem” pieniądze z góry to własny wybór kupującego
  if (pay !== "prepay" && UPFRONT.test(text) && !out.some((x) => /zaliczki/.test(x))) out.push("Chce pieniędzy z góry. Bezpieczniej zapłacić dopiero, gdy kierowca stoi przy rowerze.");
  if (COURIER.every((re) => re.test(text))) out.push("Podsuwa swojego kuriera z opłatą. Masz własnego przewoźnika, za obcego nie płać.");
  const link = [...text.matchAll(HIDE[1][1])].map((m) => hostOf(m[0])).find((h) => !/(?:^|\.)kleinanzeigen\.de$/.test(h));
  if (link) out.push(`Przysłał link do ${link}. Nie podawaj na takiej stronie danych karty ani banku.`);
  return out;
}

// ── Kolejka ── jedno zlecenie = jedna osoba czeka na odpowiedź. Karta skanera wisi na `wait` do 25 s; brak takiego zapytania od minuty = karta zamknięta.
export function createReplies({ now = Date.now, max = 8, expiresMs = 4 * 60 * 1000, leaseMs = 130 * 1000, aliveMs = 60 * 1000, rateMs = 5000 } = {}) {
  const jobs = new Map(), waiters = new Set(), last = new Map();
  const memory = new Map(); // ostatnie rozmowy (godzina) — do „Zmień odpowiedź”; tylko w pamięci, nic nie trafia na dysk
  let seenAt = 0;
  const finish = (job, result) => { clearTimeout(job.timer); jobs.delete(job.id); job.resolve(result); };
  const next = () => {
    for (const j of jobs.values()) if (!j.lease || now() - j.leaseAt >= leaseMs) { j.lease = randomUUID(); j.leaseAt = now(); return { id: j.id, lease: j.lease, ...j.payload }; }
    return null;
  };
  const wake = () => { for (const w of [...waiters]) { const job = next(); if (!job) return; w(job); } };
  return {
    alive: () => waiters.size > 0 || now() - seenAt < aliveMs,
    size: () => jobs.size,
    ask(payload, user = "") {
      if (jobs.size >= max) return Promise.resolve({ error: "Za dużo tłumaczeń naraz. Spróbuj za chwilę." });
      if (user && now() - (last.get(user) ?? -Infinity) < rateMs) return Promise.resolve({ error: "Jeszcze chwila, poprzednie tłumaczenie dopiero ruszyło." });
      if (user) last.set(user, now());
      return new Promise((resolve) => {
        const job = { id: randomUUID(), payload, resolve, lease: null, leaseAt: 0 };
        job.timer = setTimeout(() => finish(job, { error: "Karta skanera nie odpowiedziała w 4 minuty. Sprawdź, czy jest otwarta na laptopie, i spróbuj jeszcze raz." }), expiresMs);
        jobs.set(job.id, job);
        wake();
      });
    },
    // Karta skanera czeka na zlecenie; signal = karta zamknęła połączenie
    wait(ms = 25000, signal = null) {
      seenAt = now();
      const ready = signal?.aborted ? null : next();
      if (ready || signal?.aborted) return Promise.resolve(ready);
      return new Promise((resolve) => {
        const done = (job) => { clearTimeout(t); waiters.delete(done); signal?.removeEventListener("abort", quit); if (!signal?.aborted) seenAt = now(); resolve(job); };
        const quit = () => { seenAt = Math.min(seenAt, now() - aliveMs + 8000); done(null); }; // odświeżenie karty trwa kilka sekund, zamknięcie widać po 8 s
        const t = setTimeout(() => done(null), ms);
        signal?.addEventListener("abort", quit);
        waiters.add(done);
      });
    },
    release(id, lease) { const job = jobs.get(id); if (job && job.lease === lease) { job.lease = null; job.leaseAt = 0; wake(); } },
    done(id, lease, result) {
      const job = jobs.get(id);
      if (!job || job.lease !== lease) return false;
      finish(job, result);
      return true;
    },
    remember(talk) {
      for (const [k, v] of memory) if (now() - v.at > 60 * 60 * 1000) memory.delete(k);
      while (memory.size >= 50) memory.delete(memory.keys().next().value);
      const key = randomUUID().slice(0, 13);
      memory.set(key, { ...talk, at: now() });
      return key;
    },
    recall: (key) => memory.get(String(key)) || null,
  };
}

// ── Wynik z karty skanera ── AI bywa niedokładne, więc sprawdzam to, co da się sprawdzić programem.
const clip = (s, n) => { const t = String(s ?? "").replace(/\s+\n/g, "\n").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };
const amounts = (t) => [...String(t || "").matchAll(/(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d{2,5})(?:,\d{1,2}|,-)?(?!\d)/g)].map((m) => Number(m[1].replace(/\D/g, "")));
const toEuro = (v) => (typeof v === "number" ? Math.round(v) : typeof v === "string" ? amounts(v)[0] ?? null : null); // AI bywa, że pisze „940 €” zamiast liczby
const euros = (t) => [...String(t || "").matchAll(/(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d{2,5})(?:,\d{1,2}|,-)?\s?(?:€|euro?\b)/gi)].map((m) => Number(m[1].replace(/\D/g, "")));
export function checkReply(raw, { text = "", want = "", map = {}, known = [], name = "", pay = "instant" } = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v, n, max) => (Array.isArray(v) ? v : []).map((x) => clip(x, max)).filter(Boolean).slice(0, n);
  const signs = scamSigns(text, { pay });
  const said = String(r.stan ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  let state = Object.hasOwn(REPLY_STATES, said) ? said : "niejasne";
  if (!String(text).trim()) state = null; // tylko „napisz po niemiecku”, bez wiadomości sprzedawcy
  const inText = amounts(text), price = toEuro(r.cena_eur);
  const cena = state && price > 0 && (inText.includes(price) || (state === "zgoda" && known.includes(price))) ? price : null; // kwoty, której sprzedawca nie napisał, nie pokazuję jako jego ceny
  // odpowiedź: bez linków, a kwoty tylko takie, które padły w rozmowie
  let de = clip(restore(String(r.odpowiedz_de ?? "").replace(/\s*\[link do [^\]]*\]/g, ""), map).replace(/(?:https?:\/\/|www\.)\S+/gi, "").replace(/```/g, "'''"), 900);
  const strange = [...new Set(euros(de))].filter((n) => !inText.includes(n) && !amounts(want).includes(n) && !known.includes(n));
  if (de) de = `${de.replace(/\n*\s*(?:(?:mit )?(?:viele|liebe|beste|freundliche|freundlichen|schöne) gr(?:ü|ue)(?:ß|ss)en?|lg|vg|mfg)[,.!]?(?:\s*\n.{0,40})?\s*$/i, "").trim()}\n\nViele Grüße${name ? `\n${name}` : ""}`;
  return {
    state, cena, signs,
    sens: clip(restore(r.sens, map), 600),
    uwagi: signs.length ? [] : list(r.uwagi, 3, 200).map((x) => restore(x, map)), // przy oszustwie wystarczą ostrzeżenia z programu, AI pisze to samo
    brakuje: list(r.brakuje, 3, 120).map((x) => restore(x, map)),
    de, pl: clip(restore(r.odpowiedz_pl, map), 700),
    strange,
  };
}

const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
// Wiadomość dla osoby, która kliknęła. Niemiecki tekst idzie DRUGĄ, osobną wiadomością: na iPhonie kopiuje się tylko całą wiadomość naraz.
export function replyMessage(res, { lid = "0", key = "", deal = null, status = null, may = false } = {}) {
  const good = deal?.limit || deal?.near?.maxPrice || null;
  const verdict = res.cena && good ? (res.cena <= good ? ` Opłaca się: Twój limit to ${good} €.` : ` Za drogo: opłaca się do ${good} €.`) : "";
  const head = res.state ? `${REPLY_STATES[res.state]}${res.cena ? ` · **${res.cena} €**` : ""}${verdict}` : null;
  const content = [
    head, res.sens ? md(res.sens) : null,
    ...res.signs.map((s) => `🚨 ${s}`), ...res.uwagi.map((s) => `ℹ️ ${md(s)}`),
    res.strange.length ? `⚠️ W odpowiedzi jest kwota, której nie było w rozmowie: ${res.strange.map((n) => `${n} €`).join(", ")}. Sprawdź ją przed wysłaniem.` : null,
    res.brakuje.length ? `✏️ Uzupełnij sam: ${md(res.brakuje.join("; "))}` : null,
    status, res.pl ? `\n**Odpowiedź niżej znaczy:** ${md(res.pl)}` : null,
  ].filter(Boolean).join("\n").slice(0, 1990);
  const row = buttonRow(...[
    key ? button(`say:again:${key}`, "✏️ Zmień odpowiedź") : null,
    may && lid !== "0" && res.state === "sprzedany" ? button(`deal:why:${lid}:sold`, "❌ Odpadło: sprzedany", 4) : null,
    lid !== "0" && res.state === "zgoda" ? button(`tr:new:${lid}`, "🚚 Transport", 1) : null,
  ].filter(Boolean));
  return {
    content: content || "AI nie odpowiedziała na temat. Spróbuj jeszcze raz.", allowed_mentions: NO_MENTIONS, components: row.components.length ? [row] : [],
    ...(res.de ? { follow: { content: res.de.slice(0, 2000), allowed_mentions: NO_MENTIONS, flags: 64 | 4 } } : {}), // 4 = bez podglądu linków
  };
}
