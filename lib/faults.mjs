// v6.65 (plan rozbudowy, etap 2): ściąga usterek. Sprzedawca pisze ogólnie („Motor defekt”, „Dämpfer verliert Luft”), a przyczyna bywa tania.
// Przycisk „🔧 Usterki” pod okazją pokazuje przyczyny od najtańszej, po czym je poznać na odległość i o co zapytać po niemiecku.
// Ceny i testy sprawdzone 23.12.2026 na stronach: ebicykle.pl/serwis, asrowerowy.pl (cennik), hard.bike (cennik), wysepka.pl (czujniki),
// sklepebike.pl (ładowarki), bikely.one (silniki), pewnabateria.pl (regeneracja), rowertour.com (rdzeń zaworu), emtbnews.com, bike-magazin.de,
// bosch-ebike.com i support.specialized.com (kody błędów), bikelabstudio.com (damper), shockstuff.com (luzy), sram.com (Vent Valve); części z tabeli REPAIRS w public/index.html. „serwis” = sama robocizna w warsztacie.
import { NO_MENTIONS, button, buttonRow } from "./discord-bot.mjs";

// [co jest zepsute, koszt, po czym poznać na odległość]
export const FAULTS = {
  // o kod błędu pyta już pierwsza wiadomość (motorQuestion w public/index.html), więc tu jest następny krok
  silnik: { name: "Silnik albo elektryka nie działa", ask: "Sitzt der Magnet am Hinterrad noch fest, und wurde der Fehler schon in einer Werkstatt ausgelesen?", causes: [
    ["Noga na pedale przy włączaniu", "0 zł", "Shimano W013, Yamaha wspomaga słabo. Włączyć jeszcze raz bez nóg na pedałach."],
    ["Magnes albo czujnik prędkości", "30–230 zł", "Bosch 503, Shimano W011 lub E014, u Yamahy miga prędkość. Magnes ma być 5–17 mm od czujnika (Speedsensor slim: 2–8 mm). Bosch 504 to też magnes albo chip do odblokowania prędkości."],
    ["Ładowarka, styki albo przewód", "0–500 zł", "Bosch 620 (ładowarka) lub 606 (okablowanie), Shimano E020, Specialized 2 lub 4."],
    ["Wnętrze silnika, do naprawy", "serwis 500 zł z demontażem", "Silnik pracuje, ale przerywa albo huczy. Cena dla Boscha, Brose, Yamahy i Gianta, Shimano trzeba wycenić osobno."],
    ["Elektronika silnika", "nowy silnik 3200–4300 zł", "Bosch 500, 440 lub 511, Shimano E010, Specialized 3, a błąd wraca po ponownym włączeniu."],
  ] },
  halas: { name: "Silnik hałasuje", ask: "Wird das Geräusch beim kräftigen Treten lauter, und hat die Kurbel Spiel?", causes: [
    ["Łożyska silnika", "części 260–600 zł, serwis 500 zł z demontażem", "Silnik wspomaga normalnie, tylko huczy. Cena serwisu dla Boscha, Brose, Yamahy i Gianta."],
    ["Uszkodzony wał, obudowa albo elektronika", "nowy silnik 3200–4300 zł", "Do hałasu dochodzi kod błędu albo rower przestaje wspomagać."],
  ] },
  bateria: { name: "Bateria", ask: "Konnte der Motor schon mit einem anderen Akku getestet werden?", causes: [
    ["Za zimna albo za gorąca", "0 zł", "Bosch 605, Shimano W020. Zostawić w temperaturze pokojowej i sprawdzić jeszcze raz."],
    ["Ładowarka", "300–500 zł", "Bosch 620 albo ładowarka nie świeci, a na innej bateria się ładuje."],
    ["Zużyte ogniwa", "regeneracja 550–1600 zł", "Zasięg mocno spadł albo wracają Bosch 602, 603, 640 lub 655."],
    ["Martwa albo jej brak", "nowa 2000–3200 zł", "Żadna dioda się nie świeci. Do starszego Boscha drożej niż do Smart System."],
  ] },
  damper: { name: "Damper traci powietrze albo olej", ask: "Bilden sich am Ventil oder an der Luftkammer Bläschen, wenn man Seifenwasser draufgibt? Ist die Kolbenstange ölig?", causes: [
    ["Rdzeń zaworu", "ok. 35 zł", "Bąbelki na zaworze po posmarowaniu wodą z mydłem. Czasem wystarczy go dokręcić."],
    ["Uszczelki puszki powietrznej", "180 zł, serwis 150–200 zł", "Bąbelki na łączeniu puszki z korpusem. Najczęstszy przypadek."],
    ["Wyciek w środku", "320 zł, serwis 300 zł", "Ciśnienie spada bez bąbelków, po tłoczysku cieknie olej albo damper mlaska. Sam cienki film oleju jest normalny."],
  ] },
  widelec: { name: "Widelec traci olej albo powietrze", ask: "Sind Kratzer auf den Standrohren? Können Sie beide im Seitenlicht fotografieren?", causes: [
    ["Rdzeń zaworu", "ok. 35 zł", "Ucieka samo powietrze, golenie są suche. Bąbelki na zaworze po posmarowaniu wodą z mydłem."],
    ["Uszczelki goleni", "170 zł, serwis 200 zł", "Po wytarciu na goleni znów pojawia się pierścień oleju."],
    ["Tłumik albo sprężyna powietrzna", "370 zł, serwis 300 zł", "Widelec opada, dobija albo blokada nie działa."],
    ["Porysowana goleń", "wymiana korony z goleniami, zwykle się nie opłaca", "Rysa w miejscu, gdzie pracuje uszczelka. Widać ją w świetle z boku."],
  ] },
  hamulce: { name: "Hamulec słaby albo miękki", ask: "Ist der Hebel weich, und ist irgendwo etwas undicht?", causes: [
    ["Zapowietrzony", "serwis 80–115 zł", "Miękka klamka, a nic nie cieknie."],
    ["Klocki", "180 zł na oba koła, z odpowietrzeniem", "Klamka jest twarda, ale hamulec słabo trzyma albo słychać tarcie metalu. Okładziny są cienkie."],
    ["Przewód albo złączka", "serwis 120–250 zł", "Przewód jest wilgotny po naciśnięciu klamki."],
    ["Zacisk albo klamka", "nowy hamulec", "Płyn wychodzi z samego zacisku lub klamki."],
  ] },
  naped: { name: "Przerzutka przeskakuje", ask: "Springt die Kette nur unter Last, und auf welchen Ritzeln?", causes: [
    ["Regulacja albo linka", "serwis 72–93 zł", "Biegi wchodzą z opóźnieniem, łańcuch terkocze między zębatkami."],
    ["Sam łańcuch", "85 zł", "Łańcuch wyciągnięty, a zęby kasety jeszcze równe."],
    ["Krzywy hak przerzutki", "serwis 109 zł z regulacją", "Od tyłu widać, że przerzutka nie stoi równo pod kasetą, zwykle po upadku albo transporcie."],
    ["Kaseta, łańcuch i zębatka", "550 zł", "Przeskakuje pod obciążeniem, zawsze na tych samych zębatkach."],
  ] },
  suport: { name: "Trzeszczy albo rusza się korba", ask: "Haben beide Kurbelarme Spiel oder nur einer?", causes: [
    ["Luźne ramię korby", "od 0 zł, serwis 59 zł", "Rusza się tylko jedno ramię. Po dłuższej jeździe z luzem gniazdo bywa wyrobione i ramię jest do wymiany."],
    ["Łożyska suportu", "85 zł, serwis 87–100 zł", "Oba ramiona ruszają się razem."],
  ] },
  zawieszenie: { name: "Luz w tylnym zawieszeniu", ask: "Ist das Spiel noch da, wenn das Hinterrad ausgebaut ist?", causes: [
    ["Śruby albo tulejki dampera", "od 0 zł", "Lekki stuk przy unoszeniu roweru za siodło, gdy koło stoi na ziemi."],
    ["Piasta, a nie zawieszenie", "serwis 56 zł", "Po wyjęciu koła luz znika."],
    ["Łożyska wahacza", "400 zł, serwis 34–40 zł za łożysko", "Bez koła wahacz dalej rusza się na boki."],
  ] },
  piasta: { name: "Piasta: luz albo przeskakujący bębenek", ask: "Welche Nabe ist verbaut, und rutscht der Freilauf durch oder hat das Rad Spiel?", causes: [
    ["Luz do skasowania", "serwis 56 zł", "Koło rusza się na boki, ale kręci się gładko."],
    ["Brudne zapadki", "serwis 70 zł", "Zaskakuje z opóźnieniem, zwykle po dłuższym postoju."],
    ["Łożyska piast", "100 zł, serwis 34 zł za łożysko", "Koło chrobocze przy kręceniu w ręku."],
    ["Zapadki albo pierścień zębaty", "części do piasty, serwis 134 zł", "Bębenek przeskakuje pod obciążeniem także po czyszczeniu."],
  ] },
  sztyca: { name: "Opada regulowana sztyca", ask: "Sackt die Sattelstütze auch ab, wenn der Zug ausgehängt ist?", causes: [
    ["Za mocno napięta linka", "0 zł", "Po odpięciu linki sztyca trzyma."],
    ["Powietrze w oleju", "0 zł", "RockShox Reverb od 2020: siodło ugina się ok. 1 cm. Zawór pod siodłem (Vent Valve) usuwa to bez rozbierania."],
    ["Wkład albo serwis", "120 zł, serwis 100–200 zł", "Opada też bez linki."],
    ["Nowa sztyca", "660 zł", "Gdy sam serwis nie pomoże."],
  ] },
  kola: { name: "Koło bije", ask: "Hat die Felge eine Delle, oder ist eine Speiche gebrochen?", causes: [
    ["Centrowanie", "serwis 50–109 zł za koło", "Obręcz jest cała, szprychy na miejscu."],
    ["Pęknięta szprycha", "serwis 124 zł z centrowaniem", "Jedna szprycha jest luźna albo jej nie ma."],
    ["Krzywa obręcz", "nowa obręcz i zaplecenie", "Widać wgniecenie. Samo centrowanie nie pomoże."],
  ] },
  stery: { name: "Luz w sterach", ask: "Ist beim Bremsen Spiel am Steuerrohr spürbar, und rastet der Lenker in der Mitte ein?", causes: [
    ["Luz do skasowania", "serwis 56 zł", "Stuka przy hamowaniu, a kierownica kręci się gładko."],
    ["Suche łożyska", "serwis 80–84 zł", "Kierownica chodzi ciężko."],
    ["Zużyte łożyska", "125 zł, serwis 87 zł", "Kierownica przeskakuje na wprost."],
  ] },
};
// Naprawa z listy skanera (REPAIRS) → hasło w ściądze
const OF_REPAIR = [[/^widelec_/, "widelec"], [/^damper_/, "damper"], [/^lozyska_ramy$/, "zawieszenie"], [/^(?:naped|lancuch)$/, "naped"], [/^(?:hamulce|tarcze)$/, "hamulce"], [/^piasty$/, "piasta"],
  [/^suport$/, "suport"], [/^stery$/, "stery"], [/^kola$/, "kola"], [/^sztyca_/, "sztyca"], [/^silnik_nie_dziala$/, "silnik"], [/^silnik_/, "halas"], [/^bateria_/, "bateria"]];
