// v6.75: /skaner na Discordzie — czy skaner działa, co robi, jego dziennik, błędy, wyniki i kolejka. Działa z telefonu, także poza domem, bez otwierania laptopa na sieć.
// Dane z lib/scanner.mjs (pamięć serwera). Tylko dla zarządzającego serwerem. Do odczytu; od v6.76, gdy skaner działa w ukrytym oknie, można go stąd zatrzymać i uruchomić,
// bo tego okna nikt nie widzi i nie ma w nim gdzie kliknąć STOP.
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";

export const SCANNER_COMMAND = { name: "skaner", description: "Czy skaner działa: co robi, dziennik, błędy, ostatnie oceny, kolejka", type: 1, default_member_permissions: "32" };
export const STALE_MS = 3 * 60 * 1000;
const MODELS = { "gpt-6.1-terra": "Terra", "gpt-6.2-sol": "Sol", "qwen3.8-max": "Qwen", "gemini-4-helium": "Helium", "claude-haiku-5-5": "Haiku", "claude-sonnet-5-5": "Sonnet", "deepseek-v4.1-flash": "DeepSeek" };
const md = (s) => String(s ?? "").replace(/([*_`~|\[\]<>\\])/g, "\\$1").replace(/@/g, "@\u200b");
const cut = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const at = (ms, how) => `<t:${Math.round(ms / 1000)}:${how}>`; // Discord pokazuje to w czasie telefonu: t = godzina, f = data i godzina, R = „5 minut temu”
const zl = (n) => `${(Number(n) || 0).toFixed(n < 10 ? 2 : 0).replace(".", ",")} zł`;
const many = (n, one, few, lots) => `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : lots}`;
const adLink = (r) => { const t = md(cut(r.title || "bez tytułu", 70)); return /^https:\/\/www\.kleinanzeigen\.de\/[^\s<>()]+$/.test(r.href || "") ? `[${t}](<${r.href}>)` : t; };

const doing = (s, now) => {
  const x = s.status || {}, ai = (s.ai || []).filter((a) => a?.title).map((a) => `${a.phase === "detail" ? "strona ogłoszenia" : "analiza AI"}: ${cut(a.title, 50)}`);
  const main = x.phase === "search" ? `wyszukiwanie ${x.i} z ${x.n}: ${x.label}` : x.phase === "feed" ? `lista kategorii: ${x.label}` : x.phase === "detail" ? `strona ogłoszenia: ${cut(x.title, 50)}` : x.phase === "night" ? `nocne sprawdzanie cen ${x.i} z ${x.n}`
    : x.phase === "pause" ? (x.until > now ? "przerwa do następnego przeglądu" : "początek przeglądu") : x.phase === "offline" ? "brak internetu, czekam na jego powrót" : x.phase === "start" ? "zaległe powiadomienia i kolejka" : "przegląd ogłoszeń";
  return [main, ...ai].map(md).join(" · ");
};

// Strona z linii dziennika: od najnowszych, ile się zmieści; najnowsze na dole
export function logPage(lines, page, max = 1700) {
  const pages = []; let cur = [], size = 0;
  for (const l of [...lines].reverse()) {
    const text = `${at(l.at, "T")} ${l.type === "error" ? "🔴 " : ""}${md(cut(String(l.msg).replace(/\s*(?:—\s*)?https?:\/\/\S+/g, ""), 220))}`;
    if (size + text.length + 1 > max && cur.length) { pages.push(cur.reverse()); cur = []; size = 0; }
    cur.push(text); size += text.length + 1;
  }
  if (cur.length) pages.push(cur.reverse());
  return { text: pages[page]?.join("\n") || "", pages: pages.length };
}

// Ostatnia doba: ile stron, ile błędów i najdłuższa przerwa (lib/hours.mjs)
const dayText = (day) => {
  if (!day?.n) return null;
  const min = Math.round(day.gap / 60000), full = Date.now() - day.since > 23 * 60 * 60 * 1000;
  return `**${full ? "Ostatnie 24 godziny" : `Od ${at(day.since, "f")}`}:** ${many(day.n, "strona", "strony", "stron")}, ${many(day.bad, "błąd", "błędy", "błędów")}, ${min < 2 ? "bez przerw" : `najdłuższa przerwa ${min < 120 ? `${min} min` : `${Math.round(min / 60)} h`} (${at(day.gapAt, "t")})`}`;
};

export function homeText(v, bg = null, day = null) {
  const s = v.state, h = v.holder, where = h && (h.kind === "tlo" ? "okno w tle" : `karta w ${h.browser || "przeglądarce"}`);
  const logs = v.logs || [];
  if (bg?.on && !(h && bg.running)) return [ // v6.76: ukryte okno — program sam je uruchamia, nie trzeba iść do laptopa
    bg.stopped ? "⏸️ **Skaner w tle jest zatrzymany.** Uruchomisz go przyciskiem niżej." : `🟡 **Skaner w tle się uruchamia.** Zwykle trwa to do minuty.${bg.error ? ` Powód: ${md(cut(bg.error, 200))}.` : ""}`,
    logs.length ? `Ostatni wpis: ${md(cut(logs.at(-1).msg, 200))}` : null,
  ].filter(Boolean).join("\n");
  if (!h) return [`🔴 **Skaner nie działa**${v.endedAt ? ` od ${at(v.endedAt, "f")}` : ""}.`, "Żeby ruszył: na laptopie otwórz `http://localhost:8069` i kliknij Start.", logs.length ? `Ostatni wpis: ${md(cut(logs.at(-1).msg, 200))}` : null].filter(Boolean).join("\n");
  if (h.doubt) return `🟡 **Czekam na znak od skanera** (${where}). Laptop dopiero się obudził albo program uruchomił się od nowa. Jeśli skaner działa, stan będzie tu w ciągu minuty; jeśli nie, za 3 minuty zobaczysz „nie działa”.`;
  if (!s) return `🟢 **Skaner działa** od ${at(h.since, "f")} (${where}). Jego stan przyjdzie za kilkanaście sekund, kliknij „Odśwież”.`;
  const old = v.now - (v.stateAt || 0) > STALE_MS, bad = [...logs].reverse().find((l) => l.type === "error"), st = s.stats || {};
  const relays = (s.relays || []).filter((r) => r.has && (r.an || r.ver)).map((r) => `${r.paused ? "🟡" : "🟢"} ${r.name}${r.paused ? " (przerwa po awarii)" : ` (${[r.an, r.ver].map((m) => (m ? MODELS[m] || m : "–")).join(" / ")})`}`);
  return [
    `${old ? "🟡" : "🟢"} **Skaner działa** od ${at(h.since, "f")} (${where}), ${md(String(s.app || "").split(" ")[0] || "wersja nieznana")}`,
    old ? `⚠️ Ostatni znak ${at(v.stateAt, "R")}. Laptop mógł zasnąć albo okno się zawiesiło.` : `**Teraz:** ${doing(s, v.now)}${s.activityAt ? `, ostatnia czynność ${at(s.activityAt, "R")}` : ""}`,
    `**Od uruchomienia:** ${many(st.scanned || 0, "nowe ogłoszenie", "nowe ogłoszenia", "nowych ogłoszeń")}, ${many(st.deals || 0, "okazja", "okazje", "okazji")}`,
    `**Kolejka:** ${s.pending || 0} do oceny, ${s.outbox || 0} do wysłania na Discorda`,
    dayText(day),
    `**AI w tym miesiącu:** ${zl(s.spend)} z ${s.budget} zł`,
    relays.length ? `**Dostawcy:** ${relays.join(" · ")}` : null,
    bad ? `**Ostatni błąd** (${at(bad.at, "R")}): ${md(cut(bad.msg.replace(/\s*(?:—\s*)?https?:\/\/\S+/g, ""), 220))}` : "**Błędy:** brak w dzienniku",
  ].filter(Boolean).join("\n");
}

const SIGN = { tak: "✅", niepewne: "❓", nie: "❌" };
const resultsText = (s) => (s?.results || []).slice(0, 12).map((r) => `${SIGN[r.analysis?.decyzja] || "•"} ${adLink(r.listing || {})}${r.listing?.price != null ? `: ${r.listing.price} €` : ""}${Number.isFinite(r.analysis?.przewidywany_zysk) && r.analysis.decyzja !== "nie" ? `, zysk ok. ${Math.round(r.analysis.przewidywany_zysk)} €` : ""}${r.at ? ` (${at(r.at, "t")})` : ""}`).join("\n");
const queueText = (s) => [
  s?.waiting?.length ? `**Czeka na wysłanie:**\n${s.waiting.map((w) => `• ${md(cut(w.title, 70))}${w.tries ? ` (prób: ${w.tries})` : ""}`).join("\n")}` : null,
  s?.jobs?.length ? `**Czeka na ocenę (${s.pending}):**\n${s.jobs.slice(0, 15).map((j) => `• ${adLink(j)}${j.price != null ? `: ${j.price} €` : ""}`).join("\n")}` : null,
].filter(Boolean).join("\n\n");

const power = (bg) => (!bg?.on ? [] : bg.running ? [button("skan:stop", "⏹ Zatrzymaj skaner", 4)] : bg.stopped ? [button("skan:start", "▶ Uruchom skaner", 3)] : []);

export function scannerInteraction(interaction, { scanner, manager, background = null, hours = null, defer = null }) {
  const type = interaction.type, id = interaction.data?.custom_id ?? "", command = type === 2 && interaction.data?.name === "skaner";
  if (!command && !(type === 3 && /^skan:/.test(id))) return null;
  const isPrivate = type === 3 && Boolean((interaction.message?.flags || 0) & 64);
  const show = (content, rows = [], fresh = false) => ({ type: isPrivate && !fresh ? 7 : 4, data: { content: content.slice(0, 2000), components: rows, flags: 64, allowed_mentions: NO_MENTIONS } });
  if (!manager) return show("Stan skanera widzi tylko osoba zarządzająca serwerem.", [], true);
  if (!scanner) return show("Serwer nie ma jeszcze modułu stanu skanera. Spróbuj za 10 minut.", [], true);
  const v = scanner.view({ watch: true }), s = v.state, bg = background?.status() || null, day = () => hours?.sum(Date.now() - 24 * 60 * 60 * 1000) || null, [, what, n] = /^skan:(\w+)(?::(\d{1,3}))?$/.exec(id) || [null, "stan"], page = Number(n) || 0;
  const nav = (now, extra = []) => [buttonRow(...[["stan", now === "stan" ? "🔄 Odśwież" : "📡 Stan"], ["log", "📜 Dziennik"], ["bledy", "🔴 Błędy"], ["wyniki", "📋 Oceny"], ["kolejka", "⏳ Kolejka"]].map(([k, t]) => button(`skan:${k}`, t, k === now ? 1 : 2))), ...(extra.length ? [buttonRow(...extra)] : [])];
  if (what === "log" || what === "bledy") {
    const lines = (v.logs || []).filter((l) => what === "log" || l.type === "error"), p = logPage(lines, page), title = what === "log" ? "📜 **Dziennik skanera**" : "🔴 **Błędy z dziennika**";
    const extra = [...(page + 1 < p.pages ? [button(`skan:${what}:${page + 1}`, "⬅️ Starsze")] : []), ...(page > 0 ? [button(`skan:${what}:${page - 1}`, "Nowsze ➡️")] : [])];
    return show(p.text ? `${title}${p.pages > 1 ? ` (${page + 1} z ${p.pages})` : ""}\n${p.text}` : `${title}\n${page ? "Nie ma już starszych." : what === "log" ? "Jeszcze pusty." : "W dzienniku nie ma błędów."}`, nav(what, extra));
  }
  if (what === "wyniki") return show(`📋 **Ostatnie oceny**\n${resultsText(s) || "Jeszcze żadnej."}`, nav(what));
  if (what === "kolejka") return show(`⏳ **Kolejka**\n${queueText(s) || "Pusta: nic nie czeka na ocenę ani na wysłanie."}`, nav(what));
  if (what === "start" || what === "stop") { // v6.76: zatrzymanie czeka, aż okno dokończy zaczęty krok, więc odpowiedź przychodzi później
    if (!bg?.on || !defer) return show("Skaner nie działa teraz w tle, więc zatrzymasz go albo uruchomisz tylko na laptopie: `http://localhost:8069`.", nav("stan"));
    return defer(async () => {
      const r = await background.run(what === "start");
      return { content: `${r.ok ? "" : `❌ ${md(cut(r.error, 300))}\n\n`}${homeText(scanner.view({ watch: true }), background.status(), day())}`.slice(0, 2000), components: nav("stan", power(background.status())), allowed_mentions: NO_MENTIONS };
    });
  }
  return show(homeText(v, bg, day()), nav("stan", power(bg)));
}
