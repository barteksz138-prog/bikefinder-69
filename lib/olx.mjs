// v6.68 (plan rozbudowy, etap 4): ogłoszenie na OLX i kontrola ceny. W magazynie „📝 Ogłoszenie”: kilka pól (co zrobione, wady, bateria, cena),
// a resztę bot zna z alertu i z zapisanego opisu. Tekst pisze i pasmo z cennika wybiera AI w karcie skanera (ta sama kolejka co tłumacz, lib/reply.mjs).
// Program pilnuje tego, co da się sprawdzić bez AI: długości, telefonów i linków, liczb i części spoza danych, przemilczanego pęknięcia, ceny i zysku.
// Zasady OLX (pomoc.olx.pl, sprawdzone 23.12.2026): ogłoszenie wisi 30 dni, „Przedłuż” działa od 3 dni przed końcem; w większości kategorii 8 zdjęć;
// zdjęcia mają być własne (te z internetu OLX usuwa), bez numeru telefonu; opis nie może podawać innej ceny niż pole „Cena”.
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";
import { redact } from "./reply.mjs";

export const TITLE_MAX = 70, TEXT_MIN = 80, TEXT_MAX = 1900; // opis musi się zmieścić w jednej wiadomości Discorda, żeby dało się go skopiować
export const OLX_DAYS = 30, OLX_WARN = 27;
const HAGGLE = 1.05; // tyle zostawiam na targowanie: cena w ogłoszeniu = realna cena sprzedaży + 5%
const md = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
const zl = (n) => `${Math.round(n).toLocaleString("pl-PL").replace(/\u00a0/g, " ")} zł`;
const hide = (s, max) => redact(String(s ?? "")).text.trim().slice(0, max) || null; // bez telefonów, e-maili, adresów i linków — tekst idzie do pośrednika AI
const cut = (s) => String(s || "").split(" — ")[0].trim() || null; // „przy suporcie (z opisu) — liczone za połowę” → bez kwot

