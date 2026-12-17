# Bike Finder 69 jako bot Discord (v6.41, laptop)

Bot zastępuje webhooki. Wysyła okazje, szosy, oferty „na granicy”, niepewne i komunikaty o problemach. Pod każdą oceną jest przycisk **Popraw ocenę**. Komenda `/panel` daje przycisk **Sprawdź rower**: wklejasz link z Kleinanzeigen, a skaner ocenia ogłoszenie swoim modelem i zasadami.

Bot działa na serwerze skanera na laptopie (`server.mjs`). Łączy się z Discordem sam, przez stałe połączenie wychodzące (Gateway). **Nie potrzebuje publicznego adresu, Vercela ani bazy Redis.** Ustawienia trzyma w `C:\bikefinder\data\discord-bot.json`, oceny w `data\discord-oceny.json`, a uwagi w `data\discord-uwagi.json`. Te pliki nigdy nie trafiają do repozytorium.

Wymagany Node.js 22 lub nowszy (aktualna wersja LTS ze strony nodejs.org).

## 1. Utwórz bota (jednorazowo)

1. Wejdź na https://discord.com/developers/applications, kliknij **New Application** i nadaj nazwę, np. „Bike Finder 69”.
2. Zakładka **Bot**: kliknij **Reset Token** i skopiuj token. To hasło bota: nikomu go nie wysyłaj.
3. Zakładka **General Information**: pole **Interactions Endpoint URL** zostaw **puste**. Gdy jest wypełnione, kliknięcia nie dotrą do laptopa.
4. Zakładka **OAuth2 → URL Generator**:
   - zaznacz zakresy `bot` i `applications.commands`;
   - w uprawnieniach zaznacz: View Channels, Send Messages, Send Messages in Threads, Embed Links, Attach Files;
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
- **Popraw ocenę**: zapisuje, co jest błędne i jaka powinna być ocena. Wiadomości wysłane wcześniej przez webhook nie mają tego przycisku.
- **Pobierz dane** (kanał uwag, osoby zarządzające serwerem): bot wysyła prywatny plik JSON z uwagami, po 200 wpisów na część.

## Kleinanzeigen i HTTP 402

Gdy Kleinanzeigen odpowie kodem HTTP 402, serwer wstrzymuje pobieranie stron na czas z nagłówka `Retry-After`. Bez nagłówka przerwa trwa 6 h, najwyżej 48 h. Oferty czekające w kolejce zostają.

## Powiadomienia o przerwach (v6.44)

Wiadomości idą na kanał problemów: przez bota, a gdy bot jest wyłączony, na webhook problemów.

- **„✅ działa znowu”** przychodzi po każdym komunikacie o problemie (blokada Kleinanzeigen, AI, Groq, budżet, odczyt cen), gdy problem minie. Zawiera czas trwania problemu.
- **„🔴 skaner nie działał od … do …”** przychodzi po powrocie laptopa: po włączeniu, wybudzeniu albo ponownym uruchomieniu serwera, jeśli przerwa trwała ponad 5 minut. W chwili wyłączenia wyłączony laptop nie może niczego wysłać.
- **„🔴 skaner stoi”** przychodzi, gdy serwer działa, ale karta skanera od 30 minut nie daje znaku życia albo nic nie robi (zamknięta, zawieszona, bez internetu). Po wznowieniu przychodzi „🟢 skaner znowu działa”. Po kliknięciu Stop w skanerze nie przychodzi nic.
- **„⚠️ serwer się wyłącza”** przychodzi przy zwykłym zamykaniu, o ile Windows da na to czas.
