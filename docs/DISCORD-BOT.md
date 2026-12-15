# Bike Finder 69 jako bot Discord

Nowe alerty mogą wychodzić z bota. Dotyczy to MTB, szos, ofert na granicy i ofert niepewnych. W trybie bota niepewne ogłoszenia trafiają pojedynczo, tak żeby każde miało swój przycisk **Popraw ocenę**. Komunikaty o samym skanerze trafiają do kanału statusu.

## Ustawienia na Vercelu

| Zmienna | Co wpisać |
|---|---|
| DISCORD_APPLICATION_ID | ID aplikacji z Discord Developer Portal |
| DISCORD_PUBLIC_KEY | Public Key aplikacji |
| DISCORD_BOT_TOKEN | Token bota z portalu Discord, wyłącznie jako sekret serwera |
| DISCORD_GUILD_ID | ID serwera Discord |
| DISCORD_BRIDGE_KEY | Własny, losowy sekret o długości co najmniej 24 znaków. Ten sam wpisz w ustawieniach Discord w skanerze |
| DISCORD_DEAL_CHANNEL_ID | ID kanału lub wątku z okazjami |
| DISCORD_ROAD_CHANNEL_ID | Opcjonalny kanał szos. Bez niego szosy trafiają do okazji |
| DISCORD_NEAR_CHANNEL_ID | Opcjonalny kanał ofert na granicy |
| DISCORD_UNCERTAIN_CHANNEL_ID | Opcjonalny kanał ofert niepewnych |
| DISCORD_STATUS_CHANNEL_ID | Opcjonalny kanał statusu. Bez niego komunikaty trafiają do okazji |
| DISCORD_FEEDBACK_CHANNEL_ID | ID kanału, który ma udostępniać pobieranie uwag |
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN | Dane połączenia z bazą Upstash Redis |

Zaproś aplikację na serwer z zakresami bot i applications.commands. Nadaj dostęp do docelowych kanałów, prawo wysyłania wiadomości i osadzonych linków, w razie potrzeby także wysyłania w wątkach.

Po wdrożeniu wpisz w Discord Developer Portal adres Interactions Endpoint URL kończący się na /api/discord-interactions. Jednorazowo uruchom node scripts/register-discord.js w środowisku zawierającym DISCORD_APPLICATION_ID, DISCORD_GUILD_ID i DISCORD_BOT_TOKEN. Sprawdź połączenie w skanerze przyciskiem Test Discord. Po przejściu na tryb bota skaner używa kanałów ustawionych w Vercelu.

## Korzystanie na Discordzie

- Użytkownik z uprawnieniami zarządzania serwerem używa /panel w kanale panelu i osobno w kanale uwag.
- **Sprawdź rower** przyjmuje link Kleinanzeigen. Zwraca zapisaną ocenę lub zleca nową temu samemu skanerowi, z jego modelem, zasadami i budżetem. Karta skanera musi pracować, aby wziąć nowe zlecenie. Jeżeli wynik nie zdąży pojawić się w wiadomości, wklej link ponownie, żeby sprawdzić zapis oceny.
- **Popraw ocenę** zapisuje uzasadnienie i opcjonalną propozycję werdyktu przy konkretnej ocenie oferty. Zapisuje uwagi do późniejszego wykorzystania. Starsze wiadomości wysłane webhookiem nie otrzymują nowych przycisków.
- **Pobierz dane** działa w kanale uwag dla osób zarządzających serwerem. Zwraca prywatny plik JSON zawierający rower, link, pierwotną decyzję, model i uzasadnienie oraz uwagi. Po 200 wpisach pojawia się przycisk następnej części.

## Kleinanzeigen i HTTP 402

HTTP 402 otrzymane podczas pobierania wstrzymuje wyszukiwanie i pobieranie szczegółów. Oczekujące oferty pozostają w kolejce. Czas wynika z Retry-After, a bez nagłówka wynosi 6 godzin. Przy skonfigurowanym Redisie przerwa działa także między instancjami Vercela. Kod 402 przychodzi z odpowiedzi upstream, a jego przyczyna może zależeć od portalu lub sieci. Przerwa ogranicza bezcelowe zapytania.

Jeśli odpowiedź 402 zawiera DEPLOYMENT_DISABLED w nagłówku x-vercel-error, to błąd hostingu Vercel. Sprawdź stan projektu i konta w panelu Vercela. W takiej sytuacji żądanie nie dociera do skanera ani Kleinanzeigen.
