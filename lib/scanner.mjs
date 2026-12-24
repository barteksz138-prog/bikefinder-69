// v6.75 (skaner w tle, kroki 1 i 2 z planu): serwer pilnuje, żeby skanowało tylko jedno okno, i trzyma ostatni stan skanera do wglądu.
// • Blokada: Web Locks w karcie widzą tylko jedną przeglądarkę. Drugi Chrome, Edge albo ukryte okno skanowałyby obok i każda okazja przyszłaby dwa razy.
//   Okno bierze blokadę (take), odnawia ją co 20 s (keep; kartę w tle Chrome budzi czasem raz na minutę) i oddaje przy STOP albo zamknięciu (free).
//   Bez odnowienia przez 3 min blokada wygasa. Uśpienie laptopa i restart serwera tego czasu nie zjadają: okno dostaje wtedy pełne 3 min od nowa.
//   Numer okna jest nowy przy każdym wczytaniu strony, więc spóźnione „oddaję” albo „odnawiam” sprzed odświeżenia nikomu nie szkodzi. Samo keep nigdy nie daje blokady.
// • Stan: razem z odnowieniem przychodzi dziennik, kolejka i wyniki — do podglądu w drugiej karcie i do /skaner na Discordzie. Wszystko jest tylko w pamięci
//   serwera; na dysk idzie sam dziennik (logs/skaner.log). Klucze wycina już karta, a po kształcie jeszcze raz hideSecrets.
import fs from "node:fs";
import path from "node:path";

export const LEASE_MS = 3 * 60 * 1000;
export const SLEEP_GAP_MS = 45 * 1000;
export const WATCH_MS = 20 * 1000;   // tyle po ostatnim spojrzeniu na podgląd skaner przysyła stan częściej niż co minutę
const LOG_KEEP = 800, LOG_SHOWN = 500, LOG_FILE_MAX = 5 * 1024 * 1024;
const ID_RE = /^[\w-]{8,64}$/;

