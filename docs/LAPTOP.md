# Skaner na laptopie (od v6.39)

Od 15.12.2026 skaner działa na laptopie właściciela zamiast na Vercelu (Vercel Hobby wstrzymał projekt po przekroczeniu limitu „Fluid Active CPU”, do 14.01.2027). Pliki dla Vercela zostają — po wykupieniu Pro albo po 14.01 skaner zadziała tam bez zmian.

## Jak to działa
- `server.mjs` — serwer Node bez dodatkowych bibliotek, **tylko na tym komputerze**: `http://localhost:8069` (127.0.0.1, z sieci nikt się nie połączy).
- Podaje `public/index.html` i uruchamia te same `api/scrape.js`, `api/gemini.js`, `api/discord.js` co Vercel. Brak limitu 300 s na zapytanie.
- **Samoaktualizacja co 10 min**: serwer sprawdza gałąź `main` na GitHubie i pobiera paczkę (tar.gz, bez Gita). Nadpisuje tylko `api/*.js`, `public/`, `server.mjs`, `*.bat` / `*.vbs`, `package.json`, `vercel.json`. Nowe `api/*.js` działają od następnego zapytania, nowy `public/index.html` — po odświeżeniu karty (od v6.70 karta robi to sama), nowy `server.mjs` — serwer sam się restartuje (gdy nic nie trwa, najpóźniej po 6 min). Czyli **po scaleniu PR-a nic nie trzeba robić**: karta sama przechodzi na nową wersję w przerwie między przeglądami, zwykle w ciągu kwadransa. Czeka, gdy ktoś jej używa (10 min od ostatniego kliknięcia).
- `start.bat` — pętla: po padnięciu (albo restarcie po aktualizacji) uruchamia serwer ponownie po 3 s. Kod wyjścia 2 = port zajęty (serwer już działa) → koniec.
- `start-ukryty.vbs` — uruchamia `start.bat` bez okna; skrót do niego jest w Autostarcie Windowsa.
- `zatrzymaj.bat` — zatrzymuje serwer.
- Log: `logs/server.log` (także pod `http://localhost:8069/api/log?lines=200` — do podglądu z karty skanera). Dane serwera: `data/` (wersja, przeniesiona pamięć, `kopie/` — codzienna kopia pamięci skanera).

## Tylko jedno okno skanuje (od v6.75)
Serwer pilnuje, żeby skanowało jedno okno na całym laptopie, także gdy skaner jest otwarty w dwóch przeglądarkach. Drugie okno pokazuje dziennik, kolejkę i wyniki pierwszego. Żeby przenieść skanowanie, zatrzymaj je w pierwszym oknie i kliknij Start w drugim.
- Stan z telefonu: `/skaner` na Discordzie.
- Dziennik skanera zostaje na dysku: `logs/skaner.log` (`http://localhost:8069/api/log?co=skaner&lines=500`), bez kluczy.
- Kto skanuje: `http://localhost:8069/api/skaner`. Okno, które zniknęło bez zamknięcia, blokuje skanowanie w innej przeglądarce najwyżej 3 minuty.
- Alerty wysłane w ostatnich 48 godzinach są w `data/wyslane.json`. Dzięki temu karta odświeżona w trakcie wysyłania nie wyśle tej samej okazji drugi raz.

