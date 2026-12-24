// v6.61 (prośba właściciela 23.12.2026): przewoźnicy Niemcy → Polska. „Największy problem to ich znaleźć i się z nimi dogadać”.
// • SEED — firmy na start, dane wyłącznie z ich stron internetowych (odczyt 23.12.2026). Wpisy dodane i poprawione przez właściciela
//   (np. z ogłoszeń na Facebooku) trzyma data/przewoznicy.json na laptopie — nigdy w repozytorium.
// • Dobór: kto jeździ w okolice kodu pocztowego odbioru (lib/plz.mjs), sprawdzeni u właściciela na górze.
// • Zapytanie mówi od razu, że kierowca nic nie płaci sprzedawcy — to najczęstszy powód odmowy.
// • v6.74 (właściciel 24.12.2026: „poszukałbym mniejszych firm, bo one częściej mogą być chętne wyłożyć gotówkę na miejscu”): przy firmie zapisane jest, czy zapłaci
//   sprzedawcy (cash). Pytanie idzie do firm raz, z góry, a nie dopiero przy okazji, która znika po godzinie. small = ze strony wygląda na małą, lokalną firmę.
//   money = firma ma w ofercie przewóz gotówki („przekaz pieniężny” w cenniku paczek). Takiej najłatwiej zapłacić sprzedawcy pieniędzmi właściciela, więc jest wyżej.
// Facebook nie pozwala na czytanie grup automatem, więc bot daje tam gotowy post i wyszukiwanie, a znalezione ogłoszenie wkleja człowiek.
import path from "node:path";
import { randomUUID } from "node:crypto";
import { jsonFile } from "./json-file.mjs";
import { REGIONS, findPlaces, markPlaces, regionDistance } from "./plz.mjs";

export const NEAR_KM = 130;       // tyle od miasta z trasy firmy liczę jeszcze jako „w okolicy”
export const PAGE = 6;            // tylu przewoźników w jednej wiadomości (limit Discorda: 6000 znaków)
const EMBED_MAX = 5800;

