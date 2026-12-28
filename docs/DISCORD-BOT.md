# Bike Finder 69 jako bot Discord (v6.41, laptop)

Bot zastępuje webhooki. Wysyła okazje, szosy, oferty „na granicy”, niepewne i komunikaty o problemach. Pod każdą oceną jest przycisk **Popraw ocenę**, a pod okazjami także statusy i **🚚 Transport**. Komenda `/panel` daje przyciski **Sprawdź rower** (wklejasz link z Kleinanzeigen, a skaner ocenia ogłoszenie swoim modelem i zasadami), **🔤 Przetłumacz** i **🧭 Odbiory**. Panel wysłany przed v6.64 nie ma dwóch ostatnich, więc wpisz `/panel` jeszcze raz.

Bot działa na serwerze skanera na laptopie (`server.mjs`). Łączy się z Discordem sam, przez stałe połączenie wychodzące (Gateway). **Nie potrzebuje publicznego adresu, Vercela ani bazy Redis.** Ustawienia trzyma w `C:\bikefinder\data\discord-bot.json`, oceny w `data\discord-oceny.json`, a uwagi w `data\discord-uwagi.json`. Te pliki nigdy nie trafiają do repozytorium.

Wymagany Node.js 22 lub nowszy (aktualna wersja LTS ze strony nodejs.org).

## 1. Utwórz bota (jednorazowo)

1. Wejdź na https://discord.com/developers/applications, kliknij **New Application** i nadaj nazwę, np. „Bike Finder 69”.
2. Zakładka **Bot**: kliknij **Reset Token** i skopiuj token. To hasło bota: nikomu go nie wysyłaj.
3. Zakładka **General Information**: pole **Interactions Endpoint URL** zostaw **puste**. Gdy jest wypełnione, kliknięcia nie dotrą do laptopa.
4. Zakładka **OAuth2 → URL Generator**:
   - zaznacz zakresy `bot` i `applications.commands`;
   - w uprawnieniach zaznacz: View Channels, Send Messages, Send Messages in Threads, Embed Links, Attach Files i Manage Channels (Manage Channels jest potrzebne do osobnych kanałów powiadomień i do kanałów-liczników);
   - otwórz wygenerowany link i dodaj bota na swój serwer.

## 2. Skopiuj ID

W Discordzie włącz **Ustawienia → Zaawansowane → Tryb dewelopera**. Potem kliknij prawym przyciskiem:

- nazwę serwera i wybierz „Kopiuj ID serwera”;
- każdy kanał, którego chcesz używać, i wybierz „Kopiuj ID kanału”.

Potrzebne kanały: okazje (wymagany), szosy, „na granicy”, niepewne, problemy i uwagi (opcjonalne). Bez kanału szos szosy trafiają do okazji. Bez kanału problemów komunikaty trafiają do okazji.

## 3. Ustawienia skanera

Otwórz **Ustawienia → Discord** i zaznacz **🤖 Bot Discord**. Wpisz token, ID serwera i ID kanałów. Pod polami pojawi się stan połączenia, np. „✅ Bot połączony jako …”. Potem kliknij **📡 Test Discord**.

Gdy bot jest włączony, webhooki nie są używane. Gdy go wyłączysz, skaner wraca do webhooków.

## Korzystanie na Discordzie

