// v6.67: wzory okazji. Rower, który ktoś bierze, pisze do sprzedawcy albo kupuje, to przykład dobrej okazji. Zapisujemy jego opis i zdjęcia
// (raz, w tle), bo ogłoszenie zniknie po sprzedaży, a w uwagach „Popraw ocenę” są prawie same złe przykłady — na takich nie da się sprawdzać modeli AI.
// Stan: data/wzorce.json i zdjęcia w data/wzorce-zdjecia/<numer ogłoszenia>/. Odczyt dla Claude: GET /api/wzorce.
import fs from "node:fs";
import path from "node:path";
import { jsonFile } from "./json-file.mjs";
import { snapshotListing } from "./listing-snapshot.mjs";

export const PATTERNS_MAX = 200, TRIES_MAX = 3; // ok. 2,5 MB zdjęć na rower
const WANTED = new Set(["take", "wrote", "replied", "bought"]);

export function createPatterns({ dataDir, deals, fetchImpl, log = () => {}, now = Date.now }) {
  const store = jsonFile({ file: path.join(dataDir, "wzorce.json"), valid: Array.isArray, empty: () => [], copies: 3, log, now });
  const photos = path.join(dataDir, "wzorce-zdjecia"), running = new Set();
  const drop = (lid) => { try { fs.rmSync(path.join(photos, lid), { recursive: true, force: true }); } catch (e) { log(`wzorce: nie skasowano zdjęć ${lid} — ${e.message}`); } };
  const list = () => store.load()?.data || [];
  // Najpierw zapis listy, dopiero potem kasowanie zdjęć, których nie ma na liście — nieudany zapis nie zostawi wpisów bez zdjęć
  const save = (all) => {
    const kept = all.slice(-PATTERNS_MAX); if (!store.save(kept)) return false;
    const ids = new Set(kept.map((x) => x.lid)); let dirs = []; try { dirs = fs.readdirSync(photos); } catch {}
    for (const d of dirs) if (!ids.has(d) && !running.has(d)) drop(d);
    return true;
  };
  // Woła się po każdej zmianie statusu; drugi status tego samego roweru tylko dopisuje, co się z nim stało. Nigdy nie rzuca wyjątku.
  const add = async (rec) => {
    const lid = String(rec?.lid || "");
    if (!/^\d{5,20}$/.test(lid) || running.has(lid)) return false;
    running.add(lid);
    try {
      const all = store.load()?.data; if (!all) return false; // pliku nie da się teraz przeczytać — nic nie nadpisujemy
      const old = all.find((x) => x.lid === lid);
      if (old) { if (old.status !== (rec.status || null)) { old.status = rec.status || null; old.statusAt = rec.statusAt || now(); save(all); } return false; }
      if (!WANTED.has(rec.status) || (rec.snapTries || 0) >= TRIES_MAX || rec.ad?.state === "gone") return false;
      deals.mark(lid, { snapTries: (rec.snapTries || 0) + 1 });
      const listing = await snapshotListing({ url: rec.url, dir: path.join(photos, lid), fetchImpl });
      const cur = deals.get(lid) || rec, fresh = listing.desc ? store.load()?.data : null; // status mógł się zmienić, gdy pobierały się zdjęcia
      if (fresh && save([...fresh.filter((x) => x.lid !== lid), { lid, at: now(), status: cur.status, statusAt: cur.statusAt || null, title: cur.title, url: cur.url, price: cur.price ?? null, est: cur.est ?? null, ebike: cur.ebike === true, listing }])) return true;
      drop(lid); return false; // blokada, brak opisu albo nieudany zapis: bez osieroconych zdjęć, następny status spróbuje znowu
    } catch (e) { log(`discord-bot: wzór okazji nie zapisany — ${e?.message || e}`); if (!list().some((x) => x.lid === lid)) drop(lid); return false; } finally { running.delete(lid); }
  };
  return { add, list };
}