// Zlecenie dla karty skanera. evaluation: ocena z alertu, desc: niemiecki opis, z którym rower był kupiony, form: pola z okienka.
// Ceny, której chce sprzedający, AI nie dostaje: pasmo ma wybrać sama, a porównuje program.
export function olxJob({ b, rec = null, evaluation = null, desc = null, form = {} }) {
  const d = evaluation?.details || {}, ebike = d.typ === "elektryk_gorski" || rec?.ebike === true;
  return {
    kind: "olx", title: hide(b.title, 120), ad: b.ad && b.ad !== b.title ? hide(b.ad, 160) : null, typ: d.typ || (ebike ? "elektryk_gorski" : null),
    known: { rocznik: hide(d.rocznik, 40), rozmiar: hide(d.rozmiar_ramy, 40), rama: hide(d.rama, 80), widelec: hide(d.widelec, 120) },
    crack: hide(cut(d.pekniecie), 160), todo: hide(cut(d.naprawy), 300), desc: hide(desc, 2500),
    spec: hide(form.spec, 150), done: hide(form.done, 500), flaws: hide(form.flaws, 500), extra: hide(form.extra, 300),
  };
}

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f\u20e3]/gu;
const plain = (s) => redact(String(s || "")).text.replace(/\s*\[(?:telefon|e-mail|link|konto|adres)[^\]]*\]/g, "").replace(EMOJI, "").replace(/[*_`~|]/g, "").replace(/^[#>]+\s*/gm, "").replace(/^[•–—]\s*/gm, "- ").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
// Opis kończę na zdaniu albo wierszu („27.5” to nie koniec zdania), tytuł na słowie
const shorten = (s, max) => { if (s.length <= max) return s; const c = s.slice(0, max + 1), i = Math.max(...[...c.matchAll(/[.!?](?=\s)|\n/g)].map((m) => m.index + 1), 0); return (i > max * 0.6 ? c.slice(0, i) : c.slice(0, max)).trim(); };
const shortTitle = (s) => { if (s.length <= TITLE_MAX) return s; const c = s.slice(0, TITLE_MAX + 1), i = c.lastIndexOf(" "); return (i > 40 ? c.slice(0, i) : c.slice(0, TITLE_MAX)).replace(/[\s,;–-]+$/, ""); };
// Liczby z tekstu: „1 200”, „1.200” i „1200” to jedno, „27,5” i „27.5” też. „Gen 4 750 Wh” może znaczyć 4750 albo 4 i 750, więc liczy się każde.
const NUMBER = /\d{1,3}(?:[ .\u00a0]\d{3})+(?:,\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?/g, GROUPED = /^(\d{1,3}(?:[ .\u00a0]\d{3})+)(,\d+)?$/;
const forms = (x) => { const [, whole, rest] = GROUPED.exec(x) || []; return (whole ? [whole.replace(/\D/g, "") + (rest || "").replace(",", "."), whole.replace(/\D/g, ""), ...whole.split(/\D/)] : [x.replace(",", ".")]).map((n) => String(Number(n))); };
const numbers = (s) => new Set((String(s || "").match(NUMBER) || []).flatMap(forms));
const gears = (s) => [...String(s || "").matchAll(/(?<!\d)(\d)\s?[x×]\s?(\d{1,2})(?![\d.,]\d|\d)/giu)].map((m) => [m[0], Number(m[1]), Number(m[2])]);
// Liczby z ogłoszenia, których nie ma w danych. Pojedyncza cyfra tylko tam, gdzie coś znaczy: „1x9”, „4-tłoczkowe”; „1x12” przy danych „2x12” też
const newNumbers = (text, input) => {
  const have = numbers(input), known = gears(input);
  return [
    ...(text.match(NUMBER) || []).filter((x) => { const [whole, ...more] = forms(x); return whole.length > 1 && !have.has(whole) && !(more.length && (have.has(more[0]) || more.slice(1).every((n) => have.has(n)))); }),
    ...(text.match(/(?<!\d)\d(?=[ -]?(?:tłocz|bieg|rzęd|cykl))/gu) || []).filter((x) => !have.has(x)),
    ...gears(text).filter(([, a, b]) => (b < 10 && !have.has(String(b))) || (known.some((g) => g[2] === b) && !known.some((g) => g[1] === a && g[2] === b))).map(([x]) => x),
  ];
};
// Nazwy części, które AI lubi dopisać z katalogu. Jest w ogłoszeniu, a nie ma jej w danych → pytam sprzedającego
const PARTS = /(?<![\p{L}\d])(?:fox|rock ?shox|marzocchi|bomber|suntour|manitou|öhlins|ohlins|x-?fusion|lyrik|pike|zeb|yari|domain|recon|revelation|boxxer|float|dhx2?|dpx2|dps|grip2?|super deluxe|deluxe|monarch|vivid|kashima|factory|performance|rhythm|select\+?|ultimate|shimano|sram|deore|slx|xtr?|saint|zee|cues|gx|nx|sx|x01|xx1|eagle|axs|guide|code|level|maven|db8|g2|magura|mt\d{1,3}|hope|tektro|trp|maxxis|minion|assegai|dissector|aggressor|high roller|schwalbe|magic mary|hans dampf|nobby nic|big betty|continental|kryptotal|vittoria|michelin|dt swiss|mavic|crankbrothers|hunt|newmen|bosch|yamaha|brose|syncdrive|powertube|fazua|reverb|oneup|transfer|bikeyoke|renthal|race ?face|spank|e13|chromag|odi|sdg|fizik|ergon|dvo|pirelli|hayes|formula|cane creek|ext|kenda|wtb|onza|e\*?thirteen|praxis|truvativ|descendant|sun ?ringle|syntace|microshift|clarks|mahle|tq|ep8\d{0,2}|e8000|e7000|steps)(?![\p{L}\d])/giu;
const partKey = (x) => x.toLowerCase().replace(/[\s-]/g, ""), partsOf = (s) => new Set((String(s || "").match(PARTS) || []).map(partKey));
const money = (x) => { const n = Math.round(Number(x)); return x != null && Number.isFinite(n) && n >= 300 && n <= 100000 ? n : null; };
const round50 = (n) => Math.round(n / 50) * 50, asking = (n) => Math.ceil((n * HAGGLE) / 100) * 100;

// ── Stan ramy z tekstu ── po kawałku, bo „nowe klocki, rama pęknięta” i „rama cała, pęknięty wyświetlacz” znaczą co innego. Bez polskich znaków, bo tak się pisze z telefonu.
const flat = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l").replace(/[–—-]/g, " ").replace(/\bpek\. ?/g, "pekniety ").replace(/\bramie? korb\w*/g, "korba").replace(/\bramk\w*/g, "oslona")
  .replace(/\btyln\w* widel\w*/g, "wahacz").replace(/\b(?:(?:gorn|doln|podsiodl)\w* rur\w*|rur\w* (?:gorn|doln|podsiodl)\w*|glow(?:k\w*|ce)(?: sterow\w*)?|trojkat\w*)/g, "rama").replace(/[^\S\n]+/g, " ");
const BREAK = "(?:mikro)?(?:pekni|pekl|peka|popekan|spekan|crack)\\w*", FIX = "(?:naprawion|naprawian|naprawil|po naprawie|(?:po|ze|za|ob|przy|w)?spawa?[nl]|(?:za|prze|pod)?laminowa[nl]|(?:s|za|prze)?klej(?:on|eni)|(?:s|za)?kleil|regenerowan)\\w*";
const GEAR = "(?:wyswietl|ekran|licznik|elektro|szyb|szklo|szprych|obrecz|felg|kol[oae]\\b|piast|opon|detk|hamul|klock|tarcz|klamk|dzwigni|manetk|przerzut|naped|hak|lancuch|kaset|zebat|korb|pedal|sztyc|siod[el]|kierownic|most[ek]|chwyt|grip|sterow|widel|golen|amortyz|damper|lozysk|tulej|silnik|bateri|akumul|ladowark|kabel|wtyczk|oslon|blotnik|naklej|plastik|zaslep|pokryw|obudow|lamp|swiatl|link|pancerz|bagazn|nozk|stopk|koszyk|bidon|dzwon|uchwyt|srub|nakret|zawor|wentyl|lakier(?!ow)|klar)\\w*";
const BODY = "(?:ram(?:a|y|e|ie|o)|wahacz\\w*)\\b", SPOT = /\b(?:suport|muf|spaw(?:ie|u|em|ach)\b)/, MATERIAL = /\b(?:karbon|carbon|rur)/, LATER = /\b(?:znow|ponown|kolejn|swiez|teraz|nadal|dalej|wciaz|obecnie|nowe|tez|takze|rowniez|drug)/;
const at = (p, src) => p.trim().split(" ").flatMap((w, i) => (new RegExp(`^${src}`).test(w) ? [i] : [])), gap = (xs, ys) => Math.min(...xs.flatMap((x) => ys.map((y) => Math.abs(x - y))), 99);
// → { crack, fix: Set części („rama”, „wahacz”), again: znowu pęknięta, bare: „naprawione” bez słowa, co, whole / unfixed: zaprzeczenie }. nouns: w polu „co zrobione” liczy się też „naprawa ramy”
const LIST = /\b(?:bez|brak|zadn\w*|zero|nie ma)\b[^.;!?()\n]{0,90}/g; // „bez luzów, skrzywień, pęknięć itp.”: przeczenie idzie przez całe wyliczenie
export function frameTalk(text, nouns = false) {
  const out = { crack: new Set(), fix: new Set(), again: false, bare: false, whole: false, unfixed: false }, NOT = "\\b(?:bez|brak|zadn\\w*|nigdy|nie|zero|0|woln\\w* od)\\b(?: (?!tylko\\b)\\w+){0,3}? ";
  const said = flat(text).replace(/\b(?:pusci\w*|strzeli\w*|rozesz\w* sie) (?:na |przy )?spaw\w*|\bspaw\w* (?:pusci|strzeli)\w*/g, "pekl spaw").replace(new RegExp(`(\\b${BREAK}) (?:karbonu?|carbonu?|aluminium|alu)\\b(?! ${GEAR})`, "g"), "$1 rama").replace(LIST, (m) => m.replace(/,\s*(?:(?:ani|i|czy|oraz|lub) )?(?=(?:\w+ ){0,3}(?:mikro ?)?(?:pekniec|spekan)\b)/g, ", bez "));
  for (let p of said.split(/[.,;:!?()\n/]| (?:ale|lecz|jednak|natomiast|za to) /)) {
    const other = at(p, GEAR).length && !at(p, BODY).length, drop = (re, flag) => { p = p.replace(re, () => { if (!other) out[flag] = true; return " "; }); }; // „hamulec do naprawy” nie mówi nic o ramie
    drop(/\bnie(?=pekni)\w*/g, "whole"); drop(new RegExp(`\\bnigdy\\b(?: (?!tylko\\b|jedynie\\b)\\w+){0,6}? ${BREAK}`, "g"), "whole"); drop(/\bnie(?=napraw|spawa|klejon|laminow|zrobion)\w*/g, "unfixed"); drop(new RegExp(`${NOT}${BREAK}(?: (?:i|ani|czy|oraz|lub) (?:\\w+ )?${BREAK})*`, "g"), "whole"); drop(new RegExp(`${NOT}(?:${FIX}|zrobion\\w*)(?: (?:i|ani|czy|oraz|lub) (?:\\w+ )?(?:${FIX}|zrobion\\w*))*`, "g"), "unfixed");
    drop(/\b(?:do|wymaga|przed|koszt|trzeba|mozna|czeka\w*|planuj\w*|bedzie|oddan\w*)\b(?: \w+){0,2} (?:napraw|spaw|klej|lamin)\w*/g, "unfixed"); drop(/\bram\w* (?:jest )?(?:cala|ok|zdrow\w*|prosta|nieuszkodz\w*|idealn\w*)\b/g, "whole");
    p = p.replace(/\bmocowani\w* \w+/g, " rama ").replace(new RegExp(`\\b(?:przy|kolo|obok|pod|nad)(?: \\w+){0,2}? ${GEAR}(?: ${GEAR})*(?: na ram\\w*)?`, "g"), " ").replace(new RegExp(`\\b${GEAR}(?: \\w+)? (?:ram|wahacz|rur|karbon)\\w*`, "g"), " oslona ").replace(/\bpo naprawie/g, "naprawiony").replace(/ +/g, " ");
    const gear = at(p, GEAR), body = at(p, BODY), broken = at(p, BREAK), fixed = at(p, nouns ? `(?:${FIX}|naprawa\\b)` : FIX), loose = !gear.length && MATERIAL.test(p), which = () => (/\bwahacz/.test(p) ? "wahacz" : "rama");
    if (broken.length && (body.length ? gap(broken, body) <= gap(broken, gear) : loose || SPOT.test(p) || !gear.length)) { out.crack.add(which()); if (LATER.test(p)) out.again = true; }
    if (fixed.length && (body.length ? gap(fixed, body) <= gap(fixed, gear) : loose)) out.fix.add(which()); else if (fixed.length && !gear.length && !SPOT.test(p)) out.bare = true;
  }
  return out;
}
const NEW_FRAME = /\bwymian\w* ram[ye]\b|\bram[ae] (?:\w+ ){0,2}wymienion|\bwymieni(?:on|l)\w* ram[ae]\b|\bnow[aey] ram[ae]\b/, NEW_ARM = /\bwymian\w* wahacz|\bwahacz (?:\w+ ){0,2}wymienion|\bwymieni(?:on|l)\w* wahacz|\bnow\w+ wahacz/;
const crackOf = (job) => { const s = String(job.crack || "").replace(/\s*\([^)]*\)\s*$/, "").trim(); return s && !/^(?:brak|nie|bez)\b/.test(flat(s)) ? s : null; }; // „brak” to nie miejsce pęknięcia
// Pierwszeństwo: to, co sprzedający pisze teraz, potem to, co było wiadomo przy zakupie, i słowo AI (ai)
export const frameOf = (ai, job) => {
  const now = frameTalk([job.spec, job.extra, job.flaws].filter(Boolean).join(". ")), done = frameTalk(job.done, true), title = frameTalk(job.title);
  const crack = crackOf(job), work = flat(job.done), before = Boolean(crack) || title.crack.size > 0, fix = new Set([...now.fix, ...done.fix]);
  if (now.again && now.crack.size) return "pęknięta";
  if (!now.crack.size && (NEW_FRAME.test(work) || (NEW_ARM.test(work) && /wahacz/.test(flat(crack || job.title))))) return "cała";
  if ([...now.crack].some((x) => fix.size && !fix.has(x))) return "pęknięta"; // naprawiony wahacz, a pęknięta rama
  if (fix.size || ((now.crack.size || done.crack.size || before) && (now.bare || done.bare))) return "naprawiana";
  if (now.crack.size || done.crack.size) return "pęknięta";
  return ai === "naprawiana" ? ai : before || ai === "pęknięta" ? "pęknięta" : "cała";
};

// Stan ramy musi być w opisie, a nie tylko w tytule. Gdy AI go pominęła, program dopisuje zdanie po pierwszym akapicie. Opis sprzeczny z danymi w ogóle nie wychodzi.
const LIABLE = "za przemilczaną wadę odpowiadasz", WRONG = "AI źle opisała stan ramy. Spróbuj jeszcze raz.";
function discloseFrame(text, frame, job, sure) {
  const told = frameTalk(text), crack = told.crack.size > 0, fixed = told.fix.size > 0 || (crack && told.bare);
  if (frame === "cała") return crack && !fixed && sure ? { text, warning: "W opisie jest pęknięta rama, a z Twoich danych to nie wynika. Sprawdź tekst." } : { text };
  if (frame === "pęknięta" ? fixed || (told.whole && !crack) : (crack && told.unfixed && !fixed) || (!crack && !fixed && (told.unfixed || told.whole))) return { error: WRONG };
  if (frame === "pęknięta" ? crack && !told.whole : crack || fixed) return { text };
  const place = crackOf(job), where = place && /^[\p{L}\s,.-]{3,80}$/u.test(place) ? ` (${place})` : "";
  const add = frame === "pęknięta" ? `Uwaga: rama jest pęknięta${where}.` : where ? `Rama była pęknięta${where} i jest po naprawie.` : "Rama jest po naprawie.";
  const body = shorten(text, TEXT_MAX - add.length - 2), i = body.indexOf("\n\n");
  return { text: i < 0 ? `${body}\n\n${add}` : `${body.slice(0, i)}\n\n${add}${body.slice(i)}`, warning: `AI pominęła stan ramy, więc dopisałem do opisu: „${add}” Uzupełnij, gdzie i co z tym zrobiono: ${LIABLE}.` };
}
// Kwota w ogłoszeniu. „7 tys.” i „7k” tylko po słowie o cenie: „przebieg 2 tys.” i „karbon 3K” to nie pieniądze
const MONEY = /\d[\d .]*(?:,\d\d)?\s?(?:zł|zl|pln|€|eur(?:o)?)(?!\p{L})|(?<!\p{L})(?:€|eur|pln)\s?\d{3,}|\d{3,},-|(?<!\p{L})(?:cen\p{L}*|za|oddam|koszt\p{L}*|wart\p{L}*)\s[^.\n]{0,20}?\d[\d.,]*\s?(?:tys|tyś|k)(?!\p{L})(?!\.?\s?(?:km|kilom))/iu;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// v6.69: ogłoszenie z pól od AI układa program, więc zawsze wygląda tak samo: wstęp, stan ramy, lista części, co zrobione, wady, zestaw, zaproszenie
const ORDER = ["Rama", "Widelec", "Amortyzator", "Napęd", "Hamulce", "Koła", "Silnik i bateria", "Przebieg"], CLOSING = "Rower można obejrzeć i sprawdzić na miejscu. Więcej zdjęć wyślę na życzenie.";
const EMPTY = /^(?:brak(?: danych| informacji| wad)?|nieznan[yae]|nie wiadomo|nie podano|null|undefined|n\/a|[\s.–-]*)\.?$/iu;
const field = (x) => { const s = plain(Array.isArray(x) ? x.join(", ") : typeof x === "object" ? "" : x).replace(/\n+/g, " ").replace(/(\d{1,2})[- ]?fach(?!\p{L})/giu, "$1 biegów").replace(/(\d)\s?Zoll(?!\p{L})/giu, "$1 cali").replace(/^["„]([^"„”]*)["”]$/, "$1").trim(); return EMPTY.test(s) ? "" : s; };
const dot = (s) => (s && !/[.!?]$/.test(s) ? `${s}.` : s);
// v6.71: materiał ramy po polsku („Carbon” → „karbon”), ale „Carbon C” i „Carbon CC” to nazwy wersji Santa Cruz
const frameWords = (s) => s.replace(/(?<![\p{L}\d])carbon(?![\p{L}\d]|\s?(?:CC?|SLX?|CF|FS)(?![\p{L}\d]))/giu, "karbon").replace(/(?<![\p{L}\d])alu(?![\p{L}\d])/giu, "aluminium");
const compose = (a) => {
  if (!a.wstep) return plain(a.opis); // karta skanera sprzed v6.69 oddaje gotowy opis
  const parts = a.osprzet && typeof a.osprzet === "object" ? a.osprzet : {}, rows = (pairs, mark, end) => pairs.map(([k, v]) => [k, field(v)]).filter(([, v]) => v).map(([k, v]) => `${mark}${k}: ${end(v)}`).join("\n");
  return [dot(field(a.wstep)), dot(field(a.rama_stan)), rows(ORDER.map((k) => [k, k === "Rama" ? frameWords(field(parts[k])) : parts[k]]), "- ", (v) => v.replace(/\.$/, "")), rows([["Zrobione", a.zrobione], ["Wady", a.wady], ["W zestawie", a.zestaw]], "", dot), CLOSING].filter(Boolean).join("\n\n");
};
const short = (s, max) => { if (s.length <= max) return s; const c = s.slice(0, max); return `${c.slice(0, Math.max(c.lastIndexOf(" "), max / 2))}…`; };

// Odpowiedź karty skanera { ad: { tytul, wstep, rama_stan, osprzet, zrobione, wady, zestaw, brakuje }, price: { od, do, cena, polka, wiersz, zrodlo, rama } | null } → gotowe ogłoszenie albo { error }.
// zrodlo: „cennik” i „kategoria” tylko wtedy, gdy karta znalazła to pasmo w bazie, inaczej „szacunek”.
export function checkOlx(ans, job, now = Date.now()) {
  const a = ans?.ad && typeof ans.ad === "object" ? ans.ad : {}, p = ans?.price && typeof ans.price === "object" ? ans.price : null;
  const title = shortTitle(plain(a.tytul).replace(/\n/g, " ").replace(/\p{Lu}{5,}/gu, (w) => w[0] + w.slice(1).toLowerCase())), frame = frameOf(p?.rama, job);
  const body = shorten(compose(a), TEXT_MAX);
  if (title.length < 10 || body.length < TEXT_MIN) return { error: "AI nie napisała pełnego ogłoszenia. Spróbuj jeszcze raz." };
  const { text, warning, error } = discloseFrame(body, frame, job, Boolean(p)), all = `${title}\n${text}`;
  if (error) return { error };

  // Pasmo jest dla roweru z całą ramą: pęknięty liczę za połowę (decyzja właściciela), a dla naprawianego baza nie ma ceny
  const k = frame === "pęknięta" ? 0.5 : 1; let od = money(p?.od), up = money(p?.do), sale = null;
  if (!od || !up || od > up || up > od * 2.5) od = up = null;
  else {
    const said = money(p?.cena), real = (said ? clamp(said, od, up) : (od + up) / 2) * k;
    od = Math.round(od * k); up = Math.round(up * k); if (frame !== "naprawiana") sale = clamp(round50(real), od, up);
  }

  const input = [job.title, job.ad, Object.values(job.known), job.crack, job.todo, job.desc, job.spec, job.done, job.flaws, job.extra].flat().filter(Boolean).join(" | "), parts = partsOf(input);
  const strange = [...new Set([...(all.match(PARTS) || []).filter((x) => !parts.has(partKey(x))), ...newNumbers(all, input)])];
  return {
    title, text, at: now, od, up, sale, start: sale ? asking(sale) : null, frame, source: od ? (["cennik", "kategoria"].includes(p.zrodlo) ? p.zrodlo : "ai") : p ? null : "brak",
    shelf: od && p.polka && !/^(?:null|brak)$/i.test(p.polka) ? plain(p.polka).replace(/\n/g, " ").slice(0, 30) || null : null, row: od ? plain(p.wiersz).replace(/\n/g, " ").slice(0, 80) || null : null,
    missing: (Array.isArray(a.brakuje) ? a.brakuje : []).map((x) => short(field(x), 140)).filter(Boolean).slice(0, 4), strange: strange.slice(0, 30),
    warnings: [warning, MONEY.test(all) ? "W ogłoszeniu jest kwota. OLX nie pozwala podawać innej ceny niż w polu „Cena”." : null].filter(Boolean),
  };
}

// Miejsce ceny w paśmie: null, gdy pasma nie ma. Cena w ogłoszeniu ma zapas na targowanie, więc trochę ponad pasmo to jeszcze nie „za drogo”.
export const priceFit = (price, od, up) => (!price || !od || !up ? null : price < od ? `${Math.max(1, Math.round((1 - price / od) * 100))}% poniżej pasma` : price > asking(up) ? `${Math.max(1, Math.round((price / up - 1) * 100))}% powyżej pasma` : "w paśmie");
const band = ({ od, up }) => (od === up ? zl(od) : `${zl(od).slice(0, -3)}–${zl(up)}`); // „6900–8800 zł”
// Jedna linia na karcie roweru
export const bandLine = (ad, ask = null) => {
  if (!ad?.od) return null;
  const name = { cennik: "Cennik", kategoria: "Podobne rowery" }[ad.source] || "Szacunek AI";
  return `${name}: ${band(ad)}${ad.frame === "naprawiana" ? " z całą ramą" : ask ? ` · Twoja cena ${priceFit(ask, ad.od, ad.up)}` : ""}`;
};
const PHOTOS = ["cały rower od strony napędu", "druga strona", "kokpit", "napęd z bliska", "widelec i golenie", "amortyzator", "koła i hamulce", "wady z bliska"];
export const photoTip = (ebike) => `**Zdjęcia** (8, zrób własne): ${(ebike ? [...PHOTOS.slice(0, 5), "wyświetlacz z przebiegiem", "bateria", "wady z bliska"] : PHOTOS).join(", ")}. OLX usuwa zdjęcia z internetu, także te z niemieckiego ogłoszenia.`;

// Wiadomość z podsumowaniem (prywatna) i dwie osobne do skopiowania: tytuł i opis. cost: ile rower kosztował razem (zł) albo null; ask: cena, z którą porównuję (null = zaproponuj)
export function olxMessage(b, ad, { cost = null, ebike = false, ask = null } = {}) {
  const fit = priceFit(ask, ad.od, ad.up), fixed = ad.frame === "naprawiana", what = ad.row ? ` (${md(ad.row)})` : "", list = (xs, max) => xs.slice(0, max).join(", ") + (xs.length > max ? ` i jeszcze ${xs.length - max}` : "");
  const prices = [...new Set([ask || ad.start, ad.sale].filter(Boolean))].filter((p, i) => i === 0 || p < (ask || ad.start));
  const main = [
    `📝 **${md(b.title)}** · ogłoszenie na OLX`,
    ad.source === "cennik" ? `**Cennik:** ${band(ad)}${ad.shelf ? `, półka ${md(ad.shelf)}` : ""}${what}.` : ad.source === "kategoria" ? `**Cena:** tego modelu nie ma w cenniku. Podobne rowery: ${band(ad)}${what}.` : ad.source === "ai" ? `**Cena:** w cenniku tego nie ma. AI szacuje ${band(ad)}, więc porównaj z ogłoszeniami.`
      : ad.source === "brak" ? "**Cena:** AI nie odpowiedziała na pytanie o cenę. Kliknij „Popraw dane” i wyślij jeszcze raz." : "**Cena:** nie mam z czym jej porównać. Sprawdź podobne ogłoszenia na OLX.",
    ad.od && ad.frame === "pęknięta" ? "To połowa ceny takiego roweru z całą ramą, bo rama jest pęknięta." : null,
    ad.od && fixed ? `To cena z całą ramą. Po naprawie ramy kupujący płacą mniej, a ile, tego cennik nie wie${ask ? `. Twoje ${zl(ask)} to ${Math.round((ask / ((ad.od + ad.up) / 2)) * 100)}% ceny z całą ramą` : `. Połowa to ${band({ od: Math.round(ad.od / 2), up: Math.round(ad.up / 2) })}`}.` : null,
    fixed ? null : ask ? (fit ? `Twoje ${zl(ask)} jest ${fit}.${ask > asking(ad.up) ? " Rower może długo stać." : ask < ad.od && ad.start ? ` Możesz spróbować ${zl(ad.start)}.` : ""}${ad.sale && ad.sale < ask ? ` Licz na ok. ${zl(ad.sale)}.` : ""}` : null) : ad.start ? `Wystaw za **${zl(ad.start)}**, a licz na ok. **${zl(ad.sale)}**.` : null,
    cost != null && prices.length ? `Zysk: ${prices.map((p) => `${zl(p - cost)} przy ${zl(p)}`).join(", ")}.` : null,
    ad.name && ad.name !== b.title ? "⚠️ Rower ma teraz inną nazwę niż w tym ogłoszeniu. „Popraw dane” napisze je od nowa." : null,
    ...ad.warnings.map((w) => `⚠️ ${md(w)}`),
    ad.strange.length ? `⚠️ Sprawdź, bo nie mam tego w danych: ${md(list(ad.strange, 10))}.` : null,
    ad.missing.length ? `✏️ Kupujący o to zapyta: ${ad.missing.map((x) => md(/[?…]$/.test(x) ? x : x.replace(/[.;]+$/, "") + "?")).join(" ")}` : null,
  ].filter(Boolean).join("\n").slice(0, 1890);
  const hint = "Tytuł i opis są niżej, każdy osobno: przytrzymaj wiadomość i wybierz „Kopiuj tekst”.", full = [main, photoTip(ebike), hint].join("\n"); // gdy brakuje miejsca, wypada lista zdjęć, a nie ostrzeżenia
  return {
    content: full.length <= 2000 ? full : `${main}\n${hint}`, allowed_mentions: NO_MENTIONS,
    components: [buttonRow(...(b.soldAt ? [] : [button(`mag:ask:${b.id}`, b.listedAt ? "📢 Nowa cena" : "📢 Wystawiony", 1)]), button(`mag:olxform:${b.id}`, "✏️ Popraw dane"), button(`mag:open:${b.id}`, "◀ Rower"))],
    follow: [ad.title, ad.text].map((t) => ({ content: t, allowed_mentions: NO_MENTIONS, flags: 64 | 4 })),
  };
}
