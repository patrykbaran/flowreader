# Stan projektu

Aktualizacja: 25 grudnia 2026. Wersja 1.0 jest opublikowana: https://patrykbaran.github.io/flowreader/. **Nie była jeszcze sprawdzona na fizycznym iPhonie.**

## Gotowe
Biblioteka, import EPUB i TXT, trzy tryby, wspólna pozycja, profile, wyszukiwanie, zakładki, zaznaczenia, notatki, przypisy, statystyki i cele, kopia zapasowa, tryb offline, aktualizacje.

## Kryteria i wyniki
| Kryterium | Cel | Wynik | Gdzie |
| --- | --- | --- | --- |
| Autoscroll: błąd kroku względem prędkości | p95 < 0,5 px | 0,000–0,001 px | WebKit, symulator iOS |
| Autoscroll: największe odchylenie, także na granicy rozdziału | < 4 px | 1,49 px | symulator iOS |
| Autoscroll: czas klatki p95 | ≤ 20 ms | 17–18 ms | WebKit, symulator iOS |
| RSVP: tempo przy zadanych 600 | ±3% | 600 | WebKit, symulator iOS |
| RSVP: ruch litery środkowej | < 0,7 px | 0,15–0,16 px | WebKit, symulator iOS |
| Pozycja po zmianie pisma, marginesu, interlinii i motywu | ten sam znak | 6 z 6 | symulator iOS |
| Pozycja po przejściu przez trzy tryby | ten sam znak | 0 znaków różnicy w 5 książkach | WebKit |
| Tekst na ekranie zgodny z zapisanym | 0 różnic | 0 w 5 książkach | WebKit |
| Otwarcie książki | < 500 ms | 117–218 ms | WebKit |
| Zmiana wyglądu | < 300 ms | 80–231 ms | WebKit |
| Import | < 10 s | 1,1–4,1 s („Wojna i pokój”: 556 845 słów) | WebKit |

Komputer testowy to Mac z procesorem Intel i9. Czasy na telefonie będą inne.

## Testy z 25 grudnia 2026
- Jednostkowe: 43 z 43 (stan z 26 grudnia, wersja 1.0.6).
- WebKit na macOS: 31 z 31, w tym pięć prawdziwych książek, praca offline przy wyłączonym serwerze, nagłe zamknięcie, złośliwy EPUB, bomba ZIP, DRM i odtworzenie kopii.
- WebKit iOS w symulatorze iPhone'a 17 Pro: wszystkie sprawdzenia skryptu. Ręcznie: biblioteka, przesunięcie strony, paski, profile, arkusz wyglądu.

- Opublikowana wersja w WebKicie na macOS: import, otwarcie książki bez sieci, brak obcych połączeń (`tests/live.mjs`).
- Opublikowana wersja w Safari na iOS (symulator): instalacja na ekranie głównym, ikona, pełny ekran, import EPUB z aplikacji Pliki, przesuwanie stron, powrót na tę samą stronę po zabiciu procesu.

- Aktualizacja zainstalowanej aplikacji z 1.0 do 1.0.1 na iOS (symulator): komunikat w Ustawieniach, biblioteka zachowana.

## Próba lektora (`proba/`, 26 grudnia)
- Kontrola Whisperem small: polski głos męski, 14 fragmentów, bez pominiętych słów (różnice to pisownia Whispera). Angielski kobiecy: 4 fragmenty, 113 słów, 0 błędów. Polski kobiecy (przeniesiony z angielskiego) zgubił 2 słowa w 8 fragmentach. Angielski męski niesprawdzony.
- Chromium i WebKit na macOS: ładowanie, czytanie i bufor działają. Radeon Pro 5500M generuje ok. 0,7× tempa odsłuchu; 97% czasu to praca karty graficznej.
- Karta Intela UHD jest za wolna: system przerywa jej pracę, zanim powstanie pierwsze zdanie. Sprawdzone na niej: zdanie nie jest pomijane, a strona po trzeciej próbie się zatrzymuje.
- Symulator iOS na tym Macu nie udostępnia karty graficznej.
- iPhone użytkownika (Safari, 12 fragmentów): mediana 0,9× odsłuchu, uruchomienie 13,3 s, 1 przerwa. W dłuższym odsłuchu zapas utrzymywał się w okolicach minuty, ale po 2–3 minutach telefon wyraźnie się nagrzewał. Zablokowany ekran i bateria niezmierzone.
- Koszt (Radeon, fragment ok. 15 s): wczytanie próbki głosu 1,5 s, każdy z 8 przebiegów 0,86 s, dwie poprawki po 0,9 s, dekoder 0,1 s. Przy 8, 4 i 3 przebiegach wychodzi 0,98×, 1,55× i 1,82×. Dłuższe fragmenty nie przyspieszają, a ok. 370 znaków naraz gubiło słowa także przy 8 przebiegach, więc limit 260 znaków zostaje. Próbka: 83 słowa, polski głos męski.
- 4 przebiegi kontra 8 (Whisper small): polski męski, 19 fragmentów, 279 słów, 28 i 31 różnic, głównie pisownia; angielski kobiecy przy 4 przebiegach 201 słów, 0 różnic. Decyzja użytkownika: lektor ma działać na telefonie, bez Maca. Warunek wbudowania: telefon nie przegrzewa się po 20–30 minutach.

## Niesprawdzone
Wymaga fizycznego telefonu albo osobnej próby na iOS:
- praca offline na iOS (na macOS działa), restart telefonu,
- Wake Lock i zapis kopii przez arkusz udostępniania,
- zaznaczanie tekstu palcem i menu iOS,
- 120 Hz, pamięć, bateria i temperatura,
- VoiceOver w praktyce (drzewo dostępności jest poprawnie opisane).

Do tego służy [checklista](docs/IPHONE_CHECKLIST.md).

## Problemy znalezione i usunięte
| Problem | Przyczyna |
| --- | --- |
| Na iOS rozdział był jedną stroną, reszta tekstu niedostępna | iOS ignoruje `columns: 1` bez szerokości |
| Pozycja przesuwała się po zmianie pisma | WebKit sam przewija po zmianie układu |
| Powolny autoscroll stał w miejscu | `scrollTop` zaokrąglany do pikseli |
| Dwukrotne odtworzenie kopii dublowało profile | brak porównania z istniejącymi |
| Pusta pierwsza strona rozdziału | podział strony z CSS wydawcy |
| Litery RSVP nachodziły na siebie | pozycjonowanie części słowa względem złego elementu |
| Paski zasłaniały znaleziony fragment | nie chowały się po skoku z listy |
| Pasek statusu zostawał w kolorze poprzedniego motywu | iOS pobiera jego kolor z przypiętej warstwy tylko raz; czytnik nie jest już `position: fixed` |
| Pasek statusu miał inny odcień niż strona w motywie ciemnym i własnym | iOS maluje go kolorem `body`, a tło książki trafiało tylko na `html`; `body` dziedziczy teraz tło |
| Kolor zaznaczeń nie działał | był wpisany na stałe w CSS |

## Następny krok
Zainstalować aplikację na telefonie i przejść checklistę.
