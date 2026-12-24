// v6.72: /rynek na Discordzie — ceny i czas sprzedaży fulli i dirtówek na OLX z własnego zapisu (lib/market.mjs). Wszystko prywatnie i tylko dla zarządzającego serwerem:
// regulamin OLX zabrania udostępniania zebranych danych innym.
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";
import { adUrl, firstDay, lowered } from "./market.mjs";
import { hasMotor, nameOf } from "./market-text.mjs";
import { daysTxt, plDate, zl } from "./stock.mjs";

export const MARKET_COMMAND = {
  name: "rynek", description: "Ile takich rowerów wisi na OLX, po ile i jak długo", type: 1, default_member_permissions: "32",
  options: [{ type: 3, name: "rower", description: "Model, np. Canyon Spectral 2021 albo Giant Trance E+", required: false, max_length: 80 }],
};
const DAY = 24 * 60 * 60 * 1000;
const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const round = (n) => zl(Math.round(n / 50) * 50), day = (n) => daysTxt(Math.round(n));
const ads = (n) => `${n} ${n === 1 ? "ogłoszenie" : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? "ogłoszenia" : "ogłoszeń"}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const span = (a, b) => { const x = Math.round(a), y = Math.round(b); return x === y ? daysTxt(y) : `${x}–${daysTxt(y)}`; }; // „12–71 dni”
const over = (n) => `ponad ${daysTxt(Math.floor(n))}`; // „ponad” musi być prawdą, więc w dół
const time = (t) => new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(t);

const OFF_TEXT = [
  "📊 **Monitor OLX jest wyłączony.**",
  "Po włączeniu laptop sam przegląda ogłoszenia fulli i dirtówek od osób prywatnych (do 10 000 zł): jedna strona co ok. 6 minut (pierwszego dnia co 3), od 7:00 do 23:00, ok. 160 stron dziennie.",
  "Co z tego masz: ile takich rowerów wisi, po ile, jak długo naprawdę stoją (też po wystawieniu od nowa) i jak szybko znikają. Ceny widać po pierwszym dniu, czas sprzedaży po kilku tygodniach.",
  "⚠️ Czyta z Twojego łącza, tego samego, z którego wystawiasz rowery. Tempo jest mniejsze niż przy zwykłym przeglądaniu, a gdy OLX odmówi, monitor staje i daje znać. Regulamin OLX zabrania przekazywania takich danych innym, więc zostają na laptopie i widzisz je tylko Ty.",
].join("\n");
const NOT_SAVED = "Nie udało się tego zapisać na dysku laptopa (brak miejsca albo zablokowany plik).";

// kind = „bez silnika” / „z silnikiem”, gdy są oba rodzaje; other = krótko o tym drugim
export function modelMessage(title, hit, n, now, { kind = "", other = null } = {}) {
  if (!hit.level) return `📊 Nie mam na liście OLX niczego podobnego do „${md(title)}”. Wpisz markę i model, np. \`Canyon Spectral 2021\`.`;
  const cheap = hit.ads.filter((r) => !r.x).sort((a, b) => a.p - b.p).slice(0, 4), many = n.n > 3;
  return [
    `📊 **${md(title)}**${kind ? ` ${kind}` : ""} na OLX, osoby prywatne`, `Dopasowanie: ${hit.level}`,
    n.n ? `**Teraz:** ${ads(n.n)}, ${many ? `połowa za ${round(n.q1).slice(0, -3)}–${round(n.q3)}, środek ${round(n.med)}` : n.min === n.max ? `po ${zl(n.min)}` : `od ${zl(n.min)} do ${zl(n.max)}`}` : "**Teraz:** nie wisi żadne",
    n.n ? `**Jak długo wiszą:** ${many ? `połowa ${over(n.age)}` : span(n.ageMin, n.ageMax)}${many && n.old ? `, ${n.old} z ${n.n} ponad 60 dni` : ""}` : null,
    n.in30 != null ? `**Tempo:** w 30 dni schodzi ok. ${Math.round(n.in30 * 100)}% takich ogłoszeń` : null,
    n.sold ? `**Zniknęły przed terminem (zwykle sprzedane):** ${n.sold}, ${n.sold > 3 ? `środek ${round(n.soldMed)}, połowa w ${day(n.soldDays)}` : `ok. ${round(n.soldMed)}, po ${span(n.soldFrom, n.soldTo).replace(/^1 dzień$/, "1 dniu").replace(/ dni$/, " dniach")}`}` : "**Zniknęły:** jeszcze żadne, za wcześnie na tempo sprzedaży",
    n.cut ? `**Obniżki:** ${n.cut} z ${n.n}, zwykle o ${Math.round(n.cutBy)}%` : null,
    n.dropped ? `Pominięte: ${ads(n.dropped)} (sama rama, części, uszkodzone, zamiana)` : null,
    cheap.length ? `**Najtańsze:**\n${cheap.map((r) => { const url = adUrl(r), name = md(r.t).slice(0, 70), low = Math.round(lowered(r)); return `• ${url ? `[${name}](<${url}>)` : name}: ${zl(r.p)}, ${day((now - firstDay(r)) / DAY)}${low ? `, obniżone o ${low}%` : ""}`; }).join("\n")}` : null,
    other?.n.n ? `${cap(other.kind)}: ${ads(other.n.n)}, środek ${round(other.n.med)}` : null,
    "-# Ceny ofertowe, zwykle trochę wyższe niż przy sprzedaży. Czas liczony od pierwszego ogłoszenia tego roweru.",
  ].filter(Boolean).join("\n").slice(0, 2000);
}
function homeMessage(market, now) {
  const s = market.status(), list = market.models(), quick = list.filter((m) => m.sold >= 5 && m.in30 != null).sort((a, b) => b.in30 - a.in30), slow = list.filter((m) => m.n >= 5).sort((a, b) => b.age - a.age);
  const row = (m) => `• ${md(m.label)}: w 30 dni schodzi ok. ${Math.round(m.in30 * 100)}%, wisi ${m.n}, środek ${m.med ? round(m.med) : "–"}`;
  return [
    `📊 **Rynek fulli i dirtówek na OLX** (osoby prywatne): ${ads(s.active)}, zniknęło już ${s.gone}`,
    s.pausedUntil ? `⏸ Przerwa do ${time(s.pausedUntil)}: ${s.why || "OLX nie wpuścił"}` : s.failSince ? `⚠️ Od ${time(s.failSince)} nie doszła żadna strona OLX, próbuję dalej` : s.now ? `Trwa spis: ${s.now.read} stron z ok. ${s.now.read + s.now.left}` : !s.last ? "Pierwszy spis zaraz ruszy (czyta od 7:00 do 23:00)." : null,
    s.last ? `Ostatni pełny spis: ${s.full ? plDate(s.full) : "jeszcze żaden"}${s.last.holes ? ` (ostatnio nie doszły strony: ${s.last.holes}, więc w tej części nie wiem, co zniknęło)` : ""}` : null,
    quick.length ? `\n**Najszybciej schodzą:**\n${quick.slice(0, 6).map(row).join("\n")}` : s.passes >= 3 ? "\nTempo sprzedaży pokażę, gdy z jakiegoś modelu zniknie co najmniej 5 rowerów." : null,
    slow.length ? `\n**Najdłużej stoją** (połowa ogłoszeń dłużej niż):\n${slow.slice(0, 6).map((m) => `• ${md(m.label)}: ${daysTxt(Math.floor(m.age))}, wisi ${m.n}, środek ${round(m.med)}`).join("\n")}` : null,
    "\nKonkretny rower: `/rynek rower:Canyon Spectral 2021`",
  ].filter(Boolean).join("\n").slice(0, 2000);
}

