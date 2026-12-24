// v6.67: kliknięcia magazynu — /magazyn, przyciski „mag:…”, okienka. Kwoty i zyski widać tylko w prywatnych wiadomościach; na kanale są same
// przypomnienia, a po kliknięciu w nie zostaje krótkie „zapisane”. Zarządzający widzi wszystko, osoba dodana komendą /ustaw osoba — tylko rowery,
// które sama kupiła. Zwraca odpowiedź dla Discorda albo null, gdy to nie jest akcja magazynu.
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";
import { olxJob, olxMessage, checkOlx } from "./olx.mjs";
import { bikeMessage as bikeCard, buyPln, costPln, dayPl, parseDay, parseMoney, parsePln, plDate, publicName, stockCsv, stockMessage, wrongOrder } from "./stock.mjs";

const EPHEMERAL = 64, MIN_ASK = 100, MIN_BUY = 10; // „20.12” wpisane jako cena to data, a nie 20 zł; „1.5” to pewnie 1,5 tys.
const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const input = (label, custom_id, { value, style = 1, max = 100, required = false, placeholder } = {}) => ({ type: 18, label, component: { type: 4, custom_id, style, max_length: max, required, ...(value ? { value: String(value).slice(0, max) } : {}), ...(placeholder ? { placeholder: placeholder.slice(0, 100) } : {}) } });
const modal = (custom_id, title, components) => ({ type: 9, data: { custom_id, title: title.slice(0, 45), components } });
const field = (data, id) => {
  for (const row of data?.components ?? []) { const c = row.component ?? row.components?.find((x) => x.custom_id === id); if (c?.custom_id === id && typeof c.value === "string") return c.value.trim(); }
  return "";
};
const BAD_DAY = "Nie rozumiem daty albo jest z przyszłości. Wpisz ją tak: 20.12 albo 20.12.2026.";
const BAD_BUY = "Nie rozumiem ceny kupna. Wpisz jedną kwotę: 900 € albo 3500 zł.";
const BAD_COSTS = "Nie rozumiem kosztów. Wpisz złotówki, np. 450 albo 300+150.";
const BAD_ASK = "Nie rozumiem ceny. Wpisz samą liczbę złotych, np. 7700.";
const BAD_LISTED = "Nie rozumiem, za ile i od kiedy jest wystawiony. Wpisz to tak: 7700 od 20.12.";
const CLOSED = "Karta skanera na laptopie nie odpowiada, a tylko ona może zapytać AI. Otwórz ją albo odśwież i spróbuj jeszcze raz.";
const ONLY_OPEN = new Set(["ready", "ask", "ask-save", "sell", "sell-save", "del", "later", "olx", "olxform", "olxsave", "olxok", "olxauto", "olxon"]); // przyciski z dawnych wiadomości nie zmienią sprzedanego roweru

