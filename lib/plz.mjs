// v6.61: niemieckie regiony pocztowe (2 pierwsze cyfry kodu) z przybliżonym środkiem i słownik miast po polsku i niemiecku.
// Służy do dobierania przewoźników: „kto jeździ w okolice kodu 74906”. Dokładność ok. 30 km wystarcza, bo nie liczymy trasy
// co do ulicy — dlatego bez zewnętrznych map i bez wysyłania adresu sprzedawcy gdziekolwiek.
import { PLZ_LAT0, PLZ_LON0, PLZ_PACKED } from "./plz-kody.mjs";

const RAW = `01 51.05 13.74 Drezno|02 51.17 14.60 Budziszyn|03 51.76 14.33 Chociebuż|04 51.34 12.37 Lipsk|06 51.48 11.97 Halle|07 50.90 11.75 Jena
08 50.62 12.40 Zwickau|09 50.83 12.92 Chemnitz|10 52.52 13.40 Berlin|12 52.45 13.45 Berlin|13 52.58 13.35 Berlin|14 52.40 13.00 Poczdam|15 52.30 14.10 Frankfurt nad Odrą
16 52.90 13.40 Oranienburg|17 53.70 13.40 Neubrandenburg|18 54.12 12.50 Rostock|19 53.55 11.45 Schwerin|20 53.55 10.00 Hamburg|21 53.38 10.05 Hamburg|22 53.62 10.05 Hamburg
23 53.87 10.69 Lubeka|24 54.32 10.00 Kilonia|25 54.10 9.20 Husum|26 53.25 7.90 Oldenburg|27 53.20 8.90 Bremerhaven|28 53.08 8.80 Brema|29 52.75 10.30 Celle
30 52.37 9.73 Hanower|31 52.18 9.65 Hildesheim|32 52.10 8.75 Herford|33 51.90 8.60 Bielefeld|34 51.32 9.45 Kassel|35 50.62 8.70 Giessen|36 50.65 9.75 Fulda|37 51.55 9.95 Getynga
38 52.26 10.60 Brunszwik|39 52.13 11.62 Magdeburg|40 51.22 6.78 Düsseldorf|41 51.18 6.45 Mönchengladbach|42 51.23 7.12 Wuppertal|44 51.51 7.40 Dortmund|45 51.50 7.05 Essen
46 51.65 6.75 Oberhausen|47 51.45 6.60 Duisburg|48 52.00 7.50 Münster|49 52.40 7.95 Osnabrück|50 50.93 6.95 Kolonia|51 50.98 7.20 Kolonia|52 50.80 6.25 Akwizgran|53 50.70 7.10 Bonn
54 49.90 6.65 Trewir|55 49.92 7.95 Moguncja|56 50.35 7.55 Koblencja|57 50.85 8.00 Siegen|58 51.33 7.60 Hagen|59 51.60 8.00 Hamm|60 50.11 8.68 Frankfurt|61 50.27 8.65 Bad Homburg
63 50.05 9.00 Offenbach|64 49.83 8.70 Darmstadt|65 50.12 8.20 Wiesbaden|66 49.32 7.05 Saarbrücken|67 49.42 8.15 Ludwigshafen|68 49.49 8.48 Mannheim|69 49.38 8.75 Heidelberg
70 48.78 9.18 Stuttgart|71 48.82 9.20 Ludwigsburg|72 48.42 8.95 Tybinga|73 48.75 9.70 Göppingen|74 49.18 9.35 Heilbronn|75 48.88 8.72 Pforzheim|76 49.02 8.35 Karlsruhe|77 48.47 7.95 Offenburg
78 47.95 8.65 Konstancja|79 47.95 7.80 Fryburg|80 48.14 11.58 Monachium|81 48.13 11.62 Monachium|82 47.90 11.30 Starnberg|83 47.85 12.30 Rosenheim|84 48.45 12.35 Landshut|85 48.55 11.60 Ingolstadt
86 48.40 10.85 Augsburg|87 47.80 10.35 Kempten|88 47.90 9.65 Ravensburg|89 48.45 10.05 Ulm|90 49.45 11.08 Norymberga|91 49.40 10.85 Erlangen|92 49.42 11.95 Amberg|93 49.02 12.20 Ratyzbona
94 48.68 13.10 Pasawa|95 50.10 11.75 Bayreuth|96 50.02 10.95 Bamberg|97 49.88 10.00 Würzburg|98 50.60 10.70 Suhl|99 51.00 10.90 Erfurt`;