## Skaner w tle (od v6.76)
Skaner może działać bez otwartej karty: w ukrytym oknie Chrome, które program sam otwiera i którego pilnuje. Domyślnie jest to wyłączone.
- **Włączenie:** w karcie skanera „🌙 Przenieś skanowanie w tło” → „Przenieś”. Trwa to do 2 minut. Pamięć i klucze przechodzą do ukrytego okna, a kartę można potem zamknąć. Gdy się nie uda, karta skanuje dalej jak dotąd i pisze w dzienniku dlaczego.
- **Podgląd:** `http://localhost:8069` (dziennik, kolejka, wyniki, „⏹ Zatrzymaj”, „▶ Uruchom w tle”) albo `/skaner` na Discordzie.
- **Powrót:** „↩️ Skanuj w tej karcie”. Cała pamięć wraca do karty, a ukryte okno znika razem ze swoim profilem.
- **Zmiana ustawień (od v6.77):** normalnie w karcie, w Ustawieniach. Skaner w tle przechodzi na nowe po bieżącym przeglądzie, zwykle w ciągu kilku minut. Na górze strony widać, czy zmiana już do niego poszła.
- Po uruchomieniu laptopa i po aktualizacji okno wstaje samo. Zawieszone albo zamknięte program uruchamia od nowa; gdy to nie pomaga, pisze na kanale problemów.
- Pamięć ukrytego okna, razem z kluczami, leży w `%LOCALAPPDATA%\DirtDealFinder\okno`. Nie kasuj tego folderu, gdy skaner działa w tle, i nikomu go nie wysyłaj.
- W Menedżerze zadań widać je jako dodatkowe procesy „Google Chrome”.

## Instalacja (jednorazowo)
1. Zainstaluj **Node.js LTS** z https://nodejs.org (domyślne opcje).
2. Na GitHubie (`barteksz138-prog/bikefinder-69`) → **Code → Download ZIP**, rozpakuj, folder `bikefinder-69-main` przenieś jako **`C:\bikefinder`**.
3. Kliknij dwa razy **`C:\bikefinder\instalacja.bat`** — sprawdzi Node, doda skrót do Autostartu, uruchomi serwer i otworzy `http://localhost:8069`.
4. Dodaj `http://localhost:8069` do zakładek Chrome. Kartę skanera przeciągnij do grupy kart Claude (jak dotąd).
5. Windows → Ustawienia → System → Zasilanie: **przy zasilaniu sieciowym nigdy nie usypiaj** (wyłączanie ekranu może zostać). W aplikacji producenta laptopa włącz **limit ładowania baterii** (ok. 80%).

## Przeniesienie pamięci (klucze, widziane ogłoszenia, kolejka, wyniki)
Pamięć skanera jest w przeglądarce i przypisana do adresu — `localhost:8069` startuje pusty. Dwie drogi:
- **Automatycznie (Claude):** w starej karcie `bikefinder-69.vercel.app` (strona „paused”, ale ten sam adres → te same dane) skrypt wysyła wszystkie klucze `ddf_*` do `http://localhost:8069/api/migrate`. Chrome może zapytać o dostęp do sieci lokalnej — trzeba zezwolić. Przy pierwszym otwarciu `localhost:8069` skrypt w `<head>` wczytuje je **przed startem aplikacji** (tylko gdy nie ma jeszcze `ddf_cfg`), po czym serwer odkłada plik (`data/migrate-wczytane-*.json`). W logu: „📥 Przeniesiono pamięć skanera…”.
- **Ręcznie:** Ustawienia → Zaawansowane → **Kopia pamięci skanera**: „📤 Zapisz kopię do pliku” / „📂 Wybierz plik kopii” + „📥 Wczytaj” (zastępuje obecną pamięć; skaner musi być zatrzymany).

## Codzienna kopia pamięci (od v6.55)
Karta skanera raz dziennie zapisuje swoją pamięć na laptopie: `C:\bikefinder\data\kopie\pamiec-RRRR-MM-DD.json` (7 ostatnich dni). Dane ostatniej kopii widać w Ustawieniach → Zaawansowane → „Kopia pamięci skanera”.
- **Kopia nie zawiera kluczy API, webhooków ani tokenu bota.** Po wyczyszczeniu danych Chrome trzeba je wpisać ponownie. Pełną kopię, z kluczami, robi przycisk „📤 Zapisz kopię do pliku” — trzymaj ją w bezpiecznym miejscu.
- **Przywracanie:** zatrzymaj skaner → Ustawienia → Zaawansowane → „💾 Wczytaj kopię z laptopa” → „📥 Wczytaj”. Klucze, które są teraz w przeglądarce, zostają.

## Uwaga: Kleinanzeigen widzi domowy adres IP
Wcześniej zapytania szły z serwerów Vercela. Po przeniesieniu sprawdzić pierwsze cykle (403 / captcha / dużo pustych wyników). W razie blokad — odstępy między zapytaniami.
