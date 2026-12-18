// v6.46 (prośba z Discorda, Krvxxx): dzienne statystyki skanera na Discordzie.
// • Kanał „statystyki dnia”: jeden embed na każdy dzień, edytowany na bieżąco (co najwyżej co ~20 s); następnego dnia
//   powstaje nowa wiadomość, poprzednie zostają.
// • Kanały-liczniki: nazwa kanału pokazuje licznik dnia („🔍 Sprawdzono dziś: 123”, „🔥 Okazje dziś: 4”).
//   Discord pozwala zmienić nazwę kanału ok. 2 razy na 10 min — zmieniamy najwyżej co 10 min (najlepiej kanał głosowy).
// Kanały ustawia komenda /ustaw kanal. Liczniki liczy karta skanera (akcja „stats”); stan w data/discord-statystyki.json.
import fs from "node:fs";
import path from "node:path";

export const STAT_KINDS = { stats: "statystyki dnia", checked: "licznik: sprawdzone rowery", deals: "licznik: wysłane okazje" };
export const RENAME_EVERY_MS = 10 * 60 * 1000;
const EDIT_EVERY_MS = 20 * 1000;
const SNOWFLAKE = /^\d{17,20}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEYS = ["nowe", "ocenione", "okazje", "granica", "niepewne", "odrzucone"];

const plDate = (day) => { const [y, m, d] = day.split("-"); return `${d}.${m}.${y}`; };
const plTime = (t) => new Date(t).toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });
export const counterName = (kind, n) => kind === "checked" ? `🔍 Sprawdzono dziś: ${n}` : `🔥 Okazje dziś: ${n}`;
export function statsEmbed(day, c, at) {
  const f = (name, v) => ({ name, value: String(v ?? 0), inline: true });
  return {
    title: `📊 Statystyki dnia — ${plDate(day)}`,
    color: 0x3b82f6,
    fields: [f("🆕 Nowe ogłoszenia", c.nowe), f("🔍 Sprawdzone", c.ocenione), f("🔥 Okazje", c.okazje),
      f("🤏 Na granicy", c.granica), f("❓ Niepewne", c.niepewne), f("❌ Odrzucone", c.odrzucone)],
    footer: { text: `Bike Finder 69 • aktualizacja ${plTime(at)}` },
  };
}

export function createStats({ dataDir, rest, log = () => {}, now = Date.now }) {
  const file = path.join(dataDir, "discord-statystyki.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  st = { channels: st.channels || {}, days: st.days || {}, renamed: st.renamed || {}, today: st.today || null, editedAt: st.editedAt || {} };
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify(st)); fs.renameSync(file + ".nowy", file); } catch (e) { log(`statystyki: zapis — ${e.message}`); } };
  let busy = false;

  const pushEmbed = async (day, force = false) => {
    const ch = st.channels.stats;
    const d = st.days[day];
    if (!ch || !d) return;
    if (!force && d.msgChannel === ch && d.sentAt && now() - (st.editedAt[day] || 0) < EDIT_EVERY_MS) return;
    if (d.sentHash === JSON.stringify(d.counts) && d.msgChannel === ch && !force) return;
    const body = { embeds: [statsEmbed(day, d.counts, now())], allowed_mentions: { parse: [] } };
    let r;
    if (d.msgId && d.msgChannel === ch) {
      r = await rest("PATCH", `/channels/${ch}/messages/${d.msgId}`, body);
      if (r.status === 404) { d.msgId = null; } // wiadomość usunięta — wyślemy nową
    }
    if (!d.msgId || d.msgChannel !== ch) {
      r = await rest("POST", `/channels/${ch}/messages`, body);
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (j?.id) { d.msgId = j.id; d.msgChannel = ch; }
    }
    if (r?.ok) { d.sentHash = JSON.stringify(d.counts); d.sentAt = now(); st.editedAt[day] = now(); }
    else log(`statystyki: Discord HTTP ${r?.status} przy wiadomości dnia`);
  };
  const renameCounters = async () => {
    const c = st.today ? st.days[st.today]?.counts : null;
    if (!c) return;
    for (const kind of ["checked", "deals"]) {
      const ch = st.channels[kind];
      if (!ch) continue;
      const name = counterName(kind, kind === "checked" ? c.ocenione || 0 : c.okazje || 0);
      const last = st.renamed[kind] || {};
      if (last.name === name && last.ch === ch) continue;
      if (last.ch === ch && now() - (last.at || 0) < RENAME_EVERY_MS) continue;
      const r = await rest("PATCH", `/channels/${ch}`, { name });
      if (r.ok) st.renamed[kind] = { name, ch, at: now() };
      else { st.renamed[kind] = { ...last, ch, at: now() }; log(`statystyki: zmiana nazwy kanału — Discord HTTP ${r.status}${r.status === 403 ? " (bot potrzebuje uprawnienia „Zarządzanie kanałami”)" : ""}`); }
    }
  };
  const flush = async (force = false) => {
    if (busy) return;
    busy = true;
    try {
      if (st.today) await pushEmbed(st.today, force);
      await renameCounters();
      save();
    } catch (e) { log(`statystyki: ${e?.message || e}`); } finally { busy = false; }
  };

  return {
    // Liczniki z karty skanera: { days: { "2026-12-18": {…}, … }, today }
    async update(body) {
      const days = body?.days && typeof body.days === "object" ? body.days : {};
      for (const [day, raw] of Object.entries(days)) {
        if (!DAY.test(day) || !raw || typeof raw !== "object") continue;
        const counts = Object.fromEntries(KEYS.map(k => [k, Math.max(0, Math.min(1e7, Math.round(Number(raw[k]) || 0)))]));
        const d = st.days[day] || (st.days[day] = {});
        d.counts = counts;
        // wczorajszy dzień — ostatnia aktualizacja jego wiadomości (nowe dane po północy)
        if (DAY.test(body.today || "") && day !== body.today && d.sentHash !== JSON.stringify(counts)) await pushEmbed(day, true).catch(() => {});
      }
      if (DAY.test(body?.today || "")) st.today = body.today;
      for (const k of Object.keys(st.days).sort().slice(0, -60)) delete st.days[k];
      await flush();
      return { ok: true };
    },
    async setChannel(kind, channelId) {
      if (!Object.hasOwn(STAT_KINDS, kind) || !SNOWFLAKE.test(channelId || "")) return false;
      st.channels[kind] = channelId;
      if (kind !== "stats") delete st.renamed[kind];
      save();
      await flush(true);
      return true;
    },
    tick: () => flush(),
    state: () => st,
  };
}
