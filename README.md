# FlowReader

Prywatny czytnik EPUB i TXT na iPhone'a. Cztery tryby (klasyczny, autoscroll, RSVP, Lektor) dzielą jedną pozycję w książce. Czytanie działa offline, a książki zostają w telefonie. Wyjątkiem jest Lektor: zdania, których słuchasz, trafiają do Google, żeby zamienić je na mowę.

**Aplikacja:** https://patrykbaran.github.io/flowreader/

## Uruchomienie na komputerze
Wymagany Node 22 lub nowszy.

```bash
npm install
```
```bash
npm run dev
```

## Wdrożenie na iPhone'a
iOS wymaga **HTTPS**; bez niego nie działa tryb offline ani import. Zwykły adres `http://192.168…` nie wystarczy. Wynikiem `npm run build` jest katalog `dist/` ze statycznymi plikami i ścieżkami względnymi, więc zadziała na każdym hostingu, także w podkatalogu.

| Sposób | Kiedy | Jak |
| --- | --- | --- |
| **GitHub Pages** | stały adres, automatyczne aktualizacje | **Obecny sposób.** Każdy push do `main` uruchamia testy i publikuje nową wersję (`.github/workflows/pages.yml`). W nowym repozytorium trzeba raz wybrać *Settings → Pages → GitHub Actions*. |
| **Netlify Drop** | najszybciej, bez Gita | `npm run build`, potem przeciągnij `dist/` na app.netlify.com/drop. Zaloguj się, żeby strona nie wygasła. |
| **Tailscale** | wersje testowe prosto z Maca | `npm run build && npm run preview`, a w drugim oknie polecenie poniżej. Telefon musi być w tej samej sieci Tailscale, a HTTPS włączony w jej ustawieniach. |

```bash
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve 4173
```

W hostingu jest tylko kod aplikacji. Książki, postępy i profile zostają w telefonie.

**Dane są przypisane do adresu.** Wybierz jeden na stałe; przy zmianie przenieś bibliotekę przez kopię zapasową.

### Instalacja
1. Otwórz adres w **Safari**.
2. *⋯ → Udostępnij → Pokaż więcej → Do ekranu głównego*, z włączonym *Otwórz jako aplikację www*.
3. Uruchom z ikony i dopiero wtedy importuj książki: aplikacja z ikony ma osobne dane od karty w Safari.
4. Przejdź [checklistę](docs/IPHONE_CHECKLIST.md).

Aktualizacja pobiera się w tle, a aplikacja sama proponuje przejście na nową wersję.

## Kopia zapasowa
*Ustawienia → Kopia zapasowa* zapisuje jeden plik z książkami, pozycjami, notatkami, profilami i statystykami. Rób ją co jakiś czas: usunięcie ikony z ekranu początkowego kasuje dane.

## Lektor
Czyta po polsku i angielsku głosem Google Chirp 3 HD. Potrzebuje internetu i własnego klucza:
1. W [Google Cloud](https://console.cloud.google.com) utwórz projekt z kontem rozliczeniowym i włącz **Cloud Text-to-Speech API**.
2. *Interfejsy API i usługi → Dane logowania → Utwórz klucz interfejsu API*.
3. Ogranicz klucz do tego API i do strony `https://patrykbaran.github.io/*`.
4. Wklej go w aplikacji: *Ustawienia → Lektor*. Aplikacja z ikony i karta w Safari mają osobne dane, więc każda potrzebuje klucza osobno.

Google daje za darmo milion znaków miesięcznie, potem liczy 30 USD za milion. Aplikacja liczy znaki i zatrzymuje Lektora na 900 tys., czyli po ok. 14 godzinach nowego tekstu. Licznik obejmuje tylko to urządzenie i tę aplikację. Usłyszane fragmenty zostają w telefonie i ponownie nic nie kosztują, także offline.

## Telewizor
FlowReader na Android TV pokazuje książkę z telefonu, a telefon jest pilotem. Miejsce w książce jest wspólne. Oba urządzenia spotykają się w bazie Firebase na Twoim koncie Google. Trafiają tam tylko zaszyfrowane dane, a klucz mają telefon i telewizor.

1. Wejdź na [console.firebase.google.com](https://console.firebase.google.com) i utwórz projekt. Google Analytics nie jest potrzebne.
2. Otwórz *Databases & Storage → Realtime Database* i wybierz *Create database*. Lokalizacja: Belgia (`europe-west1`), tryb: *locked mode*.
3. W zakładce *Rules* wklej poniższe reguły i wybierz *Publish*.
4. Skopiuj adres z zakładki *Data*, na przykład `https://nazwa-default-rtdb.europe-west1.firebasedatabase.app`.
5. Zapisz go w pliku `tv/android/database.txt`, uruchom `tv/android/build.sh` i wgraj aplikację: `adb install -r build/flowreader-tv.apk`.
6. W telefonie otwórz *Ustawienia → Telewizor*, wklej ten sam adres i wpisz kod z ekranu telewizora.

```json
{ "rules": { ".read": false, ".write": false,
  "pair": { "$id": { ".read": "$id.length == 64", ".write": "$id.length == 64" } },
  "room": { "$id": { ".read": "$id.length == 64", ".write": "$id.length == 64" } } } }
```

Książkę wysyła znak telewizora w dolnym pasku czytnika, obok Aa. Telewizor pamięta pięć ostatnich i czyta je także bez telefonu.

## Testy
```bash
npm test
```
```bash
npx playwright install webkit
```
```bash
npm run build && npm run e2e
```

Testy na prawdziwych książkach używają plików z `tests/fixtures/books/` (poza repozytorium). Dodaj tam `lalka.epub` z wolnelektury.pl oraz `moby.epub`, `alice.epub`, `pride.epub` i `war.epub` z gutenberg.org.

Na części Maców WebKit z Playwrighta nie łączy się z `localhost`, dlatego testy idą przez lokalny serwer `tests/proxy.mjs` pod adresem `https://flowreader.test`.

### Opublikowana wersja
Import, praca offline i brak obcych połączeń pod prawdziwym adresem:

```bash
node tests/live.mjs https://patrykbaran.github.io/flowreader/ tests/fixtures/books/alice.epub
```

### Symulator iOS
Mała aplikacja testowa z `scripts/ios-shell` pokazuje `dist/` w systemowym WebKicie iOS i uruchamia w nim testy pozycji, płynności i RSVP. Wymaga Xcode i włączonego symulatora.

```bash
scripts/ios-shell/build.sh /tmp tests/fixtures/books/lalka.epub tests/fixtures/books/alice.epub && scripts/ios-shell/run.sh booted /tmp/FlowReaderShell.app
```

## Dokumenty
[Architektura](ARCHITECTURE.md) · [Design system](DESIGN_SYSTEM.md) · [Stan projektu](PROJECT_STATUS.md) · [Backlog](BACKLOG.md) · [Zmiany](CHANGELOG.md) · [Checklista iPhone](docs/IPHONE_CHECKLIST.md) · [Zasady pracy](AGENTS.md)
