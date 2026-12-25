// v6.84: czy laptop ma internet (GET /api/siec). 25.12.2026 sieć padła o 3:07 i wróciła o 10:15; skaner przez ten czas zużywał próby ocen
// i listę nocnego sprawdzania cen. Pyta tu po błędzie połączenia i co kilkanaście sekund, gdy sieci nie ma. Wystarczy, że połączenie przyjmie
// jeden z trzech serwerów, z którymi program i tak rozmawia. Nazwy zamiast adresów IP, bo bez DNS też nic nie działa.
import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

export const NET_HOSTS = ["www.kleinanzeigen.de", "discord.com", "api.github.com"];
// Bez sieci pytanie o DNS potrafi wisieć kilkanaście sekund i zajmuje jeden z czterech wątków Node'a, więc na każdy serwer czeka najwyżej jedno. Inaczej
// kolejne sprawdzenia ustawiałyby się za starymi i odpowiadały „nie ma” także po powrocie internetu.
const asking = new Map();
const lookup = (host, o, cb) => {
  let p = asking.get(host);
  if (!p) asking.set(host, p = dnsLookup(host, { all: true }).finally(() => asking.delete(host)));
  p.then((list) => (o?.all ? cb(null, list) : cb(null, list[0].address, list[0].family)), cb);
};
const knock = (to, ms) => new Promise((resolve, reject) => {
  const [host, port = 443] = to.split(":"), s = net.connect({ host, port: Number(port), lookup }), t = setTimeout(() => end(reject, new Error("brak odpowiedzi")), ms);
  const end = (fn, x) => { clearTimeout(t); s.destroy(); fn(x); };
  s.once("connect", () => end(resolve, true));
  s.once("error", (e) => end(reject, e));
});

// Odpowiedź ważna przez keepMs; kilka pytań naraz (dwie oceny i wyszukiwanie) = jedno sprawdzenie
export function createNetCheck({ hosts = NET_HOSTS, connect = knock, timeoutMs = 4000, keepMs = 3000, now = Date.now } = {}) {
  let last = null, pending = null;
  return () => {
    if (last && now() - last.at < keepMs) return Promise.resolve(last.ok);
    return pending ||= Promise.any(hosts.map((h) => connect(h, timeoutMs))).then(() => true, () => false).then((ok) => { last = { ok, at: now() }; pending = null; return ok; });
  };
}
