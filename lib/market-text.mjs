// v6.72: co wynika z tytułu i opisu ogłoszenia roweru na OLX: rocznik, czy to w ogóle cały sprawny rower, silnik, nazwa modelu, ten sam rower wystawiony ponownie.
// Same funkcje, bez zapisu. Sprawdzone na 56 opisach i 20 parach wymyślonych przez ChatGPT i Gemini (tests/dane/olx-*.json), a 24.12.2026 też na 309 prawdziwych ogłoszeniach w przeglądarce.
import { frameTalk } from "./olx.mjs";

export const plain = (s) => String(s ?? "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").replace(/[„”"″]/g, '"').replace(/[\u00a0\u202f]/g, " ");

// ── Rocznik ── „2021”, „21r”, „MY22”, „2k21”. W tytule wystarczy sam rok, w opisie musi stać przy słowie „rocznik”, „model” albo „rower z”, bo inaczej to
// zwykle data zakupu, serwisu, gwarancji albo rok innej części.
const YEAR = String.raw`(?:(20[0-2]\d)|my\s?'?(\d\d)|2k([0-2]\d)|([0-2]\d)(?=\s?r(?:\.|ok\b|\b)))(?![\d])`;
const UNIT = String.raw`(?!\s?(?:zl|pln|km|eur|€|wh|mm|kg|gr?\b)|[.,]\d)`;
const PART = /\b(?:kola|kolo|kol|obrecze|widelec|widel\w*|amortyzator\w*|damper\w*|rama|ramy|rame|hamulc\w*|opon\w*|naped\w*|bateri\w*|silnik\w*|sztyc\w*|korb\w*|osprzet\w*)\b[^.!?\n]*$/;
const MONTH = String.raw`(?:stycz(?:en|nia|niu)|lut(?:y|ego|ym)|mar(?:zec|ca|cu)|kwie(?:cien|tnia|tniu)|maj[au]?|czerw(?:iec|ca|cu)|lip(?:iec|ca|cu)|sierp(?:ien|nia|niu)|wrze(?:sien|snia|sniu)|pazdziernik\w*|listopad\w*|grud(?:zien|nia|niu))`;
const NOT_MODEL = new RegExp(String.raw`(?:\b(?:gwarancj\w*|kupion\w*|kupil\w*|zakup\w*|nabyt\w*|serwis\w*|przeglad\w*|faktur\w*|paragon\w*|kod\w*|do|od|w|przed|po|nie mylic z\s?\w*)|\b${MONTH})\s*(?:roku\s*)?$`);
const SPAN = /(?<!\d)(20[0-2]\d)\s*[-/]\s*(?:20)?([0-2]\d)(?![\d.,]|\s?(?:"|''|cal|er))/; // „2021-2022”, „2021/22”: nie wiadomo, który; „2021 - 29"” to koła
const toYear = (m, max) => { const y = Number(m[1] || `20${m[2] || m[3] || m[4]}`); return y >= 2005 && y <= max ? y : null; };
export function yearOf(title, desc = "", now = Date.now()) {
  const max = new Date(now).getFullYear() + 1, found = (text, re, ok) => { const out = []; for (const m of text.matchAll(re)) { const y = toYear(m, max), before = text.slice(Math.max(0, m.index - 60), m.index); if (y && ok(before, m)) out.push({ y, named: /\b(?:rocznik\w*|model\w*|rok)\s*:?\s*$/.test(before) || Boolean(m[2]) }); } return out; };
  const t = plain(title), span = SPAN.exec(t), next = span && Number(`20${span[2]}`) - Number(span[1]); if (next && Math.abs(next) <= 2 && Number(`20${span[2]}`) <= max) return null;
  const inTitle = found(t, new RegExp(String.raw`(?<![\w.,])${YEAR}${UNIT}`, "g"), (before) => !NOT_MODEL.test(before));
  const named = inTitle.filter((x) => x.named), best = new Set((named.length ? named : inTitle).map((x) => x.y));
  if (best.size === 1) return [...best][0];
  if (best.size > 1) return null;
  const d = plain(desc), LEAD = String.raw`(?:rocznik\w*|rok\w* (?:prod\w*|model\w*)|model\w*(?: rok\w*)?|rower\w*(?: jest)? z(?: roku)?|full\w* z(?: roku)?|\brok)\s*(?:to|jest|:|-)?\s*`;
  const inDesc = new Set(found(d, new RegExp(LEAD + YEAR + UNIT, "g"), (before, m) => !PART.test(before) && !NOT_MODEL.test(before) && !/\bnie mylic\b[^.!?]*$/.test(before) && !/^\s*(?:albo|lub|czy|\/|-)\s*(?:20)?\d\d\b/.test(d.slice(m.index + m[0].length))).map((x) => x.y));
  return inDesc.size === 1 ? [...inDesc][0] : null;
}

// ── Co jest na sprzedaż ── null = cały, sprawny rower; inaczej powód, dla którego cena nie mówi nic o cenie takiego roweru
const PARTS_FIRST = /^\W*(?:sprzedam |oddam )?(?:sam[aey]? )?(?:kola|kolo|komplet kol|zestaw kol|wahacz|damper|amortyzator|widelec|przerzutk\w*|korb\w*|naped|hamulc\w*|silnik|bateria|siod\w*|sztyca|opon\w*|manetk\w*)\b/;
// Rama pękła kiedyś, a teraz jest nowa z gwarancji. „Można wymienić na nową” to dalej pęknięta.
const REPLACED = /\b(?:ram[aey]|wahacz\w*) (?:\w+ ){0,2}wymieni(?:on|l)\w* na now\w+|\bwymieni(?:on|l)\w* (?:ram[aey]|wahacz\w*) na now\w+|\b(?:dostal\w*|przyslal\w*|przyszl\w*) (?:\w+ ){0,2}now[aey]\w*(?: ram\w*| wahacz\w*)? (?:z|w ramach|na) gwarancj/;
export function notBike(title, desc = "") {
  const no = (x) => x.replace(/\b(?:nie|bez|nigdy|zadn\w*)\b[^.!?,;\n]{0,25}\b(?:spawan|(?:za|prze|pod)?laminowa)\w*/g, " ").replace(/\bnie\b[^.!?;\n]{0,60}\bna czesci\b/g, " "); // „nigdy nie była spawana”, „nie sprzedaję na części”
  const t = no(plain(title)), d = no(plain(desc)), all = `${t}. ${d}`;
  if (/^\W*(?:sprzedam |oddam )?(?:sam[aey]? |gol[aey]? )?(?:rama|rame|frame|frameset)\b/.test(t) || /\brama (?:oraz|plus|\+) /.test(t) || /\b(?:sam[aey]?|gol[aey]?|tylko|wylacznie) ram[ae]\b|\brama z damperem\b/.test(all)) return "rama";
  if (PARTS_FIRST.test(t) || /\bna czesci\b/.test(all) || /\bogloszenie dotyczy (?:kompletu |zestawu |samych )/.test(d)) return "czesci";
  if (/^\W*(?:zamieni\w*|zamiana|wymieni\w*)\b/.test(t)) return "zamiana";
  if (REPLACED.test(all)) return null;
  const f = frameTalk(`${title}. ${desc}`);
  if ((f.crack.size && !f.whole) || f.fix.size || (f.crack.size && f.bare) || /\b(?:do naprawy|nie (?:po)?jezdzi|nie pojedzie|nie nadaje sie do jazdy|do jazdy (?:sie )?nie nadaje|niesprawn\w*|bez kol|(?:za|prze|pod)?laminowa[nl]\w*|\w{0,4}spawan\w*)\b/.test(all.replace(/\bnic do naprawy\b/g, " "))) return "uszkodzony";
  return null;
}
// Dirtówka po tytule: OLX na „dirt” dokłada też rowery, które mają to słowo tylko w opisie albo wcale
export const isDirt = (title) => /\bdirt|\bbruce\b|two ?(?:6|six)|\bgamer\b|\bshine\b|\bstit?ch|\bslope\b|\bslush\b|\bkiez\b|\bwhip\b|\bmovement\b|\bmovment\b|\bzircus\b|\bmetropolis\b|\bdecade\b|\bcapital\b|\bjackal\b|\bvoltage yz|\brampage\b|\bshonky\b|\bticket\b|\balcatraz\b|\btrickshot\b/.test(plain(title));
export const hasMotor = (title, desc = "") => {
  const x = `${plain(title)}. ${plain(desc)}`.split(/[.!?\n]/).filter((s) => !/\bzamian|\bzamieni|\binteresuje mnie\b/.test(s)).join(". ")
    .replace(/\b(?:przerzut\w*|osprzet\w*|naped\w*|manetk\w*|sztyc\w*|zmian\w* biegow)\s+elektryczn\w*|\belektryczn\w*\s+(?:przerzut|osprzet|naped|manetk|sztyc|zmian|axs|di2|grup)\w*/g, " "); // elektryczne przerzutki to nie silnik
  return /\belektry(?:k|cz)\w*|\b(?:levo|kenevo|decoy|macina|overvolt|powerplay|eride|vlt)\b|\btrek rail\b|\b(?:spectral|torque|neuron|strive)\s?:?\s?on\b|\be-?(?:bike|mtb)\w*|\bhybrid\b|\bbosch\b|\bbrose\b|\b(?:shimano )?ep-?(?:8|800|600|6)\b|\b\d{3} ?wh\b|\bsyncdrive\b|(?<![\w+])e\+/.test(x);
};

// ── Nazwa modelu ── słowa i liczby, które zostają po odjęciu tego, co jest w każdym ogłoszeniu (stan, rozmiar, kolor, osprzęt)
const COMMON = new Set(`rower rowerek rowery rowerow bike bikes mtb full ful fulla fulle fully suspension zawieszenie pelne enduro endurak trail trailowy downhill dh fr freeride am allmountain mountain all xc gorski gorska gorskie gravity park bikepark
karbon karbonowy karbonowa carbon alu aluminium aluminiowy stan bdb db idealny idealna super okazja okazyjnie pilnie pilne sprzedam sprzedaz sprzedaje tanio taniej nowy nowa nowe jak sklepu uzywany zadbany zadbana swietny piekny polecam aktualne aktualny wciaz
rozmiar rozm roz size rama ramy ramie kola kolo kolach cal cali cale calowy calowe opony opon naped napedzie osprzet amortyzator amortyzacja amortyzatory widelec damper hamulce sztyca myk regulowana przebieg gwarancja faktura fv raty wysylka
rocznik rok model wersja wersji edycja zamiana zamienie zamieniam na za do z w od po ze i oraz lub bez dla ten ta to przod tyl malo jezdzony serwis serwisie po pekniety pekniecie pekieta peknieta custom skok
czarny czarna czarnym bialy biala czerwony czerwona niebieski niebieska zielony zielona szary szara zolty zolta pomaranczowy pomaranczowa srebrny srebrna granatowy fioletowy brazowy rozowy oliwkowy grafitowy turkusowy mat matowy polysk
bardzo dobry dobra dobre dobrym cena cenie ceny cenowa promocja konca gratis gratisy dodatki dodatkami dokumenty papiery doinwestowany doinwestowana roku lat prod produkcji przebiegu tylko niski niska maly mala duzy duza
damski damska meski meska dzieciecy dziecieca mlodziezowy zjazdowy zjazdowa trekingowy trekkingowy zadan specjalnych serwisowany gotowy gotowa jazdy odbior wysle pln zl prezent swieta swiat nie typu marki marka firmy
fox rockshox rock shox sram shimano gx nx sx xt xtr slx deore cues xx1 x01 x0 xo eagle axs dropper lyrik lyric pike zeb yari factory performance elite float dpx2 dhx kashima magura hope dt swiss maxxis bosch brose yamaha ep8 ep800 cx wh bateria silnik elektryczny elektryk elektryczna ebike emtb km kg mm`.split(/\s+/));
const SIZES = new Set(["xxs", "xs", "s", "m", "l", "xl", "xxl", "s1", "s2", "s3", "s4", "s5", "s6"]), WHEELS = new Set(["26", "27", "27.5", "275", "29", "28", "650b"]);
const ALIAS = new Map(Object.entries({ spec: "specialized", speca: "specialized", specialised: "specialized", santacruz: "santa cruz", stupmjumper: "stumpjumper", commencall: "commencal", darthmoor: "dartmoor", dartmor: "dartmoor", dartmoore: "dartmoor", movment: "movement", tabu: "tabou", speecialzed: "specialized", specjalized: "specialized", spezialized: "specialized", kelys: "kellys", nsbikes: "ns", sesion: "session" }));
const SPEC_OTHER = /\b(?:stu[mp]+j\w*|stumpy|status|camber|epic|levo|kenevo|demo|pitch|rockhopper|big ?hit|sx trail|hardrock)\b/;
export function nameOf(title) {
  const words = new Set(), nums = new Set();
  const t = plain(title).replace(/,(?=\d)/g, ".").replace(new RegExp(String.raw`(?<![\w.])${YEAR}(?:\s?r(?:ok|\.)?(?![a-z]))?`, "g"), " ").replace(/\b\d{2}(?:[.,]\d)?\s?(?:"|''|cal\w*|['-]?ers?\b)/g, " ").replace(/\b\d{3}\s?\/\s?\d{3}\b/g, " ").replace(/\b\d{3}\s?(?:wh|mm|km)\b/g, " ")
    .replace(/\b[123]\s?x\s?(?:[789]|1[0-3])\b|\b2\d\s?x\s?\d(?:[.,]\d+)?\b/g, " ").replace(/\bblack bird\b/g, "blackbird").replace(/two ?-?(?:6|six)(?:er)?(?: ?(?:player|pleyer))?/g, " twosix ").replace(/\b(e?)one ?-?(sixty|forty|twenty|eighty)\b/g, " $1one$2 ").replace(/\bs[- ]?works\b/g, () => { nums.add("s-works"); return " "; }); // „29er”, „160/150”, „1x12”, „29x2.4” to nie nazwa; S-Works to wersja, nie model i nie rozmiar S
  let spec = false;
  for (const raw of t.split(/[^a-z0-9.+]+/)) {
    const tok = raw.replace(/^\.+|\.+$/g, ""); if (/^(?:spec|speca|specialized|specialised)$/.test(tok)) spec = true;
    if (tok === "enduro" && spec && !SPEC_OTHER.test(t)) { words.add("enduro"); continue; } // „enduro” po Specialized to nazwa modelu, chyba że w tytule jest inny model tej marki
    if (!tok || SIZES.has(tok) || COMMON.has(tok) || WHEELS.has(tok)) continue;
    for (const w of (ALIAS.get(tok) || tok).split(" ").flatMap((x) => x.match(/[a-z]+\+?|\d+(?:\.\d+)?/g) || [])) if (/^\d/.test(w)) nums.add(w.replace(/\.0$/, "")); else if (!COMMON.has(w) && !SIZES.has(w)) words.add(w);
  }
  return { words, nums };
}
// ── Grupa do zestawienia rynku ── marka i pierwsze słowo modelu, np. „Trek Slash”, „YT Capra”. null = nie widać marki albo modelu, albo to marka spoza zainteresowania (Rockrider, trekkingowe
// e-bike oznaczone jako fulle); takie ogłoszenie znajdzie tylko /rynek rower:…
const BRANDS = new Map(`canyon trek specialized giant scott cube yt=YT commencal orbea ghost focus marin gt=GT cannondale merida kross ns=NS_Bikes dartmoor radon rose propain nukeproof norco transition evil intense raaw mondraker
lapierre kona bergamont haibike bulls raymon ktm=KTM conway bmc=BMC polygon pivot ibis yeti devinci whyte vitus liteville nicolai banshee knolly saracen kellys accent tabou husqvarna santa=Santa_Cruz rocky=Rocky_Mountain octane=Octane_One leader=Leader_Fox beddo`.split(/\s+/).map((x) => { const [k, v] = x.split("="); return [k, v ? v.replace("_", " ") : k[0].toUpperCase() + k.slice(1)]; }));
const MODELS = { ams: "AMS", fuel: "Fuel EX", rift: "Rift Zone", bruce: "The Bruce", twosix: "Two6Player", onesixty: "One-Sixty", oneforty: "One-Forty", onetwenty: "One-Twenty", eonesixty: "eOne-Sixty", eoneforty: "eOne-Forty", ex: "EX" }; // inaczej niż z dużej litery
const NO_MODEL = new Set("cruz industries turbo al cf pro race the one dirt street jump jumping dirtowy dirtowka stunt slope slopestyle ebike".split(" "));
export function groupOf(title) {
  const words = [...nameOf(title).words], i = words.findIndex((w) => BRANDS.has(w)), good = (w) => w.length >= 2 && !NO_MODEL.has(w); if (i < 0) return null;
  const model = words.slice(i + 1).find(good) ?? words.slice(0, i).filter(good).at(-1); // „Dirt TwoSix Dartmoor”: model bywa przed marką
  return model && !BRANDS.has(model) ? `${BRANDS.get(words[i])} ${MODELS[model] ?? model[0].toUpperCase() + model.slice(1)}` : null;
}
const LETTER = "xxs|xs|s|m|l|xl|xxl", INCH = String.raw`(?:1[4-9]|2[0-3])(?:[.,]\d)?`, SIZE_ONE = String.raw`(?:(?:${LETTER})(?:\s?[/-]\s?(?:${LETTER}))?|s[1-6])(?![\w+]|[- ]?works|\.in\b)`;
const SIZE_NAMED = new RegExp(String.raw`\b(?:rozmiar\w*|rozm|roz|size|ram[aeyi])\.?\s*:?\s*(${SIZE_ONE}|${INCH}(?!\s?(?:mm|cm|kg)|\d))`), SIZE_LOOSE = new RegExp(String.raw`(?<![\w'])(${SIZE_ONE})|(?<![\w.,])(${INCH})\s?(?:"|''|cal\w*)`, "g");
// Rozmiar: „l”, „m/l”, „s3”, „19.5”. loose = też sama litera bez słowa „rozmiar” (dobre w tytule, w opisie „m.in.” i „5 l” to nie rozmiar)
export function sizeOf(text, loose = true) {
  const t = plain(text), tidy = (x) => x.replace(/\s/g, "").replace(/,/g, ".").replace(/(?<=[a-z])-(?=[a-z])/g, "/"), named = SIZE_NAMED.exec(t); if (named) return tidy(named[1]);
  if (!loose) return null;
  const all = new Set([...t.matchAll(SIZE_LOOSE)].map((m) => tidy(m[1] || m[2]))); return all.size === 1 ? [...all][0] : null;
}
// Litery porównuję z literami, S1–S6 z S1–S6, cale z calami (na OLX to przedział: „19-20”, „16-and-less”). null = nie da się porównać
const sizeKind = (x) => { if (!x) return null; if (/^[a-z]/.test(x)) return { kind: /^s\d/.test(x) ? "s" : "lit", set: new Set(x.split("/")) }; const n = (x.match(/\d+(?:\.\d+)?/g) || []).map(Number); return n.length ? { kind: "cal", lo: /less/.test(x) ? 0 : Math.min(...n), hi: /more/.test(x) ? 99 : Math.max(...n) } : null; };
export const sizesDiffer = (x, y) => { const a = sizeKind(x), b = sizeKind(y); return !a || !b || a.kind !== b.kind ? null : a.kind === "cal" ? a.lo > b.hi + 0.5 || b.lo > a.hi + 0.5 : ![...a.set].some((v) => b.set.has(v)); };
const COLOURS = "czarn bial czerwon niebiesk zielon szar zolt pomaranczow srebrn granatow fioletow brazow rozow oliwkow grafitow turkusow bordow bezow".split(" ").map((c) => [c, new RegExp(String.raw`\b(?:jasno|ciemno)?${c}(?:o|y|a|e|i|ie|ym|im|ej|iej|ego|iego)?\b`)]); // całe słowo: Białystok to nie kolor
export const coloursOf = (text) => { const t = plain(text); return new Set(COLOURS.filter(([, re]) => re.test(t)).map(([c]) => c)); };

// Ten sam rower wystawiony ponownie przez tę samą osobę? Rocznik, rozmiar, kolor i silnik nie mogą się kłócić, a nazwa może być dłuższa tylko po jednej stronie.
// size = rozmiar z tytułu lub opisu, box = wybrany z listy OLX (mniej pewny, liczy się dopiero, gdy pierwszego nie da się porównać)
const only = (a, b) => [...a].filter((x) => !b.has(x));
export function sameBike(a, b) {
  const clash = (x, y) => x != null && y != null && x !== y, said = sizesDiffer(a.size, b.size);
  if (clash(a.year, b.year) || clash(a.motor, b.motor) || (said ?? [[a.box, b.box], [a.box, b.size], [a.size, b.box]].some(([x, y]) => sizesDiffer(x, y)))) return false;
  if (a.colours?.size && b.colours?.size && ![...a.colours].some((c) => b.colours.has(c))) return false;
  if (a.price && b.price && (a.price / b.price < 0.55 || a.price / b.price > 1.8)) return false;
  const A = nameOf(a.title), B = nameOf(b.title), shared = [...A.words].filter((w) => B.words.has(w)).length;
  return shared >= 2 && !(only(A.words, B.words).length && only(B.words, A.words).length) && !(only(A.nums, B.nums).length && only(B.nums, A.nums).length);
}