- Osoba z uprawnieniem **Zarządzanie serwerem** wpisuje `/panel` w kanale panelu i osobno w kanale uwag.
- **Sprawdź rower**: przyjmuje link z Kleinanzeigen. Jeśli skaner już oceniał to ogłoszenie, bot od razu pisze, **dlaczego je odrzucił i jakim modelem** (albo że zrobił to filtr programu bez AI lub Groq w etapie 1) oraz kiedy. Nie robi przy tym nowej analizy. Ogłoszenie, którego skaner nie oceniał, dostaje nową ocenę. Karta skanera musi pracować, a odpowiedź pojawia się w tej samej wiadomości, zwykle w ciągu 15 s, przy nowej ocenie w ciągu kilku minut. W kolejce mieści się najwyżej 12 zleceń, a jedna osoba może zlecić jedno sprawdzenie na 90 s.
- **💡 Napisz do Claude** (w obu panelach): każdy może wpisać prośbę albo pomysł na zmianę w skanerze, do 2000 znaków. Wpis trafia do tego samego pliku co uwagi (`data\discord-uwagi.json`, pole `type: "prompt"`) i do eksportu „Pobierz dane”. Claude czyta je z karty skanera (`/api/uwagi?type=prompt&open=1`) i oznacza załatwione.
- **Popraw ocenę**: zapisuje, co jest błędne i jaka powinna być ocena. Od v6.67 możesz też wpisać, za ile Ty byś ten rower sprzedał; na takich liczbach sprawdzimy modele AI i cennik. Wiadomości wysłane wcześniej przez webhook nie mają tego przycisku.
- **Pobierz dane** (kanał uwag, osoby zarządzające serwerem): bot wysyła prywatny plik JSON z uwagami, po 200 wpisów na część.

## Karta okazji (v6.61)

Pod każdą okazją i ofertą „na granicy” (także szosą) są rzędy przycisków.

- **🙋 Biorę**, **✉️ Napisałem**, **💬 Odpisał**, **✅ Kupiłem**, **❌ Odpadło**: status i imię widać w tej samej wiadomości. Drugie kliknięcie „Biorę” zwalnia rower. „Kupiłem” pyta o cenę, „Odpadło” o powód.
- **Kto może klikać:** osoby z uprawnieniem **Zarządzanie serwerem** oraz osoby dodane komendą `/ustaw osoba kto:@ktoś` (cofnięcie: `moze:False`). Roweru, który prowadzi ktoś inny, nie da się przejąć, chyba że ma się Zarządzanie serwerem.
- **👀 Ogłoszenie:** bot zagląda do ogłoszenia po 15 minutach, 1, 6 i 24 godzinach i dopisuje, czy wisi, jest zarezerwowane albo usunięte oraz czy zmieniła się cena. Rower, który ktoś prowadzi, sprawdza potem co 12 godzin przez tydzień.
- **⏰ Przypomnienie:** doba po „Napisałem” bez „Odpisał” daje jedno przypomnienie z gotowym ponowieniem po niemiecku. Od v6.90 przychodzi na priv (patrz „Rozmowa na priv”). W nocy (22–8) i przy usuniętym ogłoszeniu nie przychodzi.
- **✉️ Wiadomość do sprzedawcy** jest gotowa do skopiowania w każdej okazji. Od v6.63 zaczyna się od pytania o rzecz, której nie ma w opisie (np. kiedy był serwis widelca), więc kolejne wiadomości różnią się od siebie. Sposób płatności, miejscowość dostawy i podpis ustawia się w skanerze: **Ustawienia → Discord → Wiadomości do sprzedawcy i transport**. Przelew natychmiastowy wymaga konta z przelewami SEPA Instant w euro.

- **📋 Wiadomość (v6.64):** wysyła tylko Tobie sam tekst do sprzedawcy, bez ramki. W aplikacji na iPhonie tekstu z ramki nie da się skopiować, a tu wystarczy przytrzymać wiadomość i wybrać „Kopiuj tekst”. Tak samo działają **📋 Ponowienie** pod przypomnieniem oraz **📋 Zapytanie** i **📝 Post na Facebooka** w transporcie.

- **🤝 Do negocjacji (v6.62):** oferta „na granicy”, której nikt nie wziął i która dalej wisi, wraca po 3, 7 i 14 dniach z trochę wyższą kwotą w gotowej wiadomości, najwyżej do „opłaca się do”. Najwyżej 5 dziennie, między 8:00 a 20:00, na kanał 🤝 do-negocjacji (v6.90). Wyłącznik jest w tych samych ustawieniach co sposób płatności.

- **🔧 Do naprawy (v6.63):** usterki z ogłoszenia, cena części z tabeli i czas pracy. Zysk w alercie jest już po odjęciu części. Kwoty zmieniasz w skanerze: **Ustawienia → Zysk i budżet → Koszty napraw**.

