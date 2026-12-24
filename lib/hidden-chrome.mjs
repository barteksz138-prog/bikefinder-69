// v6.76 (skaner w tle, krok 3 z planu): ukryte okno Chrome uruchamiane i sterowane przez serwer na laptopie.
// Sterowanie idzie rurą między programami (--remote-debugging-pipe), a nie portem: przez otwarty port każdy inny program na laptopie mógłby odczytać klucze z pamięci skanera.
// Gdy serwer padnie, rura się urywa i Chrome sam się zamyka, więc nie zostaje okno bez opieki.
// Pamięć okna leży we własnym profilu, poza folderem bikefinder (ktoś mógłby ten folder skopiować razem z kluczami).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Chrome, a gdy go nie ma — Edge (ten sam silnik, jest w każdym Windowsie). DDF_CHROME = własna ścieżka.
export function findChrome({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  if (env.DDF_CHROME) return exists(env.DDF_CHROME) ? env.DDF_CHROME : null;
  if (platform !== "win32") return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((f) => exists(f)) || null;
  const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
  return [...roots.map((r) => path.win32.join(r, "Google", "Chrome", "Application", "chrome.exe")), ...roots.map((r) => path.win32.join(r, "Microsoft", "Edge", "Application", "msedge.exe"))].find((f) => exists(f)) || null;
}
export const profileDir = (env = process.env) => env.DDF_OKNO_DIR || (env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "DirtDealFinder", "okno") : path.join(os.homedir(), ".dirtdealfinder", "okno"));

const FLAGS = [
  "--headless=new", "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--noerrdialogs", "--hide-crash-restore-bubble", "--mute-audio",
  "--disable-extensions", "--disable-sync", "--disable-component-update", "--disable-background-networking", "--disable-gpu", "--disk-cache-size=50000000", "--window-size=1300,900",
  // bez spowalniania zegarów: w zwykłej karcie w tle Chrome budzi je nawet raz na minutę
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
];

// Otwiera Chrome z jedną kartą. Zwraca obiekt okna; każde polecenie ma limit czasu, a po zamknięciu Chrome wszystkie czekające kończą się błędem.
export async function openChrome({ exe, profile, args = (process.env.DDF_CHROME_ARGS || "").split(" ").filter(Boolean), spawnImpl = spawn, startMs = 30000 }) {
  fs.mkdirSync(profile, { recursive: true });
  const { NODE_OPTIONS, ...env } = process.env;
  const p = spawnImpl(exe, [...FLAGS, ...args, `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true, env });
  const waiting = new Map(), t0 = Date.now(); let seq = 0, parts = [], tail = "", gone = null, session = null, crashed = false;
  const end = (why) => { if (gone) return; gone = why; for (const w of waiting.values()) w.no(new Error(why)); waiting.clear(); };
  const exited = new Promise((ok) => {
    p.on("error", (e) => { end(`nie da się uruchomić Chrome (${e.code || e.message})`); ok({ code: null, error: e.message, ms: Date.now() - t0 }); });
    p.on("exit", (code, signal) => { end("Chrome się zamknął"); ok({ code, signal, ms: Date.now() - t0 }); });
  });
  for (const s of p.stdio) s?.on("error", () => {}); // urwana rura: to samo mówi zdarzenie exit
  p.stdio[2]?.on("data", (d) => { tail = (tail + d).slice(-2000); });
  p.stdio[4]?.on("data", (d) => {
    for (let at = 0; at < d.length;) {
      const cut = d.indexOf(0, at);
      if (cut < 0) { parts.push(d.subarray(at)); break; }
      parts.push(d.subarray(at, cut)); at = cut + 1;
      let m; try { m = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { m = {}; } parts = [];
      const w = m.id && waiting.get(m.id);
      if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message || "błąd Chrome")) : w.ok(m.result); }
      else if (m.method === "Inspector.targetCrashed" || (m.method === "Target.detachedFromTarget" && m.params?.sessionId === session)) { crashed = true; for (const x of waiting.values()) x.no(new Error("karta w ukrytym oknie padła")); waiting.clear(); }
      else if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: false }).catch(() => {}); // nikt go nie kliknie, a strona stoi
    }
  });
  const send = (method, params = {}, { ms = 15000, whole = false } = {}) => new Promise((ok, no) => {
    if (gone) return no(new Error(gone));
    const id = ++seq, timer = setTimeout(() => { waiting.delete(id); no(new Error(`Chrome nie odpowiada (${method})`)); }, ms);
    const done = (f) => (x) => { clearTimeout(timer); f(x); };
    waiting.set(id, { ok: done(ok), no: done(no) });
    p.stdio[3].write(`${JSON.stringify({ id, method, params, ...(session && !whole ? { sessionId: session } : {}) })}\0`, (e) => { if (e && waiting.has(id)) { waiting.delete(id); done(no)(new Error("rura do Chrome zerwana")); } });
  });
  const win = {
    pid: p.pid, exited, startedAt: t0, crashed: () => crashed, gone: () => gone, tail: () => tail,
    // Wartość wyrażenia ze strony (może być Promise); błąd ze strony = wyjątek tutaj
    async eval(expression, ms = 15000) {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, { ms });
      if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "błąd na stronie").split("\n")[0].slice(0, 300));
      return r.result?.value;
    },
    async goto(url, ms = 30000) { const r = await send("Page.navigate", { url }, { ms }); if (r.errorText) throw new Error(`strona się nie otworzyła (${r.errorText})`); },
    onEveryPage: (source) => send("Page.addScriptToEvaluateOnNewDocument", { source }),
    // Zwykłe zamknięcie zapisuje pamięć strony na dysk. Zabity Chrome gubi ostatnie zmiany (zapisuje je rzadko), dlatego siła dopiero po czasie.
    async close(ms = 10000) {
      if (gone) return;
      void send("Browser.close", {}, { ms, whole: true }).catch(() => {});
      let timer; await Promise.race([exited, new Promise((r) => { timer = setTimeout(r, ms); })]); clearTimeout(timer);
      if (!gone) { try { p.kill("SIGKILL"); } catch {} await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]); }
    },
  };
  try {
    const { targetInfos } = await send("Target.getTargets", {}, { ms: startMs });
    const targetId = targetInfos.find((x) => x.type === "page")?.targetId || (await send("Target.createTarget", { url: "about:blank" })).targetId;
    session = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
    for (const d of ["Page", "Runtime", "Inspector"]) await send(`${d}.enable`);
    return win;
  } catch (e) { await win.close(2000); throw new Error(`${e.message}${tail ? ` — ${tail.trim().split("\n").at(-1).slice(0, 200)}` : ""}`); }
}
