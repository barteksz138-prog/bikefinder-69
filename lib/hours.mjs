// v6.76: ile stron Kleinanzeigen skaner pobrał w każdej godzinie, ile się nie udało i jaka była najdłuższa przerwa. Po tym widać, czy skaner w tle pracuje w nocy
// tak samo jak karta (krok 3 i 5 planu). Liczy serwer przy /api/scrape, więc wynik nie zależy od okna, które skanuje. data/godziny.json, ostatnie 9 dni.
import fs from "node:fs";
import path from "node:path";

const H = 60 * 60 * 1000, KEEP = 9 * 24 * H, SAVE_MS = 60 * 1000;
const hourOf = (t) => new Date(t).setMinutes(0, 0, 0);

export function createHours({ dataDir, log = () => {}, now = Date.now }) {
  const file = path.join(dataDir, "godziny.json"); let rows = new Map(), last = null, savedAt = 0, told = false; // rows: początek godziny → { n, bad, gap, gapAt }
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8")); last = Number(s.last) || null;
    rows = new Map(Object.entries(s.rows).map(([k, r]) => [Number(k), { n: Number(r.n) || 0, bad: Number(r.bad) || 0, gap: Number(r.gap) || 0, gapAt: Number(r.gapAt) || null }]).filter(([k]) => k > 0));
  } catch {} // brak albo zepsuty plik: liczymy od nowa
  const save = (t) => { savedAt = t; try { fs.writeFileSync(file + ".nowy", JSON.stringify({ last, rows: Object.fromEntries(rows) })); fs.renameSync(file + ".nowy", file); } catch (e) { if (!told) log(`godziny: zapis — ${e.message}`); told = true; } };
  return {
    // status = odpowiedź Kleinanzeigen; 404 i 410 to zwykłe „ogłoszenia już nie ma”
    mark(status) {
      const t = now(), k = hourOf(t), r = rows.get(k) || { n: 0, bad: 0, gap: 0, gapAt: null };
      if (status < 400 || status === 404 || status === 410) { r.n++; if (last && t - last > r.gap) { r.gap = t - last; r.gapAt = last; } last = t; } else r.bad++;
      rows.set(k, r); for (const old of rows.keys()) if (t - old > KEEP) rows.delete(old);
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