- **🔧 Usterki (v6.65):** przycisk jest pod rowerem, w którym coś jest do zrobienia. Pokazuje tylko Tobie możliwe przyczyny od najtańszej, z kosztem i sposobem rozpoznania na odległość. **📋 Pytanie do sprzedawcy** daje gotowy tekst po niemiecku.

- **🎲 Usterka do wyjaśnienia (v6.65):** elektryk z niesprawnym silnikiem, który opłaca się, jeśli wystarczy serwis, a nie opłaca się z nowym silnikiem. Przychodzi na kanał 🎲 usterka-do-wyjaśnienia (v6.90, bez niego na „na granicy”) z dwoma zyskami i ceną bezpieczną w obu przypadkach. Wiadomość do sprzedawcy to samo pytanie o silnik, bez proponowania ceny. Gdy rower opłaca się nawet z nowym silnikiem, przychodzi jako zwykła okazja z dopiskiem „(silnik nie działa)”.

Sprawdzanie ogłoszeń i przypomnienia działają w serwerze na laptopie, więc także przy zamkniętej karcie skanera.

## Osobne kanały powiadomień (v6.90)

Każde powiadomienie, które bot wysyła sam z siebie, ma swój kanał:

| Kanał | Co przychodzi | Obok kanału |
|---|---|---|
| 🤝 do-negocjacji | oferta „na granicy”, która dalej wisi po 3, 7 i 14 dniach | na granicy |
| 🎲 usterka-do-wyjaśnienia | elektryk z niesprawnym silnikiem, opłacalny po samym serwisie | na granicy |
| ⌛ olx-wygasa | wystawiony rower wisi od 27 dni, a OLX zdejmuje ogłoszenie po 30 | okazje |
| 📦 rower-stoi | kupiony rower, którego po 14 dniach nikt nie wystawił | okazje |
| 📉 długo-wisi | rower wystawiony od 60 dni | okazje |

- **Zakładanie:** `/ustaw kanaly` (tylko zarządzający) albo przycisk **Załóż brakujące kanały** w skanerze: Ustawienia → Discord. Bot tworzy je w tej samej kategorii co kanał obok, z tymi samymi uprawnieniami i w tym samym stylu nazwy. Potrzebuje uprawnienia **Zarządzanie kanałami**: Ustawienia serwera → Role → rola bota.
- **Inny kanał:** `/ustaw kanal rodzaj:… kanal:#…`. Nazwę i miejsce kanału możesz zmienić na Discordzie, bo bot pamięta jego numer.
- Skasowany kanał przestaje się liczyć: powiadomienie wraca na dawne miejsce, a `/ustaw kanaly` założy go od nowa.
- Numery kanałów: `data/discord-kanaly.json` na laptopie.

## Rozmowa na priv (v6.90)

- Po **🙋 Biorę**, **✉️ Napisałem**, **💬 Odpisał** albo **✅ Kupiłem** bot wysyła Ci kartę tego roweru na priv. Są pod nią te same przyciski: statusy, 🔤 Przetłumacz, 🚚 Transport, 🔧 Usterki. Odpowiedzi zostają w tej rozmowie, a status zmienia się też na kanale.
- **⏰ Przypomnienie** po dobie przychodzi na priv, pod kartą roweru.
- Gdy masz wyłączone wiadomości prywatne z tego serwera, bot powie Ci, jak je włączyć (nazwa serwera → Ustawienia prywatności → Wiadomości prywatne), a do tego czasu wszystko zostaje na kanale. Dla takich przypomnień można wskazać osobny kanał: `/ustaw kanal rodzaj:⏰ sprzedawca nie odpisał`.
- Na priv status zmienia tylko osoba, która prowadzi ten rower. Gdy przejmie go ktoś inny, karta na priv to pokaże. Cofnięcie uprawnień (`/ustaw osoba … moze:False`) kończy też rozmowę na priv.

## Tłumacz rozmowy (v6.64)