export const REGIONS = Object.fromEntries(RAW.split(/[|\n]/).map((row) => {
  const [code, lat, lon, ...city] = row.trim().split(" ");
  return [code, { lat: Number(lat), lon: Number(lon), city: city.join(" ") }];
}));

// Miasto (polska albo niemiecka pisownia, także odmienione: „do Stuttgartu”, „z Norymbergi”) → region pocztowy.
// `(?![a-ząćęłńóśźż])` pilnuje końca słowa, bo \b nie zna polskich liter.
const END = "(?![a-ząćęłńóśźżäöüß])";
const START = "(?<![a-ząćęłńóśźżäöüß])";
// \w w JS nie zna polskich liter, więc końcówki odmiany („Norymbergę”) wpisuję własną klasą znaków
const wordRe = (src) => new RegExp(`${START}(?:${src.replaceAll("\\w*", "[a-ząćęłńóśźżäöüß]*")})${END}`, "i");
const CITIES = [
  ["drezn\\w*|dresden", "01"], ["lipsk\\w*|leipzig\\w*", "04"], ["chemnitz", "09"], ["zwickau", "08"], ["plauen", "08", "Plauen"], ["chocieb\\S*|cottbus", "03"], ["budziszyn\\w*|bautzen", "02"], ["g[öo]rlitz", "02", "Görlitz"],
  ["berlin\\w*", "10"], ["poczdam\\w*|potsdam", "14"], ["magdebur\\w*", "39"], ["halle", "06"], ["jen[ay]", "07"], ["ger[ay]", "07", "Gera"], ["erfur\\w*", "99"],
  ["rostock\\w*", "18"], ["schwerin\\w*", "19"], ["hambur\\w*", "20"], ["lubek\\w*|l[üu]beck", "23"], ["kiloni\\w*|kiel", "24"], ["brem[aeyęą]|bremen", "28"], ["bremerhaven", "27"], ["oldenburg\\w*", "26"],
  ["hanower\\w*|hannover", "30"], ["brunszwik\\w*|braunschweig", "38"], ["wolfsburg\\w*", "38", "Wolfsburg"], ["getyn\\w*|g[öo]ttingen", "37"], ["kassel\\w*", "34"], ["bielefeld\\w*", "33"], ["paderborn\\w*", "33", "Paderborn"], ["osnabr[üu]ck\\w*", "49"], ["m[üu]nster", "48"],
  ["dortmun\\w*", "44"], ["bochum\\w*", "44", "Bochum"], ["essen", "45"], ["gelsenkirchen", "45", "Gelsenkirchen"], ["duisbur\\w*", "47"], ["krefeld\\w*", "47", "Krefeld"], ["oberhausen", "46"], ["d[üu]sseldorf\\w*", "40"], ["m[öo]nchengladbach", "41"], ["wuppertal\\w*", "42"], ["solingen", "42", "Solingen"], ["hagen", "58"], ["hamm", "59"],
  ["koloni[aiięą]|k[öo]ln|koeln", "50"], ["leverkusen", "51", "Leverkusen"], ["akwizgran\\w*|aachen", "52"], ["bonn\\w*", "53"], ["siegen", "57"], ["koblencj\\w*|koblenz", "56"], ["trewir\\w*|trier", "54"], ["moguncj\\w*|mainz", "55"],
  ["frankfur\\w*(?!\\s+(?:nad\\s+odr|\\(?\\s*oder))", "60"], ["wiesbaden", "65"], ["darmstad\\w*", "64"], ["offenbach", "63"], ["hanau", "63", "Hanau"], ["aschaffenbur\\w*", "63", "Aschaffenburg"], ["fuld[ay]", "36"], ["gie(?:ss|ß)en", "35"],
  ["mannheim\\w*", "68"], ["ludwigshafen", "67"], ["kaiserslautern", "67", "Kaiserslautern"], ["heidelberg\\w*", "69"], ["saarbr[üu]cken", "66"], ["karlsruhe", "76"], ["pforzheim\\w*", "75"], ["heilbronn\\w*", "74"], ["stuttgar\\w*", "70"], ["ludwigsbur\\w*", "71"], ["b[öo]blingen", "71", "Böblingen"], ["tybin\\w*|t[üu]bingen", "72"], ["reutlingen", "72", "Reutlingen"], ["ulm(?:u|ie|em)?", "89"],
  ["fryburg\\w*|freiburg\\w*", "79"], ["konstancj\\w*|konstanz", "78"], ["ravensburg\\w*", "88"], ["offenburg\\w*", "77"],
  ["monachi\\w*|m[üu]nchen|munchen|muenchen", "80"], ["rosenheim", "83"], ["landshu\\w*", "84"], ["ingolsta\\w*", "85"], ["augsbur\\w*", "86"], ["kempten", "87"], ["memmingen", "87", "Memmingen"], ["ratyzbon\\w*|regensbur\\w*", "93"], ["pasaw\\w*|passau", "94"],
  ["norymber\\w*|n[üu]rnberg|nuernberg", "90"], ["erlangen", "91"], ["f[üu]rth", "90", "Fürth"], ["bayreuth", "95"], ["hof", "95", "Hof"], ["bamberg\\w*", "96"], ["w[üu]rzbur\\w*", "97"], ["schweinfur\\w*", "97", "Schweinfurt"],
].map(([src, plz, label]) => [wordRe(src), plz, label || REGIONS[plz].city]);

