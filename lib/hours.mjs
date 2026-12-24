// v6.76: ile stron Kleinanzeigen skaner pobrał w każdej godzinie, ile się nie udało i jaka była najdłuższa przerwa. Po tym widać, czy skaner w tle pracuje w nocy
// tak samo jak karta (krok 3 i 5 planu). Liczy serwer przy /api/scrape, więc wynik nie zależy od okna, które skanuje. data/godziny.json, ostatnie 9 dni.
import fs from "node:fs";
import path from "node:path";

const H = 60 * 60 * 1000, KEEP = 9 * 24 * H, SAVE_MS = 60 * 1000;
const hourOf = (t) => new Date(t).setMinutes(0, 0, 0);

// Jedna strona dopisana do swojej godziny; prev = chwila poprzedniej udanej. 404 i 410 to zwykłe „ogłoszenia już nie ma”.
const put = (rows, t, status, prev) => {
  const k = hourOf(t), r = rows.get(k) || { n: 0, bad: 0, gap: 0, gapAt: null }, ok = status < 400 || status === 404 || status === 410;
  if (ok) { r.n++; if (prev && t - prev > r.gap) { r.gap = t - prev; r.gapAt = prev; } } else r.bad++;
  rows.set(k, r); return ok ? t : prev;
};
// v6.77: godziny sprzed pierwszego uruchomienia tego licznika, odczytane z logu serwera (ok. 5 dni wstecz) — żeby pierwszą noc w tle było z czym porównać
const fromLog = (files, before) => {
  const rows = new Map(); let prev = null;
  for (const f of files) { let text = ""; try { text = fs.readFileSync(f, "utf8"); } catch { continue; } for (const m of text.matchAll(/^(\S+Z) GET \/api\/scrape (\d{3}) /gm)) { const t = Date.parse(m[1]); if (t < before) prev = put(rows, t, Number(m[2]), prev); } }
  return rows;
};

export function createHours({ dataDir, logFile = null, log = () => {}, now = Date.now }) {
  const file = path.join(dataDir, "godziny.json"); let rows = new Map(), last = null, savedAt = 0, told = false, filled = false; // rows: początek godziny → { n, bad, gap, gapAt }
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8")); last = Number(s.last) || null; filled = s.filled === true;
    rows = new Map(Object.entries(s.rows).map(([k, r]) => [Number(k), { n: Number(r.n) || 0, bad: Number(r.bad) || 0, gap: Number(r.gap) || 0, gapAt: Number(r.gapAt) || null }]).filter(([k]) => k > 0));
  } catch {} // brak albo zepsuty plik: liczymy od nowa
  const save = (t) => { savedAt = t; try { fs.writeFileSync(file + ".nowy", JSON.stringify({ last, filled, rows: Object.fromEntries(rows) })); fs.renameSync(file + ".nowy", file); } catch (e) { if (!told) log(`godziny: zapis — ${e.message}`); told = true; } };
  if (logFile && !filled) { const t = now(); rows = new Map([...fromLog([`${logFile}.1`, logFile], rows.size ? Math.min(...rows.keys()) : hourOf(t))].filter(([k]) => t - k < KEEP).concat([...rows])); filled = true; save(t); }
  return {
    mark(status) { // status = odpowiedź Kleinanzeigen
      const t = now(); last = put(rows, t, status, last); for (const old of rows.keys()) if (t - old > KEEP) rows.delete(old);
      if (t - savedAt > SAVE_MS) save(t);
    },
    rows: () => Object.fromEntries([...rows].map(([k, r]) => [new Date(k).toISOString(), r])),
    // Suma godzin, które zaczęły się w [from, to). Trwająca przerwa też się liczy.
    sum(from, to = now() + 1) {
      const all = [...rows].filter(([k]) => k >= hourOf(from) && k < to), out = { n: 0, bad: 0, gap: 0, gapAt: null, since: all.length ? Math.max(from, Math.min(...all.map(([k]) => k))) : null };
      for (const [, r] of all) { out.n += r.n; out.bad += r.bad; if (r.gap > out.gap) { out.gap = r.gap; out.gapAt = r.gapAt; } }
      if (last && last < to && now() - last > out.gap && to >= now()) { out.gap = now() - last; out.gapAt = last; }
      return out;
    },
  };
}