const ORDER = Object.keys(FAULTS); // najdroższe usterki na początku, żeby nie wypadły przy długiej liście
export const faultsOf = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map((id) => (Object.hasOwn(FAULTS, id) ? id : OF_REPAIR.find(([re]) => re.test(String(id)))?.[1])).filter(Boolean))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).slice(0, 8);

export function faultMessage(rec) {
  const list = faultsOf(rec.faults);
  return {
    embeds: [{
      title: `🔧 Co może być zepsute: ${rec.title || ""}`.slice(0, 256), url: rec.url, color: 0xf59e0b,
      fields: list.map((id) => ({ name: FAULTS[id].name, value: FAULTS[id].causes.map(([what, cost, how], i) => `**${i + 1}. ${what}** · ${cost}\n${how}`).join("\n").slice(0, 1024) })),
      footer: { text: "Od najtańszej przyczyny. Ceny z 23.12.2026, „serwis” to sama robocizna." },
    }],
    components: list.length ? [buttonRow(button(`fix:ask:${rec.lid}`, "📋 Pytanie do sprzedawcy"))] : [],
    allowed_mentions: NO_MENTIONS, flags: 64,
  };
}
// Najwyżej o dwie rzeczy naraz: na dłuższą listę sprzedawca rzadko odpisuje
export const faultQuestion = (rec, name = "") => {
  const ask = faultsOf(rec.faults).slice(0, 2).map((id) => FAULTS[id].ask).join(" ");
  return ["Hallo,", `${ask.split("?").length > 2 ? "ich hätte noch ein paar Fragen zum Rad:" : "noch eine Frage zum Rad:"} ${ask}`, "Viele Grüße", ...(name ? [name] : [])].join("\n");
};