export function marketInteraction(interaction, { market, stock, manager, now = Date.now, numbers }) {
  const type = interaction.type, id = interaction.data?.custom_id ?? "", command = type === 2 && interaction.data?.name === "rynek";
  if (!market || (!command && !(type === 3 && /^mkt:/.test(id)))) return null;
  const isPrivate = type === 3 && Boolean((interaction.message?.flags || 0) & 64), t = now();
  const show = (content, buttons = [], fresh = false) => ({ type: isPrivate && !fresh ? 7 : 4, data: { content: content.slice(0, 2000), components: buttons.length ? [buttonRow(...buttons)] : [], flags: 64, allowed_mentions: NO_MENTIONS } });
  if (!manager) return show("Rynek OLX widzi tylko osoba zarządzająca serwerem. Regulamin OLX nie pozwala pokazywać tych danych innym.", [], true);
  if (id === "mkt:on" || id === "mkt:off") {
    const on = id === "mkt:on", ok = market.turn(on, t);
    if (!ok) return show(`⚠️ ${NOT_SAVED} ${on ? "Dlatego monitora nie włączam." : "Monitor stoi, ale po ponownym uruchomieniu serwera może ruszyć znowu."}`, [], true);
  }
  if (market.error()) return show(`⚠️ ${market.error()}`, [], true);
  if (!market.isOn() && market.status().active === 0) return show(id === "mkt:off" ? "📊 Monitor OLX wyłączony." : OFF_TEXT, [button("mkt:on", "▶️ Włącz", 3)]);
  // Rower z silnikiem i bez to dwa różne rynki. Bez słowa o silniku pokazuję zwykłe, chyba że prawie wszystkie takie mają silnik.
  const ofModel = (title, fresh = false) => {
    const pick = (motor) => { const hit = market.find(title, { motor }); return { hit, n: numbers(hit.ads, hit.gone, t), kind: motor ? "z silnikiem" : "bez silnika", all: hit.ads.length + hit.gone.length }; };
    const e = pick(true), plain = hasMotor(title) ? null : pick(false), main = plain && plain.all >= (plain.all + e.all) * 0.15 ? plain : e, other = plain && (main === plain ? e : plain);
    return show(modelMessage(title, main.hit, main.n, t, { kind: other?.all ? main.kind : "", other }), [button("mkt:home", "📊 Cały rynek")], fresh);
  };
  const bike = /^mkt:bike:(\w{1,20})$/.exec(id);
  if (bike) { const b = stock?.get(bike[1]); return b ? ofModel(b.title, true) : show("Tego roweru nie ma już w magazynie.", [], true); }
  const asked = command ? String(interaction.data?.options?.find((o) => o.name === "rower")?.value || "").trim().slice(0, 80) : "";
  if (asked) return nameOf(asked).words.size ? ofModel(asked) : show("Wpisz markę i model, np. `Canyon Spectral 2021`.");
  const on = market.isOn();
  return show(`${on ? "" : "⏸ Monitor jest wyłączony, pokazuję to, co zebrał wcześniej.\n"}${homeMessage(market, t)}`, [on ? button("mkt:off", "⏸ Wyłącz") : button("mkt:on", "▶️ Włącz", 3)]);
}
