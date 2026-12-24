// Losowy rynek do sprawdzania monitora OLX (używa go t_market.mjs). Wymyślone rowery znikają, wracają, tanieją, wygasają i są wystawiane od nowa, a w tle psuje się sieć,
// dysk i serwer. Na końcu to, co zapisał monitor, porównuję z tym, co naprawdę się stało. Ziarno (seed) daje zawsze ten sam przebieg.
// Ręcznie, wiele rynków naraz: node tests/market-sim.mjs 1 100
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMarket } from "../lib/market.mjs";

const DAY = 864e5, HOUR = 36e5, T0 = Date.parse("2026-12-24T08:00:00+01:00"), iso = (t) => new Date(t).toISOString();
const random = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const MODELS = ["Canyon Spectral", "Trek Slash", "Giant Reign", "Scott Genius", "Cube Stereo", "Specialized Enduro", "Santa Cruz Nomad", "Radon Slide", "YT Capra", "Kona Process"];
const FS = ["openSync", "writeFileSync", "fsyncSync", "renameSync", "copyFileSync"];

export async function randomMarket(seed, { days = 45, start = 120 } = {}) {
  const R = random(seed), pick = (a) => a[Math.floor(R() * a.length)], ads = new Map(), bikes = []; let t = T0, id = 1000, users = 1;
  const post = (b) => { const first = !b.ads.length, a = { id: id++, bike: b, cat: b.e ? "rowery-elektryczne" : "rowery-gorskie", price: b.price, created: first ? t - Math.floor(R() * 60) * DAY : t, until: t + (2 + R() * 30) * DAY, title: `${b.name} ${b.year} ${pick([b.size, `rozm. ${b.size}`, `rozmiar ${b.size}`])}${b.col && R() < 0.7 ? ` ${b.col}` : ""}${pick(["", " okazja", " stan bdb", " 1x12", ' 29"', " full"])}` }; ads.set(a.id, a); b.ads.push(a); b.now = a; };
  const add = () => { const b = { user: R() < 0.15 && bikes.length ? pick(bikes).user : 0, model: pick(MODELS), year: 2016 + Math.floor(R() * 9), size: pick(["S", "M", "L", "XL"]), col: pick(["czarny", "czerwony", "zielony", ""]), e: R() < 0.2, price: 2800 + Math.floor(R() * 5500), ads: [], now: null }; b.name = b.model + pick(["", " 7", " 8", " AL 6"]); if (!b.user || bikes.some((x) => x.user === b.user && x.model === b.model)) b.user = users++; b.top = b.price; bikes.push(b); post(b); };
  const drop = (b) => { ads.delete(b.now.id); b.now = null; };
  for (let i = 0; i < start; i++) add();
  // ── OLX: strony wyników, czasem odmowa albo awaria ──
  const json = (a) => ({ id: a.id, title: a.title, description: "Sprawny.", isBusiness: false, url: `https://www.olx.pl/d/oferta/x-ID${a.id}.html`, createdTime: iso(a.created), validToTime: iso(a.until), params: [{ key: "amortisation", value: "Przód i tył", normalizedValue: "front-and-back" }], price: { regularPrice: { value: a.price, currencyCode: "PLN" } }, user: { id: a.bike.user } });
  const page = (url) => { const u = new URL(url), cat = u.pathname.split("/")[3], from = +u.searchParams.get("search[filter_float_price:from]"), to = +u.searchParams.get("search[filter_float_price:to]"), p = +(u.searchParams.get("page") || 1), hit = [...ads.values()].filter((a) => a.cat === cat && a.price >= from && a.price <= to).sort((x, y) => y.created - x.created || y.id - x.id); return `<script>window.__PRERENDERED_STATE__= ${JSON.stringify(JSON.stringify({ listing: { listing: { ads: hit.slice((p - 1) * 40, p * 40).map(json), visibleElements: hit.length, totalPages: Math.max(1, Math.ceil(hit.length / 40)) } } }))};</script>`; };
  let refuse = false, downUntil = 0, lastRefuse = -9, restarts = 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddf-los-")), make = () => createMarket({ dataDir: dir, now: () => t, rand: R, fetchImpl: async (url) => { if (refuse) { refuse = false; return { ok: false, status: 429, text: async () => "" }; } return t < downUntil ? { ok: false, status: 500, text: async () => "" } : { ok: true, status: 200, text: async () => page(url) }; } });
  let m = make(), day = 0; m.turn(true, t); const real = Object.fromEntries(FS.map((n) => [n, fs[n]])), end = T0 + days * DAY, quiet = end - 8 * DAY; // ostatnie 8 dni spokojne, żeby monitor zdążył wszystko zobaczyć
  for (; t < end; t += 5 * 60000) {
    const today = Math.floor((t - T0) / DAY), trouble = t < quiet;
    if (today !== day && trouble) { const x = R(); if (x < 0.12) downUntil = t + R() * 30 * HOUR; else if (x < 0.2 && today - lastRefuse > 2) { refuse = true; lastRefuse = today; } } day = today;
    if (trouble && R() < 0.03) add();
    const b = trouble && R() < 0.05 ? pick(bikes.filter((x) => x.now)) : null, x = b ? R() : 1;
    if (!b) { /* spokój */ } else if (x < 0.4) { drop(b); b.sold = true; } // sprzedany
    else if (x < 0.6) { b.price = Math.max(2600, Math.round(b.top * 0.65), Math.round(b.price * (0.85 + R() * 0.13))); b.now.price = b.price; } // taniej
    else if (x < 0.85) { drop(b); b.wait = t + (R() < 0.5 ? 0 : R() * 20 * DAY); b.next = () => post(b); } // od nowa, czasem po przerwie
    else { const old = x < 0.92 && b.ads.length > 1 ? pick(b.ads.filter((a) => a !== b.now)) : b.now; if (old !== b.now || old.until - t > 10 * DAY) { drop(b); b.wait = t + R() * 6 * DAY; b.next = () => back(b, old); } } // to samo albo starsze ogłoszenie wraca
    for (const a of [...ads.values()]) if (t >= a.until) { if (!trouble || R() < 0.75) a.until += 30 * DAY; else { drop(a.bike); a.bike.expired = true; a.bike.wait = R() < 0.4 ? t + R() * 10 * DAY : Infinity; a.bike.next = () => back(a.bike, a); } } // koniec ważności: przedłużone albo wygasło
    for (const q of bikes) if (!q.now && !q.sold && t >= q.wait) { q.expired = false; q.next(); }
    if (trouble && R() < 0.004) { const n = pick(FS); let left = 1 + Math.floor(R() * 4); fs[n] = (...a) => { if (left-- > 0) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); return real[n](...a); }; try { await m.tick(); } finally { fs[n] = real[n]; } if (R() < 0.7) { m = make(); restarts++; } }
    await m.tick();
  }
  function back(b, a) { ads.set(a.id, a); b.now = a; if (a.until < t + DAY) a.until = t + 30 * DAY; }
  // ── Prawda a zapis ──
  const { active, gone } = m.dump(), seen = new Map([...active, ...gone].map((r) => [r.id, r])), bad = [], name = (b) => b.ads.map((a) => a.title).join(" / "), fresh = (a) => a.created > t - 1.6 * DAY || a.bike.wait > t - 1.6 * DAY; // fresh = dodane po ostatnim spisie
  if (seen.size !== active.length + gone.length) bad.push("ogłoszenie na dwóch listach naraz");
  for (const a of ads.values()) if (!active.some((r) => r.id === a.id) && !fresh(a)) bad.push(`brak na liście: ${a.title}`); for (const r of active) if (!ads.has(r.id)) bad.push(`dalej na liście: ${r.t}`);
  const sales = new Map(); for (const r of gone) if (r.a === "schodzi" && !r.again) { const b = bikes.find((x) => x.ads.some((a) => a.id === r.id)); sales.set(b, (sales.get(b) || 0) + 1); }
  for (const [b, n] of sales) if (n > 1 || (b.now && seen.has(b.now.id)) || b.expired) bad.push(`sprzedaż, której nie było (${n}): ${name(b)}`);
  for (const b of bikes) { const last = gone.filter((r) => b.ads.some((a) => a.id === r.id)).sort((x, y) => y.g - x.g)[0]; if (b.sold && !sales.has(b) && last && !last.i && last.v > last.l + 7 * DAY) bad.push(`brak sprzedaży: ${name(b)}`); }
  for (const b of bikes) { const r = b.now && active.find((x) => x.id === b.now.id), first = b.ads.find((a) => seen.has(a.id)); if (r && (r.c0 ?? r.c) !== first.created) bad.push(`zła data pierwszego ogłoszenia: ${name(b)}`); }
  fs.rmSync(dir, { recursive: true, force: true });
  return { seed, bad, ads: seen.size, sold: sales.size, moved: gone.filter((r) => r.again).length, restarts, passes: m.status().passes };
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1])) && process.argv[2]) {
  const [a, b = a] = process.argv.slice(2).map(Number); let wrong = 0;
  for (let s = a; s <= b; s++) { const r = await randomMarket(s); if (r.bad.length) wrong++; if (r.bad.length || s === a) console.log(JSON.stringify(r).slice(0, 700)); }
  console.log(`losowe rynki: ${b - a + 1}, niezgodne: ${wrong}`);
}