const range = (a, b) => Object.keys(REGIONS).filter((c) => Number(c) >= a && Number(c) <= b);
const LANDS = [
  ["bawari\\w*|bayern", [...range(80, 87), ...range(89, 97)], "Bawaria"],
  ["badeni\\w*(?:\\s*[-–]?\\s*wirtemberg\\w*)?|wirtemberg\\w*|baden[- ]w[üu]rttemberg", [...range(68, 79), "88", "89"], "Badenia-Wirtembergia"],
  ["hesj\\w*|hessen", ["34", "35", "36", "60", "61", "63", "64", "65"], "Hesja"],
  ["nadreni\\w*(?:\\s+p[óo][łl]nocn\\w*)?[- ]*westfali\\w*|westfali\\w*|nrw|nordrhein[- ]westfalen", ["32", "33", ...range(40, 48), ...range(50, 53), "57", "58", "59"], "Nadrenia-Westfalia"],
  ["nadreni\\w*[- ]palatynat\\w*|rheinland[- ]pfalz|palatynat\\w*", ["54", "55", "56", "67"], "Nadrenia-Palatynat"],
  ["saar[ay]|kraj\\w* saary|saarland", ["66"], "Saara"],
  ["doln\\w*\\s+saksoni\\w*|niedersachsen", ["26", "27", "29", "30", "31", "37", "38", "49"], "Dolna Saksonia"],
  ["(?<!doln[aejąy]{1,2}\\s)saksoni\\w*(?![- ]anhalt)|(?<!nieder)sachsen(?![- ]anhalt)", ["01", "02", "04", "08", "09"], "Saksonia"],
  ["turyngi\\w*|th[üu]ringen", ["07", "98", "99"], "Turyngia"],
  ["brandenburgi\\w*|brandenburg", ["03", "14", "15", "16"], "Brandenburgia"],
].map(([src, codes, label]) => [wordRe(src), codes, label]);
const WHOLE_RE = wordRe("ca[łl]\\w*\\s+niem\\w*|ca[łl]ego\\s+terenu\\s+niemiec|wszystkie\\s+landy|ganz\\s+deutschland");

const NAMES = "Baden-Württemberg|Bayern|Berlin|Brandenburg|Bremen|Hamburg|Hessen|Mecklenburg-Vorpommern|Niedersachsen|Nordrhein-Westfalen|Rheinland-Pfalz|Saarland|Sachsen-Anhalt|Sachsen|Schleswig-Holstein|Thüringen";
const LAND_PREFIX = new RegExp(`^(?:${NAMES})\\s+-\\s+`);

