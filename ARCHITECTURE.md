# Architektura

## W skrócie
Statyczna aplikacja (React 19, TypeScript, Vite) bez serwera. Książka jest raz oczyszczana i zapisywana przy imporcie, a cztery tryby czytania pracują na tym samym, niezmiennym tekście.

```
plik ─► book/ (ZIP w workerze → sanityzacja → tekst + HTML) ─► IndexedDB
                                                                │
          reader/controller ◄── pozycja {s,o} ──► position ─────┤
            ├ paged      (strony)                               │
            ├ scroll     (przewijanie, autoscroll)              │
            ├ rsvp       (słowa)                                │
            └ voice      (lektor) ◄─ speech ◄─ Google TTS       │
          data/ (profile, sesje, statystyki, kopia, PWA) ───────┘
          screens/, ui/ (React) tylko wyświetlają stan
```

| Katalog | Odpowiada za | Zna React? |
| --- | --- | --- |
| `src/core` | typy, baza, pozycja | nie |
| `src/book` | import EPUB i TXT, bezpieczeństwo treści | nie |
| `src/reader` | widoki, autoscroll, RSVP, lektor, typografia, blokada wygaszania | nie |
| `src/data` | profile, sesje, statystyki, nagrania lektora, kopia zapasowa, service worker | nie |
| `src/ui`, `src/screens` | interfejs | tak |

## Decyzja 1: własny renderer zamiast gotowego silnika
Porównanie na tych samych książkach w WebKicie (Playwright 27.2, Intel i9):

| | epub.js 0.3.93 | foliate-js | Readium Navigator 2.19 | FlowReader |
| --- | --- | --- | --- | --- |
| Licencja | BSD-2 | MIT | BSD-3 | własny kod |
| Ostatnia aktywność | wydanie z 2023 | maj 2026 | aktywny | |
| Otwarcie książki | 40–120 ms | 80–107 ms | nie mierzono | 117–218 ms* |
| Skok w środek | 350–480 ms | 160–413 ms | nie mierzono | 41–259 ms |
| Przewijanie ciągłe | tak, przez wiele iframe'ów | jeden rozdział naraz, widoczna granica | nie sprawdzono | tak, bez granicy |
| Ruch ułamkowy | nie | nie | nie sprawdzono | tak |
| Pozycja | CFI | CFI, w moim teście zmieniło się po zmianie stylu | Locator | znak w tekście |
| Izolacja skryptów | iframe | iframe wymaga `allow-scripts` (błąd WebKit 218086) | iframe | sanityzacja i CSP |

\* Od dotknięcia okładki do gotowej strony, z interfejsem. Pozostałe silniki mierzono bez interfejsu, więc czasy są orientacyjne.

Rozstrzygnął autoscroll: silniki oparte na iframe'ach nie dają wspólnej, ciągłej kolumny z ruchem ułamkowym. Tekst w jednym dokumencie upraszcza też RSVP i pozycję. Koszt to własna obsługa CSS wydawcy, ograniczona do bezpiecznej listy właściwości.

## Decyzja 2: pozycja to znak w tekście
`Position = { s, o }`: sekcja i przesunięcie znaku w znormalizowanym tekście. Zapisany HTML nigdy się nie zmienia, więc ten adres nie zależy od pisma, motywu, orientacji ani trybu.

- **Zapis**: najpierw synchronicznie mały dziennik w localStorage, potem IndexedDB. Przy starcie wygrywa nowszy wpis, dzięki czemu pozycja przetrwa nagłe zamknięcie.
- **Naprawa**: obok pozycji leży fragment tekstu. Gdy przyszły parser przesunie znaki, `healPosition` odnajdzie miejsce po treści.
- **Ochrona**: WebKit po zmianie układu sam przewija do punktu zaczepienia. Pozycję zmienia więc tylko gest lub polecenie (flaga `intent`).