- **🔤 Przetłumacz** jest pod okazją, gdy ktoś już pisze ze sprzedawcą, i w panelu (dla dowolnego roweru). Wklejasz jego wiadomość, a w drugim polu możesz napisać po polsku, co chcesz odpisać. Wystarczy jedno z pól.
- Bot odpowiada tylko Tobie: czy sprzedawca się zgadza, jaką podał cenę i czy się jeszcze opłaca, o co pyta i co musisz uzupełnić sam. Druga wiadomość to sama odpowiedź po niemiecku, gotowa do skopiowania.
- **✏️ Zmień odpowiedź** otwiera to samo okienko z wpisanym tekstem. Rozmowę bot pamięta godzinę i nie zapisuje jej na dysku.
- **🚨 Ostrzeżenia** (zaliczka, PayPal dla znajomych, kod z SMS-a, dane banku, link, obcy kurier) wykrywa program, niezależnie od AI.
- Telefony, e-maile, adresy, numery kont i linki program wycina, zanim tekst trafi do dostawcy AI.
- Wklejona odpowiedź sama zmienia status na **💬 Odpisał**, jeśli rower prowadzisz Ty.
- Karta skanera musi być otwarta, bo tylko ona zna klucze do AI. Skanowanie może być zatrzymane.

## Rowery w pobliżu (v6.64)

- **🧭 W pobliżu** pod okazją pokazuje kupione i prowadzone rowery do 60 km dalej (w linii prostej), a przy rowerze, który sam prowadzisz, także wolne.
- **`/odbiory`** układa rowery w grupy na jeden kurs: najpierw wokół kupionych, potem prowadzonych, na końcu wolnych.
- Zapytanie do przewoźnika obejmuje wszystkie kupione rowery z tej okolicy, które nie mają jeszcze transportu.
- Odległości liczy tabela kodów pocztowych na laptopie (dane GeoNames, licencja CC BY 4.0). Nic nie wychodzi do zewnętrznych map.

## Magazyn (v6.67)

- **Skąd się biorą rowery:** „Kupiłem” pod okazją dodaje rower samo (cena, data, transport, wycena z alertu). Kupiony gdzie indziej dodasz przyciskiem **➕ Dodaj rower**.
- **`/magazyn`** albo przycisk **📦 Magazyn** w panelu i pod kupioną okazją: lista rowerów, ile w nich leży pieniędzy, a po wybraniu jednego przyciski **🔧 Gotowy**, **📢 Wystawiony** (potem **📢 Nowa cena**), **💰 Sprzedany**, **✏️ Popraw** i **🗑 Usuń**. Usunięty da się przywrócić.
- **Karta okazji i magazyn:** cena i koszt transportu idą za kartą, dopóki nie wpiszesz w magazynie własnych. Cofnięte „Kupiłem” odkłada rower do kosza, a ponowne zabiera go stamtąd razem z datami i uwagami.
- **💰 Sprzedane:** zysk w miesiącu i roku, marża (zysk podzielony przez koszt, jak w arkuszu), średni czas od kupna do sprzedaży. Od trzech rowerów z alertów także przeciętna pomyłka wycen skanera.
- **📄 Plik CSV:** pierwsze 11 kolumn w tej samej kolejności co w arkuszu „Dziennik sprzedaży rowerów”, więc da się je wkleić.
- **Kwoty:** poniżej 1600 bez waluty to euro, od 1600 złotówki; „900 zł” albo „2500 €” rozstrzyga samo. Koszty można dodać: „300+150”. **Daty:** „20.12”, „1 grudnia”, „wczoraj”, „3 dni temu” albo puste, czyli dziś.
- **Przypomnienia:** po 14 dniach od kupna albo dojazdu bez „Wystawiony” (potem co tydzień) i po 60 dniach od wystawienia bez „Sprzedany” (potem co miesiąc), najwyżej 4 na etap, od 8:00 do 21:00. Po każdej zmianie wpisu jest tydzień spokoju, po nowej cenie miesiąc. Każde ma swój kanał (v6.90). Bez niego rower z alertu przypomina się na kanale, na którym był alert, a dodany ręcznie na kanale okazji.
- **📝 Ogłoszenie (v6.68):** wpisujesz, co zrobione, jakie są wady i ile ma przebiegu, a resztę bot zna z alertu i z niemieckiego opisu. Dostajesz pasmo z cennika, propozycję ceny z zapasem na targowanie, zysk przy tej cenie, listę zdjęć do zrobienia i pytania, które na pewno zada kupujący. Tytuł i opis przychodzą osobno, gotowe do skopiowania. Bot ostrzega, gdy w tekście jest liczba albo część, której nie ma w danych, a gdy AI przemilczy pękniętą albo naprawianą ramę, sam dopisuje o tym zdanie. Gotowe ogłoszenie zostaje przy rowerze; drugie kliknięcie pokazuje je bez pytania AI, a **✏️ Popraw dane** pisze je od nowa. Karta skanera musi być otwarta.
- **OLX po 30 dniach (v6.68):** 27 dni od „Wystawiony” bot przypomina, że OLX zdejmie ogłoszenie. **✅ Przedłużone** liczy następne 30 dni, **🔁 Przedłuża się samo** wyłącza to przypomnienie (włączysz je z powrotem przyciskiem **🔔 Przypominaj o OLX** przy rowerze).
- **Kto co widzi:** osoba z uprawnieniem **Zarządzanie serwerem** cały magazyn, osoba dodana komendą `/ustaw osoba` tylko rowery, które sama kupiła. Kwoty są wyłącznie w prywatnych wiadomościach. Na kanale przypomnienie podaje tytuł ogłoszenia (albo nazwę wpisaną ręcznie, bez kwot) i liczbę dni.
- Dane: `data/magazyn.json` na laptopie, nigdy w repo. Raz dziennie bot robi kopię w `data/kopie/magazyn-RRRR-MM-DD.json` (14 ostatnich) i sam z niej korzysta, gdy plik się zepsuje.

