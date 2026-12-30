# Zmiany

## Strona próbna na telewizor usunięta (2026-12-30)
- Adres `/flowreader/tv/` już nie działa. Aplikacja na telewizorze ma wszystko u siebie, a wbudowany fragment „Lalki” służy tylko testom. Aplikacja w telefonie bez zmian.

## 1.3.0 (2026-12-30)
- Telewizor: *Ustawienia → Telewizor* łączy telefon z FlowReaderem na Android TV kodem z ekranu. Potrzebna jest własna, darmowa baza Firebase.
- Znak telewizora w dolnym pasku czytnika wysyła książkę i zamienia telefon w pilota: czytanie i pauza, akapit lub zdanie wstecz i dalej, Autoscroll i RSVP, tempo, wielkość tekstu.
- Miejsce w książce jest wspólne w obie strony, także gdy jedno z urządzeń było wyłączone. Czas czytania na telewizorze liczy się do statystyk.
- Wszystko, co przechodzi przez bazę, jest zaszyfrowane w telefonie lub telewizorze.
- Aplikacja na telewizor 0.2 (`tv/android/`): pełny ekran, własny kafelek, obsługa pilota, pięć ostatnich książek bez telefonu.

## Strona próbna na telewizor (2026-12-30)
- `tv/`: osobna strona pod adresem `/flowreader/tv/`. Wbudowany fragment „Lalki”, autoscroll i RSVP, sterowanie pilotem, pomiar płynności. Nie łączy się z siecią i nie zmienia aplikacji w telefonie.

## 1.2.2 (2026-12-29)
- Lektor nie czyta myślników w dialogach jako „minus”. W ich miejscu robi krótką pauzę, a słowa z łącznikiem, zakresy lat i liczby ujemne zostają bez zmian.
- Zdania z myślnikami nagrane wcześniej Lektor pobierze jeszcze raz, gdy znów do nich dojdzie.
- Usunięty tłumacz. Aplikacja działa jak w 1.1.0, z Lektorem i jego kluczem Google.
- Biblioteka, pozycje i nagrania z wersji 1.2.0 i 1.2.1 zostają bez zmian.

## 1.2.1 (2026-12-27)
- Tłumacz włączony na początku książki, przy samej okładce, od razu tłumaczy tekst za nią. Wcześniej czekał, aż czytelnik przewinie dalej.

## 1.2.0 (2026-12-27)
- Tłumacz: ikona w dolnym pasku książki tłumaczy ją na polski kilka akapitów naprzód. Nad cienką linią jest polski, pod nią oryginał.
- Działa w przewijaniu, autoscrollu, RSVP i u Lektora, który czyta wtedy po polsku. Na czas tłumaczenia widok stron zmienia się w przewijanie.
- *Ustawienia → Tłumacz*: ten sam klucz Google co u Lektora, zużycie w miesiącu i zapisane tłumaczenia. Przetłumaczone akapity działają offline i nie zużywają znaków drugi raz.
- Otwierana książka nie jest już skalowana, dzięki czemu tekst od razu trafia dokładnie na swoje miejsce.

## 1.1.0 (2026-12-26)
- Lektor: czwarty tryb w czytniku. Czyta od miejsca, w którym jesteś, podświetla zdanie, przewija tekst i działa przy zablokowanym ekranie.
- Dotknięcie pauzuje. Na pauzie dotknięcie zdania czyta od niego, a przyciski cofają o zdanie lub akapit.
- Głos, tempo i angielski amerykański albo brytyjski są w ustawieniach wyglądu (aA) i zapisują się w profilu.
- *Ustawienia → Lektor*: klucz Google, zużycie w miesiącu i nagrania. Usłyszane fragmenty zostają w telefonie i nie zużywają znaków drugi raz.
- Usunięte albo przeniesione zaznaczenie nie zostawia już śladu na ekranie iPhone'a.
- Usunięta osobna strona próby lektora.

## 1.0.7 (2026-12-26)
- Próba lektora: mowę tworzy Google (Chirp 3 HD), telefon tylko ją odtwarza. Polski, angielski amerykański i brytyjski, domyślnie głos Algieba.
- Próba lektora: klucz Google zostaje w telefonie, a licznik zatrzymuje lektora na 900 tys. znaków w miesiącu, przed końcem darmowego miliona.
- Usunięty głos tworzony w telefonie. Strona sama kasuje jego pobrane pliki.

## 1.0.6 (2026-12-26)
- Próba lektora: tryb oszczędny (4 przebiegi zamiast 8), domyślny. Tryb dokładny zostaje do wyboru.
- Próba lektora: po zebraniu 2 minut zapasu telefon tworzy mowę z przerwami, żeby mniej się grzać. Na pauzie nie pracuje.
- Próba lektora: wyniki pokazują szybkość i pracę układu graficznego co 5 minut, a polski tekst starcza na ok. pół godziny.

## 1.0.5 (2026-12-26)
- Próba lektora: utrata karty graficznej w trakcie zdania nie powoduje już jego pominięcia.
- Próba lektora: po trzech takich utratach z rzędu strona się zatrzymuje i mówi dlaczego, zamiast ładować głos w kółko.
- Próba lektora: na komputerze z dwiema kartami wybierana jest szybsza.

## 1.0.4 (2026-12-26)
- Próba lektora AI na osobnej stronie `lektor/`. Czytnik działa bez zmian i nadal nie łączy się z siecią.
- Tryb offline czytnika nie przechwytuje już innych stron w tym samym folderze.

## 1.0.3 (2026-12-26)
- Pasek statusu iOS ma kolor strony także w motywie ciemnym i przy własnych kolorach tła.

## 1.0.2 (2026-12-26)
- Przełącznik „Wcięcia akapitów” (aA → Tekst), domyślnie wyłączony. Własne profile z odstępem poniżej 0,3 zachowują wcięcia, dopóki się ich nie wyłączy.
- Pasek statusu iOS zmienia kolor razem z motywem książki.
- Biblioteka po zamknięciu książki wraca do tego samego miejsca przewinięcia.

## 1.0.1 (2026-12-25)
- Akapity oddziela delikatny odstęp zamiast wcięcia. Profile wbudowane dostają go przy aktualizacji, własne zostają bez zmian.
- Suwak „Odstępy między akapitami” jest teraz obok interlinii. Od wartości 0,3 wcięcia znikają, przy zerze wracają.
- Tempo autoscrolla uwzględnia odstępy między akapitami.

## 1.0.0 (2026-12-25)
Pierwsza pełna wersja.

- Biblioteka: siatka i lista, kolekcje, ulubione, statusy, wyszukiwanie, sortowanie, edycja danych, wykrywanie duplikatów.
- Import EPUB 2 i 3 oraz TXT (UTF-8, Windows-1250, ISO-8859-2).
- Tryb klasyczny: strony lub przewijanie, spis treści, wyszukiwanie, zakładki, zaznaczenia, notatki, przypisy.
- Autoscroll: ruch ułamkowy, zmiana tempa w trakcie, obszar skupienia, tempo dopasowane do tekstu.
- RSVP: 50–1500 słów/min, stała litera środkowa, regulowane pauzy, podgląd kontekstu, rozpędzanie.
- Osiem profili czytania, zmiany tymczasowe, profil przypisany do książki.
- Aktywność: czas, cele, kalendarz, historia sesji i tempa.
- Praca offline, pełna kopia zapasowa, osobny eksport profili.
