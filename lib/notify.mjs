// v6.90 (właściciel 28.12.2026: „każde powiadomienie typu do negocjacji, ogłoszenie wygasa” ma mieć swój kanał).
// To, co bot wysyła sam z siebie, szło dotąd na kanał okazji albo „na granicy” i ginęło między alertami. Teraz każdy rodzaj ma własny kanał.
// Kanały zakłada bot (uprawnienie „Zarządzanie kanałami”): obok kanału, na który to powiadomienie szło, z tymi samymi uprawnieniami i w tym samym stylu nazwy.
// Zapis: data/discord-kanaly.json, same numery kanałów i serwera. Skasowany kanał przestaje się liczyć i powiadomienie wraca na dawny.
import fs from "node:fs";
import path from "node:path";
import { NO_MENTIONS } from "./discord-bot.mjs";

// like: od którego kanału bierzemy miejsce, uprawnienia i styl nazwy; auto: false = bot nie zakłada go sam, można go tylko wskazać komendą
export const NOTIFY = {
  nego: { icon: "🤝", name: "do-negocjacji", label: "do negocjacji", like: "near", topic: "Oferty „na granicy”, których nikt nie wziął i które dalej wiszą po 3, 7 i 14 dniach. Kwota w gotowej wiadomości za każdym razem rośnie." },
  fault: { icon: "🎲", name: "usterka-do-wyjaśnienia", label: "usterka do wyjaśnienia", like: "near", topic: "Elektryki z niesprawnym silnikiem, które opłacają się, jeśli wystarczy serwis." },
  olx: { icon: "⌛", name: "olx-wygasa", label: "ogłoszenie na OLX wygasa", like: "deal", topic: "Wystawiony rower wisi od 27 dni, a OLX zdejmuje ogłoszenie po 30." },
  list: { icon: "📦", name: "rower-stoi", label: "rower stoi bez ogłoszenia", like: "deal", topic: "Kupiony rower, którego po 14 dniach nikt nie wystawił." },
  sell: { icon: "📉", name: "długo-wisi", label: "rower długo wisi", like: "deal", topic: "Rower wystawiony od 60 dni. Może pora zejść z ceny albo odświeżyć ogłoszenie." },
  remind: { icon: "⏰", name: "brak-odpowiedzi", label: "sprzedawca nie odpisał", like: "deal", auto: false, topic: "Doba od „Napisałem” bez „Odpisał”. Przychodzi na priv, a tutaj tylko u osoby, która ma wyłączone wiadomości prywatne." },
  // v6.96: panel zamiast powiadomień. anywhere: bierze istniejący kanał „wydatki” z dowolnej kategorii, bo osoby z Discorda poprosiły o ten konkretny kanał
  spend: { icon: "💸", name: "wydatki", label: "wydatki na API", like: "deal", anywhere: true, topic: "Kto ile zapłacił za API i kto kupuje następny, żeby wyszło po równo." },
};
const SNOWFLAKE = /^\d{17,20}$/;
const NO_RIGHT = "Bot nie ma na serwerze uprawnienia „Zarządzanie kanałami”. W Discordzie: Ustawienia serwera → Role → rola bota → włącz „Zarządzanie kanałami”, potem spróbuj jeszcze raz.";
const bare = (s) => String(s || "").normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
// Nazwa w stylu sąsiada: „🔥│okazje” → „🤝│do-negocjacji”, „okazje” → „do-negocjacji”
export const nameLike = (sample, { icon, name }) => {
  const head = /^[^\p{L}\p{N}]*/u.exec(String(sample || ""))[0], emoji = /\p{Extended_Pictographic}[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]*/u;
  return ((emoji.test(head) ? head.replace(emoji, () => icon) : head) + name).slice(0, 100);
};
// mask: tylko te uprawnienia (np. oglądanie i pisanie); bez niej wszystkie
const rules = (c, mask = null) => (c?.permission_overwrites || []).map(({ id, type, allow, deny }) => {
  const only = (x) => { const n = BigInt(x ?? 0); return String(mask === null ? n : n & mask); };
  return { id, type, allow: only(allow), deny: only(deny) };
}).filter((o) => mask === null || o.allow !== "0" || o.deny !== "0");
const VIEW = 1n << 10n, SEND = 1n << 11n, HISTORY = 1n << 16n;
const sorted = (c) => JSON.stringify(rules(c).sort((x, y) => x.id.localeCompare(y.id)));
const sameRules = (a, b) => sorted(a) === sorted(b);
const denies = (c, bit) => rules(c).some((o) => (BigInt(o.deny) & bit) !== 0n);
// Czy istniejący kanał pasuje: widzą go dokładnie te same osoby co kanał obok, a historii nie czyta nikt więcej (nie ma dodatkowych pozwoleń i nie brakuje zakazu)
const sameCrowd = (c, like) => {
  const bits = (x, mask, key) => new Map(rules(x, mask).map((o) => [o.id, BigInt(o[key])])), inside = (a, b) => [...a].every(([id, n]) => !(n & ~(b.get(id) || 0n)));
  const notWider = (a, b, mask) => inside(bits(a, mask, "allow"), bits(b, mask, "allow")) && inside(bits(b, mask, "deny"), bits(a, mask, "deny"));
  return notWider(c, like, VIEW) && notWider(like, c, VIEW) && notWider(c, like, HISTORY);
};