## Rynek OLX (v6.72)

Laptop może sam zapisywać, co wisi na OLX: fulle od osób prywatnych za 1500–10 000 zł, także elektryczne, i dirtówki od 1000 zł. **Na początku jest to wyłączone.** Włącza się w `/rynek` → **▶️ Włącz**, tam samo się wyłącza.

- **`/rynek`**: ile ogłoszeń jest na liście, które modele schodzą najszybciej, a które stoją najdłużej.
- **`/rynek rower:Canyon Spectral 2021`**: ile takich wisi i po ile, jak długo, ile zniknęło i po jakim czasie, obniżki, cztery najtańsze z linkami. Rowery z silnikiem i bez są liczone osobno; dopisz „E+” albo „elektryczny”, żeby zobaczyć te z silnikiem.
- **📊 Rynek** na karcie roweru w `/magazyn`: to samo dla Twojego roweru.
- Czyta jedną stronę co ok. 6 minut (pierwszego dnia co 3) od 7:00 do 23:00, ok. 160 stron na dobę. Ceny widać po pierwszym dniu, a tempo sprzedaży po kilku tygodniach, bo ogłoszenia muszą najpierw zacząć znikać.
- **Tempo** („w 30 dni schodzi ok. 40%”) liczy też rowery, które stoją. Dlatego jest uczciwsze niż sam czas tych, które się sprzedały.
- Rower wystawiony od nowa liczy się od pierwszego ogłoszenia.
- Gdy OLX nie wpuści albo zmieni stronę, bot robi przerwę do 8:00 następnego dnia i pisze na kanale problemów. Po trzech takich dniach z rzędu wyłącza monitor. Gdy przez dobę nie dojdzie żadna strona (brak internetu), też daje znać.
- Regulamin OLX zabrania przekazywania zebranych danych innym. Zostają w `data/rynek` na laptopie, a `/rynek` działa tylko u osoby zarządzającej serwerem.

## Stan skanera na telefonie (v6.75)

**`/skaner`** (albo „📡 Skaner” w nowym panelu) pokazuje, czy skaner działa i od kiedy, co teraz robi, ile ofert czeka na ocenę i na wysłanie, ile stron pobrał w ostatniej dobie i jaka była najdłuższa przerwa (od v6.76), ile kosztowała AI w tym miesiącu, który dostawca ma przerwę i jaki był ostatni błąd. Przyciski: **📜 Dziennik** (ze starszymi stronami), **🔴 Błędy**, **📋 Oceny** (12 ostatnich z linkami), **⏳ Kolejka** i **🔄 Odśwież**.

