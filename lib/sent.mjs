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
  const add = (keys) => {
    const t = now(); for (const k of keys) { sent.delete(k); sent.set(k, t); }
    sent = new Map([...sent].filter(([, at]) => t - at < SENT_KEEP_MS).slice(-MAX));
    try { fs.writeFileSync(file + ".nowy", JSON.stringify(Object.fromEntries(sent))); fs.renameSync(file + ".nowy", file); } catch (e) { log(`wysłane alerty: zapis — ${e.message}`); }
  };
  return {
    has,
    // send() → true, gdy Discord przyjął wiadomość. Drugi taki sam alert czeka na wynik pierwszego. Wynik: "sent" | "duplicate" | "failed"
    // Lista ofert w jednej wiadomości ma kilka kluczy: to powtórka tylko wtedy, gdy wszystkie już poszły, więc nowa oferta nigdy nie przepadnie razem ze starymi.
    async once(key, send) {
      const keys = [key].flat();
      while (keys.some((k) => busy.has(k))) await Promise.allSettled(keys.map((k) => busy.get(k)));
      if (keys.every(has)) return "duplicate";
      const p = Promise.resolve().then(send); for (const k of keys) busy.set(k, p);
      try { if (!(await p)) return "failed"; add(keys); return "sent"; } finally { for (const k of keys) busy.delete(k); }
    },
  };
}
const KEY = /^[^\s|]{1,30}\|[^\s|]{1,40}\|[^\s|]{0,20}$/;
export const alertKey = (x) => { const keys = [x].flat(); return keys.length && keys.length <= 100 && keys.every((k) => typeof k === "string" && KEY.test(k)) ? x : null; };