// panels (v6.96): { rodzaj: { message(), placed(kanał, wiadomość) } } — zamiast powitania na kanale staje panel
export function createNotify({ dataDir, rest, guild, base, panels = {}, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const file = path.join(dataDir, "discord-kanaly.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  st = { guild: String(st?.guild || ""), ...Object.fromEntries(Object.keys(NOTIFY).filter((k) => SNOWFLAKE.test(st?.[k] ?? "")).map((k) => [k, st[k]])) };
  let busy = null;
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify(st)); fs.renameSync(file + ".nowy", file); return true; } catch (e) { log(`kanały: zapis — ${e.message}`); return false; } };
  const get = (kind) => (st.guild === String(guild()) && st[kind]) || null; // bot przeniesiony na inny serwer nie pisze na kanały poprzedniego
  const put = (kind, id, g) => { if (st.guild !== g) st = { guild: g }; st[kind] = id; save(); };
  const list = () => Object.entries(NOTIFY).map(([kind, { icon, label, auto }]) => ({ kind, icon, label, channel: get(kind), auto: auto !== false }));

  // Na kanał tego rodzaju, a bez niego (albo gdy bot stracił do niego dostęp) na dawny. channelId = kanał, na którym wiadomość naprawdę jest
  const send = async (kind, body, fallback) => {
    const own = get(kind);
    if (own && own !== fallback) {
      const r = await rest("POST", `/channels/${own}/messages`, body);
      if (r.ok || !fallback || ![403, 404].includes(r.status)) return { r, channelId: own };
      if (r.status === 404) { delete st[kind]; save(); }
      log(`kanały: „${NOTIFY[kind].label}” — Discord HTTP ${r.status}, wysyłam na dawny kanał`);
    }
    return { r: await rest("POST", `/channels/${fallback}/messages`, body), channelId: fallback };
  };

  // Pierwsza wiadomość mówi, co tu będzie, i od razu sprawdza, czy bot może tu pisać
  const MOVED = "zmieniły się ustawienia serwera, spróbuj jeszcze raz";
  const hello = async (kind, id) => {
    const { icon, label, topic } = NOTIFY[kind], g = String(guild());
    const r = await rest("POST", `/channels/${id}/messages`, panels[kind]?.message() || { content: `${icon} **${label[0].toUpperCase() + label.slice(1)}**\n${topic}`, allowed_mentions: NO_MENTIONS });
    if (!r.ok) return r.status;
    if (String(guild()) !== g) return MOVED; // w trakcie wysyłania ktoś zmienił serwer w Ustawieniach
    put(kind, id, g);
    if (panels[kind]) panels[kind].placed(id, (await r.json().catch(() => null))?.id);
    return 0;
  };
  const why = (status) => (typeof status === "string" ? status : status === 403 ? "bot nie może pisać na tym kanale" : status === 404 ? "nie ma takiego kanału" : `Discord HTTP ${status}`);
  const set = async (kind, id) => {
    if (!Object.hasOwn(NOTIFY, kind) || !SNOWFLAKE.test(id || "")) return { ok: false, error: "nie ma takiego kanału" };
    const status = await hello(kind, id);
    return status ? { ok: false, error: why(status) } : { ok: true };
  };

  const post = async (g, body) => {
    for (let again = true; ; again = false) {
      const r = await rest("POST", `/guilds/${g}/channels`, body);
      if (r.status !== 429 || !again) return r;
      const s = Number((await r.json().catch(() => null))?.retry_after);
      if (!(s >= 0 && s <= 30)) return r;
      await sleep(s * 1000 + 200);
    }
  };
  const run = async () => {
    const g = String(guild()), out = { ok: true, made: [], found: [], kept: [], failed: [], error: null }, r = await rest("GET", `/guilds/${g}/channels`);
    const all = r.ok ? await r.json().catch(() => null) : null;
    if (!Array.isArray(all)) return { ...out, ok: false, error: r.ok ? "Discord nie podał listy kanałów." : `Nie mogę odczytać listy kanałów (Discord HTTP ${r.status}).` };
    const { deal, near } = base(), at = (id) => all.find((c) => c.id === id);
    for (const [kind, k] of Object.entries(NOTIFY)) {
      if (k.auto === false) continue;
      if (String(guild()) !== g) { out.failed.push({ kind, error: MOVED }); break; }
      if (at(get(kind))) { out.kept.push(kind); continue; }
      // Kanał obok jest wzorem uprawnień. Gdy bot go nie widzi, nie bierzemy innego: „na granicy” bywa bardziej prywatny niż okazje
      const by = k.like === "near" && near ? near : deal, like = at(by);
      if (!like) { out.failed.push({ kind, error: `nie widzę kanału ${by === deal ? "okazji" : "„na granicy”"}, obok którego ma stanąć` }); continue; }
      // kanał o tej nazwie w tej samej kategorii już jest (np. po ponownej instalacji): bierzemy go, zamiast robić drugi
      let ch = all.find((c) => c.type === 0 && (c.parent_id || null) === (like.parent_id || null) && bare(c.name) === bare(k.name));
      if (!ch && k.anywhere) {
        const named = all.filter((c) => c.type === 0 && bare(c.name).startsWith(bare(k.name)));
        if (named.length > 1) { out.failed.push({ kind, error: `jest kilka takich kanałów (${named.slice(0, 5).map((c) => `<#${c.id}>`).join(", ")}). Wybierz właściwy komendą /ustaw kanal` }); continue; }
        ch = named[0];
      }
      const old = Boolean(ch);
      if (old && !k.anywhere && !sameCrowd(ch, like)) { out.failed.push({ kind, error: `kanał <#${ch.id}> już jest, ale widzą go inne osoby niż kanał obok. Zmień mu nazwę albo wybierz go komendą /ustaw kanal` }); continue; }
      if (!ch) {
        const body = { name: nameLike(like.name, k), type: 0, topic: k.topic, ...(like.parent_id ? { parent_id: like.parent_id } : {}) };
        // Bot nie może nadać uprawnień, których sam nie ma. Wtedy nowy kanał dostaje z kanału obok tylko to, kto go widzi i kto na nim pisze.
        // Bez żadnych uprawnień zakładamy go tylko tam, gdzie kanał obok ma dokładnie uprawnienia kategorii (Discord nada je sam) — inaczej zobaczyliby go wszyscy
        let made; const masks = [null, VIEW | SEND | HISTORY, ...(denies(like, HISTORY) ? [] : [VIEW | SEND])]; // zakazu czytania historii nie gubimy
        for (const mask of masks) { made = await post(g, { ...body, permission_overwrites: rules(like, mask) }); if (made.status !== 403) break; }
        if (made.status === 403 && like.parent_id && sameRules(like, at(like.parent_id))) made = await post(g, body);
        if (!made.ok) { out.failed.push({ kind, error: `Discord HTTP ${made.status}` }); if (made.status === 403) { out.error = NO_RIGHT; break; } continue; }
        ch = await made.json().catch(() => null);
        if (!SNOWFLAKE.test(ch?.id ?? "")) { out.failed.push({ kind, error: "Discord nie podał numeru kanału" }); continue; }
        all.push(ch);
      }
      const status = await hello(kind, ch.id);
      if (status) out.failed.push({ kind, error: why(status) }); else (old ? out.found : out.made).push(kind);
    }
    out.ok = !out.failed.length;
    log(`kanały: założone ${out.made.length}, znalezione ${out.found.length}, bez zmian ${out.kept.length}${out.failed.length ? `, nieudane ${out.failed.map((f) => `${f.kind} (${f.error})`).join(", ")}` : ""}`);
    return out;
  };
  const create = () => (busy ||= run().finally(() => { busy = null; })); // dwa kliknięcia naraz nie założą kanałów podwójnie

  return { get, set, list, send, create };
}

// Odpowiedź na /ustaw kanaly
export function createdMessage(res, list) {
  const line = ({ kind, icon, label, channel, auto }) => {
    const bad = res.failed.find((f) => f.kind === kind);
    return channel ? `${icon} ${label}: <#${channel}>${res.made.includes(kind) ? " (nowy)" : ""}` : auto ? `${icon} ${label}: ${bad ? `nie udało się (${bad.error})` : "bez osobnego kanału"}` : null;
  };
  return [res.ok ? "✅ Każde powiadomienie ma swój kanał:" : `⚠️ ${res.error || "Nie wszystkie kanały się udały:"}`, ...list.map(line).filter(Boolean)].join("\n").slice(0, 2000);
}