- Działa wszędzie, gdzie masz Discorda, też poza domem. Laptop nie jest przy tym widoczny z sieci.
- Wiadomość widzisz tylko Ty; polecenie działa u osoby z „Zarządzanie serwerem”.
- „🟡 Ostatni znak 5 minut temu” znaczy, że laptop zasnął albo okno skanera się zawiesiło. Gdy potrwa to 30 minut, przyjdzie też zwykłe „🔴 skaner stoi”.
- „🟡 Czekam na znak od skanera” widać do minuty po obudzeniu laptopa i po aktualizacji programu.
- Gdy skaner działa w tle (v6.76, `docs/LAPTOP.md`), są tu też **⏹ Zatrzymaj skaner** i **▶ Uruchom skaner**. Skaner w zwykłej karcie zatrzymasz tylko na laptopie.

## Przewoźnicy (v6.61, v6.74)

- **🚚 Transport** pod okazją pokazuje (tylko klikającemu) zapytanie do skopiowania i przewoźników dobranych do kodu pocztowego odbioru: telefon, WhatsApp z wpisaną treścią, dni powrotu z Niemiec i cenę, jeśli jest znana. Niżej są wyszukiwania na Facebooku, OLX i Clicktrans oraz **📝 Post na Facebooka** do wklejenia na grupy.
- **➕ Dodaj przewoźnika**: wklej ogłoszenie z Facebooka albo wpisz numer i trasę. Bot sam wyciąga telefon, miasta, dni i cenę. Ten sam numer drugi raz uzupełnia wpis. Dodać może każdy, poprawiać i usuwać tylko osoby uprawnione.
- **🤝 Umówiony** zapisuje przy okazji, kto wiezie, za ile i kiedy. Pod okazją pojawia się wtedy **📦 Dojechał**: po odpowiedzi „polecam” przewoźnik trafia na górę listy.
- **`/transport skad:74906 Bad Rappenau`** (opcjonalnie `dokad:`) działa dla dowolnego roweru, także spoza skanera.
- **`/przewoznicy`** pokazuje całą listę.

### Kto zapłaci sprzedawcy gotówką (v6.74)

Przycisk **💶 Kto zapłaci gotówką?** jest w `/przewoznicy` i pod wiadomością „Transport”.

1. Na górze są firmy z **💰**, które mają w ofercie przewóz gotówki, dalej małe firmy. WhatsApp ma już wpisane pytanie, pasujące do firmy.
2. Napisz do kilku naraz i zaznacz je w menu **📨 Zaznacz wszystkie, do których napisałeś**. Schodzą z listy i czekają pod **📨 Zapytane**.
3. Gdy firma odpowie, wybierz ją i kliknij: **💶 Wykłada swoje**, **💵 Płaci moimi** albo **🚫 Nie płaci**. Od tej chwili przy każdym rowerze widać, kto płaci, a WhatsApp ma gotowe zdanie z kwotą.
4. **📝 Post na Facebooka** to ogłoszenie „szukam stałego kierowcy” na grupy.

- **🧾 Pokwitowanie** daje kartkę po niemiecku do podpisania przez sprzedawcę, z numerem ramy i zdaniem, że rower jest jego. Przyda się kierowcy, który płaci.
- Domyślna wiadomość do sprzedawcy obiecuje przelew. Gdy zapłaci kierowca, dopisz: „Der Fahrer bezahlt bei der Übergabe bar.” Jeśli tak ma być zawsze, ustaw w skanerze Ustawienia → „Jak płacisz sprzedawcy” → „gotówka od kierowcy”.
- Przy przewozie gotówki liczy się dzień wyjazdu do Niemiec: do tego dnia kierowca musi dostać pieniądze.

