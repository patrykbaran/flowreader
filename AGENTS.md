# FlowReader: zasady pracy

Prywatny czytnik e-booków jako PWA na iPhone'a. Bez backendu, kont i telemetrii. Jedyne zewnętrzne API to głos Lektora i tłumaczenie, oba od Google.

## Priorytety, w tej kolejności
komfort czytania → płynność autoscrolla → jakość RSVP → niezawodność pozycji → profile → minimalizm → wydajność → reszta

## Polecenia
| Cel | Polecenie |
| --- | --- |
| Praca lokalna | `npm run dev` |
| Typy i wersja produkcyjna | `npm run build` |
| Testy jednostkowe | `npm test` |
| Testy w WebKicie | `npm run build && npm run e2e` |
| Testy w WebKicie iOS | patrz README, „Symulator iOS” |

## Zasady, których nie wolno złamać
1. **Pozycja to `{s, o}`**: numer sekcji i przesunięcie znaku w znormalizowanym tekście. Nigdy piksele, numer strony ani procent.
2. **HTML zapisany przy imporcie jest niezmienny.** Zmiana w `normalize.ts`, która przesuwa tekst, wymaga podniesienia `engine` i sprawdzenia `healPosition`.
3. **Pozycję zmienia tylko gest albo polecenie.** WebKit sam przewija po zmianie układu; do odróżnienia służy flaga `intent` w `paged.ts` i `scroll.ts`.
4. **Autoscroll nie używa `scrollTop` do ruchu ułamkowego.** WebKit zaokrągla go do pełnych pikseli. Ułamek idzie przez `transform`.
5. **Treść książki jest niezaufana.** Każdy HTML przechodzi przez `normalize.ts`, każdy CSS przez `css.ts`. Nie osłabiaj CSP.
6. **Migracje bazy tylko dopisuj** na końcu listy w `core/db.ts`.
7. Książek nie trzymaj w localStorage. Jest tam wyłącznie mały dziennik pozycji na wypadek nagłego zamknięcia.
8. **Warstwy czytnika nie przypinaj (`position: fixed`).** iOS pobiera z niej kolor paska statusu tylko raz i nie odświeża go po zmianie motywu.
9. Nie dodawaj niczego, co zbiera dane albo łączy się z siecią. Są dwa wyjątki, oba po włączeniu i z kluczem użytkownika: Lektor (`data/speech.ts`) wysyła słuchane zdania do Google Cloud Text-to-Speech, a Tłumacz (`data/translate.ts`) czytane akapity i kilka następnych do Google Cloud Translation. Klucz jest tylko w localStorage telefonu: nigdy w repozytorium, adresie ani kopii zapasowej.
10. **Zaznaczenia (CSS Highlights) opróżniaj i napełniaj ten sam obiekt.** Po podmianie lub usunięciu obiektu iOS zostawia stare zaznaczenie na ekranie. Na tekście z `user-select: none` WebKit nie rysuje ich wcale.
11. **Tłumaczenie to warstwa nad oryginałem** (`layer.ts`). Tekst oryginału zostaje w układzie, więc `{s, o}` zawsze liczy się w oryginale. RSVP i Lektor czytają przetłumaczony tekst przez `TranslatedBook`, który przelicza miejsca.

## Styl
- UI: `DESIGN_SYSTEM.md`. Zanim dodasz etykietę, ikonę lub ramkę, sprawdź, czy ekran działa bez niej.
- Teksty interfejsu po polsku, komentarze w kodzie po angielsku i tylko tam, gdzie wyjaśniają powód.
- `src/core`, `src/book` i `src/reader` nie importują Reacta.

## Po każdej zmianie
Typy, testy jednostkowe, testy WebKit. Zmiany w układzie stron, przewijaniu i gestach sprawdź też w WebKicie iOS: błąd `columns: 1` przeszedł wszystkie testy na macOS, a na iOS psuł cały tryb stron. Wyniki dopisz do `PROJECT_STATUS.md`, zmiany do `CHANGELOG.md`.
