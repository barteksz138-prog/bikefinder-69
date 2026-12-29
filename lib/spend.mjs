// v6.96 (uwagi z Discorda 29.12.2026: „oblicza, kto ile kupuje API, żeby po równo było […] kto ma mniej, ten kupuje, i tak na zmianę”): wydatki na API.
// Na kanale „wydatki” stoi jeden panel, który bot zmienia po każdym zakupie: kto kupuje następny, kto ile wydał, ostatnie zakupy. Dolary liczone są po
// średnim kursie NBP z dnia wpisu i ten kurs zostaje przy zakupie, więc zmiana kursu nie rusza starych rozliczeń.
// Gdy skaner zgłasza, że w CheapDev kończą się albo skończyły tokeny, bot woła na tym kanale osobę, na którą wypada kolej.
// Stan: data/wydatki.json na laptopie (kopie z 14 dni); w repo nie ma niczyich danych.
import path from "node:path";
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";
import { jsonFile } from "./json-file.mjs";
import { dayPl, plDate } from "./stock.mjs";

export const FALLBACK_USD = 3.8, PAGE = 15, PEOPLE_MAX = 10, AMOUNT_MAX = 20000, REMIND_GAP = 20 * 3600e3;
const RATE_URL = "https://api.nbp.pl/api/exchangerates/rates/a/usd/?format=json", RATE_EVERY = 6 * 3600e3, RATE_RETRY = 30 * 60e3, TRASH_MAX = 50, LAST = 5;
const EPHEMERAL = 64, SNOWFLAKE = /^\d{17,20}$/;

const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const money = (n) => n.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export const plnTxt = (n) => `${money(n)} zł`;
const paidTxt = (b) => (b.cur === "usd" ? `${money(b.amount)} $ (${plnTxt(b.pln)})` : plnTxt(b.pln));
const buysTxt = (n) => `${n} ${n === 1 ? "zakup" : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? "zakupy" : "zakupów"}`;
const round = (n) => Math.round(n * 100) / 100;

// „5,59”, „5.59 $”, „$5.59”, „23 zł”, „1 200”. Waluta wpisana przy kwocie wygrywa z wybraną z listy. „1.200” wraca do poprawy: nie wiadomo, czy to 1,2 czy 1200
export function parsePaid(text, chosen = null) {
  const s = String(text || "").toLowerCase().replace(/[\u00a0\u202f\u2009]/g, " ").trim(), U = "\\$|usd|zł|zl|pln";
  const m = new RegExp(`^(${U})?\\s*(\\d{1,3}(?: \\d{3})+|\\d{1,6})(?:[.,](\\d{1,2}))?\\s*(${U})?$`).exec(s);
  if (!m || (m[1] && m[4])) return null;
  const amount = Number(`${m[2].replace(/ /g, "")}.${m[3] || 0}`), unit = m[1] || m[4], cur = unit ? (/\$|usd/.test(unit) ? "usd" : "pln") : ["usd", "pln"].includes(chosen) ? chosen : null;
  return cur && amount > 0 && amount <= AMOUNT_MAX ? { amount, cur } : null;
}

// Kto ile wydał i na kogo wypada kolej: najmniejsza suma, a przy równych ten, kto kupował najdawniej
export function balance({ people, buys }) {
  const rows = people.map((p) => { const own = buys.filter((b) => b.by === p.id); return { ...p, sum: round(own.reduce((a, b) => a + b.pln, 0)), n: own.length, last: Math.max(0, ...own.map((b) => b.at)) }; });
  const next = rows.length ? rows.reduce((a, b) => (b.sum < a.sum || (b.sum === a.sum && b.last < a.last) ? b : a)) : null, top = rows.length ? rows.reduce((a, b) => (b.sum > a.sum ? b : a)) : null;
  return { rows, next, top, gap: next ? round(top.sum - next.sum) : 0 };
}