Lista startowa to 47 firm (23–24.12.2026), w tym 27 małych. Dane są z ich stron, a trzy wpisy z katalogów firm, co mówi notatka przy wpisie. Cenę i termin zawsze potwierdza przewoźnik. Facebook nie pozwala czytać grup automatem, dlatego tam szuka człowiek, a bot daje gotowe wyszukiwanie i post.

Dane zostają na laptopie: `C:\bikefinder\data\okazje.json` i `data\przewoznicy.json`.

## Kleinanzeigen i HTTP 402

Gdy Kleinanzeigen odpowie kodem HTTP 402, serwer wstrzymuje pobieranie stron na czas z nagłówka `Retry-After`. Bez nagłówka przerwa trwa 6 h, najwyżej 48 h. Oferty czekające w kolejce zostają.

## Powiadomienia o przerwach (v6.44)

Wiadomości idą na kanał problemów: przez bota, a gdy bot jest wyłączony, na webhook problemów.

- **„✅ działa znowu”** przychodzi po każdym komunikacie o problemie (blokada Kleinanzeigen, AI, Groq, budżet, odczyt cen), gdy problem minie. Zawiera czas trwania problemu.
- **„🔴 skaner nie działał od … do …”** przychodzi po powrocie laptopa: po włączeniu, wybudzeniu albo ponownym uruchomieniu serwera, jeśli przerwa trwała ponad 5 minut. W chwili wyłączenia wyłączony laptop nie może niczego wysłać.
- **„🔴 skaner stoi”** przychodzi, gdy serwer działa, ale karta skanera od 30 minut nie daje znaku życia albo nic nie robi (zamknięta, zawieszona, bez internetu). Po wznowieniu przychodzi „🟢 skaner znowu działa”. Po kliknięciu Stop w skanerze nie przychodzi nic.
- **„⚠️ serwer się wyłącza”** przychodzi przy zwykłym zamykaniu, o ile Windows da na to czas.

## Jeden panel, statystyki dnia i migawki ogłoszeń (v6.46)

- **Jeden panel:** `/panel` w dowolnym kanale pokazuje przyciski **Sprawdź rower**, **🔤 Przetłumacz**, **🧭 Odbiory**, **📦 Magazyn** (od v6.67), a niżej **💡 Napisz do Claude** i **Pobierz dane**. „Pobierz dane” działa tylko dla osób z uprawnieniem Zarządzanie serwerem. Stare panele działają dalej. Żeby mieć nowy układ, wpisz `/panel` jeszcze raz.
- **`/ustaw kanal rodzaj:…`** (tylko zarządzający; opcjonalnie `kanal:` — domyślnie ten, w którym piszesz). Kanały powiadomień opisuje „Osobne kanały powiadomień”, a statystyki to:
  - **Statystyki dnia:** w tym kanale bot trzyma jedną wiadomość na dzień: nowe ogłoszenia, sprawdzone, okazje, na granicy, niepewne i odrzucone. Wiadomość jest aktualizowana na bieżąco, mniej więcej co minutę. Następnego dnia powstaje nowa, a poprzednie zostają.
  - **Licznik: sprawdzone rowery** i **Licznik: wysłane okazje:** bot zmienia nazwę kanału, np. „🔍 Sprawdzono dziś: 123” albo „🔥 Okazje dziś: 4”. Discord pozwala zmienić nazwę najwyżej 2 razy na 10 minut, więc licznik w nazwie odświeża się co około 10 minut. Najlepiej użyć kanałów głosowych, bo zachowują spacje i wielkie litery. Bot potrzebuje do tego uprawnienia **Zarządzanie kanałami** (Manage Channels) w tych kanałach.
- **Szosy i gravele:** oferty niepewne i „na granicy” idą tylko na kanał szos, a nie na kanał niepewnych ani „na granicy”.
- **Popraw ocenę:** uwaga zapisuje się razem z **pełnym opisem ogłoszenia i jego zdjęciami** (`data\uwagi-zdjecia\<id uwagi>\`) oraz szczegółami analizy (rocznik, widelec, rama, wycena). Dzięki temu da się do niej wrócić także po usunięciu ogłoszenia.
