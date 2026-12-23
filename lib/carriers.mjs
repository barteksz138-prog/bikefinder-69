// v6.61 (prośba właściciela 23.12.2026): przewoźnicy Niemcy → Polska. „Największy problem to ich znaleźć i się z nimi dogadać”.
// • SEED — firmy na start, dane wyłącznie z ich stron internetowych (odczyt 23.12.2026). Wpisy dodane i poprawione przez właściciela
//   (np. z ogłoszeń na Facebooku) trzyma data/przewoznicy.json na laptopie — nigdy w repozytorium.
// • Dobór: kto jeździ w okolice kodu pocztowego odbioru (lib/plz.mjs), sprawdzeni u właściciela na górze.
// • Zapytanie mówi od razu, że kierowca nic nie płaci sprzedawcy — to najczęstszy powód odmowy.
// Facebook nie pozwala na czytanie grup automatem, więc bot daje tam gotowy post i wyszukiwanie, a znalezione ogłoszenie wkleja człowiek.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { REGIONS, findPlaces, markPlaces, regionDistance } from "./plz.mjs";

export const NEAR_KM = 130;       // tyle od miasta z trasy firmy liczę jeszcze jako „w okolicy”
export const PAGE = 6;            // tylu przewoźników w jednej wiadomości (limit Discorda: 6000 znaków)
const EMBED_MAX = 5800;