## Decyzja 3: autoscroll
WebKit zaokrągla `scrollTop` do pełnych pikseli. Dodawanie 0,33 px przez 60 klatek daje **0 px**, co potwierdził także WebKit iOS. Dlatego:
- przesunięcie = prędkość × rzeczywisty czas klatki z `requestAnimationFrame`, więc spóźniona klatka nie spowalnia tekstu,
- ruch idzie przez `transform`, a przy zatrzymaniu wraca do `scrollTop`, żeby palec przejął zwykłe przewijanie,
- zmiana tempa narasta przez około ¼ s,
- kolejne rozdziały są dokładane z wyprzedzeniem, po kilka akapitów na klatkę,
- tempo w słowach na minutę przelicza się przez średnią liczbę znaków na piksel przy obecnym piśmie.

Na iPhone'ach 120 Hz strony WWW mogą dostawać `requestAnimationFrame` 60 razy na sekundę ([błąd WebKit 173434](https://bugs.webkit.org/show_bug.cgi?id=173434)). Tempo od tego nie zależy.

## Decyzja 4: RSVP
Termin każdego słowa liczony jest od poprzedniego terminu, a nie od „teraz”, więc zaokrąglenia do klatek się nie sumują. Litera środkowa jest osobnym elementem o stałym środku, a reszta słowa wisi po jego bokach. Tokenizer zna polskie znaki, myślniki dialogowe i skróty.

## Decyzja 5: Lektor
Głos powstający w telefonie odpadł: iPhone mocno się grzał, tracił 15% baterii w 20 minut i milkł po blokadzie ekranu. Mowę tworzy więc Google (Chirp 3 HD), a telefon ją odtwarza.
- `speechplan.ts` dzieli tekst na zdania z adresem `{s, o}`. Lektor używa więc tej samej pozycji co inne tryby i pomija numery przypisów.
- `speech.ts` pobiera zdanie najwyżej raz i zapisuje nagranie w telefonie. Zostaje 10 000 ostatnich (ok. 300 MB). Klucz idzie w nagłówku, nigdy w adresie.
- `voice.ts` skleja zdania w dłuższe pliki WAV i odtwarza je jednym elementem `<audio>`, dlatego dźwięk nie milknie przy zablokowanym ekranie. Zapas to 5 minut, a na pauzie nic nie jest pobierane.
- Licznik zatrzymuje nowe zapytania na 900 tys. znaków w miesiącu, przed końcem darmowego miliona.

## Decyzja 6: telewizor
- Strona `tv/` używa tego samego silnika, bazy (`core/db.ts`), `Content` i stylu książki (`styles/book.css`) co telefon. Miejsce to nadal `{s, o}`, więc zgadza się co do znaku.
- `data/link.ts` to jedyna warstwa sieci: Firebase Realtime Database przez zwykłe HTTPS i `EventSource`, bez SDK. `data/tv.ts` to strona telefonu, `tv/linked.ts` telewizora.
- **Parowanie.** Ośmiocyfrowy kod (ważny 10 minut) przez PBKDF2 wskazuje miejsce spotkania i potwierdza wymianę kluczy ECDH. Trwały sekret nigdy nie przechodzi przez bazę. Wynikają z niego adres pokoju i klucz AES-GCM. Każda wartość jest związana ze swoją ścieżką.
- **Książka** idzie w częściach: sekcje HTML znormalizowane przy imporcie i ilustracje (do 4 MB jedna, 24 MB razem). Telewizor zapisuje je u siebie i kasuje z bazy. Własne kroje pisma książki zostają w telefonie.
- **Miejsce:** wygrywa nowsze według zegara serwera. Telefon przy starcie i powrocie najpierw pyta, potem dopiero wysyła swoje.
- **Polecenia** mają rosnący numer, a stan telewizora potwierdza ostatni wykonany. Po zerwaniu połączenia telewizor wykona ostatnie polecenie, jeśli ma mniej niż 10 sekund.
- Czas czytania na telewizorze wraca do statystyk w telefonie.
- Reguły bazy nie pozwalają jej przeglądać: trzeba znać 64-znakowy adres pokoju. Kto zna adres bazy, może w niej zapisać śmieci, ale nie odczyta książki ani nie wyda polecenia. Dlatego adresu nie ma w repozytorium.