export function createSpend({ dataDir, rest, fetchImpl = (...a) => fetch(...a), channel, log = () => {}, now = Date.now }) {
  const obj = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
  const store = jsonFile({ file: path.join(dataDir, "wydatki.json"), valid: (x) => obj(x) && Array.isArray(x.people) && Array.isArray(x.buys), empty: () => ({ people: [], buys: [] }), copies: 14, log, now });
  let st = null, chain = Promise.resolve(), rateTry = 0;
  const ready = () => { if (!st) { const r = store.load(); if (r) st = { trash: [], panel: null, remind: null, rate: null, ...r.data }; } return Boolean(st); };
  const error = () => (ready() ? null : `Nie mogę teraz odczytać wydatków: ${store.error()}. Spróbuj za chwilę.`);
  const save = () => { const ok = store.save(st); if (!ok) log("wydatki: zapis się nie udał"); return ok; };
  const nameOf = (id) => st.people.find((p) => p.id === id)?.name || st.buys.findLast((b) => b.by === id)?.name || "ktoś";

  const message = () => {
    if (!ready()) return { content: "💸 **Wydatki na API**\nNie mogę teraz odczytać zapisanych wydatków.", allowed_mentions: NO_MENTIONS };
    const { rows, next, top, gap } = balance(st), all = round(st.buys.reduce((a, b) => a + b.pln, 0)), month = dayPl(now()).slice(0, 7), m = round(st.buys.filter((b) => dayPl(b.at).startsWith(month)).reduce((a, b) => a + b.pln, 0));
    const lines = !next ? ["Kliknij „👥 Kto się składa” i wybierz osoby, które płacą po równo."]
      : [`### Następny kupuje: <@${next.id}>`, rows.length < 2 ? "Na liście jest jedna osoba. Resztę dodasz przyciskiem „👥 Kto się składa”." : gap ? `Wydał o **${plnTxt(gap)}** mniej niż ${md(top.name)}.` : "Wszyscy wydali tyle samo.", "", ...rows.map((r) => `${r.id === next.id ? "👉" : "▫️"} **${md(r.name)}**: ${plnTxt(r.sum)} (${buysTxt(r.n)})`)];
    const last = st.buys.slice(-LAST).reverse().map((b) => `${plDate(b.at).slice(0, 5)} · ${md(b.name)} · ${paidTxt(b)} · ${md(b.what)}`);
    return { content: "", embeds: [{ title: "💸 Wydatki na API", color: 0x22c55e, description: lines.join("\n").slice(0, 4000), ...(last.length ? { fields: [{ name: "Ostatnie zakupy", value: last.join("\n").slice(0, 1024) }] } : {}), footer: { text: `Razem ${plnTxt(all)}, w tym miesiącu ${plnTxt(m)}. Dolary po kursie NBP z dnia wpisu.` } }],
      components: [buttonRow(button("wyd:buy", "✅ Kupiłem", 3), button("wyd:hist:0", "📜 Historia"), button("wyd:who", "👥 Kto się składa"))], allowed_mentions: NO_MENTIONS };
  };

  // Zmiany wiadomości idą po kolei, żeby starszy panel nie przykrył nowszego
  const queue = (work) => (chain = chain.then(work).catch((e) => log(`wydatki: ${e?.message || e}`)));
  const post = async (ch, body) => { const r = await rest("POST", `/channels/${ch}/messages`, body), id = r.ok ? (await r.json().catch(() => null))?.id : null; if (!r.ok) log(`wydatki: wiadomość — Discord HTTP ${r.status}`); return SNOWFLAKE.test(id ?? "") ? id : null; };
  const refresh = () => queue(async () => {
    const ch = channel(); if (!ch || !ready()) return;
    const p = st.panel?.channel === ch ? st.panel : null;
    if (p) {
      const r = await rest("PATCH", `/channels/${ch}/messages/${p.message}`, message());
      if (r.ok) { if (p.stale) { p.stale = false; save(); } return; }
      if (r.status !== 404) { if (!p.stale) { log(`wydatki: panel — Discord HTTP ${r.status}`); p.stale = true; save(); } return; } // ponowi tick
    }
    const id = await post(ch, message()); if (id) { st.panel = { channel: ch, message: id }; save(); } // ktoś skasował panel
  });
  // Nowy panel stanął na kanale (/ustaw kanal albo „Załóż brakujące kanały”): poprzedni znika
  const placed = (ch, id) => { if (!ready() || !SNOWFLAKE.test(id ?? "")) return; const old = st.panel; st.panel = { channel: ch, message: id }; save(); void loadRate(); if (old) queue(async () => { await rest("DELETE", `/channels/${old.channel}/messages/${old.message}`); }); };

  const loadRate = async () => {
    if (!ready() || now() - rateTry < RATE_RETRY || (st.rate && now() - st.rate.at < RATE_EVERY)) return;
    rateTry = now();
    try {
      const r = await fetchImpl(RATE_URL, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) }), x = r.ok ? (await r.json())?.rates?.[0] : null;
      if (!(x?.mid > 2 && x.mid < 8)) throw new Error(r.ok ? "nieznana odpowiedź" : `HTTP ${r.status}`);
      st.rate = { usd: x.mid, day: String(x.effectiveDate || "").slice(0, 10), at: now() }; save();
    } catch (e) { log(`wydatki: kurs NBP — ${e?.message || e}`); }
  };

  const doneText = (b) => `✅ ${md(b.name)} kupił: ${paidTxt(b)} · ${md(b.what)}. Dziękujemy!`;
  const closeRemind = (b, here = null) => { const r = st.remind; if (!r?.message) return; r.message = null; save(); if (r.id !== here) queue(async () => { await rest("PATCH", `/channels/${r.channel}/messages/${r.id}`, { content: doneText(b), components: [], allowed_mentions: NO_MENTIONS }); }); };

  return {
    error, message, refresh, placed, doneText,
    list: () => (ready() ? st.buys.slice() : []), people: () => (ready() ? st.people.slice() : []), has: (id) => ready() && st.people.some((p) => p.id === String(id)),
    balance: () => balance(ready() ? st : { people: [], buys: [] }), rate: () => (ready() && st.rate ? st.rate.usd : null), lastCur: (id) => (ready() ? st.buys.findLast((b) => b.by === String(id))?.cur || "usd" : "usd"),
    isRemind: (id) => ready() && Boolean(st.remind?.message) && st.remind.id === String(id),
    // id = numer kliknięcia, więc powtórzone wysłanie okienka nie doda zakupu drugi raz
    add({ id, user, amount, cur, what, here = null }) {
      const old = st.buys.find((b) => b.id === id); if (old) return old;
      const rate = cur === "usd" ? st.rate?.usd || FALLBACK_USD : null, b = { id, by: user.id, name: user.name, amount, cur, ...(rate ? { rate, ...(st.rate ? {} : { approx: true }) } : {}), pln: round(rate ? amount * rate : amount), what: what || "CheapDev", at: now() };
      const p = st.people.find((x) => x.id === user.id); if (p) p.name = user.name; else st.people.push({ id: user.id, name: user.name });
      st.buys.push(b); if (!save()) { st.buys.pop(); if (!p) st.people.pop(); return null; }
      closeRemind(b, here); return b;
    },
    remove(id) { const i = st.buys.findIndex((b) => b.id === id); if (i < 0) return null; const [b] = st.buys.splice(i, 1); st.trash = [...st.trash, b].slice(-TRASH_MAX); save(); return b; },
    restore(id) { const i = st.trash.findIndex((b) => b.id === id); if (i < 0) return null; const [b] = st.trash.splice(i, 1); st.buys = [...st.buys, b].sort((a, c) => a.at - c.at); save(); return b; },
    trashed: (id) => (ready() ? st.trash.find((b) => b.id === id) || null : null),
    setPeople(list) { st.people = list.slice(0, PEOPLE_MAX); return save(); },
    // Skaner zgłosił koniec tokenów: woła osobę, na którą wypada kolej (raz na 20 h; po świeżym zakupie wcale)
    remind: () => queue(async () => {
      const ch = channel(); if (!ch || !ready()) return;
      const { next } = balance(st), t = now(), fresh = st.buys.at(-1); if (!next || (st.remind && t - st.remind.at < REMIND_GAP && t >= st.remind.at) || (fresh && t - fresh.at < 3600e3)) return;
      const id = await post(ch, { content: `🪫 W CheapDev brakuje tokenów. Kolej na <@${next.id}>. Po doładowaniu kliknij „Kupiłem” i wpisz kwotę.`, components: [buttonRow(button("wyd:buy", "✅ Kupiłem", 3))], allowed_mentions: { parse: [], users: [next.id] } });
      if (id) { st.remind = { channel: ch, id, message: true, at: t }; save(); }
    }),
    async tick() { if (!channel() || !ready()) return; await loadRate(); if (st.panel?.stale) await refresh(); },
    idle: () => chain,
  };
}