export const SEED = [
  { id: "polonia-bus", name: "Polonia Bus", phones: ["+48889541888"], email: "poloniabus@gmail.com", www: "https://poloniabus.pl/transport-rowerow-motorow-skuterow-i-quadow/",
    de: ["10", "20", "30", "44", "40", "50", "60", "68", "70", "90", "80"], cities: "Berlin, Hamburg, Hanower, Dortmund, Düsseldorf, Kolonia, Frankfurt, Mannheim, Stuttgart, Norymberga, Monachium i mniejsze miejscowości",
    back: "codziennie", pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "Odbiera rower od sprzedawcy." },
  { id: "poeuropie", name: "poEuropie", phones: ["+48666661020"], email: "biuro@poeuropie.pl", www: "https://www.poeuropie.pl/busy-do-niemiec/",
    de: ["10", "50", "60", "01", "04", "90", "20", "28", "30", "34", "99", "97", "42", "44", "47", "40", "68"], cities: "prawie całe Niemcy", whole: true, back: null, pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "Rower jako przesyłka." },
  { id: "bolobus", name: "BoloBus", phones: ["+48669984436", "+48724640299"], email: "bolobusydoniemiec@gmail.com", www: "https://bolobusydoniemiec.pl/",
    de: ["70", "60", "68", "76", "44", "90", "45", "80", "81", "82", "83", "84", "85", "86", "87"], cities: "Stuttgart, Frankfurt, Mannheim, Karlsruhe, Dortmund, Essen, Norymberga, Monachium, Bawaria", back: "środa, niedziela", pl: "lubelskie, świętokrzyskie i okolice", bikes: null, price: null, note: "Wozi paczki, o rower zapytaj." },
  { id: "onebus", name: "OneBus", phones: ["+48691691960"], email: null, www: "https://onebus.com.pl/busy-do-niemiec-ze-swietokrzyskiego/",
    de: [], cities: null, back: null, pl: "świętokrzyskie", bikes: null, price: null, note: "Wozi rzeczy i paczki, o rower zapytaj." },
  { id: "pol-bus", name: "Pol-Bus", phones: ["+48501750522"], email: "polbusbiuro@gmail.com", www: "https://busy-polska-niemcy.com/busy-do-niemiec-swietokrzyskie/",
    de: ["80", "90", "95", "08", "85", "09", "01"], cities: "Monachium, Norymberga, Ingolstadt, Bayreuth, Hof, Plauen, Chemnitz, Drezno", back: null, pl: "świętokrzyskie, lubelskie", bikes: null, price: null, note: "Wozi paczki, o rower zapytaj." },
  { id: "waldiibus", name: "WaldiiBus", phones: ["+48693863038", "+48663576415"], email: "waldiibus@gmail.com", www: "https://waldiibus.pl/",
    de: [], cities: null, back: "środa, sobota", pl: "świętokrzyskie i sąsiednie", bikes: null, price: null, note: "Wozi paczki, o rower zapytaj." },
  { id: "frozex", name: "Frozex", phones: ["+48880660506"], email: "office@frozex.pl", www: "https://www.frozex.pl/paczki-i-mienie", wa: true,
    de: [], cities: "każdy adres w Niemczech", whole: true, back: "2–6 dni od załadunku", pl: "cała Polska", bikes: true, price: "od 150 zł", note: "Bez kartonu, baterię e-bike'a trzeba wyjąć. Odbiera zakupy z Kleinanzeigen." },
  { id: "speedbus", name: "SpeedBus / BusemDoCelu", phones: ["+48537897897", "+48880613999"], email: "busemdocelu@gmail.com", www: "https://speedbus.pl/transport-rowerow-motorow-i-quadow-do-polski/", wa: true,
    de: ["10", "20", "30", "44", "40", "50", "60", "70", "80"], cities: "Berlin, Hamburg, Hanower, Dortmund, Düsseldorf, Kolonia, Frankfurt, Stuttgart, Monachium i mniejsze miejscowości", back: null, pl: "cała Polska", bikes: true, price: "od 250 zł", note: null },
  { id: "tacconi", name: "Tacconi", phones: ["+48880335962"], email: null, www: "https://tacconi.pl/zakupy-w-niemczech-i-holandii-kleinanzeigen-ebay-de-marktplaats-jak-sprowadzic-meble-agd-i-czesci-do-polski/",
    de: [], cities: null, back: null, pl: null, bikes: true, price: null, note: "Odbiera zakupy z Kleinanzeigen, dostawa do 24 h od odbioru." },
  // v6.63: 12 kolejnych firm (znalazł je ChatGPT, telefony i trasy sprawdzone na stronach firm 23.12.2026)
  { id: "gajski-bus", name: "Gajski Bus", phones: ["+48784623420"], email: null, www: "https://gajskibus.pl/",
    de: ["01", "04", "06", "07", "08", "09", "30", "33", "34", "36", "38", "39", "40", "41", "42", "44", "45", "46", "47", "48", "50", "51", "52", "53", "55", "56", "60", "64", "67", "68", "69", "70", "75", "76", "89", "90", "95", "96", "97", "98", "99"],
    cities: "Drezno, Lipsk, Erfurt, Kassel, Frankfurt, Mannheim, Stuttgart, Karlsruhe, Ulm, Norymberga, Würzburg, Hanower, Dortmund, Düsseldorf, Kolonia i okolice", back: "środa, sobota", pl: "świętokrzyskie, małopolskie, śląskie, dolnośląskie", bikes: null, price: null, note: "Baza koło Buska-Zdroju. Wozi paczki, o rower zapytaj." },
  { id: "bus-moskal", name: "Bus Moskal", phones: ["+48607360625", "+48607360356"], email: "busmoskal@gmail.com", www: "https://busmoskal.pl/busy-do-niemiec/",
    de: [], cities: null, back: "środa–sobota", pl: "świętokrzyskie, małopolskie, podkarpackie i inne", bikes: null, price: null, note: "Paczki od drzwi do drzwi, o rower zapytaj." },
  { id: "maxi-bus", name: "Maxi Bus", phones: ["+48735228866"], email: "busemdocelu@gmail.com", www: "https://busydopolski.pl/busy-do-niemiec-z-wojewodztwa-swietokrzyskiego/",
    de: ["10", "20", "28", "30", "44", "40", "50", "60", "68", "76", "74", "70", "80", "86", "89", "90", "93", "97", "04"], cities: "Berlin, Hamburg, Brema, Hanower, Dortmund, Kolonia, Frankfurt, Mannheim, Karlsruhe, Heilbronn, Stuttgart, Ulm, Monachium, Norymberga, Lipsk",
    back: null, pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "Rower trzeba zgłosić wcześniej jako duży przedmiot." },
  { id: "chojnicki-bus", name: "Chojnicki Bus", phones: ["+48660068363"], email: "biuro@chojnickibus.pl", www: "https://chojnickibus.pl/",
    de: ["10", "20", "80", "70"], cities: "cały kraj, m.in. Berlin, Hamburg, Monachium, Stuttgart", whole: true, back: "codziennie", pl: "świętokrzyskie i inne województwa", bikes: null, price: null, note: "Wozi duże paczki, o rower zapytaj." },
  { id: "trans-hans", name: "Trans Hans", phones: ["+48605205611", "+48693630984", "+48605535510"], email: "info@transhans.pl", www: "https://transhans.pl/niemcy/",
    de: ["01", "03", "07", "08", "09", "34", "35", "36", "55", "60", "63", "64", "65", "67", "68", "90", "91", "95", "96", "97", "99"], cities: "Drezno, Chemnitz, Erfurt, Kassel, Fulda, Frankfurt, Wiesbaden, Mannheim, Würzburg, Norymberga, Bayreuth i okolice",
    back: null, pl: "świętokrzyskie i inne województwa", bikes: null, price: null, note: "Paczki od 20 kg odbiera z domu, busy jeżdżą codziennie. O rower zapytaj." },
  { id: "moma-bus", name: "MoMa Bus", phones: ["+48692359972", "+48692359967"], email: "kontakt@momabus.pl", www: "https://www.momabus.pl/busy-z-kielc-do-niemiec/",
    de: ["01", "10", "60", "20", "28", "04", "50", "44"], cities: "Drezno, Berlin, Lipsk, Frankfurt, Hamburg, Brema, Kolonia, Dortmund", back: null, pl: "świętokrzyskie", bikes: null, price: null, note: "Wozi paczki z Niemiec, o rower zapytaj." },
  { id: "ckline", name: "CKline", phones: ["+48731731161"], email: "biuro@ckline.pl", www: "https://www.ckline.pl/busy/niemcy/",
    de: ["50", "44", "30", "60", "20", "10"], cities: "Kolonia, Dortmund, Hanower, Frankfurt, Hamburg, Berlin", back: null, pl: "świętokrzyskie i inne województwa", bikes: null, price: null, note: "Firma z Zagnańska. Wozi paczki, o rower zapytaj." },
  { id: "vipmar-tour", name: "VIPMAR Tour", phones: ["+48509068874", "+48510480808"], email: null, www: "https://vipmartour.pl/busy-do-niemiec-swietokrzyskie/", wa: true,
    de: ["10", "80", "60", "70", "20", "44", "50"], cities: "Berlin, Monachium, Frankfurt, Stuttgart, Hamburg, Dortmund, Kolonia", back: null, pl: "świętokrzyskie, przesiadka w Gliwicach", bikes: null, price: null, note: "Paczki do 100 kg, o rower zapytaj." },
  { id: "dim-trans", name: "DiM Trans Skowera", phones: ["+48691427736", "+48601815358"], email: null, www: "https://dimskowera.pl/trasa/swietokrzyskie/",
    de: ["60", "65", "55"], cities: "Frankfurt, Wiesbaden, Moguncja", back: null, pl: "świętokrzyskie, lubelskie, łódzkie, śląskie", bikes: null, price: null, note: "Wozi paczki, o rower zapytaj." },
  { id: "hello-line", name: "Hello Line", phones: ["+48534001001"], email: "rezerwacja@helloline.pl", www: "https://helloline.pl/2026/11/12/paczki-z-niemiec-holandii-belgii-do-polski-busem/",
    de: ["10", "20", "28", "30", "33", "34", "44", "45", "50", "53", "60", "04"], cities: "Berlin, Hamburg, Brema, Hanower, Kassel, Dortmund, Essen, Kolonia, Bonn, Frankfurt, Lipsk", back: null, pl: "lubelskie, mazowieckie, o świętokrzyskie zapytaj", bikes: true, price: null, note: "Rower wyceniają osobno (paczka do 20 kg kosztuje 350 zł)." },
  { id: "vip-busy", name: "VIP BUSY", phones: ["+48603933470"], email: null, www: "https://vipbusy.eu/paczki-do-niemiec/", wa: true,
    de: ["10", "01", "04", "30", "28", "44", "45", "40", "50", "48"], cities: "Berlin, Drezno, Lipsk, Hanower, Brema, Dortmund, Essen, Düsseldorf, Kolonia, Münster", back: null, pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "O rower trzeba zapytać przy zgłoszeniu." },
  { id: "polcar", name: "POLCAR", phones: ["+48504252811", "+48600698042", "+48601285074"], email: "polcarbus@gmail.com", www: "https://www.polcarbus.com/trasa-polska-niemcy.html",
    de: ["80", "83", "85", "86", "87", "88", "89", "90", "93", "94", "01", "04", "09"], cities: "Bawaria: Monachium, Augsburg, Ulm, Norymberga, Ratyzbona, Pasawa, także Drezno, Chemnitz, Lipsk", back: null, pl: "świętokrzyskie, lubelskie i inne", bikes: null, price: null, note: "Strona mówi tylko o bagażu, o rower i paczki zapytaj." },
];