// ads (v6.68): { alive(), ask(zlecenie, id osoby), facts(rower) → { rec, evaluation, desc } }
// v6.72: przycisk „📊 Rynek” na karcie roweru widzi tylko zarządzający (dane z OLX nie mogą iść dalej)
const withMarket = (m, b) => { if (!b.soldAt) m.components.at(-1).components.splice(1, 0, button(`mkt:bike:${b.id}`, "📊 Rynek")); return m; };
export function stockInteraction(interaction, { stock, manager, allowed, defer, follow = () => {}, now = Date.now, ads = null }) {
  if (!stock) return null;
  const bikeMessage = (b, at, info) => (manager ? withMarket(bikeCard(b, at, info), b) : bikeCard(b, at, info));
  const type = interaction.type, id = interaction.data?.custom_id ?? "", t = now();
  const command = type === 2 && interaction.data?.name === "magazyn";
  if (!command && !/^mag:/.test(id)) return null;
  const user = { id: String(interaction.member.user.id), name: String(interaction.member.nick || interaction.member.user.global_name || interaction.member.user.username || "ktoś").slice(0, 60) };
  const isPrivate = Boolean((interaction.message?.flags || 0) & EPHEMERAL) && type !== 2;
  const priv = (data) => ({ type: 4, data: { ...data, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } });
  const note = (content, extra = {}) => priv({ content: content.slice(0, 2000), ...extra });
  const warn = (data) => { const w = stock.warning(); stock.seen(); return w ? { ...data, content: `⚠️ ${w}\n${data.content}`.slice(0, 2000) } : data; };
  const show = (data) => { const d = warn(data); return isPrivate ? { type: 7, data: { ...d, allowed_mentions: NO_MENTIONS } } : priv(d); }; // z prywatnej wiadomości zmieniamy ją samą, z kanału otwieramy nową
  const onChannel = (b, what) => ({ type: 7, data: { content: `📦 **${md(publicName(b))}**: ${what}.`, components: [], allowed_mentions: NO_MENTIONS } });
  // Zapis z przypomnienia na kanale: tam zostaje jedno zdanie bez kwot, a szczegóły przychodzą prywatnie
  const saved = (b, what) => { if (isPrivate) return show(bikeMessage(b, t)); follow({ ...warn(bikeMessage(b, t)), flags: EPHEMERAL }); return onChannel(b, what); };
  if (!(manager || allowed(user.id))) return note("Magazyn prowadzi właściciel albo osoba dodana komendą `/ustaw osoba`.");
  if (stock.error()) return note(stock.error());
  const mine = (b) => manager || b?.by?.id === user.id, bikes = () => stock.list().filter(mine);

  const list = /^mag:(list|sold)(?::(\d{1,3}))?$/.exec(id);
  if (command || (type === 3 && list)) return show(stockMessage(bikes(), t, { sold: list?.[1] === "sold", page: Number(list?.[2]) || 0 }));
  if (type === 3 && id === "mag:csv") return defer(async () => {
    const all = bikes();
    if (!all.length) return { content: "Magazyn jest pusty, nie ma czego zapisać." };
    return { content: `Magazyn i sprzedane rowery (${all.length}). Plik otworzy się w Excelu i w arkuszu.`, file: { name: `magazyn-${dayPl(t)}.csv`, text: stockCsv(all, t), type: "text/csv" } };
  });
  if (type === 3 && id === "mag:add") return modal("mag:add-save", "Dodaj rower do magazynu", [
    input("Jaki rower? (nazwę widać w przypomnieniu)", "title", { max: 120, required: true, placeholder: "np. Giant Trance E+ 2 2022, M" }),
    input("Za ile kupiony?", "buy", { max: 30, placeholder: "np. 900 € albo 3500 zł" }),
    input("Kiedy kupiony?", "day", { max: 20, placeholder: "np. 12.12 (puste = dziś)" }),
    input("Koszty razem w zł (transport, części)", "costs", { max: 40, placeholder: "np. 450 albo 300+150" }),
    input("Wystawiony? Za ile i od kiedy", "listed", { max: 40, placeholder: "np. 7700 od 20.12 (puste = jeszcze nie)" }),
  ]);
  if (type === 3 && id === "mag:pick") {
    const b = stock.get(interaction.data?.values?.[0]);
    return b && mine(b) ? show(bikeMessage(b, t)) : note("Tego roweru nie ma już w magazynie.");
  }

  // Wspólne pola okienek: { error } albo gotowe wartości
  const f = (k) => field(interaction.data, k);
  const money = () => { if (!f("buy")) return { eur: null, pln: null }; const m = parseMoney(f("buy")); return m && (m.eur ?? m.pln) >= MIN_BUY ? { eur: m.eur ?? null, pln: m.pln ?? null } : { error: BAD_BUY }; };
  const costs = () => { if (!f("costs")) return { costs: null }; if (/^0+(?:[.,]0+)?\s*(?:zł|zl)?$/i.test(f("costs"))) return { costs: 0 }; const c = parsePln(f("costs"), stock.rate()); return c ? { costs: c } : { error: BAD_COSTS }; };
  if (type === 5 && id === "mag:add-save") {
    const boughtAt = parseDay(f("day"), t), buy = money(), cost = costs(); let ask = null, listedAt = null;
    if (!boughtAt) return note(BAD_DAY);
    if (buy.error || cost.error) return note(buy.error || cost.error);
    if (f("listed")) {
      const m = /^(.*?)(?:\s*\bod\b\s*(.*))?$/i.exec(f("listed").replace(/\bod(?=\d)/i, "od "));
      ask = parsePln(m[1], stock.rate()); listedAt = m[2] === undefined ? parseDay("", t) : m[2] ? parseDay(m[2], t) : null;
      if (!ask || ask < MIN_ASK || !listedAt) return note(BAD_LISTED);
    }
    const r = stock.add({ title: f("title"), ...buy, boughtAt, ...cost, ask, listedAt }, user);
    return r.ok ? show(bikeMessage(r.bike, t)) : note(r.error);
  }

  const one = /^mag:(open|ready|ask|ask-save|sell|sell-save|edit|edit-save|del|back|unsell|later|olx|olxform|olxsave|olxok|olxauto|olxon):(\w{1,20})(?::(\w{1,12}))?$/.exec(id);
  if (!one) return null;
  const [, action, bid, period] = one, gone = stock.trashed(bid);
  if (type === 3 && action === "back" && gone && mine(gone)) return show(bikeMessage(stock.restore(bid, user), t));
  const b = stock.get(bid);
  if ((b && !mine(b)) || (gone && !mine(gone))) return note("Ten rower kupił ktoś inny. Widzi go ta osoba i zarządzający serwerem.");
  if (!b && gone) return show({ content: `**${md(gone.title)}** jest usunięty z magazynu.`, components: [buttonRow(button(`mag:back:${bid}`, "↩️ Przywróć"), button("mag:list", "◀ Magazyn"))] });
  if (!b) return isPrivate ? show({ content: "Tego roweru nie ma już w magazynie.", components: [buttonRow(button("mag:list", "◀ Magazyn"))] }) : note("Tego roweru nie ma już w magazynie.");
  if (b.soldAt && ONLY_OPEN.has(action)) return isPrivate ? show(bikeMessage(b, t, "Ten rower jest już sprzedany.")) : onChannel(b, "już sprzedany");
  // v6.68: ogłoszenie na OLX. Gotowe zostaje przy rowerze, więc drugie kliknięcie nie pyta AI
  const isE = () => Boolean(ads?.ebike(b)) || /\be-?(?:bike|mtb)\b|\be\+|hybrid|elektr/i.test(b.title);
  const olxForm = () => { const x = b.olx?.form || {}; return modal(`mag:olxsave:${bid}`, "Ogłoszenie na OLX", [
    input("Rozmiar, rocznik, koła", "spec", { max: 150, value: x.spec, placeholder: "np. M, 2022, 29 cali" }),
    input("Co zrobione i wymienione?", "done", { max: 500, style: 2, value: x.done, placeholder: "np. nowy łańcuch i klocki, serwis amortyzatora w listopadzie" }),
    input("Wady i ślady używania", "flaws", { max: 500, style: 2, value: x.flaws, placeholder: "np. rysy na ramie; pęknięcie albo naprawę ramy wpisz zawsze" }),
    input(isE() ? "Przebieg i bateria" : "Co jeszcze warto napisać?", "extra", { max: 300, style: 2, value: x.extra, placeholder: isE() ? "np. 1200 km, bateria 500 Wh, jest ładowarka" : "np. dwa zestawy opon, pedały w cenie" }),
    input("Twoja cena (zł), puste = zaproponuj", "ask", { max: 20, value: b.ask || x.ask }),
  ]); };
  const olxShow = (ad, ask) => olxMessage(b, ad, { cost: costPln(b), ebike: isE(), ask });
  if (type === 3 && (action === "olxform" || (action === "olx" && !b.olx))) return ads ? olxForm() : note(CLOSED);
  if (type === 3 && action === "olx") { const { follow: texts, ...m } = olxShow(b.olx, b.ask || b.olx.ask); for (const x of texts) follow(x); return show(m); }
  if (type === 3 && action === "olxon") { const what = stock.olxRenewed(bid, "on", user); return show(bikeMessage(b, t, `${what[0].toUpperCase()}${what.slice(1)}.`)); }
  if (type === 3 && (action === "olxok" || action === "olxauto")) return onChannel(b, stock.olxRenewed(bid, action.slice(3), user, period));
  if (type === 5 && action === "olxsave") {
    const form = { spec: f("spec"), done: f("done"), flaws: f("flaws"), extra: f("extra"), ask: f("ask") ? parsePln(f("ask"), stock.rate()) : null };
    if (f("ask") && (!form.ask || form.ask < MIN_ASK)) return note(BAD_ASK);
    if (!ads?.alive()) return note(CLOSED);
    const asked = stock.askNo();
    return defer(async () => {
      const name = b.title, job = olxJob({ b, ...(await ads.facts(b)), form }), got = await ads.ask(job, user.id);
      const ad = got.error ? got : checkOlx(got.reply, job, now());
      if (ad.error) return { content: `Nie udało się napisać ogłoszenia: ${ad.error}`, components: [buttonRow(button(`mag:olxform:${bid}`, "✏️ Spróbuj jeszcze raz"))], allowed_mentions: NO_MENTIONS };
      const full = { ...ad, name, ask: form.ask, asked, form }, cur = stock.get(bid), kept = cur && mine(cur) ? stock.saveAd(bid, full, user) : null; // gdy AI pisała, rower mógł zostać sprzedany, usunięty albo przejęty
      if (kept !== "ok") return { content: `**${md(name)}** ${kept === "old" ? "ma już nowsze ogłoszenie, więc tego nie pokazuję" : `${cur?.soldAt && mine(cur) ? "jest już sprzedany" : "nie jest już w Twoim magazynie"}, więc ogłoszenia nie zapisałem`}.`, components: [buttonRow(button(kept === "old" ? `mag:olx:${bid}` : "mag:list", kept === "old" ? "📝 Pokaż nowsze" : "◀ Magazyn"))], allowed_mentions: NO_MENTIONS };
      return olxMessage(cur, full, { cost: costPln(cur), ebike: isE(), ask: form.ask });
    });
  }
  if (type === 3) {
    if (action === "open" || action === "back") return show(bikeMessage(b, t));
    if (action === "ready") return show(bikeMessage(b.readyAt || b.listedAt ? b : stock.update(bid, { readyAt: t }, user, "gotowy"), t));
    if (action === "unsell") return show(bikeMessage(b.soldAt ? stock.update(bid, { soldAt: null, sold: null }, user, "sprzedaż cofnięta") : b, t));
    if (action === "ask") return modal(`mag:ask-save:${bid}`, b.listedAt ? "Nowa cena" : "Wystawiony", [
      input("Cena w ogłoszeniu (zł)", "ask", { max: 20, required: true, value: b.ask || b.olx?.ask || b.olx?.start, placeholder: "np. 7700" }),
      input("Od kiedy wisi?", "day", { max: 20, value: b.listedAt ? plDate(b.listedAt) : "", placeholder: "np. 20.12 (puste = od dziś)" }),
    ]);
    if (action === "sell") return modal(`mag:sell-save:${bid}`, "Sprzedany", [
      input("Za ile? (zł)", "sold", { max: 20, required: true, value: b.ask }),
      input("Kiedy?", "day", { max: 20, placeholder: "np. 20.12 (puste = dziś)" }),
      input("Koszty razem w zł (transport, części)", "costs", { max: 40, value: b.costs, placeholder: "np. 450 albo 300+150" }),
      ...(buyPln(b) == null ? [input("Za ile kupiony?", "buy", { max: 30, placeholder: "np. 900 € albo 3500 zł" })] : []),
    ]);
    if (action === "edit") return modal(`mag:edit-save:${bid}`, "Popraw rower", [
      input(b.ad ? "Rower" : "Rower (nazwę widać w przypomnieniu)", "title", { max: 120, required: true, value: b.title }),
      input("Za ile kupiony?", "buy", { max: 30, value: b.eur != null ? `${b.eur} €` : b.pln != null ? `${b.pln} zł` : "", placeholder: "np. 900 € albo 3500 zł" }),
      input("Kiedy kupiony?", "day", { max: 20, value: plDate(b.boughtAt) }),
      input("Koszty razem w zł (transport, części)", "costs", { max: 40, value: b.costs, placeholder: "np. 450 albo 300+150" }),
      input("Uwagi (tylko dla Ciebie)", "note", { max: 300, style: 2, value: b.note }),
    ]);
    if (action === "del") { stock.remove(bid, user); return show({ content: `🗑 **${md(b.title)}** usunięty z magazynu.`, components: [buttonRow(button(`mag:back:${bid}`, "↩️ Przywróć"), button("mag:list", "◀ Magazyn"))] }); }
    if (action === "later") { const next = plDate(stock.snooze(bid, user)); if (stock.warning()) follow({ content: `⚠️ ${stock.warning()}`, flags: EPHEMERAL }); return onChannel(b, `przypomnę ${next}`); }
    return null;
  }
  if (type !== 5) return null;
  if (action === "ask-save") {
    const ask = parsePln(f("ask"), stock.rate()), day = parseDay(f("day"), t), first = !b.listedAt;
    if (!ask || ask < MIN_ASK) return note(BAD_ASK);
    if (!day) return note(BAD_DAY);
    const listedAt = first || f("day") ? day : b.listedAt, wrong = wrongOrder({ ...b, listedAt });
    if (wrong) return note(wrong);
    return saved(stock.update(bid, { ask, listedAt }, user, first ? "wystawiony" : "nowa cena"), first ? "wystawiony" : "nowa cena zapisana");
  }
  if (action === "sell-save") {
    const sold = parsePln(f("sold"), stock.rate()), day = parseDay(f("day"), t), cost = costs(), buy = f("buy") ? money() : {};
    if (!sold || sold < MIN_ASK) return note(BAD_ASK);
    if (!day) return note(BAD_DAY);
    if (cost.error || buy.error) return note(cost.error || buy.error);
    const wrong = wrongOrder({ ...b, soldAt: day }); if (wrong) return note(wrong);
    return saved(stock.update(bid, { sold, soldAt: day, ...cost, ...buy }, user, "sprzedany"), "sprzedany 🎉");
  }
  if (action === "edit-save") {
    const day = f("day") ? parseDay(f("day"), t) : b.boughtAt, title = f("title").replace(/\s+/g, " ").slice(0, 120), cost = costs(), buy = money();
    if (!title) return note("Wpisz nazwę roweru.");
    if (!day) return note(BAD_DAY);
    if (cost.error || buy.error) return note(cost.error || buy.error);
    const wrong = wrongOrder({ ...b, boughtAt: day }); if (wrong) return note(wrong);
    return show(bikeMessage(stock.update(bid, { title, boughtAt: dayPl(day) === dayPl(b.boughtAt) ? b.boughtAt : day, ...cost, note: f("note").slice(0, 300) || null, ...buy }, user), t));
  }
  return null;
}