// „74906 Baden-Württemberg - Bad Rappenau”, „51570 Windeck (120 km)” → { plz, region, place }
export function parseLocation(text) {
  const t = String(text || "").replace(/\s+/g, " ").replace(/\(\s*\d+\s*km\s*\)/gi, "").trim();
  const m = /(?<!\d)(\d{5})(?!\d)/.exec(t);
  const plz = m ? m[1] : null;
  const place = (m ? t.slice(m.index + 5) : t).trim().replace(LAND_PREFIX, "").replace(/^[-–,\s]+/, "").slice(0, 60) || null;
  const region = plz && REGIONS[plz.slice(0, 2)] ? plz.slice(0, 2) : null;
  return { plz, region, place, city: region ? REGIONS[region].city : null, text: [plz, place].filter(Boolean).join(" ") };
}

const kmBetween = (A, B) => {
  const rad = Math.PI / 180, dLat = (B.lat - A.lat) * rad, dLon = (B.lon - A.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(A.lat * rad) * Math.cos(B.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)));
};
export function regionDistance(a, b) {
  const A = REGIONS[a], B = REGIONS[b];
  return A && B ? kmBetween(A, B) : null;
}

// v6.64: położenie pojedynczego kodu (dokładność ok. 1–5 km) — do pytania „które rowery leżą blisko siebie”.
// Tabela rozpakowuje się przy pierwszym użyciu. Kod spoza tabeli (np. skrytki pocztowe) → środek regionu.
let codes = null;
export function plzPoint(plz) {
  const p = String(plz || "");
  if (!/^\d{5}$/.test(p)) return null;
  if (!codes) {
    codes = new Map();
    for (const group of PLZ_PACKED.split(/\s+/)) for (let i = 3; i + 6 <= group.length; i += 6) {
      codes.set(group.slice(0, 3) + group.slice(i, i + 2), { lat: PLZ_LAT0 + parseInt(group.slice(i + 2, i + 4), 32) / 100, lon: PLZ_LON0 + parseInt(group.slice(i + 4, i + 6), 32) / 100 });
    }
  }
  return codes.get(p) || REGIONS[p.slice(0, 2)] || null;
}
// Odległość w linii prostej (km)
export function plzDistance(a, b) {
  const A = plzPoint(a), B = plzPoint(b);
  return A && B ? kmBetween(A, B) : null;
}

// Nazwy niemieckich miejsc zamienione na znak „§” — do czytania kierunku („z Hamburga” = powrót, „do Hamburga” = wyjazd)
const ALL_PLACES = [...CITIES.map((c) => c[0]), ...LANDS.map((l) => l[0])].map((re) => new RegExp(re.source, "gi"));
export const markPlaces = (text) => ALL_PLACES.reduce((t, re) => t.replace(re, "§"), String(text || ""));

// Miasta, landy i „całe Niemcy” z dowolnego tekstu (np. ogłoszenia z Facebooka)
export function findPlaces(text) {
  const t = String(text || "");
  const regions = [], labels = [];
  for (const [re, plz, label] of CITIES) if (re.test(t)) { labels.push(label); if (!regions.includes(plz)) regions.push(plz); }
  for (const [re, codes, label] of LANDS) if (re.test(t)) { labels.push(label); for (const c of codes) if (!regions.includes(c)) regions.push(c); }
  // same kody pocztowe w tekście („PLZ 70, 71”, „kody 80-89”)
  for (const m of t.matchAll(/(?:plz|kod[a-ząćęłńóśźż]*)[^\d\n]{0,12}((?:(?<!\d)\d{2}(?!\d)[\s,;/–-]*(?:(?:do|i)\s+)?)+)/gi)) {
    for (const r of m[1].matchAll(/(\d{2})\s*(?:[-–]|do)\s*(\d{2})|(\d{2})/g)) {
      const codes = (r[3] ? [r[3]] : range(Number(r[1]), Number(r[2]))).filter((c) => REGIONS[c]);
      if (codes.length) labels.push(r[3] ? `kod ${r[3]}` : `kody ${r[1]}–${r[2]}`);
      for (const c of codes) if (!regions.includes(c)) regions.push(c);
    }
  }
  return { regions, labels: [...new Set(labels)], whole: WHOLE_RE.test(t) };
}