export const hideSecrets = (t) => String(t ?? "")
  .replace(/https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"')]+/gi, "[webhook]")
  .replace(/\b(?:sk|gsk|pk|rk)[-_][\w-]{8,}/g, "[klucz]").replace(/\bAIza[\w-]{20,}/g, "[klucz]")
  .replace(/\bBearer\s+[\w.~+/=-]{8,}/gi, "Bearer [klucz]")
  .replace(/((?:api[ _-]?key|token|secret|klucz\w*)\b[^\n:="]{0,40}[:=]\s*["'`]?)[\w.~+/-]{16,}=*/gi, "$1[klucz]") // „Incorrect API key provided: …” w starym zdarzeniu, gdy karta nie zna już tamtego klucza
  .replace(/\b[\w-]{22,30}\.[\w-]{5,8}\.[\w-]{25,}/g, "[token]");
// Stan z karty: tylko zwykłe wartości, przycięte; to nie jest miejsce na sprawdzanie, co znaczą
const plain = (x, depth = 0) => {
  if (typeof x === "string") return hideSecrets(x.slice(0, 1500));
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "boolean") return x;
  if (!x || typeof x !== "object" || depth > 6) return null;
  if (Array.isArray(x)) return x.slice(0, 300).map((v) => plain(v, depth + 1));
  return Object.fromEntries(Object.entries(x).slice(0, 60).map(([k, v]) => [k.slice(0, 60), plain(v, depth + 1)]));
};
const word = (x, max = 40) => String(x ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, max);

export function createScanner({ dataDir, logDir = null, log = () => {}, now = Date.now }) {
  const file = path.join(dataDir, "skaner.json"), logFile = logDir ? path.join(logDir, "skaner.log") : null;
  let holder = null, endedAt = null, lastBeat = now(), watchedAt = 0, unsaved = false, reserved = null;
  let lastWin = null;         // { id, profile } — okno, które skanowało ostatnio
  const replaced = new Set(); // okna, po których skanowało już inne: gdy się obudzą, mają przestać, nawet jeśli tamto zdążyło skończyć
  let state = null, stateAt = 0, rev = now(), lines = [], logSeq = 0, results = [], resRev = null;
  // rev (wersja stanu) rośnie od zegara, żeby po restarcie serwera podgląd nie wziął nowego stanu za ten, który już ma
  const seqs = new Map(); // numer okna → ostatnia linia dziennika, którą już od niego mamy (okno może oddać blokadę i wziąć ją znowu)
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    if (ID_RE.test(s?.id ?? "")) holder = { id: s.id, profile: s.profile || null, kind: s.kind === "tlo" ? "tlo" : "karta", browser: word(s.browser), since: Number(s.since) || now(), seenAt: now(), doubt: true }, lastWin = holder;
    else if (Number(s?.endedAt) > 0) endedAt = Number(s.endedAt);
  } catch {} // brak pliku: nikt jeszcze nie skanował
  if (logFile) try { // restart serwera po aktualizacji nie czyści dziennika w podglądzie
    lines = fs.readFileSync(logFile, "utf8").split("\n").slice(-LOG_SHOWN - 1).map((l) => /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (BŁĄD )?(.*)$/.exec(l)).filter(Boolean).map(([, at, bad, msg]) => ({ n: 0, at: Date.parse(at), type: bad ? "error" : "info", msg }));
  } catch {}
  const name = (h) => h.kind === "tlo" ? "okno w tle" : `karta w ${h.browser || "przeglądarce"}`;
  const save = () => {
    const { id, profile, kind, browser, since } = holder || {};
    try { fs.writeFileSync(file + ".nowy", JSON.stringify(holder ? { id, profile, kind, browser, since } : { endedAt })); fs.renameSync(file + ".nowy", file); unsaved = false; }
    catch (e) { if (!unsaved) log(`skaner: zapis blokady — ${e.message}`); unsaved = true; } // ponawiamy przy każdym odnowieniu; bez zapisu blokada żyje do restartu serwera
  };

  const alive = (h, t) => t - h.seenAt < LEASE_MS;
  // Zegar blokady, co 10 s i przy każdym zapytaniu. Długa przerwa między wywołaniami = laptop spał, a okno razem z nim: ważna blokada dostaje 3 min od przebudzenia.
  // Wygasła znika od razu, także z pliku — inaczej uśpienie albo restart ożywiałyby okno, którego dawno nie ma. doubt = okno jeszcze nie potwierdziło, że żyje.
  const beat = () => {
    const t = now();
    if (holder && t - lastBeat > SLEEP_GAP_MS && alive(holder, lastBeat)) { holder.seenAt = Math.max(holder.seenAt, t); holder.doubt = true; }
    lastBeat = t;
    if (holder && !alive(holder, t)) { log(`skaner: ${name(holder)} od 3 min nie daje znaku życia, blokada wolna`); endedAt = holder.seenAt; holder = null; rev++; save(); }
    return t;
  };
  const timer = setInterval(beat, 10000); timer.unref?.();
  const about = (h) => ({ kind: h.kind, browser: h.browser, since: h.since, quiet: now() - h.seenAt, doubt: h.doubt === true }); // quiet = ile ms temu okno dało znak życia
  const make = ({ id, profile, kind, browser }, since, t) => ({ id, profile: ID_RE.test(profile ?? "") ? profile : null, kind: kind === "tlo" ? "tlo" : "karta", browser: word(browser), since, seenAt: t });
  // Odpowiedź dla skanującego okna: które wyniki serwer ma, czy brakuje mu stanu i czy ktoś teraz patrzy
  const ack = (t) => ({ ok: true, resRev, need: !state, watched: t - watchedAt < WATCH_MS });

  const addLines = (raw) => {
    const fresh = (Array.isArray(raw) ? raw : []).filter((l) => l && Number.isFinite(l.n) && l.n > logSeq && typeof l.msg === "string").sort((a, b) => a.n - b.n).slice(-LOG_KEEP)
      .map((l) => ({ n: l.n, at: Number(l.at) || now(), type: ["success", "error"].includes(l.type) ? l.type : "info", msg: hideSecrets(l.msg.slice(0, 1500)) }));
    if (!fresh.length) return false;
    logSeq = fresh.at(-1).n; seqs.delete(holder.id); seqs.set(holder.id, logSeq); if (seqs.size > 20) seqs.delete(seqs.keys().next().value);
    lines = [...lines, ...fresh].slice(-LOG_KEEP);
    if (logFile) {
      try {
        if (fs.existsSync(logFile) && fs.statSync(logFile).size > LOG_FILE_MAX) fs.renameSync(logFile, logFile + ".1");
        fs.appendFileSync(logFile, fresh.map((l) => `${new Date(l.at).toISOString()} ${l.type === "error" ? "BŁĄD " : ""}${l.msg.replace(/\s*\n\s*/g, " ⏎ ")}\n`).join(""));
      } catch (e) { log(`skaner: zapis dziennika — ${e.message}`); }
    }
    return true;
  };

  return {
    beat,
    file: logFile,
    // v6.76: skaner działa w tle → blokadę może wziąć tylko ukryte okno, także wtedy, gdy ono dopiero wstaje, a karta z autostartem już jest otwarta
    reserve(kind) { reserved = kind || null; rev++; },
    // Kto skanuje (tylko ważna blokada)
    holder() { beat(); return holder ? { ...about(holder), id: holder.id } : null; },
    // Czy to okno może wysyłać alerty i mówić za skaner: samo skanuje albo nikt nie skanuje
    allows(id) { beat(); return holder ? holder.id === id : !replaced.has(id); },
    take(who = {}) {
      const t = beat(), { id, webLock } = who;
      if (!ID_RE.test(id ?? "")) return { ok: false, error: "Brak numeru okna" };
      const other = holder && holder.id !== id ? holder : null, next = make(who, holder && !other ? holder.since : t, t);
      if (reserved && next.kind !== reserved) return { ok: false, holder: { ...(holder?.kind === reserved ? about(holder) : { kind: reserved, browser: "", since: t, quiet: 0, doubt: false }), reserved: true } };
      // Ten sam profil przeglądarki, a nowe okno ma już jego blokadę (Web Locks): poprzednie na pewno nie działa (odświeżone, zamknięte, Chrome się zawiesił). Nie ma na co czekać.
      const dead = Boolean(other && webLock === true && next.profile && other.profile === next.profile);
      if (other && !dead) return { ok: false, holder: about(other) };
      if (!holder || other) {
        log(`skaner: skanuje ${name(next)}${other ? ` (poprzednio ${name(other)})` : ""}`); logSeq = seqs.get(id) || 0; resRev = null; rev++;
        if (!lastWin || lastWin.id !== id && !(next.profile && lastWin.profile === next.profile)) { state = null; stateAt = 0; results = []; } // inna pamięć: liczby i wyniki tamtego okna nie są jego
      }
      if (lastWin && lastWin.id !== id) { replaced.add(lastWin.id); if (replaced.size > 50) replaced.delete(replaced.values().next().value); }
      replaced.delete(id); holder = lastWin = next; endedAt = null; save();
      return ack(t);
    },
    keep(who = {}) {
      const t = beat(), { id, state: st, log: raw, results: res, resRev: rr } = who;
      if (!ID_RE.test(id ?? "")) return { ok: false, error: "Brak numeru okna" };
      if (holder ? holder.id !== id : replaced.has(id)) return { ok: false, replaced: true, holder: holder && about(holder) }; // skanuje albo skanowało już inne okno: to ma przestać
      if (!holder) return { ok: false, ended: true }; // blokady nie ma nikt (STOP, wygasła, skasowany plik): okno, które naprawdę skanuje, bierze ją od nowa przez take
      holder.seenAt = t; holder.doubt = false; if (unsaved) save();
      let changed = addLines(raw);
      if (st && typeof st === "object" && !Array.isArray(st)) { state = plain(st); stateAt = t; changed = true; }
      if (Array.isArray(res)) { results = plain(res); resRev = Number.isFinite(rr) ? rr : null; changed = true; }
      if (changed) rev++;
      return ack(t);
    },
    free({ id } = {}) {
      const t = beat();
      if (!holder || holder.id !== id) return { ok: true, held: false };
      log(`skaner: koniec skanowania (${name(holder)})`);
      holder = null; endedAt = t; rev++; save();
      return { ok: true, held: true };
    },
    // Podgląd. id = pytające okno; have = wersja stanu, którą już ma (wtedy bez powtarzania); watch = ktoś naprawdę patrzy
    view({ id = null, profile = null, have = 0, watch = false } = {}) {
      const t = beat();
      if (watch) watchedAt = t;
      return {
        ok: true, now: t, holder: holder ? { ...about(holder), mine: holder.id === id, sameBrowser: Boolean(profile) && holder.profile === profile } : null, endedAt, rev, stateAt: stateAt || null,
        ...(have && have === rev ? {} : { state: state ? { ...state, results } : null, logs: lines.slice(-LOG_SHOWN) }), // dziennik jest zawsze, także zaraz po restarcie serwera
      };
    },
    stop() { clearInterval(timer); },
  };
}
