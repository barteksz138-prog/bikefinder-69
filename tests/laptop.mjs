// v6.75: cały „laptop” w folderze tymczasowym — prawdziwy server.mjs i lib/ w osobnym procesie, strona z testowej kompilacji (bez internetu),
// a zamiast api/*.js atrapy, które pytają test o odpowiedź (te same „światy” co w harness.mjs). Do sprawdzania rzeczy między oknami, serwerem i przeglądarką.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiReply, chromePath, getBrowser, newState, pageApi, pageHtml, scrapeReply, testCfg } from "./harness.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FAKE = (name) => `export default async (req, res) => {
  const r = await fetch(process.env.DDF_TEST_CTL + "/${name}", { method: "POST", body: JSON.stringify({ url: req.query?.url || null, body: req.body || null }) }), j = await r.json();
  for (const [k, v] of Object.entries(j.headers || {})) res.setHeader(k, v);
  return j.json !== undefined ? res.status(j.status || 200).json(j.json) : res.status(j.status || 200).send(j.body || "");
};`;
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export async function openLaptop({ world, test = {}, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-laptop-")), port = await freePort(), st = newState(); let proc = null, out = "";
  fs.copyFileSync(path.join(ROOT, "server.mjs"), path.join(dir, "server.mjs")); fs.cpSync(path.join(ROOT, "lib"), path.join(dir, "lib"), { recursive: true });
  for (const d of ["public", "api"]) fs.mkdirSync(path.join(dir, d)); for (const n of ["scrape", "gemini", "discord"]) fs.writeFileSync(path.join(dir, "api", `${n}.js`), FAKE(n));
  const setPage = (t = test, edit = (x) => x) => fs.writeFileSync(path.join(dir, "public", "index.html"), edit(pageHtml(t))); setPage();
  const ctl = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c; const { url, body } = JSON.parse(raw || "{}"); let r;
    try {
      if (req.url === "/scrape") r = await scrapeReply(world, st, decodeURIComponent(url));
      else if (req.url === "/gemini") r = await aiReply(world, st, body);
      else { st.discord.push(body); r = { json: world.discord ? await world.discord(body, st) : { ok: true, status: 204, retryAfter: null, error: null } }; }
    } catch (e) { r = { status: 500, json: { error: String(e?.message || e) } }; }
    res.end(JSON.stringify(r));
  }); await new Promise((ok) => ctl.listen(0, "127.0.0.1", ok));
  // v6.84: „internet” laptopa — gniazdo, o które pyta /api/siec; lap.internet(false) go zamyka
  const netPort = await freePort(); let netSrv = null;
  const internet = async (on) => { if (on === Boolean(netSrv)) return; if (on) { netSrv = net.createServer((s) => s.destroy()); await new Promise((ok) => netSrv.listen(netPort, "127.0.0.1", ok)); } else { const s = netSrv; netSrv = null; await new Promise((ok) => s.close(ok)); } }; await internet(true);
  const base = `http://localhost:${port}`, wait = async (fn, ms = 15000, label = "warunek") => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { const x = await Promise.resolve().then(fn).catch(() => null); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`czekam na: ${label}\n${out.slice(-1500)}`); };
  const lap = {
    dir, port, base, st, wait, setPage, internet, online: () => Boolean(netSrv),
    env, get proc() { return proc; }, out: () => out, file: (...p) => path.join(dir, ...p),
    async start() {
      proc = spawn(process.execPath, ["server.mjs"], { cwd: dir, env: { ...process.env, DDF_PORT: String(port), DDF_DATA_DIR: "", DDF_LOG_DIR: "", DDF_NO_UPDATE: "1", DDF_TEST_CTL: `http://127.0.0.1:${ctl.address().port}`,
        DDF_CHROME: chromePath(), DDF_CHROME_ARGS: "--no-sandbox", DDF_OKNO_DIR: path.join(dir, "okno"), DDF_NET_HOSTS: `127.0.0.1:${netPort}`, ...env }, stdio: ["ignore", "pipe", "pipe"] });
      const p = proc; for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; }); p.on("exit", () => { if (proc === p) proc = null; });
      await wait(async () => (await fetch(`${base}/api/version`)).ok, 15000, "start serwera"); return lap;
    },
    async stop(signal = "SIGKILL") { const p = proc; if (!p) return; const gone = new Promise((r) => p.on("exit", r)); p.kill(signal); await gone; },
    get: async (p) => (await fetch(base + p)).json(),
    post: async (p, body) => (await fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(body) })).json(),
    // Karta skanera w zwykłej przeglądarce (ctx = osobny profil). keep = nie wpisuj ustawień
    async tab({ ctx, cfg = {}, ls = {}, keep = false } = {}) {
      const c = ctx || await (await getBrowser()).newContext({ viewport: { width: 1300, height: 900 } }), page = await c.newPage(); page.on("pageerror", (e) => { st.errors.push(e.message); console.log("PAGEERROR", e.message); });
      if (!keep) await page.addInitScript(({ c, extra }) => { if (sessionStorage.getItem("__init")) return; sessionStorage.setItem("__init", "1"); localStorage.clear(); localStorage.setItem("ddf_cfg", JSON.stringify(c)); for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); }, { c: testCfg(cfg), extra: ls });
      await page.goto(base + "/"); await page.waitForTimeout(300); return pageApi({ page, st, ctx: c });
    },
    // Procesy ukrytego Chrome tego laptopa (po folderze profilu)
    chromes: () => fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d)).filter((d) => { try { const a = fs.readFileSync(`/proc/${d}/cmdline`, "utf8"); return a.includes(path.join(dir, "okno")) && !a.includes("--type="); } catch { return false; } }).map(Number),
    async close() { await lap.stop(); await wait(() => !lap.chromes().length, 8000, "zamknięcie ukrytego Chrome").catch(() => {}); await internet(false); await new Promise((r) => ctl.close(r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
  return lap.start();
}
