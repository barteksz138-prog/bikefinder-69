// v6.75: ten sam alert najwyżej raz. Karta wykreśla alert z kolejki dopiero po odpowiedzi serwera, więc odświeżenie albo padnięcie Chrome w złej chwili
// (alert już na Discordzie, odpowiedź jeszcze nie w karcie) wysyłało go drugi raz. Klucz: rodzaj | numer ogłoszenia | cena, więc obniżka ceny dalej daje nowy alert.
import fs from "node:fs";
import path from "node:path";

export const SENT_KEEP_MS = 48 * 60 * 60 * 1000;
const MAX = 3000;

export function createSent({ dataDir, log = () => {}, now = Date.now }) {
  const file = path.join(dataDir, "wyslane.json"), busy = new Map(); let sent = new Map();
  try { sent = new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8"))).filter(([, t]) => Number.isFinite(t))); } catch {} // brak albo zepsuty plik: najwyżej jeden powtórzony alert
  const has = (key) => now() - (sent.get(key) ?? -Infinity) < SENT_KEEP_MS;
  const add = (key) => {
    const t = now(); sent.delete(key); sent.set(key, t);
    sent = new Map([...sent].filter(([, at]) => t - at < SENT_KEEP_MS).slice(-MAX));
    try { fs.writeFileSync(file + ".nowy", JSON.stringify(Object.fromEntries(sent))); fs.renameSync(file + ".nowy", file); } catch (e) { log(`wysłane alerty: zapis — ${e.message}`); }
  };
  return {
    has,
    // send() → true, gdy Discord przyjął wiadomość. Drugi taki sam alert czeka na wynik pierwszego. Wynik: "sent" | "duplicate" | "failed"
    async once(key, send) {
      while (busy.has(key)) await busy.get(key).catch(() => {});
      if (has(key)) return "duplicate";
      const p = Promise.resolve().then(send); busy.set(key, p);
      try { if (!(await p)) return "failed"; add(key); return "sent"; } finally { busy.delete(key); }
    },
  };
}
export const alertKey = (x) => (typeof x === "string" && /^[^\s|]{1,30}\|[^\s|]{1,40}\|[^\s|]{0,20}$/.test(x) ? x : null);
