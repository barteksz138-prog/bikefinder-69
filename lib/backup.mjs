// v6.55 (decyzja właściciela 22.12.2026): codzienna kopia pamięci skanera na dysku laptopa. Pamięć (ustawienia, widziane ogłoszenia, wyniki,
// statystyki) żyje tylko w Chrome — po wyczyszczeniu danych przeglądarki przepadała. Karta skanera raz dziennie wysyła ją do /api/backup,
// a tu trafia do data/kopie/pamiec-RRRR-MM-DD.json. Zostaje 7 ostatnich dni.
// Kopia jest BEZ kluczy API, webhooków i tokenu bota — usuwa je karta, a ten plik sprawdza to drugi raz.
import fs from "node:fs";
import path from "node:path";
import { hideSecrets } from "./scanner.mjs";

export const BACKUP_KEEP = 7;
export const SECRET_CFG_KEYS = ["claudeKey", "freemodelKey", "apiduckKey", "cheapdevKey", "groqClassifierKey",
  "discordWebhook", "uncertainWebhook", "statusWebhook", "nearWebhook", "roadWebhook"];
const NAME_RE = /^pamiec-(\d{4}-\d{2}-\d{2})\.json$/;

// ddf_cfg (tekst JSON) bez kluczy; bot wyłączony, żeby wczytana kopia nie wysłała serwerowi pustego tokenu
export function stripSecrets(cfgText) {
  const cfg = JSON.parse(cfgText);
  for (const k of SECRET_CFG_KEYS) delete cfg[k];
  if (cfg.discordBot && typeof cfg.discordBot === "object") cfg.discordBot = { ...cfg.discordBot, token: "", on: false };
  cfg.kopiaBezKluczy = true;
  return JSON.stringify(cfg);
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function createBackups({ dataDir, log = () => {}, now = Date.now }) {
  const dir = path.join(dataDir, "kopie");
  // najnowsze pierwsze
  const list = () => {
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => NAME_RE.test(n)); } catch {}
    return names.sort().reverse().map(name => ({ name, day: name.match(NAME_RE)[1], size: fs.statSync(path.join(dir, name)).size }));
  };
  // Zostaje BACKUP_KEEP najnowszych. Gdy pamięć nagle zmalała ponad dwukrotnie (np. wyczyszczona przeglądarka zaczęła od zera),
  // zostaje też największa ze starszych — inaczej po tygodniu nie byłoby do czego wrócić.
  const prune = () => {
    const files = list(), old = files.slice(BACKUP_KEEP);
    if (!old.length) return;
    const biggest = old.reduce((a, b) => (b.size > a.size ? b : a));
    const keepBig = biggest.size > 2 * Math.max(...files.slice(0, BACKUP_KEEP).map(f => f.size));
    for (const f of old) if (!(keepBig && f === biggest)) fs.rmSync(path.join(dir, f.name), { force: true });
  };
  return {
    list,
    save(data) {
      if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "Oczekiwano obiektu {klucz: wartość}" };
      const keys = Object.keys(data).filter(k => /^ddf_[a-z0-9_]+$/i.test(k) && typeof data[k] === "string");
      if (!keys.includes("ddf_cfg")) return { ok: false, error: "Brak ddf_cfg — to nie wygląda na pamięć skanera" };
      const clean = Object.fromEntries(keys.map(k => [k, data[k]]));
      try { clean.ddf_cfg = stripSecrets(clean.ddf_cfg); } catch { return { ok: false, error: "Nie da się odczytać ddf_cfg" }; }
      if (clean.ddf_events) clean.ddf_events = hideSecrets(clean.ddf_events); // v6.75: klucz sprzed zmiany, wypisany kiedyś w komunikacie o błędzie
      fs.mkdirSync(dir, { recursive: true });
      const name = `pamiec-${dayKey(now())}.json`, file = path.join(dir, name), text = JSON.stringify(clean);
      fs.writeFileSync(file + ".nowy", text);
      fs.renameSync(file + ".nowy", file); // przerwany zapis nie psuje poprzedniej kopii z tego dnia
      prune();
      const size = Buffer.byteLength(text);
      log(`kopia pamięci: ${name} (${keys.length} pozycji, ${Math.round(size / 1024)} KB)`);
      return { ok: true, name, keys: keys.length, size };
    },
    read(name) { return NAME_RE.test(String(name)) && fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : null; },
  };
}