// ── Telefon, dni i miasta z wklejonego ogłoszenia (bez AI: działa przy zamkniętej karcie skanera i nic nie kosztuje) ──
// Ogłoszenia z Facebooka: pogrubione „ozdobne” litery i cyfry (𝟱𝟯𝟳), cyfry w ramkach (5️⃣3️⃣7️⃣), twarde spacje → zwykły tekst
const plain = (s) => String(s || "").normalize("NFKC").replace(/[\uFE0E\uFE0F\u20E3\u200B-\u200D\u2060]/g, "").replace(/[\u2010\u2011]/g, "-");
export function findPhones(text) {
  // daty („23.12.2026”) i kwoty nie mogą udawać numeru
  const t = plain(text).replace(/(?<!\d)\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})(?!\d)/g, " x ").replace(/\d+(?:[.,]\d+)?\s*(?:zł|zl|pln|€|eur\b|euro|km\b|kg\b)/gi, " x ");
  const out = [];
  for (const m of t.matchAll(/(?<![\d,])(?:\+\s?|00)?\(?\d(?:[ .\-/()]{0,3}\d){8,14}(?!\d)/g)) {
    const intl = /^\s*(?:\+|00)/.test(m[0]);
    let d = m[0].replace(/\D/g, "");
    if (intl) d = d.replace(/^00/, "");
    let e164 = null;
    if (/^48\d{9}$/.test(d)) e164 = "+" + d;
    else if (/^49\d{9,12}$/.test(d) && (intl || d.length >= 11)) e164 = "+49" + d.slice(2).replace(/^0/, "");
    else if (!intl && /^[1-9]\d{8}$/.test(d)) e164 = "+48" + d;
    else if (!intl && /^0[1-9]\d{8,10}$/.test(d)) e164 = "+49" + d.slice(1);
    if (e164 && !out.includes(e164)) out.push(e164);
  }
  return out.slice(0, 3);
}
export const fmtPhone = (p) => {
  const pl = /^\+48(\d{3})(\d{3})(\d{3})$/.exec(p || "");
  if (pl) return `+48 ${pl[1]} ${pl[2]} ${pl[3]}`;
  const de = /^\+49(\d{3})(\d+)$/.exec(p || "");
  return de ? `+49 ${de[1]} ${de[2]}` : String(p || "");
};

