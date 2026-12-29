// v6.76 (skaner w tle, kroki 3 i 4 z planu): serwer trzyma skaner w ukrytym oknie Chrome (lib/hidden-chrome.mjs) i pilnuje, żeby działał.
// • Przeniesienie: karta zatrzymuje skanowanie i oddaje pamięć (z kluczami). Serwer ma ją tylko w pamięci programu, wpisuje do ukrytego okna, zanim ruszy strona,
//   i sprawdza, czy skanowanie naprawdę zaczęło działać. Gdy nie zaczęło, sprząta po sobie i karta skanuje dalej sama. Powrót działa tak samo w drugą stronę.
// • Pilnowanie: co 30 s pyta okno, co robi. Zawieszone, zamknięte albo bezczynne uruchamia od nowa, z coraz dłuższą przerwą, gdy to nie pomaga.
// • Po restarcie serwera i laptopa okno wstaje samo. Na dysku jest tylko „włączone” (data/tlo.json); pamięć i klucze są w profilu ukrytego Chrome, tak jak dziś w zwykłym.
import fs from "node:fs";
import path from "node:path";
import { findChrome, openChrome, profileDir } from "./hidden-chrome.mjs";

const MIN = 60 * 1000;
export const CHECK_MS = 30 * 1000;
export const RESTART_AFTER = [5000, 15000, MIN, 5 * MIN, 15 * MIN];
const LOAD_MS = 90 * 1000;        // tyle ma strona na start (pobranie bibliotek, tłumaczenie kodu)
const START_MS = 120 * 1000;      // tyle ma skaner na pierwsze skanowanie po przeniesieniu
const IDLE_MS = 15 * MIN;         // skaner „działa”, ale od tylu minut nic nie zrobił
const CALM_MS = 30 * MIN;         // po tylu minutach spokoju licznik prób zaczyna od nowa
const API = "window.__DDF_TLO_API";
const KEY = /^ddf_[a-z0-9_]+$/i;

// Pamięć skanera: { ddf_cfg: "…", … } — same klucze ddf_* z tekstem
export const cleanMemory = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = Object.fromEntries(Object.entries(raw).filter(([k, v]) => KEY.test(k) && typeof v === "string"));
  try { const c = JSON.parse(out.ddf_cfg); return c && typeof c === "object" && !Array.isArray(c) ? out : null; } catch { return null; }
};

