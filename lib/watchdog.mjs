// v6.44 (prośba właściciela): powiadomienia o przerwach w pracy skanera — bez zewnętrznych usług.
// • Raport po powrocie: serwer co minutę zapisuje „żyję” (data/watchdog.json). Po starcie (laptop był wyłączony /
//   serwer zatrzymany) albo po wybudzeniu (przerwa między tyknięciami) wysyła: „Skaner nie działał od … do … (czas)”.
//   Wyłączony laptop niczego nie wyśle w chwili wyłączenia — raport przychodzi, gdy laptop wróci.
// • „Skaner stoi”: karta skanera co 2 min wysyła znak życia (/api/heartbeat). Gdy skaner jest włączony, a znaku życia
//   albo aktywności nie ma od 30 min (karta zamknięta, zawieszona, brak internetu) — powiadomienie; po wznowieniu — „działa znowu”.
// • Przy zwykłym zamykaniu (Ctrl+C, zamknięcie Windowsa — o ile Windows da na to czas) — próba wysłania „serwer się wyłącza”.
// Wiadomości idą przez bota Discord (kanał problemów), a gdy bot jest wyłączony — na webhook problemów zapamiętany ze skanera.
// Niewysłane czekają w kolejce (ponawiane co minutę, najwyżej 24 h).
import fs from "node:fs";
import path from "node:path";

export const DOWN_AFTER_MS = 5 * 60 * 1000;     // krótsze przerwy (restart po aktualizacji) bez powiadomienia
export const STALE_AFTER_MS = 30 * 60 * 1000;   // skaner włączony, a od 30 min bez znaku życia / aktywności
const QUEUE_MAX_AGE_MS = 24 * 3600 * 1000;
const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export const fmtTime = (t) => new Date(t).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const fmtDur = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h < 48 ? `${h} h${r ? ` ${r} min` : ""}` : `${Math.round(h / 24)} dni`;
};

export function createWatchdog({ dataDir, log = () => {}, getBot = async () => null, fetchImpl = (...a) => fetch(...a), now = Date.now, inBackground = () => false } = {}) {
  const file = path.join(dataDir, "watchdog.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  st = { aliveAt: st.aliveAt || 0, hb: st.hb || null, stale: st.stale || null, queue: Array.isArray(st.queue) ? st.queue : [], webhook: st.webhook || null };
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify(st)); fs.renameSync(file + ".nowy", file); } catch (e) { log(`watchdog: zapis — ${e.message}`); } };

  const deliver = async (content) => {
    const bot = await getBot().catch(() => null);
    const s = bot?.status?.();
    if (s?.on && s.connected) {
      const [, out] = await bot.bridge({ action: "publish", category: "status", payload: { content } });
      if (out?.ok) return true;
    }
    if (st.webhook?.url && WEBHOOK_RE.test(st.webhook.url)) {
      const u = st.webhook.url + (st.webhook.thread ? `?thread_id=${encodeURIComponent(st.webhook.thread)}` : "");
      const r = await fetchImpl(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10000) });
      if (r.ok) return true;
    }
    return false;
  };
  const flush = async () => {
    const keep = [];
    for (const m of st.queue) {
      if (now() - m.at > QUEUE_MAX_AGE_MS) continue;
      let ok = false;
      try { ok = await deliver(m.content); } catch {}
      if (!ok) keep.push(m);
    }
    const changed = keep.length !== st.queue.length;
    st.queue = keep;
    if (changed) save();
  };
  const notify = (text) => {
    log(`watchdog: ${text.replace(/\*\*/g, "")}`);
    st.queue.push({ at: now(), content: `${text}`.slice(0, 1900) });
    save();
    return flush();
  };
  const downNotice = (from, to, why) => notify(`🔴 **DirtDealFinder — skaner nie działał** od ${fmtTime(from)} do ${fmtTime(to)} (${fmtDur(to - from)}) — ${why}. Teraz działa znowu.`);

  // Wywoływane co minutę
  const tick = async () => {
    const t = now();
    if (st.aliveAt && t - st.aliveAt > DOWN_AFTER_MS) {
      // przerwa w pracy samego serwera: start po wyłączeniu albo wybudzenie po uśpieniu
      await downNotice(st.aliveAt, t, "laptop był wyłączony, uśpiony albo serwer zatrzymany");
      if (st.hb) { st.hb.at = t; st.hb.activityAt = t; } // karta po przerwie dostaje czas na wznowienie, bez fałszywego „skaner stoi”
      st.stale = null;
    }
    st.aliveAt = t;
    const hb = st.hb;
    if (hb?.running && !st.stale) {
      const lastHb = hb.at || 0, lastAct = hb.activityAt || lastHb;
      if (t - lastHb > STALE_AFTER_MS || t - lastAct > STALE_AFTER_MS) {
        st.stale = { since: Math.min(lastHb, lastAct) };
        await notify(`🔴 **DirtDealFinder — skaner stoi** od ${fmtTime(st.stale.since)} — ${inBackground() ? "okno w tle zawisło albo laptop nie ma internetu. Program sam próbuje je uruchomić; jeśli to nie pomoże, uruchom laptop ponownie." : "karta skanera jest zamknięta, zawieszona albo bez internetu (serwer na laptopie działa). Otwórz kartę http://localhost:8069 albo ją odśwież."}`);
      }
    }
    save();
    await flush();
  };

  // Znak życia z karty skanera
  const heartbeat = async (body = {}) => {
    const t = now();
    const running = body.running === true, okno = typeof body.okno === "string" ? body.okno.slice(0, 64) : null, profil = typeof body.profil === "string" ? body.profil.slice(0, 64) : null;
    // v6.75: „zatrzymany” liczy się tylko od okna, które skanowało, albo od karty tej samej przeglądarki (ktoś kliknął STOP). Podgląd otwarty gdzie indziej po zamknięciu
    // skanera wyłączałby powiadomienie „skaner stoi”.
    if (!running && st.hb?.running && okno && st.hb.okno && okno !== st.hb.okno && !(profil && profil === st.hb.profil)) return { ok: true, ignored: true };
    const activityAt = Number.isFinite(body.activityAt) && body.activityAt > 0 ? Math.min(body.activityAt, t) : t;
    if (typeof body.webhook === "string" && WEBHOOK_RE.test(body.webhook)) st.webhook = { url: body.webhook, thread: /^\d{5,25}$/.test(body.thread || "") ? body.thread : "" };
    else if (body.webhook === "") st.webhook = null;
    st.hb = { running, at: t, activityAt, okno, profil };
    if (st.stale && (!running || t - activityAt < STALE_AFTER_MS)) {
      const since = st.stale.since;
      st.stale = null;
      if (running) await notify(`🟢 **DirtDealFinder — skaner znowu działa** (przerwa od ${fmtTime(since)}, ${fmtDur(t - since)}).`);
    }
    save();
    return { ok: true };
  };

  const shutdown = async (why) => {
    st.aliveAt = now(); save();
    try { await Promise.race([deliver(`⚠️ **DirtDealFinder — serwer skanera się wyłącza** (${why}). Po ponownym uruchomieniu przyjdzie raport, jak długo nie działał.`), new Promise(r => setTimeout(r, 3000))]); } catch {}
  };

  return { tick, heartbeat, shutdown, notify, state: () => st };
}