const L = "a-ząćęłńóśźż";
const word = (src) => new RegExp(`(?<![${L}])(?:${src})(?![${L}])`, "gi");
const DAYS = [["poniedzia[łl][a-ząęłk]*|pon|pn", "poniedziałek"], ["wtor[a-zó]*|wt", "wtorek"], ["[śs]rod[a-zyęąa]*|[śs]r", "środa"], ["czwart[a-ze]*|czw", "czwartek"], ["pi[ąa]t[a-ze]*|pt", "piątek"], ["sobot[a-zęąy]*|sob", "sobota"], ["niedziel[a-zęąe]*|niedz|nd", "niedziela"]];
const BACK = "powr[oó]t[a-zy]*|wracam[a-zy]*|wraca[a-zć]*|z niemiec|do polski|do pl|niemcy\\s*(?:-|–|—|→|>|do)+\\s*polska|de\\s*(?:-|–|→|>)+\\s*pl|(?:z|ze|spod)\\s+(?:okolic[a-z]*\\s+)?§";
const OUT = "do niemiec|wyjazd[a-zy]*|z polski|polska\\s*(?:-|–|—|→|>|do)+\\s*niemcy|pl\\s*(?:-|–|→|>)+\\s*de|do\\s+§";
const GOING = "jad[ęe]|jedziemy|jedzie|wyje[żz]d[a-zż]*"; // samo „jadę” nie mówi dokąd — liczy się dopiero, gdy nic innego nie wskazuje kierunku
export function findDays(raw) {
  const text = markPlaces(raw);
  const back = [], out = [], any = [];
  for (const seg of text.split(/[\n;!|]+|\.(?!\d)/)) {
    const marks = [];
    for (const m of seg.matchAll(word(BACK))) marks.push({ i: m.index, dir: "back" });
    for (const m of seg.matchAll(word(OUT))) marks.push({ i: m.index, dir: "out" });
    if (!marks.length) for (const m of seg.matchAll(word(GOING))) marks.push({ i: m.index, dir: "out" });
    for (const [src, day] of DAYS) for (const m of seg.matchAll(word(src))) marks.push({ i: m.index, day });
    marks.sort((a, b) => a.i - b.i);
    const dirs = [...new Set(marks.filter((x) => x.dir).map((x) => x.dir))];
    let dir = dirs.length === 1 ? dirs[0] : null;
    for (const x of marks) {
      if (x.dir) { if (dirs.length > 1) dir = x.dir; continue; }
      const list = dir === "back" ? back : dir === "out" ? out : any;
      if (!list.includes(x.day)) list.push(x.day);
    }
  }
  const order = DAYS.map((d) => d[1]), sorted = (l) => [...l].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // „wolne miejsce 27.12” — jednorazowy kurs: data mówi więcej niż dzień tygodnia
  const dates = [...new Set([...text.matchAll(/(?<![\d.,:])(\d{1,2})\.(\d{1,2})(?:\.(?:20)?\d{2})?(?![\d,:]|\.\d|\s*(?:zł|zl|€|euro|kg|km))/g)].filter((m) => +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12).map((m) => `${+m[1]}.${m[2].padStart(2, "0")}`))].slice(0, 3);
  const once = dates.length ? `kurs ${dates.join(", ")}` : null;
  const pick = sorted(back.length ? back : any);
  if (pick.length) return [pick.length === 7 ? "codziennie" : pick.join(", "), once].filter(Boolean).join(", ");
  if (word("codzienn[a-ze]*|każdego dnia|kazdego dnia").test(text)) return "codziennie";
  if (word("co weekend|w weekendy|weekendy|weekend").test(text)) return "weekendy";
  if (word("co tydzie[ńn]|raz w tygodniu").test(text)) return "co tydzień";
  return once || (out.length ? `do Niemiec jedzie: ${sorted(out).join(", ")}` : null);
}
// Nazwa firmy z ogłoszenia: krótka linia, w której po odjęciu słów „przewozy”, „paczki”, „Polska – Niemcy”, dni i miast coś zostaje
const GENERIC = /^(?:przew[oó]z\p{L}*|transport\p{L}*|os[oó]b\p{L}*|pacz[ke]\p{L}*|przesył\p{L}*|polsk\p{L}*|niem\p{L}*|holand\p{L}*|belgi\p{L}*|austri\p{L}*|de|pl|nl|bus\p{L}{0,3}|przeprowadzk\p{L}*|mi[eę]dzynarodow\p{L}*|us[łl]ug\p{L}*|firma|tani\p{L}*|szybk\p{L}*|solidn\p{L}*|bezpieczn\p{L}*|codzienn\p{L}*|wyjazd\p{L}*|powr[oó]t\p{L}*|woln\p{L}*|miejsc\p{L}*|tras\p{L}*|kurs\p{L}*|kontakt\p{L}*|tel|telefon\p{L}*|zapraszam\p{L}*|witam\p{L}*|serdeczni\p{L}*|rower\p{L}*|motocykl\p{L}*|mebl\p{L}*|cen\p{L}*|ca[łl]\p{L}*|ka[żz]d\p{L}*|tydzie[ńn]|weekend\p{L}*|okolic\p{L}*|do|z|ze|na|i|w|od|oraz|lub|dla|dni|co|po|pw|dw|whatsapp|poniedzia[łl]\p{L}*|wtor\p{L}*|[śs]rod\p{L}*|czwart\p{L}*|pi[ąa]t\p{L}*|sobot\p{L}*|niedziel\p{L}*|pon|wt|[śs]r|czw|pt|sob|nd|niedz)$/iu;
const nameIn = (text) => text.split("\n").map((s) => s.replace(/[^\p{L}\p{N} .&'/-]+/gu, " ").replace(/\s+/g, " ").trim())
  .find((s) => s.length >= 3 && s.length <= 40 && s.split(" ").length <= 5 && !/\d{3}|@|www\.|\.(?:pl|com|eu|de)\b/i.test(s) && !/^(?:witam|dzień dobry|hej|cześć|zapraszam)/i.test(s)
    && markPlaces(s).split(/[\s/.§-]+/).some((w) => w.length >= 3 && !GENERIC.test(w))) || "";
const VOIV = [["świętokrzysk|swietokrzysk", "świętokrzyskie"], ["podkarpac", "podkarpackie"], ["małopolsk|malopolsk", "małopolskie"], ["lubelsk", "lubelskie"], ["mazowieck", "mazowieckie"], ["śląsk|slask", "śląskie"], ["łódzk|lodzk", "łódzkie"], ["wielkopolsk", "wielkopolskie"], ["opolsk", "opolskie"], ["dolnośląsk|dolnoslask", "dolnośląskie"], ["podlask", "podlaskie"], ["pomorsk", "pomorskie"]];
export function parseAd(raw, givenName = "") {
  const text = plain(raw).replace(/\r/g, "").slice(0, 3000);
  const phones = findPhones(text);
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(text)?.[0]?.toLowerCase() || null;
  const www = /(?:https?:\/\/|www\.)[^\s)<>"']+/i.exec(text)?.[0]?.replace(/[.,;]+$/, "") || null;
  const places = findPlaces(text);
  // najpierw kwota zaraz po słowie „rower”, potem pierwsza w ogłoszeniu (bywa ceną paczki albo osoby, ale to i tak punkt odniesienia)
  const PRICE = "(?:od\\s+)?\\d{2,4}\\s?(?:zł|zl|pln|€|eur\\b|euro)";
  const price = new RegExp(`rower[a-ząćęłńóśźż]*[^\\d\\n]{0,25}?(${PRICE})`, "i").exec(text)?.[1] || new RegExp(PRICE, "i").exec(text)?.[0] || null;
  const low = text.toLowerCase();
  const voiv = VOIV.filter(([src]) => new RegExp(`(?<![${L}])(?:${src})`).test(low)).map((v) => v[1]); // od początku słowa: „małopolskie” to nie „opolskie”
  const first = nameIn(text);
  const name = String(givenName || "").replace(/\s+/g, " ").trim().slice(0, 60) || first || (phones[0] ? `Przewoźnik ${fmtPhone(phones[0]).replace("+48 ", "")}` : email || "Przewoźnik");
  return {
    name, phones, email, www: www && !/^https?:/i.test(www) ? "https://" + www : www,
    de: places.regions, cities: places.labels.join(", ") || (places.whole ? "całe Niemcy" : null), whole: places.whole,
    back: findDays(text), pl: /ca[łl][a-ząćęłń]*\s+(?:polsk|kraj)/i.test(text) ? "cała Polska" : voiv.join(", ") || null,
    bikes: /rower|e-?bike/i.test(text) ? true : null, price: price ? price.replace(/\s+/g, " ") : null,
    note: text.replace(/\s+/g, " ").trim().slice(0, 300) || null,
  };
}

// ── Dobór ──
export function reach(c, region) {
  if (!region || !REGIONS[region]) return { kind: c.whole || c.de?.length ? "asked" : "unknown" };
  let best = null;
  for (const r of c.de || []) { const km = regionDistance(region, r); if (km != null && (best == null || km < best.km)) best = { km, city: REGIONS[r].city }; }
  if (best && best.km <= NEAR_KM) return { kind: "near", ...best };
  if (c.whole) return { kind: "whole" };
  return best ? { kind: "far", ...best } : { kind: "unknown" };
}
export function tripStats(trips, id) {
  const mine = (trips || []).filter((t) => t.carrierId === id);
  if (!mine.length) return null;
  const done = mine.filter((t) => t.ok !== false);
  const days = done.map((t) => t.days).filter((d) => Number.isFinite(d));
  return { n: done.length, bad: mine.at(-1).ok === false, price: done.filter((t) => t.price).at(-1)?.price || null, days: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null };
}
export function rankCarriers(list, region, trips = []) {
  const score = (c) => {
    const s = tripStats(trips, c.id), r = reach(c, region);
    return (s ? (s.bad ? -200 : 100 + Math.min(20, s.n * 5)) : 0) + ({ near: 40, whole: 30, asked: 15, unknown: 10, far: 0 })[r.kind] + (c.bikes === true ? 25 : 0) + (c.own ? 15 : 0)
      + (/świętokrzysk/i.test(c.pl || "") ? 8 : 0) + (c.wa ? 3 : 0) + (c.phones?.length || c.email ? 0 : -50);
  };
  return list.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}

// ── Teksty dla przewoźnika ──
const PAY_LINE = {
  instant: "Nie trzeba nic płacić sprzedawcy. Przelewam mu pieniądze w chwili odbioru, kierowca tylko dzwoni do mnie z miejsca.",
  prepay: "Nie trzeba nic płacić sprzedawcy, rower będzie opłacony przed odbiorem.",
  cash: "Czy kierowca może zapłacić sprzedawcy gotówką przy odbiorze? Pieniądze przekażę wcześniej.",
};
const PAY_SHORT = {
  instant: "Sprzedawcy płacę sam przelewem w chwili odbioru, kierowca nic nie wykłada.",
  prepay: "Rower będzie już opłacony, kierowca nic nie płaci.",
  cash: "Czy kierowca zapłaci sprzedawcy gotówką? Pieniądze przekażę wcześniej.",
};
const payOf = (pay) => (PAY_LINE[pay] ? pay : "instant");
// v6.64: kilka rowerów jednym kursem — others: [{ from, km, ebike }] to pozostałe kupione rowery z tej samej okolicy
const PAY_LINE_MANY = {
  instant: "Nie trzeba nic płacić sprzedawcom. Przelewam im pieniądze w chwili odbioru, kierowca tylko dzwoni do mnie z miejsca.",
  prepay: "Nie trzeba nic płacić sprzedawcom, rowery będą opłacone przed odbiorem.",
  cash: "Czy kierowca może zapłacić sprzedawcom gotówką przy odbiorze? Pieniądze przekażę wcześniej.",
};
const PAY_SHORT_MANY = {
  instant: "Sprzedawcom płacę sam przelewem w chwili odbioru, kierowca nic nie wykłada.",
  prepay: "Rowery będą już opłacone, kierowca nic nie płaci.",
  cash: "Czy kierowca zapłaci sprzedawcom gotówką? Pieniądze przekażę wcześniej.",
};
const bikesLine = (ebike, others) => {
  const list = [ebike === true, ...others.map((o) => o.ebike === true)], n = list.length, e = list.filter(Boolean).length;
  if (n === 1) return `Rower: 1 sztuka, bez kartonu, ok. ${ebike ? "25 kg, elektryczny" : "16 kg"}`;
  return `Rowery: ${n} sztuki, bez kartonów${e === n ? ", elektryczne, ok. 25 kg każdy" : e ? `, w tym ${e} elektryczn${e === 1 ? "y" : "e"} (ok. 25 kg)` : ", ok. 16 kg każdy"}`;
};
const pickupLines = (from, others, blank) => (others.length ? [`Odbiór 1: ${from || blank}`, ...others.map((o, i) => `Odbiór ${i + 2}: ${o.from} (ok. ${o.km} km od pierwszego)`)] : [`Odbiór: ${from || blank}`]);
export const inquiryText = ({ from, to, ebike, name, pay, others = [] } = {}) => [
  "Dzień dobry,", others.length ? `szukam transportu ${others.length + 1} rowerów z Niemiec jednym kursem.` : "szukam transportu roweru z Niemiec.",
  ...pickupLines(from, others, "[kod pocztowy i miasto]"), `Dostawa: ${to || "[Twoja miejscowość]"}`,
  bikesLine(ebike, others),
  (others.length ? PAY_LINE_MANY : PAY_LINE)[payOf(pay)], "Proszę o cenę i najbliższy termin.", "Pozdrawiam", ...(name ? [name] : []),
].join("\n");
export const waText = ({ from, to, ebike, pay, others = [] } = {}) => `Dzień dobry, szukam transportu ${others.length ? `${others.length + 1} rowerów` : "roweru"} z Niemiec. Odbiór: ${[from || "Niemcy", ...others.map((o) => o.from)].join(" i ")}, dostawa: ${to || "Polska"}. ${others.length ? `Bez kartonów${[ebike, ...others.map((o) => o.ebike)].some(Boolean) ? ", w tym elektryczne" : ""}` : `Jeden rower${ebike ? " elektryczny" : ""}, bez kartonu`}. ${(others.length ? PAY_SHORT_MANY : PAY_SHORT)[payOf(pay)]} Jaka cena i kiedy najbliższy kurs?`;
export const facebookPost = ({ from, to, ebike, pay, others = [] } = {}) => [
  others.length ? `Szukam transportu ${others.length + 1} rowerów z Niemiec do Polski, jednym kursem.` : "Szukam transportu roweru z Niemiec do Polski.", ...pickupLines(from, others, "[kod pocztowy i miasto]"), `Dostawa: ${to || "[Twoja miejscowość]"}`,
  others.length ? `${bikesLine(ebike, others)}. Mogą jechać jako doładunek. ${PAY_SHORT_MANY[payOf(pay)]}` : `1 rower${ebike ? " elektryczny" : ""}, bez kartonu, może jechać jako doładunek. ${PAY_SHORT[payOf(pay)]}`, "Proszę o cenę i termin w wiadomości prywatnej.",
].join("\n");

// encodeURIComponent zostawia nawiasy, a one psują link w wiadomości Discorda
const enc = (s) => encodeURIComponent(s).replace(/[()'!*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
export const waLink = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, "")}${text ? `?text=${enc(text)}` : ""}`;
const linkButton = (label, url) => ({ type: 2, style: 5, label, url });
const btn = (custom_id, label, style = 2) => ({ type: 2, custom_id, label, style });
export const searchLinks = (city) => [
  linkButton("Facebook: ogłoszenia", `https://www.facebook.com/search/posts/?q=${enc(`transport Niemcy Polska ${city || ""}`.trim())}`),
  linkButton("Facebook: grupy", `https://www.facebook.com/search/groups/?q=${enc("transport paczki Niemcy Polska")}`),
  linkButton("OLX", "https://www.olx.pl/oferty/q-transport-niemcy-polska/"),
  linkButton("Clicktrans", "https://clicktrans.pl/"),
];
const mdSafe = (s) => String(s || "").replace(/([*_`~|\[\]<>\\])/g, "\\$1");
export function carrierField(c, { region, trips, wa, index } = {}) {
  const r = reach(c, region), s = tripStats(trips, c.id);
  const where = r.kind === "near" ? `jeździ przez: ${r.city}${r.km > 15 ? ` (ok. ${r.km} km od odbioru)` : ""}`
    : r.kind === "whole" ? "jeździ po całych Niemczech"
      : r.kind === "far" ? `najbliżej jeździ przez: ${r.city}, ok. ${r.km} km od odbioru`
        : c.cities ? `jeździ: ${mdSafe(c.cities)}` : "zapytaj o trasę";
  const lines = [
    s && !s.bad ? `✅ Przywiózł już ${s.n} ${s.n === 1 ? "rower" : s.n < 5 ? "rowery" : "rowerów"}${s.price ? `, ostatnio za ${mdSafe(s.price)}` : ""}${s.days != null ? `, ${s.days} dni` : ""}` : null,
    s?.bad ? "👎 Ostatnio oznaczony „nie polecam”" : null,
    [...(c.phones || []).slice(0, 2).map((p, i) => `📞 ${fmtPhone(p)}${/^\+4[89]/.test(p) && i === 0 ? ` · [WhatsApp${c.wa ? "" : " (jeśli ma)"}](${waLink(p, wa)})` : ""}`)].join("\n") || null,
    c.email ? `✉️ ${c.email}` : null,
    where, c.back ? `z Niemiec: ${mdSafe(c.back)}` : null,
    [c.pl ? `dowozi: ${mdSafe(c.pl)}` : null, c.price ? `cena: ${mdSafe(c.price)}` : null].filter(Boolean).join(" · ") || null,
  ].filter(Boolean);
  return { name: `${index ? `${index}. ` : ""}${c.name}${c.bikes === true ? " · wozi rowery" : ""}`.slice(0, 256), value: lines.join("\n").slice(0, 1024) };
}
const sizeOf = (e) => (e.title || "").length + (e.description || "").length + (e.fields || []).reduce((n, f) => n + f.name.length + f.value.length, 0) + (e.footer?.text || "").length;

// Wiadomość „Transport”: zapytanie do skopiowania, pasujący przewoźnicy z linkami, wyszukiwanie na Facebooku
export function transportMessage({ list, trips = [], from = "", region = null, city = null, to = "", title = "", ebike = false, name = "", pay = "instant", offset = 0, id = "0", canBook = true, others = [], hint = null } = {}) {
  const ranked = rankCarriers(list, region, trips);
  const start = Math.max(0, Math.min(offset, Math.max(0, ranked.length - 1)));
  const wa = waText({ from, to, ebike, pay, others });
  const embed = {
    title: `🚚 Transport${title ? `: ${title}` : ""}`.slice(0, 256), color: 0x3b82f6,
    description: [
      `**${mdSafe(from || "Niemcy")}** → **${mdSafe(to || "wpisz miejscowość w Ustawieniach skanera")}**`,
      start ? null : hint, // v6.64: inne rowery w okolicy
      start ? null : "Zapytanie do skopiowania (WhatsApp ma je już wpisane):\n```\n" + inquiryText({ from, to, ebike, name, pay, others }) + "\n```",
    ].filter(Boolean).join("\n"),
    fields: [],
    footer: { text: "Dane ze stron firm z 23.12.2026 i Twoje wpisy. Cenę i termin potwierdź u przewoźnika." },
  };
  let shown = 0;
  for (const c of ranked.slice(start, start + PAGE)) {
    const f = carrierField(c, { region, trips, wa, index: start + shown + 1 });
    if (sizeOf(embed) + f.name.length + f.value.length > EMBED_MAX) break;
    embed.fields.push(f); shown++;
  }
  const next = start + shown < ranked.length && shown > 0 ? start + shown : null;
  return {
    embeds: [embed],
    components: [
      { type: 1, components: searchLinks(city) },
      { type: 1, components: [
        ...(canBook ? [btn(`tr:book:${id}`, "🤝 Umówiony", 3)] : []),
        ...(id === "0" ? [] : [btn(`tr:text:${id}`, "📋 Zapytanie")]), btn(`tr:fb:${id}`, "📝 Post na Facebooka"), btn("tr:add", "➕ Dodaj przewoźnika"),
        ...(next != null ? [btn(`tr:open:${id}:${next}`, `Następni (${ranked.length - next})`)] : start > 0 ? [btn(`tr:open:${id}:0`, "Od początku")] : []),
      ] },
    ],
  };
}

// ── Magazyn: data/przewoznicy.json ──
const clean = (c) => ({
  name: String(c.name || "").replace(/\s+/g, " ").trim().slice(0, 60) || "Przewoźnik",
  phones: (Array.isArray(c.phones) ? c.phones : []).filter((p) => /^\+\d{9,15}$/.test(p)).slice(0, 3),
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email || "") ? String(c.email).slice(0, 120) : null,
  www: /^https?:\/\//i.test(c.www || "") ? String(c.www).slice(0, 300) : null,
  de: (Array.isArray(c.de) ? c.de : []).filter((r) => REGIONS[r]), cities: c.cities ? String(c.cities).slice(0, 200) : null, whole: c.whole === true,
  back: c.back ? String(c.back).slice(0, 120) : null, pl: c.pl ? String(c.pl).slice(0, 120) : null,
  bikes: c.bikes === true ? true : c.bikes === false ? false : null, price: c.price ? String(c.price).slice(0, 60) : null, note: c.note ? String(c.note).slice(0, 300) : null, wa: c.wa === true,
});
export function createCarriers({ dataDir, now = Date.now, log = () => {}, seed = SEED }) {
  const file = path.join(dataDir, "przewoznicy.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  st = { own: Array.isArray(st.own) ? st.own : [], changed: st.changed && typeof st.changed === "object" ? st.changed : {}, hidden: Array.isArray(st.hidden) ? st.hidden : [], trips: Array.isArray(st.trips) ? st.trips : [] };
  const save = () => { try { fs.writeFileSync(file + ".nowy", JSON.stringify(st, null, 1)); fs.renameSync(file + ".nowy", file); return true; } catch (e) { log(`przewoźnicy: zapis — ${e.message}`); return false; } };
  const list = () => [...st.own.map((c) => ({ ...c, own: true })), ...seed.filter((c) => !st.hidden.includes(c.id)).map((c) => (st.changed[c.id] ? { ...c, ...st.changed[c.id] } : c))];
  const get = (id) => list().find((c) => c.id === id) || null;
  const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]+/g, "");
  return {
    list, get, trips: () => st.trips.slice(),
    findByName(text) {
      const k = key(text); if (k.length < 3) return null;
      const phones = findPhones(text);
      return list().find((c) => key(c.name) === k) || (phones.length ? list().find((c) => c.phones.some((p) => phones.includes(p))) : null)
        || list().find((c) => key(c.name).includes(k) || (key(c.name).length >= 5 && k.includes(key(c.name)))) || null;
    },
    // Ten sam telefon drugi raz → uzupełnienie wpisu, nie duplikat
    add(input) {
      const c = clean(input);
      if (!c.phones.length && !c.email) return { ok: false, error: "Nie znalazłem telefonu ani e-maila." };
      const old = list().find((x) => (c.phones.length && x.phones.some((p) => c.phones.includes(p))) || (c.email && x.email === c.email));
      if (old) {
        const merged = { ...c, name: input.keepName === false ? c.name : old.name, phones: [...new Set([...old.phones, ...c.phones])], de: [...new Set([...(old.de || []), ...c.de])],
          cities: [...new Set([...(old.cities || "").split(", "), ...(c.cities || "").split(", ")].filter(Boolean))].join(", ") || null, whole: old.whole === true || c.whole,
          email: c.email || old.email, www: c.www || old.www, back: c.back || old.back, pl: c.pl || old.pl, price: c.price || old.price, bikes: c.bikes ?? old.bikes, note: c.note || old.note, wa: old.wa === true || c.wa };
        return { ok: this.update(old.id, merged), carrier: get(old.id), merged: true };
      }
      const rec = { id: "w-" + randomUUID().slice(0, 8), ...c, addedAt: now() };
      st.own.push(rec); if (st.own.length > 300) st.own.shift();
      return { ok: save(), carrier: { ...rec, own: true } };
    },
    update(id, patch) {
      const cur = get(id); if (!cur) return false;
      const next = clean({ ...cur, ...patch });
      const i = st.own.findIndex((c) => c.id === id);
      if (i >= 0) st.own[i] = { ...st.own[i], ...next }; else st.changed[id] = next;
      return save();
    },
    remove(id) {
      const i = st.own.findIndex((c) => c.id === id);
      if (i >= 0) st.own.splice(i, 1); else if (seed.some((c) => c.id === id)) { if (!st.hidden.includes(id)) st.hidden.push(id); delete st.changed[id]; } else return false;
      return save();
    },
    addTrip(t) {
      st.trips.push({ carrierId: t.carrierId || null, who: String(t.who || "").slice(0, 60), lid: t.lid || null, title: String(t.title || "").slice(0, 120), from: t.from || null, price: t.price || null, days: Number.isFinite(t.days) ? t.days : null, ok: t.ok !== false, at: now() });
      if (st.trips.length > 500) st.trips.shift();
      return save();
    },
  };
}