export function createBackground({ dataDir, port, scanner, log = () => {}, notify = async () => {}, now = Date.now, profile = profileDir(), open = openChrome, find = findChrome, ms = {}, tickMs = CHECK_MS } = {}) {
  const T = { load: LOAD_MS, start: START_MS, idle: IDLE_MS, calm: CALM_MS, give: 60000, poll: 500, after: RESTART_AFTER, ...ms };
  const file = path.join(dataDir, "tlo.json"), base = `http://localhost:${port}`;
  let on = false, left = false, since = null, phase = "off", error = null, win = null, timer = null, tries = 0, blankSince = 0, goodSince = 0, misses = 0, stuckSince = 0, starts = [], told = false, downAt = 0, last = null, closing = false, checkedAt = 0, awakeAt = 0;
  try { const s = JSON.parse(fs.readFileSync(file, "utf8")); on = s.on === true; left = !on && s.left === true; since = Number(s.since) || null; } catch {} // brak pliku: wyłączone; left = pamięć została w ukrytym profilu, bo żadna karta nie potwierdziła, że ją ma
  if (on) scanner.reserve("tlo"); // zanim jakakolwiek karta zdąży się wznowić
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify({ on, since, left })); fs.renameSync(file + ".nowy", file); return true; } catch (e) { log(`skaner w tle: zapis — ${e.message}`); return false; } };
  const sleep = (t) => new Promise((r) => setTimeout(r, t));
  const until = async (fn, limit) => { for (const t0 = Date.now(); Date.now() - t0 < limit;) { const x = await fn(); if (x) return x; await sleep(T.poll); } return null; };

  // Jedna rzecz naraz: przeniesienie, powrót, restart i zamknięcie nie mogą się przeplatać
  let chain = Promise.resolve();
  const alone = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  const ping = async (w = win) => JSON.parse(await w.eval(`${API} ? JSON.stringify(${API}.ping()) : "null"`, 10000));
  const openWindow = async () => {
    const exe = find(); if (!exe) throw new Error("Nie ma na tym laptopie Chrome ani Edge");
    const w = await open({ exe, profile });
    await w.onEveryPage("window.__DDF_TLO = 1");
    void w.exited.then((x) => { if (win === w) { win = null; void lost(`Chrome się zamknął${x?.code != null ? ` (kod ${x.code})` : ""}`); } });
    return w;
  };
  const closeWindow = async (limit) => { const w = win; win = null; if (w) await w.close(limit); };
  const load = async () => { misses = blankSince = stuckSince = 0; await win.goto(`${base}/`); };

  // Okno padło albo zostało uznane za zepsute: następna próba po coraz dłuższej przerwie
  const lost = async (why) => {
    if (!on || closing) return;
    const t = now(); if (!downAt) downAt = t;
    if (goodSince && t - goodSince > T.calm) { tries = 0; starts = []; }
    goodSince = 0; error = why; phase = "waiting"; starts = starts.filter((x) => t - x < 60 * MIN);
    const wait = T.after[Math.min(tries++, T.after.length - 1)];
    log(`skaner w tle: ${why} — uruchomię ponownie za ${Math.round(wait / 1000)} s`);
    if (!told && (starts.length >= 3 || tries > 3)) { told = true; void notify(`🔴 **Skaner w tle nie chce działać** (${why}). Próbuję dalej sam, najrzadziej co ${Math.round(T.after.at(-1) / MIN)} min. Możesz też otworzyć na laptopie http://localhost:${port} i kliknąć „Skanuj w tej karcie”.`).catch(() => {}); }
    clearTimeout(timer); timer = setTimeout(() => void alone(boot), wait); timer.unref?.();
  };
  const boot = async () => {
    if (!on || closing || win) return;
    phase = "starting"; starts.push(now());
    try { win = await openWindow(); await load(); phase = "on"; log("skaner w tle: ukryte okno otwarte"); }
    catch (e) { await closeWindow(5000); await lost(e.message); }
  };
  const restart = async (why) => { await closeWindow(8000); await lost(why); };

  // Co 30 s: czy strona żyje, czy skanuje, gdy ma skanować, i czy coś robi
  const check = async () => {
    if (!on || closing || !win) return;
    const w = win, t = now(); let p;
    if (checkedAt && t - checkedAt > Math.max(3 * tickMs, 2 * MIN)) { awakeAt = t; misses = blankSince = stuckSince = 0; } // laptop spał: okno razem z nim, więc dopiero teraz liczymy, czy coś robi
    checkedAt = t;
    try { p = await ping(); } catch (e) {
      if (win !== w) return; // zamknęło się w trakcie pytania — zajął się tym lost()
      if (w.crashed?.()) return restart("strona skanera padła");
      if (++misses >= 3) return restart(`okno nie odpowiada (${e.message})`);
      return;
    }
    misses = 0; last = p ? { ...p, at: t } : last;
    if (!p) { blankSince ||= t; if (t - blankSince > T.load) return restart("strona skanera się nie uruchomiła (brak internetu albo zły plik)"); return; } // także wtedy, gdy strona sama się odświeża na nową wersję
    blankSince = 0;
    if (p.running && t - Math.max(p.activityAt || t, awakeAt) > T.idle) return restart("skaner nic nie robi od kwadransa");
    if (p.autorun && !p.running && !p.starting && !p.closing && !p.waiting) { stuckSince ||= t; if (t - stuckSince > 3 * MIN) return restart("skaner nie wznowił pracy"); } else stuckSince = 0;
    if (!goodSince) goodSince = t;
    error = null;
    if (downAt && p.running) { if (told) void notify(`🟢 **Skaner w tle znowu działa** (przerwa ${Math.max(1, Math.round((t - downAt) / MIN))} min).`).catch(() => {}); told = false; downAt = 0; }
  };
  let checking = false; // powolne sprawdzenie nie nakłada się na następne i nie blokuje przycisków dłużej niż jedno pytanie
  const tick = () => { if (checking || !on) return Promise.resolve(); checking = true; return alone(check).finally(() => { checking = false; }); };
  const beat = tickMs > 0 ? setInterval(() => void tick(), tickMs) : null; beat?.unref?.();

  // Skasowanie profilu z kluczami. Windows trzyma pliki jeszcze chwilę po zamknięciu Chrome, stąd powtórki; gdy się nie uda, następna próba jest przy starcie serwera.
  const forget = async () => { try { await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); return true; } catch (e) { log(`skaner w tle: nie skasowałem starego profilu — ${e.message}`); return false; } };
  // Pamięć prosto z profilu, bez uruchamiania skanera — gdy okno zawisło i samo jej nie odda
  const readProfile = async () => {
    const w = await openWindow();
    try { await w.goto(`${base}/api/tlo/pusta`); return cleanMemory(JSON.parse(await w.eval("JSON.stringify(Object.fromEntries(Object.entries(localStorage)))", 30000))); } finally { await w.close(8000); }
  };

  return {
    status: () => ({ on, left, since, phase, error, chrome: Boolean(find()), restarts: starts.length, app: last?.app || null, running: phase === "on" && last?.running === true, stopped: phase === "on" && Boolean(last) && !last.autorun && !last.running }),
    isOn: () => on,
    // Karta oddała pamięć → ukryte okno. Zwraca { ok } dopiero, gdy skaner w tle naprawdę skanuje.
    start: (raw) => alone(async () => {
      if (on) return { ok: false, error: "Skaner już działa w tle." };
      const memory = cleanMemory(raw); if (!memory) return { ok: false, error: "Karta nie oddała poprawnej pamięci skanera." };
      if (scanner.holder()) return { ok: false, error: "Skanowanie w karcie jeszcze się nie zakończyło." };
      scanner.reserve("tlo"); phase = "starting"; error = null; last = null; tries = 0; starts = []; told = false; downAt = 0; goodSince = 0;
      try {
        await forget(); left = false; const w = win = await openWindow(); await w.goto(`${base}/api/tlo/pusta`); await w.eval("localStorage.clear(); 1");
        for (const [k, v] of Object.entries({ ...memory, ddf_autorun: "1" })) await w.eval(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)}); 1`, 30000);
        const back = JSON.parse(await w.eval("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k).length])))")); // sprawdzenie bez drugiego przesyłania całości
        if (Object.entries(memory).some(([k, v]) => k !== "ddf_autorun" && back[k] !== v.length)) throw new Error("pamięć nie przeniosła się w całości");
        await load(); let page = null;
        const ok = await until(async () => { if (win !== w) throw new Error(w.gone?.() || "Chrome się zamknął"); page = await ping(w).catch(() => page); return page?.running && scanner.holder()?.kind === "tlo"; }, T.start);
        if (!ok) throw new Error(page ? `skanowanie nie ruszyło${page.said ? `: ${page.said}` : ""}` : "strona skanera się nie uruchomiła (brak internetu?)");
        on = true; since = now(); if (!save()) { on = false; throw new Error("nie da się zapisać ustawienia na dysku"); }
        phase = "on"; goodSince = now(); last = { ...page, at: now() }; log("skaner w tle: włączony"); return { ok: true };
      } catch (e) {
        on = false; since = null; await closeWindow(5000); await forget(); scanner.reserve(null); phase = "off"; error = e.message; log(`skaner w tle: nie udało się włączyć — ${e.message}`);
        return { ok: false, error: `Nie udało się: ${e.message}.` };
      }
    }),
    // Powrót do karty: okno kończy pracę i oddaje pamięć. Profil znika dopiero, gdy karta potwierdzi, że ją ma (received).
    stop: () => alone(async () => {
      if (!on && left) { try { const memory = await readProfile(); if (memory) return { ok: true, memory }; } catch (e) { error = e.message; } return { ok: false, error: `Nie udało się odczytać pamięci ukrytego okna${error ? ` (${error})` : ""}.` }; }
      if (!on) return { ok: false, error: "Skaner nie działa w tle." };
      clearTimeout(timer); let memory = null; const w = win;
      if (w) { try { memory = cleanMemory(JSON.parse(await w.eval(`${API}.give()`, T.give))); } catch (e) { log(`skaner w tle: okno nie oddało pamięci (${e.message}) — czytam ją z profilu`); } }
      closing = true;
      try {
        await closeWindow(10000);
        if (!memory) { try { memory = await readProfile(); if (memory) memory.ddf_autorun = "1"; } catch (e) { error = e.message; } }
        if (!memory) { log("skaner w tle: nie udało się odczytać pamięci — zostaje włączony"); return { ok: false, error: `Nie udało się odczytać pamięci ukrytego okna${error ? ` (${error})` : ""}. Skaner w tle rusza dalej.` }; }
        on = false; left = true; since = null; save(); scanner.reserve(null); phase = "off"; error = null; last = null; log("skaner w tle: wyłączony, pamięć oddana karcie"); return { ok: true, memory };
      } finally { closing = false; if (on) { phase = "waiting"; timer = setTimeout(() => void alone(boot), T.after[0]); timer.unref?.(); } }
    }),
    received: () => alone(async () => { if (on || !left) return { ok: !on }; await forget(); left = false; save(); return { ok: true }; }),
    // Karta nie dała rady wczytać oddanej pamięci: ukryte okno ma ją dalej w profilu
    undo: () => alone(async () => { if (on) return { ok: true }; if (!left) return { ok: false, error: "Nie ma już pamięci ukrytego okna." }; on = true; left = false; since = now(); save(); scanner.reserve("tlo"); tries = 0; await boot(); return { ok: true }; }),
    // v6.77: ustawienia i notatki — odczyt (bez data) i zmiana z karty; ukryte okno bierze je po bieżącym przeglądzie. how: "same" | "now" | "later"
    settings: (data = null) => alone(async () => {
      if (!on || !win) return { ok: false, error: on ? "Ukryte okno właśnie się uruchamia." : "Skaner nie działa w tle." };
      const clean = data && cleanMemory(data); if (data && !clean) return { ok: false, error: "Niepoprawne ustawienia." };
      try { const r = await win.eval(`${API}.settings(${clean ? JSON.stringify(JSON.stringify(clean)) : "null"})`, 10000); return clean ? { ok: true, how: r } : { ok: true, data: JSON.parse(r) }; }
      catch (e) { return { ok: false, error: `Ukryte okno nie odpowiada (${e.message}).` }; }
    }),
    // v6.95: „Wyczyść kolejkę” z podglądu; pamięć widzianych ogłoszeń i wycen zostaje. n = ile ofert usunięto, left = ile zostało, bo skaner właśnie je ocenia
    clear: () => alone(async () => {
      if (!on || !win) return { ok: false, error: on ? "Ukryte okno właśnie się uruchamia. Spróbuj za chwilę." : "Skaner nie działa w tle." };
      try { const r = await win.eval(`${API}.clear ? ${API}.clear() : null`, 10000); return r ? { ok: true, n: r.n, left: r.left } : { ok: false, error: "Ukryte okno ma jeszcze poprzednią wersję. Spróbuj za kilka minut." }; }
      catch (e) { return { ok: false, error: `Ukryte okno nie odpowiada (${e.message}).` }; }
    }),
    // Start i STOP skanowania w ukrytym oknie; okno zostaje otwarte
    run: (go) => alone(async () => {
      if (!on || !win) return { ok: false, error: on ? "Ukryte okno właśnie się uruchamia. Spróbuj za chwilę." : "Skaner nie działa w tle." };
      try { await win.eval(`${API}.${go ? "start" : "stop"}()`, 10000); const ok = await until(async () => { last = { ...(await ping()), at: now() }; return go ? last.running : !last.running && !last.closing; }, 60000); return ok ? { ok: true } : { ok: false, error: go ? `Skanowanie nie ruszyło${last?.said ? `: ${last.said}` : "."}` : "Skaner jeszcze kończy zaczęty krok." }; }
      catch (e) { return { ok: false, error: `Ukryte okno nie odpowiada (${e.message}).` }; }
    }),
    // Start serwera: okno wstaje po chwili, gdy serwer już odpowiada. Wyłączone, a profil jest = resztka po przerwanym przenoszeniu; są w niej klucze, więc znika.
    resume() {
      if (!on) { if (!left && fs.existsSync(profile)) void alone(forget); return false; }
      phase = "starting"; downAt = now(); timer = setTimeout(() => void alone(boot), T.after[0] / 2); timer.unref?.(); return true;
    },
    // Przed wyjściem serwera (aktualizacja, wyłączenie): skaner oddaje zaczęte oferty do kolejki, a Chrome zapisuje pamięć na dysk
    async shutdown(limit = 20000) {
      closing = true; clearTimeout(timer); if (beat) clearInterval(beat); const w = win; if (!w) return;
      const t0 = Date.now(); try { await w.eval(`${API} && ${API}.pause()`, Math.min(12000, limit)); } catch (e) { log(`skaner w tle: okno nie zdążyło zapisać stanu (${e.message})`); }
      await closeWindow(Math.max(3000, limit - (Date.now() - t0)));
    },
    check: tick, idle: () => chain,
  };
}