// Pola: de = regiony pocztowe z trasy, whole = całe Niemcy, out/back = dni wyjazdu do Niemiec i powrotu, bikes = pisze, że wozi rowery (null = zapytaj),
//       money = cena przewozu gotówki z cennika firmy, cash = czy zapłaci sprzedawcy (patrz CASH), small = mała, lokalna firma
export const SEED = [
  { id: "polonia-bus", name: "Polonia Bus", phones: ["+48889541888"], email: "poloniabus@gmail.com", www: "https://poloniabus.pl/transport-rowerow-motorow-skuterow-i-quadow/",
    de: ["10", "20", "30", "44", "40", "50", "60", "68", "70", "90", "80"], cities: "Berlin, Hamburg, Hanower, Dortmund, Düsseldorf, Kolonia, Frankfurt, Mannheim, Stuttgart, Norymberga, Monachium i mniejsze miejscowości",
    back: "codziennie", pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "Odbiera rower od sprzedawcy." },
  { id: "poeuropie", name: "poEuropie", phones: ["+48666661020"], email: "biuro@poeuropie.pl", www: "https://www.poeuropie.pl/busy-do-niemiec/",
    de: ["10", "50", "60", "01", "04", "90", "20", "28", "30", "34", "99", "97", "42", "44", "47", "40", "68"], cities: "prawie całe Niemcy", whole: true, back: null, pl: "świętokrzyskie i inne województwa", bikes: true, price: "rower 70 € albo 300 zł", note: "Rower jest w cenniku przesyłek." },
  { id: "bolobus", name: "BoloBus", phones: ["+48669984436", "+48724640299"], email: "bolobusydoniemiec@gmail.com", www: "https://bolobusydoniemiec.pl/",
    de: ["70", "60", "68", "76", "44", "90", "45", "80", "81", "82", "83", "84", "85", "86", "87"], cities: "Stuttgart, Frankfurt, Mannheim, Karlsruhe, Dortmund, Essen, Norymberga, Monachium, Bawaria", back: "środa, niedziela", pl: "lubelskie, świętokrzyskie i okolice", bikes: true, price: null, money: "zapytaj, pisze o tym przy trasach do Holandii i Szwajcarii", small: true, note: "Rowery wymienia na stronie o paczkach." },
  { id: "onebus", name: "OneBus", phones: ["+48691691960"], email: null, www: "https://onebus.com.pl/busy-do-niemiec-ze-swietokrzyskiego/",
    de: [], cities: null, back: null, pl: "świętokrzyskie", bikes: null, price: null, note: "Wozi rzeczy i paczki, o rower zapytaj." },
  { id: "pol-bus", name: "Pol-Bus", phones: ["+48501750522"], email: "polbusbiuro@gmail.com", www: "https://busy-polska-niemcy.com/busy-do-niemiec-swietokrzyskie/",
    de: ["80", "90", "95", "08", "85", "09", "01"], cities: "Monachium, Norymberga, Ingolstadt, Bayreuth, Hof, Plauen, Chemnitz, Drezno", back: null, pl: "świętokrzyskie, lubelskie", bikes: null, price: null, note: "Wozi paczki, o rower zapytaj." },
  { id: "waldiibus", name: "WaldiiBus", phones: ["+48693863038", "+48663576415"], email: "waldiibus@gmail.com", www: "https://waldiibus.pl/",
    de: [], cities: null, back: "środa, sobota", pl: "świętokrzyskie i sąsiednie", bikes: null, price: null, small: true, note: "Wozi paczki, o rower zapytaj." },
  { id: "frozex", name: "Frozex", phones: ["+48880660506"], email: "office@frozex.pl", www: "https://www.frozex.pl/paczki-i-mienie", wa: true,
    de: [], cities: "każdy adres w Niemczech", whole: true, back: "2–6 dni od załadunku", pl: "cała Polska", bikes: true, price: "od 150 zł", note: "Bez kartonu, baterię e-bike'a trzeba wyjąć. Odbiera zakupy z Kleinanzeigen." },
  { id: "speedbus", name: "SpeedBus / BusemDoCelu", phones: ["+48537897897", "+48880613999"], email: "busemdocelu@gmail.com", www: "https://speedbus.pl/transport-rowerow-motorow-i-quadow-do-polski/", wa: true,
    de: ["10", "20", "30", "44", "40", "50", "60", "70", "80"], cities: "Berlin, Hamburg, Hanower, Dortmund, Düsseldorf, Kolonia, Frankfurt, Stuttgart, Monachium i mniejsze miejscowości", back: null, pl: "cała Polska", bikes: true, price: "od 250 zł", note: null },
  { id: "tacconi", name: "Tacconi", phones: ["+48880335962"], email: null, www: "https://tacconi.pl/zakupy-w-niemczech-i-holandii-kleinanzeigen-ebay-de-marktplaats-jak-sprowadzic-meble-agd-i-czesci-do-polski/",
    de: [], cities: null, back: null, pl: null, bikes: true, price: null, note: "Odbiera zakupy z Kleinanzeigen, dostawa do 24 h od odbioru." },
  // v6.63: 12 kolejnych firm (znalazł je ChatGPT, telefony i trasy sprawdzone na stronach firm 23.12.2026)
  { id: "gajski-bus", name: "Gajski Bus", phones: ["+48784623420"], email: null, www: "https://gajskibus.pl/",
    de: ["01", "04", "06", "07", "08", "09", "30", "33", "34", "36", "38", "39", "40", "41", "42", "44", "45", "46", "47", "48", "50", "51", "52", "53", "55", "56", "60", "64", "67", "68", "69", "70", "75", "76", "89", "90", "95", "96", "97", "98", "99"],
    cities: "Drezno, Lipsk, Erfurt, Kassel, Frankfurt, Mannheim, Stuttgart, Karlsruhe, Ulm, Norymberga, Würzburg, Hanower, Dortmund, Düsseldorf, Kolonia i okolice", back: "środa, sobota", pl: "świętokrzyskie, małopolskie, śląskie, dolnośląskie", bikes: null, price: null, small: true, note: "Baza koło Buska-Zdroju. Wozi paczki, o rower zapytaj." },
  { id: "bus-moskal", name: "Bus Moskal", phones: ["+48607360625", "+48607360356"], email: "busmoskal@gmail.com", www: "https://busmoskal.pl/busy-do-niemiec/",
    de: [], cities: null, back: "środa–sobota", pl: "świętokrzyskie, małopolskie, podkarpackie i inne", bikes: null, price: null, small: true, note: "Paczki od drzwi do drzwi, o rower zapytaj." },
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
    de: ["50", "44", "30", "60", "20", "10"], cities: "Kolonia, Dortmund, Hanower, Frankfurt, Hamburg, Berlin", back: null, pl: "świętokrzyskie i inne województwa", bikes: null, price: null, small: true, note: "Firma z Zagnańska. Wozi paczki, o rower zapytaj." },
  { id: "vipmar-tour", name: "VIPMAR Tour", phones: ["+48509068874", "+48510480808"], email: null, www: "https://vipmartour.pl/busy-do-niemiec-swietokrzyskie/", wa: true,
    de: ["10", "80", "60", "70", "20", "44", "50"], cities: "Berlin, Monachium, Frankfurt, Stuttgart, Hamburg, Dortmund, Kolonia", back: null, pl: "świętokrzyskie, przesiadka w Gliwicach", bikes: null, price: null, note: "Paczki do 100 kg, o rower zapytaj." },
  { id: "dim-trans", name: "DiM Trans Skowera", phones: ["+48691427736", "+48601815358"], email: null, www: "https://dimskowera.pl/trasa/swietokrzyskie/",
    de: ["60", "65", "55"], cities: "Frankfurt, Wiesbaden, Moguncja", back: null, pl: "świętokrzyskie, lubelskie, łódzkie, śląskie", bikes: null, price: null, small: true, note: "Wozi paczki, o rower zapytaj." },
  { id: "hello-line", name: "Hello Line", phones: ["+48534001001"], email: "rezerwacja@helloline.pl", www: "https://helloline.pl/2026/11/12/paczki-z-niemiec-holandii-belgii-do-polski-busem/",
    de: ["10", "20", "28", "30", "33", "34", "44", "45", "50", "53", "60", "04"], cities: "Berlin, Hamburg, Brema, Hanower, Kassel, Dortmund, Essen, Kolonia, Bonn, Frankfurt, Lipsk", back: null, pl: "lubelskie, mazowieckie, o świętokrzyskie zapytaj", bikes: true, price: null, note: "Rower wyceniają osobno (paczka do 20 kg kosztuje 350 zł)." },
  { id: "vip-busy", name: "VIP BUSY", phones: ["+48603933470"], email: null, www: "https://vipbusy.eu/paczki-do-niemiec/", wa: true,
    de: ["10", "01", "04", "30", "28", "44", "45", "40", "50", "48"], cities: "Berlin, Drezno, Lipsk, Hanower, Brema, Dortmund, Essen, Düsseldorf, Kolonia, Münster", back: null, pl: "świętokrzyskie i inne województwa", bikes: true, price: null, note: "O rower trzeba zapytać przy zgłoszeniu." },
  { id: "polcar", name: "POLCAR", phones: ["+48504252811", "+48600698042", "+48601285074"], email: "polcarbus@gmail.com", www: "https://www.polcarbus.com/trasa-polska-niemcy.html",
    de: ["80", "83", "85", "86", "87", "88", "89", "90", "93", "94", "01", "04", "09"], cities: "Bawaria: Monachium, Augsburg, Ulm, Norymberga, Ratyzbona, Pasawa, także Drezno, Chemnitz, Lipsk", back: null, pl: "świętokrzyskie, lubelskie i inne", bikes: null, price: null, note: "Strona mówi tylko o bagażu, o rower i paczki zapytaj." },
  // v6.74: mniejsze firmy, dane z ich stron 24.12.2026. Wprost o płaceniu sprzedawcy pisze tylko WR Logistic; resztę trzeba zapytać („💶 Kto zapłaci gotówką?”).
  { id: "wr-logistic", name: "WR Logistic", phones: ["+48509955310", "+48665221221"], email: "biuro@wrlogistic.net", www: "https://mototransport.pl/",
    de: [], cities: "Niemcy, Austria, Holandia, Belgia, Czechy", back: "zwykle do 2 tygodni", pl: "cała Polska", bikes: null, price: null, cash: "mine", note: "Wozi motocykle, także stale dla handlarzy, o rower zapytaj. Sprawdza pojazd na miejscu, wysyła film i płaci sprzedawcy gotówką, którą dasz wcześniej." },
  { id: "transkaw", name: "Transkaw", phones: ["+48781121000", "+48846863428"], email: "biuro@transkaw.pl", www: "https://transkaw.pl/",
    de: ["01", "04", "09", "35", "60", "64", "65", "67", "68", "69", "70", "74", "76", "90", "95", "97", "99"], cities: "Stuttgart, Karlsruhe, Heilbronn, Mannheim, Heidelberg, Norymberga, Würzburg, Frankfurt, Wiesbaden, Darmstadt, Erfurt, Lipsk, Drezno, Chemnitz",
    back: "czwartek, niedziela", pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie", bikes: null, price: null, small: true, note: "Rodzinna firma z Biłgoraja, trasa prowadzi przez świętokrzyskie. Wozi paczki, o rower zapytaj." },
  { id: "zaczek", name: "Przewozy Zaczek", phones: ["+48667585921"], email: null, www: "https://www.przewozyzaczek.eu/",
    de: ["01", "04", "06", "07", "09", "10", "28", "30", "33", "34", "35", "36", "37", "38", "39", "40", "44", "45", "47", "48", "49", "50", "51", "52", "53", "56", "57", "60", "65", "99"],
    cities: "Drezno, Lipsk, Berlin, Magdeburg, Hanower, Brema, Kassel, Dortmund, Düsseldorf, Kolonia, Bonn, Frankfurt, Fulda, Erfurt i okolice", out: "wtorek, piątek", back: null, pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie", bikes: null, price: null, small: true, note: "Firma z Kraśnika. Wozi paczki, o rower zapytaj." },
  { id: "madej-bus", name: "Madej Bus", phones: ["+48511020727"], email: "kontakt@madejbus.pl", www: "https://madejbus.pl/",
    de: ["01", "04", "07", "09", "10", "28", "30", "33", "34", "35", "36", "39", "40", "41", "42", "44", "45", "47", "48", "49", "51", "52", "53", "55", "56", "58", "59", "60", "63", "64", "68", "69", "70", "75", "76", "90", "96", "97", "99"],
    cities: "Berlin, Lipsk, Drezno, Kassel, Frankfurt, Mannheim, Stuttgart, Karlsruhe, Norymberga, Würzburg, Hanower, Brema, Dortmund, Düsseldorf, Bonn i okolice", back: "środa, sobota", pl: "świętokrzyskie, małopolskie, podkarpackie, śląskie", bikes: null, price: "paczka do 30 kg 240 zł albo 50 €", small: true, note: "Firma z Buska-Zdroju. Paczki spod adresu pod adres, o rower zapytaj." },
  { id: "arecki-tour", name: "Arecki Tour", phones: ["+48667252685", "+48609730259"], email: "areckitour@o2.pl", www: "https://areckitour.pl/przewozy-polska-niemcy/transport-paczek",
    de: [], cities: null, back: "kilka razy w tygodniu", pl: "świętokrzyskie, łódzkie, śląskie", bikes: null, price: null, small: true, note: "Jednoosobowa firma spod Kielc. Odbiera paczki spod adresu w Niemczech, o rower zapytaj." },
  { id: "euro-bus", name: "Euro-Bus Wach", phones: ["+48606538252", "+48608670858", "+48413787122"], email: "eurobusbusko@o2.pl", www: "https://busko.com.pl/euro-bus-busy-do-niemiec-przewozy-miedzynarodowe-busko-zdroj,101,3210,o.html",
    de: [], cities: null, back: "środa, sobota", pl: "świętokrzyskie", bikes: null, price: null, small: true, note: "Firma z Buska-Zdroju, ma też busy dostawcze i lawetę. Dane z katalogu firm, bo jej strona nie działa. O paczkę i rower zapytaj." },
  { id: "tktrans", name: "TKTrans", phones: ["+48609590972"], email: null, www: "https://tktrans-krasnik.pl/busy-do-niemiec-swietokrzyskie/",
    de: [], cities: null, back: null, pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie", bikes: null, price: null, small: true, note: "Firma z Kraśnika. Wozi paczki i towary, o rower zapytaj." },
  { id: "traficbus", name: "TraficBus", phones: ["+48511315215"], email: "traficbusy@gmail.com", www: "https://traficbus.pl/",
    de: ["04", "20", "23", "27", "28", "30", "33", "34", "40", "42", "44", "45", "50", "53", "55", "60", "64", "65", "67", "68", "69", "70", "74", "76", "77", "79", "80", "85", "86", "89", "90", "93", "97"],
    cities: "Stuttgart, Karlsruhe, Heilbronn, Freiburg, Ulm, Augsburg, Monachium, Norymberga, Frankfurt, Mannheim, Dortmund, Düsseldorf, Kolonia, Hanower, Brema, Hamburg, Lipsk", back: "środa, sobota, niedziela", pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie", bikes: null, price: null, small: true, note: "Strona mówi tylko o pasażerach, o paczkę i rower zapytaj." },
  { id: "mega-tur", name: "Mega Tur", phones: ["+48608008200"], email: "przewozy@megatur.pl", www: "https://megatur.pl/przewoz-rzeczy/",
    de: ["01", "04", "10", "14", "20", "28", "30", "40", "44", "45", "50", "53", "60"], cities: "Berlin, Poczdam, Drezno, Lipsk, Hanower, Hamburg, Brema, Dortmund, Düsseldorf, Kolonia, Essen, Bonn, Frankfurt", back: null, pl: "świętokrzyskie, lubelskie, podkarpackie i inne", bikes: true, price: "od 200 zł", small: true, note: "Jednoosobowa firma spod Zamościa. Wozi rowery i motocykle, rower wycenia osobno." },
  { id: "zbyszek", name: "Zbyszek", phones: ["+48604905434"], email: "zbyszekprzewozy@wp.pl", www: "https://zbyszekprzewozy.pl/",
    de: [], cities: null, back: "środa, niedziela", pl: "świętokrzyskie, mazowieckie, łódzkie", bikes: null, price: null, small: true, note: "Wozi paczki, także wartościowe. Strona jest stara, więc najpierw zadzwoń." },
  // v6.74: mają w ofercie i rower, i przewóz gotówki (ceny ze stron 24.12.2026)
  { id: "wela-trans", name: "WELA TRANS", phones: ["+48666355779", "+48600123889"], email: "wela-trans@wp.pl", www: "https://www.wela-trans.pl/",
    de: [], cities: null, back: null, pl: "całe świętokrzyskie, podkarpackie, małopolskie, lubelskie i inne", bikes: true, price: "rower 250 zł albo 50 €", money: "200 zł albo 45 €, od większych kwot + 1%", small: true, note: "Mała firma z Węglina koło Kraśnika (lubelskie). O trasę w Niemczech zapytaj." },
  { id: "gptrans", name: "GPTrans", phones: ["+48607055043"], email: "przewozy@gptrans.eu", www: "https://gptrans.eu/oferta/",
    de: ["01", "04", "10", "12", "13", "18", "20", "21", "22", "23", "24", "26", "27", "28", "30", "49"], cities: "Berlin, Rostock, Lubeka, Kilonia, Hamburg, Brema, Oldenburg, Emden, Osnabrück, Hanower, Lipsk, Drezno", back: null, pl: "świętokrzyskie, podkarpackie, małopolskie, lubelskie i inne",
    bikes: true, price: "rower od 150 zł albo 35 €", money: "od 120 zł albo 30 €", small: true, note: "Jeździ na północ Niemiec. Pisze, że cenę można negocjować." },
  { id: "rad-speed", name: "Rad-Speed", phones: ["+48518371072"], email: "kontakt@rad-speed.pl", www: "https://rad-speed.pl/przesylki-kurierskie",
    de: ["01", "04", "60", "64", "68", "70", "78", "79", "80", "89", "90", "93"], cities: "Drezno, Lipsk, Norymberga, Ratyzbona, Monachium, Ulm, Stuttgart, Mannheim, Darmstadt, Frankfurt, Konstancja, Freiburg", out: "wtorek, piątek", back: "środa, sobota",
    pl: "świętokrzyskie, podkarpackie, małopolskie, lubelskie i inne", bikes: true, price: "rower od 180 zł", money: "5–15% kwoty", small: true, note: "Jedzie do Szwajcarii przez południe Niemiec. Ceny podaje dla Szwajcarii, więc zapytaj o Niemcy." },
  { id: "fastbus", name: "FastBUS", phones: ["+48502735595", "+48516094738"], email: "biuro@fastbus.pl", www: "https://fastbus24.pl/trasa.html",
    de: [], cities: "Niemcy po drodze z Holandii do Zgorzelca", out: "wtorek, piątek", back: "środa, sobota", pl: "świętokrzyskie (Kielce, Jędrzejów), podkarpackie, małopolskie, lubelskie", bikes: true, price: null, money: "cena przez telefon", small: true, note: "Mała firma spod Hrubieszowa. Wozi rowery, motocykle i gotówkę, cenę podaje najpóźniej dzień przed kursem." },
  { id: "lord-bus", name: "Lord Bus", phones: ["+48734385569"], email: "rezerwacje@lordbus.pl", www: "https://lordbus.pl/",
    de: ["01", "04", "10", "20", "28", "30", "33", "34", "38", "39", "44", "45", "48", "50", "53", "56", "60"], cities: "Berlin, Hamburg, Brema, Hanower, Magdeburg, Lipsk, Drezno, Kassel, Bielefeld, Münster, Dortmund, Essen, Kolonia, Bonn, Koblencja, Frankfurt", back: "codziennie",
    pl: "świętokrzyskie, małopolskie, podkarpackie, lubelskie i inne", bikes: true, price: "rower od 200 zł albo 45 €", money: "od 40 €", note: "Na podstronie z cennikiem ma wyższe ceny (rower od 250 zł), więc potwierdź." },
  { id: "vico", name: "Vico Transport", phones: ["+48604205109", "+48535901901", "+48505927341"], email: "vico@vico-transport.pl", www: "https://vico-transport.pl/",
    de: [], cities: "prawie całe Niemcy", whole: true, back: "codziennie", pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie i inne", bikes: true, price: "rower od 150 zł albo 35 €", money: "od 30 €, do ustalenia", note: "Duża firma z Lublina. Paczka jedzie 2–3 dni." },
  // v6.74: kolejne małe firmy i dwie większe, które piszą o rowerach
  { id: "lesniak-bus", name: "Leśniak Bus", phones: ["+48733717714"], email: null, www: "https://lesniakbus.pl/",
    de: [], cities: null, out: "wtorek, czwartek, piątek, sobota", back: "środa, piątek, sobota, niedziela", pl: "podkarpackie (Mielec, Kolbuszowa), małopolskie, śląskie", bikes: true, price: "paczka od 200 zł albo 50 €", small: true, note: "Mała firma, jeździ wzdłuż autostrady A4. Rower wycenia osobno." },
  { id: "niutek-trans", name: "NIUTEK-TRANS", phones: ["+48604575916"], email: "info@niutektrans.pl", www: "https://niutektrans.pl/news2-Przewozy_Polska_-_Niemcy",
    de: ["04", "09", "10", "20", "28", "30", "33", "39", "40", "44", "45", "47", "49", "50", "53", "60", "64", "80", "90", "99"], cities: "całe Niemcy, najczęściej Berlin, Hamburg, Brema, Hanower, Dortmund, Kolonia, Frankfurt, Monachium, Norymberga, Lipsk", whole: true, out: "czwartek, niedziela", back: "piątek, niedziela",
    pl: "świętokrzyskie, podkarpackie, małopolskie, lubelskie i inne", bikes: null, price: null, small: true, note: "Firma z Pińczowa. Paczki spod adresu pod adres, o rower zapytaj." },
  { id: "express-bus", name: "Express Bus i Cobra Bus", phones: ["+48538639734", "+48733444001"], email: "rogowski1226@o2.pl", www: "https://express-bus.eu/",
    de: [], cities: "całe Niemcy", whole: true, back: null, pl: "świętokrzyskie, łódzkie i inne", bikes: null, price: null, small: true, note: "Firma z Buska-Zdroju. Bierze też duże, nietypowe paczki, o rower zapytaj." },
  { id: "kb-trans", name: "KB TRANS", phones: ["+48514081725", "+48519021745"], email: "kbtransbiuro@gmail.com", www: "https://kbtrans.pl/",
    de: [], cities: null, out: "wtorek, piątek", back: "środa, sobota", pl: "świętokrzyskie", bikes: null, price: null, small: true, note: "Firma z Kielc. Strona mówi tylko o pasażerach, o paczkę i rower zapytaj." },
  { id: "mefiu-kris", name: "DostawaPaczek (Mefiu i Kris)", phones: ["+48516652660"], email: "biuro@dostawapaczek.pl", www: "https://dostawapaczek.pl/uslugi/transport-motocykli",
    de: [], cities: "całe Niemcy", whole: true, back: null, pl: "cała Polska", bikes: null, price: null, small: true, note: "Firma z Rudnika nad Sanem (podkarpackie). Wozi paczki oraz motocykle i auta kupione za granicą, o rower zapytaj." },
  { id: "gretrans", name: "GRETRANS", phones: ["+48787606714", "+48664592292"], email: "gregory1_20@vp.pl", www: "https://biznes-mapa.pl/transport-miedzynarodowy/wielgomlyny",
    de: [], cities: null, back: "dwa razy w tygodniu", pl: "zapytaj (baza w łódzkim, tuż przy świętokrzyskim)", bikes: true, price: null, small: true, note: "Mała firma z Wielgomłyn. Wozi motocykle, rowery i meble. Dane z katalogu firm, bo jej strona nie działa." },
  { id: "trans-king", name: "Trans King", phones: ["+48660662007"], email: "transking@interia.eu", www: "https://www.dojczland.info/polskie-firmy-w-niemczech/listing/przewoz-osob-polska-niemcy-holandia-belgia/",
    de: [], cities: null, back: null, pl: "świętokrzyskie, małopolskie, śląskie", bikes: null, price: null, small: true, note: "Jeden bus z Miechowa. Dane z katalogu firm, wpis może być stary, więc najpierw zadzwoń." },
  { id: "kajtrans", name: "KajTrans", phones: ["+48513478338"], email: "biuro@kajtrans.pl", www: "https://kajtrans.pl/transport-motocykli/",
    de: [], cities: "całe Niemcy", whole: true, back: "1–3 dni po załadunku", pl: "cała Polska", bikes: null, price: "od 1500 zł za kurs", small: true, note: "Laweta z Ryk (lubelskie), opłaca się dopiero przy kilku rowerach naraz. Firma sama skupuje auta za gotówkę, więc zapytaj, czy zapłaci sprzedawcom." },
  { id: "prima-bus", name: "Prima Bus", phones: ["+48608417800"], email: null, www: "https://primabus.pl/przewoz-rowerow-i-innych-rzeczy/",
    de: [], cities: null, out: "poniedziałek, czwartek", back: "wtorek, piątek", pl: "świętokrzyskie, lubelskie, podkarpackie, małopolskie i inne", bikes: true, price: "rower 350 zł", note: "Bierze rower tylko wtedy, gdy ma miejsce w bagażniku." },
  { id: "effect-bus", name: "Effect Bus", phones: ["+48537184184", "+48537194194"], email: null, www: "https://effectbus.pl/paczki-z-niemiec-do-polski/",
    de: [], cities: "całe Niemcy", whole: true, back: "codziennie", pl: "cała Polska", bikes: true, price: "paczki 149–399 zł", note: "Zabiera rowery spod adresu, zwykle w dobę. O cenę roweru zapytaj." },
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
export function daysOf(raw) { // { back, out } — v6.74: dzień wyjazdu to nie dzień powrotu
  const text = markPlaces(raw), EVERY = "codziennie";
  const back = [], out = [], any = [];
  for (const seg of text.split(/[\n;!|]+|\.(?!\d)/)) {
    const marks = [];
    for (const m of seg.matchAll(word(BACK))) marks.push({ i: m.index, dir: "back" });
    for (const m of seg.matchAll(word(OUT))) marks.push({ i: m.index, dir: "out", soft: /^wyjazd/i.test(m[0]) }); // soft: samo „wyjazdy”, bez „do Niemiec”
    if (!marks.length) for (const m of seg.matchAll(word(GOING))) marks.push({ i: m.index, dir: "out" });
    for (const [src, day] of [...DAYS, ["codzienn[a-ze]*|każdego dnia|kazdego dnia", EVERY]]) for (const m of seg.matchAll(word(src))) marks.push({ i: m.index, day });
    marks.sort((a, b) => a.i - b.i);
    const dirs = marks.filter((x) => x.dir), kinds = (l) => [...new Set(l.map((x) => x.dir))], one = kinds(dirs).length === 1 ? dirs[0].dir : null;
    for (const x of marks) {
      if (x.dir) continue;
      // „we wtorek do Niemiec, w środę do Polski”: najpierw kierunek z tej samej części zdania (między przecinkami), potem ostatni przed dniem, na końcu następny
      const from = seg.lastIndexOf(",", x.i), to = seg.indexOf(",", x.i), near = kinds(dirs.filter((d) => d.i > from && (to < 0 || d.i < to)));
      const both = x.day === EVERY && (near.length > 1 || (dirs.length > 0 && dirs.every((d) => d.soft))), dir = one || (near.length === 1 ? near[0] : dirs.filter((d) => d.i < x.i).at(-1)?.dir || dirs.find((d) => d.i > x.i)?.dir || null);
      for (const list of both ? [back, out] : [dir === "back" ? back : dir === "out" ? out : any]) if (!list.includes(x.day)) list.push(x.day);
    }
  }
  const order = DAYS.map((d) => d[1]), sorted = (l) => [...l].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // „wolne miejsce 27.12” — jednorazowy kurs: data mówi więcej niż dzień tygodnia
  const dates = [...new Set([...text.matchAll(/(?<![\d.,:])(\d{1,2})\.(\d{1,2})(?:\.(?:20)?\d{2})?(?![\d,:]|\.\d|\s*(?:zł|zl|€|euro|kg|km))/g)].filter((m) => +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12).map((m) => `${+m[1]}.${m[2].padStart(2, "0")}`))].slice(0, 3);
  const once = dates.length ? `kurs ${dates.join(", ")}` : null;
  const pick = sorted(back.length ? back : any), join = (l) => (l.length >= 7 || l.includes(EVERY) ? EVERY : l.join(", ")), says = (src) => word(src).test(text);
  return {
    out: out.length ? join(sorted(out)) : null,
    back: pick.length ? [join(pick), once].filter(Boolean).join(", ") : says("co weekend|w weekendy|weekendy|weekend") ? "weekendy" : says("co tydzie[ńn]|raz w tygodniu") ? "co tydzień" : once,
  };
}
export const findDays = (raw) => { const d = daysOf(raw); return d.back || (d.out ? `do Niemiec jedzie: ${d.out}` : null); };
// Nazwa firmy z ogłoszenia: krótka linia, w której po odjęciu słów „przewozy”, „paczki”, „Polska – Niemcy”, dni i miast coś zostaje
const GENERIC = /^(?:przew[oó]z\p{L}*|transport\p{L}*|os[oó]b\p{L}*|pacz[ke]\p{L}*|przesył\p{L}*|polsk\p{L}*|niem\p{L}*|holand\p{L}*|belgi\p{L}*|austri\p{L}*|de|pl|nl|bus\p{L}{0,3}|przeprowadzk\p{L}*|mi[eę]dzynarodow\p{L}*|us[łl]ug\p{L}*|firma|tani\p{L}*|szybk\p{L}*|solidn\p{L}*|bezpieczn\p{L}*|codzienn\p{L}*|wyjazd\p{L}*|powr[oó]t\p{L}*|woln\p{L}*|miejsc\p{L}*|tras\p{L}*|kurs\p{L}*|kontakt\p{L}*|tel|telefon\p{L}*|zapraszam\p{L}*|witam\p{L}*|serdeczni\p{L}*|rower\p{L}*|motocykl\p{L}*|mebl\p{L}*|cen\p{L}*|ca[łl]\p{L}*|ka[żz]d\p{L}*|tydzie[ńn]|weekend\p{L}*|okolic\p{L}*|do|z|ze|na|i|w|od|oraz|lub|dla|dni|co|po|pw|dw|whatsapp|poniedzia[łl]\p{L}*|wtor\p{L}*|[śs]rod\p{L}*|czwart\p{L}*|pi[ąa]t\p{L}*|sobot\p{L}*|niedziel\p{L}*|pon|wt|[śs]r|czw|pt|sob|nd|niedz)$/iu;
const nameIn = (text) => text.split("\n").map((s) => s.replace(/[^\p{L}\p{N} .&'/-]+/gu, " ").replace(/\s+/g, " ").trim())
  .find((s) => s.length >= 3 && s.length <= 40 && s.split(" ").length <= 5 && !/\d{3}|@|www\.|\.(?:pl|com|eu|de)\b/i.test(s) && !/^(?:witam|dzień dobry|hej|cześć|zapraszam)/i.test(s)
    && markPlaces(s).split(/[\s/.§-]+/).some((w) => w.length >= 3 && !GENERIC.test(w))) || "";
const VOIV = [["świętokrzysk|swietokrzysk", "świętokrzyskie"], ["podkarpac", "podkarpackie"], ["małopolsk|malopolsk", "małopolskie"], ["lubelsk", "lubelskie"], ["mazowieck", "mazowieckie"], ["śląsk|slask", "śląskie"], ["łódzk|lodzk", "łódzkie"], ["wielkopolsk", "wielkopolskie"], ["opolsk", "opolskie"], ["dolnośląsk|dolnoslask", "dolnośląskie"], ["podlask", "podlaskie"], ["pomorsk", "pomorskie"]];
// v6.74: czy firma wozi gotówkę. „Wozimy paczki i pieniądze”, „przekazy pieniężne”, „gotówkę przewozimy w kopertach” tak;
// „pieniądze za bilet”, „płatność gotówką”, „nie wozimy gotówki” nie. Czytane zdaniami, bo zapłata bywa w następnym.
const ASK_PRICE = "zapytaj o cenę";
const CARRY = "(?<!\\p{L})(?:przew(?:[oó]z|o[żz]|ioz|ie[zź])\\p{L}*|transport\\p{L}*|wozimy|wożę|woze|wozi|dow(?:o[zż]|ioz|ie[zź])\\p{L}*|zaw(?:o[zż]|ioz|ie[zź])\\p{L}*|zab(?:ior|ier|ra)\\p{L}*|bior[ęe]|bierzemy|wezm\\p{L}*|wzi[ąa]\\p{L}*|dostarcz\\p{L}*|dor[ęe]cz\\p{L}*)";
const CASH_WORD = /(?<!\p{L})(?:pieni[ęe]dzy|pieni[ąa]dze|got[oó]wk(?:i|[ęe]))(?!\p{L})/giu;
const CASH_SURE = /(?<!\p{L})(?:przekaz(?:y|[oó]w|u|em)?\s+(?:pieni[ęe][żz]n\p{L}*|pieni[ęe]dzy|got[oó]wki)|przekaz(?:y|[oó]w)(?!\p{L})|kopert\p{L}*\s+z\s+(?:pieni|got[oó]w)\p{L}*|(?:pieni|got[oó]w)\p{L}*\s+w\s+(?:\p{L}+\s+)?kopert\p{L}*)/giu;
const NOT = /(?<!\p{L})(?:nie|bez|ani)\s+(?:\p{L}+\s+){0,2}$/iu, NOT_AFTER = /^[\s,–-]*(?:s[ąa]\s+|chwilowo\s+)?(?:nie(?!\p{L})|wyklucz|niedost|odpad)/iu;
const PAY_AFTER = /^[\s,:–-]*(?:za\s+(?:bilet|kurs|przej|przew|transport|us[łl]ug|paczk|miejsc|os[oó]b)|na\s+(?:bilet|kurs|przej)|p[łl]at|p[łl]ac|zap[łl]a|przy\s+(?:odb|wsiad|kierow|nada)|u\s+kierow|kierowcy|z\s+g[oó]ry|przyjm|pobier|zbier|odbiera|(?:lub|albo|i|oraz)?\s*(?:blik|przelew|kart)|z\s+biletu)/iu;
const PAY_BEFORE = /(?:p[łl]at\p{L}*|p[łl]ac\p{L}*|zap[łl]\p{L}*|przyjm\p{L}*|pobier\p{L}*|oszcz[ęe]d\p{L}*|tra[ćc]\p{L}*|zwr[oó]\p{L}*|(?<!\p{L})za(?:\s+\p{L}+){0,2})[\s:–-]*$/iu;
const PAY_BETWEEN = /p[łl]at|p[łl]ac|zap[łl]|przyjm|pobier|prosz|prosim|(?<!\p{L})mie[ćc]|odliczon|trzeba|potrzeb|wymag|przygot|opr[oó]cz|(?<!\p{L})poza(?!\p{L})|wyj[ąa]tk/iu;
export function carriesMoney(text) {
  const next = new RegExp(`^\\s+(?:(?:te[żz]|tak[żz]e|r[oó]wnie[żz])\\s+)?${CARRY}`, "iu");
  // lista pod dwukropkiem („Zabieramy:” i punkty w nowych liniach) to jedno zdanie
  const flat = plain(text).replace(/:[ \t]*\n+(?=\s*[–—•*·✓✔✅-])/g, ": ").replace(/\n\s*[–—•*·✓✔✅-]\s*/g, ", ");
  for (const part of flat.split(/[\n;!?]+|\.(?!\d)/)) {
    for (const m of part.matchAll(CASH_SURE)) if (!NOT.test(part.slice(0, m.index)) && !NOT_AFTER.test(part.slice(m.index + m[0].length))) return true;
    for (const m of part.matchAll(CASH_WORD)) {
      const before = part.slice(0, m.index), after = part.slice(m.index + m[0].length);
      if (PAY_AFTER.test(after) || PAY_BEFORE.test(before) || NOT_AFTER.test(after)) continue;
      if (next.test(after)) return true;
      // rządzi ostatni czasownik przed gotówką: „nie zabieramy osób, przewozimy pieniądze” to oferta, „wożę paczki, bez przewozu gotówki” nie
      const verb = [...before.matchAll(new RegExp(CARRY, "giu"))].at(-1);
      if (verb && !NOT.test(before.slice(0, verb.index)) && !PAY_BETWEEN.test(before.slice(verb.index))) return true;
    }
  }
  return false;
}
export function parseAd(raw, givenName = "") {
  const text = plain(raw).replace(/\r/g, "").slice(0, 3000);
  const phones = findPhones(text);
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(text)?.[0]?.toLowerCase() || null;
  const www = /(?:https?:\/\/|www\.)[^\s)<>"']+/i.exec(text)?.[0]?.replace(/[.,;]+$/, "") || null;
  const places = findPlaces(text);
  // najpierw kwota zaraz po słowie „rower”, potem pierwsza w ogłoszeniu (bywa ceną paczki albo osoby, ale to i tak punkt odniesienia)
  const PRICE = "(?:od\\s+)?\\d{2,4}\\s?(?:zł|zl|pln|€|eur\\b|euro)";
  // v6.74: cena przewozu gotówki („przekaz pieniężny od 120 zł”) to nie cena roweru
  const carries = carriesMoney(text), fee = carries ? new RegExp(`(?:przekaz\\p{L}*(?:\\s+pieni\\p{L}*)?|pieni[ęeąa]\\p{L}*|got[oó]wk\\p{L}*)(?:(?!rower|os[oó]b|pacz|bilet|list|kurs|tel)[^\\d\\n]){0,20}?((?:od\\s+)?(?:\\d{1,2}(?:\\s?[-–]\\s?\\d{1,2})?\\s?%|\\d{2,4}\\s?(?:zł|zl|pln|€|eur\\b|euro)))(?:\\s*(?:\\/|albo|lub|\\()\\s*\\d{2,4}\\s?(?:zł|zl|pln|€|eur\\b|euro)\\)?)?(?:(?!rower|pacz|os[oó]b)[^\\d\\n]{0,25}?(?:min\\p{L}*|co\\s+najmniej|nie\\s+mniej\\s+ni[żz])[^\\d\\n]{0,10}\\d{2,4}\\s?(?:zł|zl|pln|€|eur\\b|euro))?`, "iu").exec(text) : null;
  const rest = fee ? text.slice(0, fee.index) + " " + text.slice(fee.index + fee[0].length) : text;
  const bikePrice = new RegExp(`rower[a-ząćęłńóśźż]*[^\\d\\n]{0,25}?(${PRICE})`, "i").exec(rest)?.[1] || null, price = bikePrice || new RegExp(PRICE, "i").exec(rest)?.[0] || null;
  const low = text.toLowerCase();
  const voiv = VOIV.filter(([src]) => new RegExp(`(?<![${L}])(?:${src})`).test(low)).map((v) => v[1]); // od początku słowa: „małopolskie” to nie „opolskie”
  const first = nameIn(text);
  const name = String(givenName || "").replace(/\s+/g, " ").trim().slice(0, 60) || first || (phones[0] ? `Przewoźnik ${fmtPhone(phones[0]).replace("+48 ", "")}` : email || "Przewoźnik");
  return {
    name, phones, email, www: www && !/^https?:/i.test(www) ? "https://" + www : www,
    de: places.regions, cities: places.labels.join(", ") || (places.whole ? "całe Niemcy" : null), whole: places.whole,
    ...daysOf(text), pl: /ca[łl][a-ząćęłń]*\s+(?:polsk|kraj)/i.test(text) ? "cała Polska" : voiv.join(", ") || null,
    bikes: /rower|e-?bike/i.test(text) ? true : null, price: price ? price.replace(/\s+/g, " ") : null, bikePrice: Boolean(bikePrice), money: carries ? (fee ? fee[1].replace(/\s+/g, " ") : ASK_PRICE) : null,
    note: text.replace(/\s+/g, " ").trim().slice(0, 300) || null,
  };
}

// ── v6.74: gotówka u kierowcy ──
// front = płaci ze swoich, a właściciel od razu oddaje; mine = płaci pieniędzmi przekazanymi wcześniej; no = nie płaci sprzedawcy; brak = nie wiadomo
export const CASH = {
  front: { icon: "💶", short: "wykłada gotówkę", line: "💶 wykłada gotówkę sprzedawcy, oddajesz od razu" },
  mine: { icon: "💵", short: "płaci Twoją gotówką", line: "💵 płaci sprzedawcy gotówką, którą przekażesz wcześniej" },
  no: { icon: "🚫", short: "nie płaci sprzedawcy", line: "🚫 nie płaci sprzedawcy" },
};
export const paysCash = (c) => c.cash === "front" || c.cash === "mine";
// Pytanie z góry, bez konkretnego roweru. Najważniejsze zdanie dla małej firmy: pieniądze wracają, zanim kierowca odjedzie
export const cashQuestion = ({ to, name } = {}) => [
  "Dzień dobry,",
  `kupuję w Niemczech używane rowery, w sezonie 1–2 tygodniowo, i szukam stałego przewoźnika${to ? ` (dostawa: ${to})` : " do woj. świętokrzyskiego"}.`,
  "Sprzedają osoby prywatne, które chcą gotówkę przy odbiorze, zwykle 300–1000 €. Czy kierowca może im zapłacić? Oddaję od razu BLIKIEM albo przelewem natychmiastowym, zanim odjedzie, więc może to być gotówka z biletów. Mogę też przekazać pieniądze wcześniej.",
  "Ile kosztuje przewóz jednego roweru i ile taka usługa?",
  "Pozdrawiam", ...(name ? [name] : []),
].join("\n");
// Krótsza wersja do linku WhatsApp: pole w wiadomości Discorda mieści 1024 znaki razem z zakodowaną treścią
export const cashShort = "Dzień dobry, kupuję używane rowery w Niemczech, w sezonie 1–2 tygodniowo, i szukam stałego przewoźnika. Czy kierowca może zapłacić prywatnemu sprzedawcy gotówką, zwykle 300–1000 €? Oddaję od razu BLIKIEM, zanim odjedzie, albo przekazuję wcześniej. Ile za rower i ile za to?";
// Firma, która ma przewóz gotówki w ofercie: pytanie o połączenie jej dwóch usług w jedną
export const cashMoney = (c = {}) => `Dzień dobry, kupuję używane rowery w Niemczech od prywatnych osób, w sezonie 1–2 tygodniowo. W ofercie macie Państwo przewóz ${c.bikes === true ? "rowerów i gotówki" : "gotówki"}. Czy kierowca może zawieźć pieniądze sprzedawcy, zwykle 300–1000 €, i od razu zabrać od niego rower? Ile to razem kosztuje?`;
export const cashPost = ({ to } = {}) => [
  "Szukam stałego kierowcy na trasie Niemcy – Polska.", `Dostawa: ${to || "woj. świętokrzyskie"}`,
  "Kupuję używane rowery od prywatnych osób, w sezonie 1–2 tygodniowo. Jadą bez kartonu, mogą być doładunkiem.",
  "Sprzedawca chce gotówkę przy odbiorze (zwykle 300–1000 €). Kierowca płaci, a ja oddaję od razu BLIKIEM albo przelewem natychmiastowym, zanim odjedzie. Mogę też przekazać pieniądze wcześniej.",
  "Napisz w wiadomości prywatnej, skąd i kiedy wracasz i ile bierzesz za rower.",
].join("\n");
// Kartka do podpisania przez sprzedawcę: kierowca ma dowód, że zapłacił, a właściciel, że rower nie jest kradziony
export const receiptText = ({ title, price, name } = {}) => [
  "Quittung", `Fahrrad: ${title || "____________________"}`, "Rahmennummer: ____________________", `Preis: ${price ? `${price} €` : "________ €"}, in bar erhalten`,
  "Verkäufer (Name, Adresse): ____________________", `Käufer: ${name || "____________________"}, abgeholt durch einen Fahrer`,
  "Das Fahrrad ist mein Eigentum und frei von Rechten Dritter. Privatverkauf.", "Ort, Datum: ____________________", "Unterschrift: ____________________",
].join("\n");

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
export function rankCarriers(list, region, trips = [], pay = "instant") {
  const cash = pay === "cash" ? { front: 60, mine: 45, no: -60, money: 35 } : { front: 20, mine: 15, no: 0, money: 12 }; // v6.74
  const score = (c) => {
    const s = tripStats(trips, c.id), r = reach(c, region), pays = cash[c.cash] ?? (c.money ? cash.money : 0);
    return (s ? (s.bad ? -200 : 100 + Math.min(20, s.n * 5)) : 0) + ({ near: 40, whole: 30, asked: 15, unknown: 10, far: 0 })[r.kind] + (c.bikes === true ? 25 : 0) + (c.own ? 15 : 0)
      + (/świętokrzysk/i.test(c.pl || "") ? 8 : 0) + (c.wa ? 3 : 0) + (c.phones?.length || c.email ? 0 : -50) + (r.kind === "far" && pays > 0 ? pays / 4 : pays) + (c.small ? 6 : 0); // gotówka nie pomoże, gdy firma tam nie jeździ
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
// v6.74: firma, która już powiedziała, czy płaci sprzedawcy, dostaje to, co ustalone, a nie pytanie od nowa. Kwota tylko przy jednym rowerze.
const cashLine = (cash, price, many) => {
  if (cash === "no") return (many ? PAY_SHORT_MANY : PAY_SHORT).instant;
  const what = `Proszę zapłacić sprzedawc${many ? "om" : "y"} gotówką${price && !many ? `, ok. ${price} € (kwotę potwierdzę)` : ""}`;
  return cash === "front" ? `${what}. Oddam od razu BLIKIEM albo przelewem, zanim kierowca odjedzie.` : `${what}. Pieniądze przekażę wcześniej.`;
};
export const waText = ({ from, to, ebike, pay, others = [], cash = null, price = null, money = null } = {}) => `Dzień dobry, szukam transportu ${others.length ? `${others.length + 1} rowerów` : "roweru"} z Niemiec. Odbiór: ${[from || "Niemcy", ...others.map((o) => o.from)].join(" i ")}, dostawa: ${to || "Polska"}. ${others.length ? `Bez kartonów${[ebike, ...others.map((o) => o.ebike)].some(Boolean) ? ", w tym elektryczne" : ""}` : `Jeden rower${ebike ? " elektryczny" : ""}, bez kartonu`}. ${CASH[cash] && pay !== "prepay" ? cashLine(cash, price, others.length > 0) : money && pay === "cash" ? `W ofercie macie Państwo przewóz gotówki. Czy kierowca może oddać ją sprzedawc${others.length ? "om i od razu zabrać rowery" : "y i od razu zabrać rower"}? Pieniądze przekażę wcześniej.` : (others.length ? PAY_SHORT_MANY : PAY_SHORT)[payOf(pay)]} Jaka cena i kiedy najbliższy kurs?`;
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
// v6.74: dzień wyjazdu do Niemiec też jest ważny — do tego dnia kierowca musi dostać gotówkę
const daysLine = (c) => [c.out ? `do Niemiec: ${mdSafe(c.out)}` : null, c.back ? `z Niemiec: ${mdSafe(c.back)}` : null].filter(Boolean).join(" · ") || null;
const moneyLine = (c) => (c.money && c.cash !== "front" && c.cash !== "no" ? `💰 wozi też gotówkę: ${mdSafe(c.money)}` : null);
// Pole Discorda ma 1024 znaki. Link ucięty w połowie nie działa, więc gdy brakuje miejsca, znika wpisana w nim treść.
const fitField = (build) => { const full = build(true); if (full.length <= 1024) return full; const bare = build(false); return bare.length <= 1024 ? bare : bare.slice(0, bare.lastIndexOf("\n", 1024)); };
export function carrierField(c, { region, trips, wa, index } = {}) {
  const r = reach(c, region), s = tripStats(trips, c.id);
  const where = r.kind === "near" ? `jeździ przez: ${r.city}${r.km > 15 ? ` (ok. ${r.km} km od odbioru)` : ""}`
    : r.kind === "whole" ? "jeździ po całych Niemczech"
      : r.kind === "far" ? `najbliżej jeździ przez: ${r.city}, ok. ${r.km} km od odbioru`
        : c.cities ? `jeździ: ${mdSafe(c.cities)}` : "zapytaj o trasę";
  const build = (withText) => [
    s && !s.bad ? `✅ Przywiózł już ${s.n} ${s.n === 1 ? "rower" : s.n < 5 ? "rowery" : "rowerów"}${s.price ? `, ostatnio za ${mdSafe(s.price)}` : ""}${s.days != null ? `, ${s.days} dni` : ""}` : null,
    s?.bad ? "👎 Ostatnio oznaczony „nie polecam”" : null,
    [...(c.phones || []).slice(0, 2).map((p, i) => `📞 ${fmtPhone(p)}${/^\+4[89]/.test(p) && i === 0 ? ` · [WhatsApp${c.wa ? "" : " (jeśli ma)"}](${waLink(p, withText ? wa : "")})` : ""}`)].join("\n") || null,
    c.email ? `✉️ ${c.email}` : null,
    where, daysLine(c),
    [c.pl ? `dowozi: ${mdSafe(c.pl)}` : null, c.price ? `cena: ${mdSafe(c.price)}` : null].filter(Boolean).join(" · ") || null,
    CASH[c.cash]?.line, moneyLine(c), // v6.74
  ].filter(Boolean).join("\n");
  return { name: `${index ? `${index}. ` : ""}${c.name}${c.bikes === true ? " · wozi rowery" : ""}${c.small ? " · mała firma" : ""}`.slice(0, 256), value: fitField(build) };
}
const sizeOf = (e) => (e.title || "").length + (e.description || "").length + (e.fields || []).reduce((n, f) => n + f.name.length + f.value.length, 0) + (e.footer?.text || "").length;

// Wiadomość „Transport”: zapytanie do skopiowania, pasujący przewoźnicy z linkami, wyszukiwanie na Facebooku
export function transportMessage({ list, trips = [], from = "", region = null, city = null, to = "", title = "", ebike = false, name = "", pay = "instant", offset = 0, id = "0", canBook = true, others = [], hint = null, price = null } = {}) {
  const ranked = rankCarriers(list, region, trips, pay);
  const start = Math.max(0, Math.min(offset, Math.max(0, ranked.length - 1)));
  const embed = {
    title: `🚚 Transport${title ? `: ${title}` : ""}`.slice(0, 256), color: 0x3b82f6,
    description: [
      `**${mdSafe(from || "Niemcy")}** → **${mdSafe(to || "wpisz miejscowość w Ustawieniach skanera")}**`,
      start || !hint ? null : hint.length > 900 ? hint.slice(0, 899) + "…" : hint, // v6.64: inne rowery w okolicy (cały opis ma limit 4096 znaków)
      // v6.74: domyślna wiadomość do sprzedawcy obiecuje przelew, więc przy kierowcy z gotówką trzeba to dopisać
      pay !== "cash" && ranked.slice(start, start + PAGE).some(paysCash) ? "💶 i 💵 to firmy, które płacą sprzedawcy gotówką. Gdy wybierzesz taką, dopisz mu: „Der Fahrer bezahlt bei der Übergabe bar.”" : null,
      ranked.slice(start, start + PAGE).some((c) => moneyLine(c) && !paysCash(c)) ? "💰 to firmy, które mają w ofercie przewóz gotówki. Zapytaj, czy kierowca zapłaci nią sprzedawcy." : null,
      start ? null : "Zapytanie do skopiowania (WhatsApp ma je już wpisane):\n```\n" + inquiryText({ from, to, ebike, name, pay, others }) + "\n```",
    ].filter(Boolean).join("\n"),
    fields: [],
    footer: { text: "Dane ze stron firm z 23–24.12.2026 i Twoje wpisy. Cenę i termin potwierdź u przewoźnika." },
  };
  let shown = 0;
  for (const c of ranked.slice(start, start + PAGE)) {
    const f = carrierField(c, { region, trips, wa: waText({ from, to, ebike, pay, others, cash: c.cash, price, money: c.money }), index: start + shown + 1 });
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
      { type: 1, components: [btn("tr:cash", "💶 Kto zapłaci gotówką?"), btn(`tr:receipt:${id}`, "🧾 Pokwitowanie")] },
    ],
  };
}

// v6.74: „💶 Kto zapłaci gotówką?” — pytanie do rozesłania firmom z góry i miejsce na ich odpowiedzi.
// Zwykły widok: firmy jeszcze niezapytane, najpierw z gotówką w ofercie, własne wpisy, małe i wożące rowery. Widok wait: zapytane, które nie odpowiedziały.
export const CASH_PAGE = 5;
export function cashMessage({ list, to = "", name = "", pay = "instant", offset = 0, wait = false, info = null } = {}) {
  const pays = list.filter(paysCash), sml = (c) => (c.money ? 60 : 0) + (c.small ? 40 : 0) + (c.own ? 50 : 0) + (c.bikes === true ? 15 : c.bikes === false ? -60 : 0) + (/świętokrzysk/i.test(c.pl || "") ? 10 : 0) + (c.phones?.length ? 5 : 0);
  const known = list.filter((c) => c.phones?.length || c.email), waiting = known.filter((c) => c.askedAt && !c.answered).sort((a, b) => a.askedAt - b.askedAt);
  const open = wait ? waiting : known.filter((c) => !CASH[c.cash] && !c.askedAt).map((c, i) => ({ c, i, s: sml(c) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
  const start = Math.max(0, Math.min(offset, Math.max(0, open.length - 1))), embed = {
    title: wait ? "📨 Zapytane firmy, które jeszcze nie odpowiedziały" : "💶 Kto zapłaci sprzedawcy gotówką?", color: 0x22c55e,
    description: (wait ? [info, open.length ? "Gdy firma odpowie, wybierz ją z listy pod spodem i zaznacz, co powiedziała." : "Żadna firma nie czeka z odpowiedzią."] : [
      info,
      start || !open.length ? null : `Zapytaj firmy teraz, zanim trafi się rower.${open.some((c) => c.money) ? " Na górze są te z 💰: mają w ofercie przewóz gotówki, więc najłatwiej im zapłacić sprzedawcy Twoimi pieniędzmi. Dalej małe firmy." : " Małe są pierwsze."}`,
      pays.length ? `Płacą: ${pays.slice(0, 12).map((c) => `${CASH[c.cash].icon} **${mdSafe(c.name)}**${c.phones?.[0] ? ` (${fmtPhone(c.phones[0])})` : ""}`).join(", ")}` : null,
      pays.length && pay !== "cash" ? "Gdy będziesz jeździć głównie z nimi, ustaw w skanerze Ustawienia → „Jak płacisz sprzedawcy” → „gotówka od kierowcy”. Wtedy powie to każda wiadomość po niemiecku." : null,
      start || !open.length ? null : "Pytanie do skopiowania (WhatsApp ma krótszą wersję już wpisaną):\n```\n" + cashQuestion({ to, name }) + "\n```",
      open.length ? null : waiting.length ? "Wszystkie firmy z listy są już zapytane." : "Wszystkie firmy z listy już odpowiedziały.",
    ]).filter(Boolean).join("\n"),
    fields: [], footer: { text: "Zanim dasz komuś pieniądze z góry, sprawdź firmę w CEIDG albo KRS i zacznij od taniego roweru." },
  };
  let shown = 0;
  for (const c of open.slice(start, start + CASH_PAGE)) {
    const value = fitField((withText) => [...(c.phones || []).slice(0, 2).map((p, i) => `📞 ${fmtPhone(p)}${/^\+4[89]/.test(p) && i === 0 ? ` · [WhatsApp${c.wa ? "" : " (jeśli ma)"}](${waLink(p, wait || !withText ? "" : c.money ? cashMoney(c) : cashShort)})` : ""}`), c.email ? `✉️ ${c.email}` : null, moneyLine(c), c.price ? `cena: ${mdSafe(c.price)}` : null,
      c.cities ? `jeździ: ${mdSafe(c.cities.slice(0, 120))}${c.cities.length > 120 ? "…" : ""}` : null, daysLine(c), c.askedAt ? `📨 zapytany <t:${Math.floor(c.askedAt / 1000)}:R>` : null].filter(Boolean).join("\n"));
    const field = { name: `${start + shown + 1}. ${c.name}${c.bikes === true ? " · wozi rowery" : ""}${c.small ? " · mała firma" : ""}`.slice(0, 256), value };
    if (sizeOf(embed) + field.name.length + field.value.length > EMBED_MAX) break;
    embed.fields.push(field); shown++;
  }
  const next = shown > 0 && start + shown < open.length ? start + shown : null, part = open.slice(start, start + shown), page = wait ? "tr:cash-wait" : "tr:cash-page";
  const option = (c) => ({ label: c.name.slice(0, 100), value: c.id, description: (c.phones?.[0] ? fmtPhone(c.phones[0]) : c.email).slice(0, 100) });
  const more = next != null ? [btn(`${page}:${next}`, `Następni (${open.length - next})`)] : start > 0 ? [btn(`${page}:0`, "Od początku")] : [];
  return {
    embeds: [embed],
    components: [
      ...(part.length ? [{ type: 1, components: [{ type: 3, custom_id: "tr:cash-pick", placeholder: "Wybierz firmę i zaznacz odpowiedź", options: part.map(option) }] }] : []),
      // zaznaczenie kilku naraz, bo pytanie idzie zwykle do całej strony firm za jednym razem
      ...(part.length && !wait ? [{ type: 1, components: [{ type: 3, custom_id: `tr:cash-asked:${start}`, placeholder: "📨 Zaznacz wszystkie, do których napisałeś", min_values: 1, max_values: part.length, options: part.map(option) }] }] : []),
      { type: 1, components: wait ? [btn("tr:cash-page:0", "◀ Jeszcze niezapytane"), ...more]
        : [btn("tr:cash-text", "📋 Pytanie"), btn("tr:cash-fb", "📝 Post na Facebooka"), btn("tr:add", "➕ Dodaj przewoźnika"), ...(waiting.length ? [btn("tr:cash-wait:0", `📨 Zapytane (${waiting.length})`)] : []), ...more] },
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
  bikes: c.bikes === true ? true : c.bikes === false ? false : null, price: c.price ? String(c.price).slice(0, 60) : null, money: c.money ? String(c.money).slice(0, 80) : null, out: c.out ? String(c.out).slice(0, 120) : null, note: c.note ? String(c.note).slice(0, 300) : null, wa: c.wa === true, small: c.small === true,
});
const OWN_MAX = 300;
export function createCarriers({ dataDir, now = Date.now, log = () => {}, seed = SEED }) {
  const obj = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x), arr = (x) => (Array.isArray(x) ? x : []), map = (x) => (obj(x) ? x : {});
  const valid = (x) => obj(x) && ["own", "hidden", "trips"].every((k) => x[k] === undefined || Array.isArray(x[k])) && ["changed", "cash"].every((k) => x[k] === undefined || obj(x[k])) && [...arr(x.own), ...arr(x.trips), ...Object.values(map(x.changed)), ...Object.values(map(x.cash))].every(obj);
  // v6.74: ten sam bezpieczny zapis co magazyn (dzienna kopia, uszkodzony plik odkładany obok, a nie przykryty pustą listą)
  const store = jsonFile({ file: path.join(dataDir, "przewoznicy.json"), valid, empty: () => ({}), copies: 14, log, now });
  const shape = (x) => ({ own: arr(x.own), changed: map(x.changed), hidden: arr(x.hidden), trips: arr(x.trips), cash: map(x.cash) }), EMPTY = shape({});
  let kept = null;
  const ready = () => { if (!kept) { const r = store.load(); if (r) { kept = shape(r.data); if (r.note) store.save(kept); } } return kept; };
  const st = () => ready() || EMPTY; // plik chwilowo zablokowany: widać listę startową, a zapis czeka
  // Zmiana powstaje na kopii i wchodzi dopiero po udanym zapisie, więc bot nigdy nie pamięta czegoś, czego nie ma na dysku
  const commit = (fn) => { const base = ready(); if (!base) return false; const next = structuredClone(base); fn(next); if (!store.save(next)) return false; kept = next; return true; };
  ready();
  // v6.74: odpowiedź o gotówce leży osobno (cash), a nie w „changed”: tam trafia kopia całego wpisu, więc zakryłaby późniejsze poprawki z listy startowej
  const withCash = (c) => { if (!kept) return { ...c, cash: null }; const all = st().cash, k = [c.id, c.seedId].find((x) => x && Object.hasOwn(all, x)), a = k ? all[k] : null; return a ? { ...c, cash: CASH[a.v] ? a.v : c.cash || null, askedAt: a.at, answered: Boolean(CASH[a.v]) } : c; };
  const same = (a, b) => arr(a.phones).some((p) => arr(b.phones).includes(p)) || Boolean(a.email && a.email === b.email);
  const full = (v) => v != null && v !== false && !(Array.isArray(v) && !v.length);
  const list = () => {
    const s = st(), seeds = seed.filter((c) => !s.hidden.includes(c.id)).map((c) => (s.changed[c.id] ? { ...c, ...s.changed[c.id] } : c)), taken = new Set();
    // firma dodana ręcznie, zanim trafiła na listę startową: jeden wpis, a dane właściciela mają pierwszeństwo
    const own = s.own.map((o) => {
      const x = seeds.find((c) => !taken.has(c.id) && same(c, o)); if (!x) return { ...o, own: true };
      taken.add(x.id);
      if (o.edited) return { ...o, seedId: x.id, own: true }; // poprawiona po połączeniu: liczy się dokładnie to, co wpisał właściciel
      return { ...x, ...Object.fromEntries(Object.entries(o).filter(([k, v]) => full(v) || (k === "bikes" && v === false))), phones: [...new Set([...arr(o.phones), ...x.phones])].slice(0, 3), de: [...new Set([...arr(o.de), ...arr(x.de)])], seedId: x.id, own: true };
    });
    return [...own, ...seeds.filter((c) => !taken.has(c.id))].map(withCash);
  };
  const get = (id) => list().find((c) => c.id === id) || null;
  const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]+/g, "");
  return {
    list, get,
    warning: () => (ready() ? null : "Nie mogę teraz odczytać zapisanych firm i odpowiedzi, więc widać samą listę startową. Spróbuj za chwilę."),
    trips() { const own = new Map(list().filter((c) => c.seedId).map((c) => [c.seedId, c.id])); return st().trips.map((t) => (own.has(t.carrierId) ? { ...t, carrierId: own.get(t.carrierId) } : t)); }, // przejazdy firmy, która połączyła się z dopisaną
    findByName(text) {
      const k = key(text); if (k.length < 3) return null;
      const phones = findPhones(text), all = list();
      return all.find((c) => key(c.name) === k) || (phones.length ? all.find((c) => c.phones.some((p) => phones.includes(p))) : null)
        || all.find((c) => key(c.name).includes(k) || (key(c.name).length >= 5 && k.includes(key(c.name)))) || null;
    },
    // Ten sam telefon drugi raz → uzupełnienie wpisu, nie duplikat. fill: osoba bez prawa poprawiania dopisuje tylko to, czego brakuje
    add(input, { fill = false } = {}) {
      const c = clean(input);
      if (!c.phones.length && !c.email) return { ok: false, error: "Nie znalazłem telefonu ani e-maila." };
      const old = list().find((x) => same(x, c)), pick = (a, b) => (fill ? a || b : b || a) || null;
      if (old) {
        const road = fill && (old.de?.length || old.whole || old.cities); // trasę i telefony znanej firmy zmienia tylko osoba uprawniona
        const merged = { ...c, name: input.keepName === false && !fill ? c.name : old.name, phones: fill && old.phones.length ? old.phones : [...new Set([...old.phones, ...c.phones])], de: road ? old.de : [...new Set([...(old.de || []), ...c.de])],
          cities: road ? old.cities : [...new Set([...(old.cities || "").split(", "), ...(c.cities || "").split(", ")].filter(Boolean))].join(", ") || null, whole: road ? old.whole : old.whole === true || c.whole,
          email: pick(old.email, c.email), www: pick(old.www, c.www), back: pick(old.back, c.back), out: pick(old.out, c.out), pl: pick(old.pl, c.pl), note: pick(old.note, c.note), bikes: fill ? old.bikes ?? c.bikes : c.bikes ?? old.bikes,
          price: input.bikePrice === false ? old.price || c.price : pick(old.price, c.price), // kwota za osobę albo paczkę nie zastępuje znanej ceny roweru
          money: c.money === ASK_PRICE ? old.money || c.money : pick(old.money, c.money), wa: old.wa === true || c.wa, small: old.small === true || c.small };
        return { ok: this.update(old.id, merged), carrier: get(old.id), merged: true };
      }
      if (st().own.length >= OWN_MAX) return { ok: false, error: `Lista ma już ${OWN_MAX} dopisanych firm. Usuń stare w \`/przewoznicy\`.` };
      const rec = { id: "w-" + randomUUID().slice(0, 8), ...c, addedAt: now() };
      return { ok: commit((s) => s.own.push(rec)), carrier: { ...rec, own: true } };
    },
    update(id, patch) {
      const cur = get(id); if (!cur) return false;
      const next = clean({ ...cur, ...patch });
      return commit((s) => { const i = s.own.findIndex((c) => c.id === id); if (i >= 0) s.own[i] = { ...s.own[i], ...next, ...(cur.seedId ? { edited: true } : {}) }; else s.changed[id] = next; });
    },
    remove(id) {
      const cur = get(id); if (!cur) return false;
      const from = cur.own ? cur.seedId : id; // razem z dopisaną znika też ta sama firma z listy startowej
      return commit((s) => { s.own = s.own.filter((c) => c.id !== id); if (from) { if (!s.hidden.includes(from)) s.hidden.push(from); delete s.changed[from]; delete s.cash[from]; } delete s.cash[id]; });
    },
    // „wait” = zapytany, czeka na odpowiedź; „clear” = zapomnij odpowiedź
    setCash(id, v) {
      if (!get(id) || !(CASH[v] || v === "wait" || v === "clear")) return false;
      return commit((s) => { const from = get(id).seedId; if (from) delete s.cash[from]; if (v === "clear") delete s.cash[id]; else s.cash[id] = { v: CASH[v] ? v : null, at: now() }; });
    },
    addTrip(t) {
      return commit((s) => {
        s.trips.push({ carrierId: t.carrierId || null, who: String(t.who || "").slice(0, 60), lid: t.lid || null, title: String(t.title || "").slice(0, 120), from: t.from || null, price: t.price || null, days: Number.isFinite(t.days) ? t.days : null, ok: t.ok !== false, at: now() });
        if (s.trips.length > 500) s.trips.shift();
      });
    },
  };
}