// ── Kliknięcia „wyd:…” ──
const input = (label, custom_id, { max = 30, required = false, placeholder } = {}) => ({ type: 18, label, component: { type: 4, custom_id, style: 1, max_length: max, required, ...(placeholder ? { placeholder } : {}) } });
const pick = (data, id) => { for (const row of data?.components ?? []) { const c = row.component; if (c?.custom_id === id) return c.type === 4 || typeof c.value === "string" ? String(c.value || "").trim() : c.values?.[0] || ""; } return ""; };

export function spendInteraction(interaction, { spend, manager, allowed, after = () => {}, follow = () => {} }) {
  const type = interaction.type, id = interaction.data?.custom_id ?? "";
  if (!spend || !/^wyd:/.test(id)) return null;
  const who = interaction.member, user = { id: String(who.user.id), name: String(who.nick || who.user.global_name || who.user.username || "ktoś").slice(0, 60) };
  const priv = (data, edit = false) => ({ type: edit ? 7 : 4, data: { ...data, ...(edit ? {} : { flags: EPHEMERAL }), allowed_mentions: NO_MENTIONS } });
  const inPrivate = Boolean((interaction.message?.flags || 0) & EPHEMERAL);
  if (!(manager || allowed(user.id) || spend.has(user.id))) return priv({ content: "Wydatki prowadzą osoby, które się składają. Dopisać może Cię każda z nich przyciskiem „👥 Kto się składa”." });
  if (spend.error()) return priv({ content: spend.error() });
  const mine = (b) => manager || b.by === user.id;
  const history = (page = 0, info = "", extra = []) => {
    const all = spend.list().reverse(), pages = Math.max(1, Math.ceil(all.length / PAGE)), p = Math.min(page, pages - 1), rows = all.slice(p * PAGE, (p + 1) * PAGE), own = rows.filter(mine);
    const text = rows.length ? rows.map((b) => `${plDate(b.at)} · ${md(b.name)} · ${paidTxt(b)} · ${md(b.what)}`).join("\n") : "Nie ma jeszcze zapisanych zakupów.";
    const nav = [...(p > 0 ? [button(`wyd:hist:${p - 1}`, "◀ Nowsze")] : []), ...(p < pages - 1 ? [button(`wyd:hist:${p + 1}`, "Starsze ▶")] : []), ...extra];
    return { content: `${info ? `${info}\n\n` : ""}**📜 Zakupy API**${pages > 1 ? ` (${p + 1} z ${pages})` : ""}\n${text}`.slice(0, 2000), components: [
      ...(own.length ? [{ type: 1, components: [{ type: 3, custom_id: "wyd:del", placeholder: "Usuń błędny wpis", options: own.map((b) => ({ label: `${plDate(b.at)}: ${paidTxt(b)}`.slice(0, 100), description: `${b.name}, ${b.what}`.slice(0, 100), value: b.id })) }] }] : []), ...(nav.length ? [buttonRow(...nav)] : [])] };
  };

  if (type === 3 && id === "wyd:buy") {
    const cur = spend.lastCur(user.id);
    return { type: 9, data: { custom_id: "wyd:buy-save", title: "Kupiłem API", components: [
      input("Ile zapłaciłeś?", "amount", { required: true, placeholder: "np. 5,59" }),
      { type: 18, label: "Waluta", component: { type: 3, custom_id: "cur", required: true, options: [{ label: "$ (dolary)", value: "usd", default: cur === "usd" }, { label: "zł (złotówki)", value: "pln", default: cur === "pln" }] } },
      input("Co kupione? (puste = CheapDev)", "what", { max: 60, placeholder: "np. CheapDev 100M" }),
    ] } };
  }
  if (type === 5 && id === "wyd:buy-save") {
    const paid = parsePaid(pick(interaction.data, "amount"), pick(interaction.data, "cur"));
    if (!paid) return priv({ content: "Nie rozumiem kwoty, więc nic nie zapisałem. Wpisz samą liczbę, np. 5,59 albo 23, i wybierz walutę." });
    const at = interaction.message?.id, fromRemind = at && spend.isRemind(at), b = spend.add({ id: String(interaction.id), user, ...paid, what: pick(interaction.data, "what").replace(/\s+/g, " ").slice(0, 60), here: fromRemind ? at : null });
    if (!b) return priv({ content: "Nie udało się zapisać zakupu na laptopie. Spróbuj jeszcze raz." });
    const { next, rows } = spend.balance();
    follow({ content: `✅ Zapisane: ${paidTxt(b)}${b.rate ? `, kurs ${String(b.rate).replace(".", ",")}${b.approx ? " (orientacyjny, bo NBP nie odpowiedział)" : ""}` : ""}.${rows.length > 1 ? ` Następny kupuje: ${md(next.name)}.` : " Drugą osobę dodasz przyciskiem „👥 Kto się składa”."}`, components: [buttonRow(button(`wyd:undo:${b.id}`, "↩️ Pomyłka, usuń"))], flags: EPHEMERAL });
    after(() => spend.refresh());
    return fromRemind ? { type: 7, data: { content: spend.doneText(b), components: [], allowed_mentions: NO_MENTIONS } } : { type: 7, data: spend.message() };
  }
  const page = /^wyd:hist:(\d{1,4})$/.exec(id);
  if (type === 3 && page) return priv(history(Number(page[1])), inPrivate);
  const one = /^wyd:(undo|back):(\w{1,30})$/.exec(id), bid = id === "wyd:del" ? String(interaction.data?.values?.[0] || "") : one?.[2];
  if (type === 3 && (id === "wyd:del" || one)) {
    const back = one?.[1] === "back", b = back ? spend.trashed(bid) : spend.list().find((x) => x.id === bid);
    if (!b) return priv(history(0, back ? "Tego wpisu nie da się już przywrócić." : "Tego wpisu już nie ma."), true);
    if (!mine(b)) return priv({ content: "To zakup innej osoby. Usunie go ona albo zarządzający serwerem." });
    if (back) spend.restore(bid); else spend.remove(bid);
    after(() => spend.refresh());
    return priv(history(0, back ? `↩️ Przywrócone: ${paidTxt(b)}.` : `🗑 Usunięte: ${md(b.name)}, ${paidTxt(b)}.`, back ? [] : [button(`wyd:back:${bid}`, "↩️ Przywróć")]), true);
  }
  if (type === 3 && id === "wyd:who") return priv({ content: "**👥 Kto się składa?**\nZaznacz wszystkie osoby, które płacą po równo. Odznaczona osoba znika z kolejki, a jej zakupy zostają w historii.",
    components: [{ type: 1, components: [{ type: 5, custom_id: "wyd:who-save", placeholder: "Wybierz osoby", min_values: 1, max_values: PEOPLE_MAX, default_values: spend.people().map((p) => ({ id: p.id, type: "user" })) }] }] });
  if (type === 3 && id === "wyd:who-save") {
    const r = interaction.data?.resolved || {}, ids = [...new Set((interaction.data?.values || []).map(String))].filter((x) => SNOWFLAKE.test(x) && r.users?.[x]?.bot !== true), old = spend.people();
    if (!ids.length) return priv({ content: "Wybierz przynajmniej jedną osobę (boty się nie liczą)." }, true);
    const list = [...old.filter((p) => ids.includes(p.id)), ...ids.filter((x) => !old.some((p) => p.id === x)).map((x) => ({ id: x }))].map((p) => ({ id: p.id, name: String(r.members?.[p.id]?.nick || r.users?.[p.id]?.global_name || r.users?.[p.id]?.username || p.name || "ktoś").slice(0, 60) }));
    if (!spend.setPeople(list)) return priv({ content: "Nie udało się tego zapisać na laptopie. Spróbuj jeszcze raz." }, true);
    after(() => spend.refresh());
    return priv({ content: `✅ Składają się: ${list.map((p) => md(p.name)).join(", ")}.`, components: [] }, true);
  }
  return null;
}