## Strony
Kolumny CSS w natywnym przewijaniu z `scroll-snap`, dzięki czemu przesunięciem steruje system. Sąsiednie rozdziały są ułożone z wyprzedzeniem. iOS ignoruje `columns: 1` bez podanej szerokości, dlatego szerokość jest zawsze jawna.

## Dane (IndexedDB `flowreader`)
| Magazyn | Zawartość |
| --- | --- |
| `books` | metadane, spis treści, długości sekcji, CSS wydawcy |
| `sections` | oczyszczony HTML i tekst, osobno dla każdej sekcji |
| `resources`, `covers`, `files` | obrazy i pisma, okładki, oryginalny plik do kopii zapasowej |
| `positions`, `states` | pozycja; profil i zmiany tymczasowe książki |
| `annotations`, `collections` | zakładki, zaznaczenia, notatki; kolekcje |
| `speech` | nagrania lektora; poza kopią zapasową, znikają razem z książką |
| `profiles`, `sessions`, `kv` | profile, sesje czytania, ustawienia |

Import to jedna transakcja: książka jest w całości albo wcale. Wersję bazy podnosi się, dopisując krok do `migrations`.

**Miejsce i trwałość.** Aplikacja prosi o `navigator.storage.persist()`, pokazuje zajęte miejsce i obsługuje brak miejsca. Zasady Safari opisuje [WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/). Zapis w przeglądarce nie jest archiwum, stąd pełna kopia zapasowa w jednym pliku ZIP.

## Bezpieczeństwo
Książka jest traktowana jak niezaufana strona WWW.
1. **ZIP**: rozpakowanie w workerze, limit 20 000 plików, 200 MB na plik, 700 MB łącznie i limit stopnia kompresji. Skrypty i multimedia są pomijane.
2. **HTML**: DOMPurify i własna normalizacja usuwają skrypty, zdarzenia, formularze, ramki i zewnętrzne zasoby.
3. **CSS**: lista dozwolonych właściwości, prefiks klas i zasięg ograniczony do treści książki.
4. **CSP**: `default-src 'none'`, skrypty tylko z własnego adresu, połączenia także z `texttospeech.googleapis.com`.
5. **DRM**: zaszyfrowany plik jest odrzucany z wyjaśnieniem.
6. **Kopia zapasowa**: książki z kopii przechodzą zwykły import od nowa.

## Offline i aktualizacje
Service worker zapisuje komplet plików jednej wersji. Nowa wersja czeka w tle i włącza się dopiero po zgodzie, nigdy w trakcie czytania.

## Statystyki
Autoscroll i RSVP liczą czas tylko, gdy tekst się porusza. W trybie klasycznym liczy się czas między stronami, najwyżej 2,5 minuty na stronę. Lektor liczy czas, gdy gra, także przy zablokowanym ekranie, i nie wchodzi do średniego tempa czytania. Liczba słów w RSVP jest dokładna, w pozostałych trybach szacowana i tak podpisana.

## Ryzyka
| Ryzyko | Co z nim zrobiono |
| --- | --- |
| Safari usuwa dane | `persist()`, kopia zapasowa, instalacja na ekranie początkowym |
| iOS zamyka aplikację bez ostrzeżenia | dziennik pozycji |
| Różnice między WebKitem na macOS i iOS | testy w systemowym WebKicie symulatora |
| Bardzo duże książki | podział sekcji powyżej 90 000 znaków, zwalnianie odległych sekcji |
| Nietypowe EPUB-y | testy na pięciu wydaniach z dwóch wydawnictw; dalsze przypadki do zbierania |
| Zmiana adresu aplikacji | dane są przypisane do adresu; przenosi je kopia zapasowa |

## Inspiracje
- [BookFusion](https://blog.bookfusion.com): autoscroll z regulacją w trakcie i zapisywane ustawienia wyglądu.
- [ReadMaxx](https://apps.apple.com/app/id6757965441): stała litera środkowa i rozpędzanie RSVP.
- Apple Books: układ biblioteki, ukrywanie interfejsu, arkusze od dołu.
