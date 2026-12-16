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
- **Sprawdź rower**: przyjmuje link z Kleinanzeigen. Jeśli rower był już oceniany, bot od razu pokazuje zapisaną ocenę. W przeciwnym razie zleca ocenę skanerowi. Karta skanera musi pracować, a wynik pojawia się w tej samej wiadomości w ciągu kilku minut. W kolejce mieści się najwyżej 12 zleceń, a jedna osoba może zlecić jedno sprawdzenie na 90 s.
- **Popraw ocenę**: zapisuje, co jest błędne i jaka powinna być ocena. Wiadomości wysłane wcześniej przez webhook nie mają tego przycisku.
- **Pobierz dane** (kanał uwag, osoby zarządzające serwerem): bot wysyła prywatny plik JSON z uwagami, po 200 wpisów na część.

## Kleinanzeigen i HTTP 402

Gdy Kleinanzeigen odpowie kodem HTTP 402, serwer wstrzymuje pobieranie stron na czas z nagłówka `Retry-After`. Bez nagłówka przerwa trwa 6 h, najwyżej 48 h. Oferty czekające w kolejce zostają.
