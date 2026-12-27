# Stan projektu

Aktualizacja: 27 grudnia 2026. Opublikowana jest wersja 1.2.1 z tłumaczem: https://patrykbaran.github.io/flowreader/.

## Gotowe
Biblioteka, import EPUB i TXT, cztery tryby (klasyczny, autoscroll, RSVP, Lektor), tłumaczenie na polski, wspólna pozycja, profile, wyszukiwanie, zakładki, zaznaczenia, notatki, przypisy, statystyki i cele, kopia zapasowa, tryb offline, aktualizacje.

## Kryteria i wyniki
| Kryterium | Cel | Wynik | Gdzie |
| --- | --- | --- | --- |
| Autoscroll: błąd kroku względem prędkości | p95 < 0,5 px | 0,000–0,001 px | WebKit, symulator iOS |
| Autoscroll: największe odchylenie, także na granicy rozdziału | < 4 px | 1,49 px | symulator iOS |
| Autoscroll: czas klatki p95 | ≤ 20 ms | 17–18 ms | WebKit, symulator iOS |
| RSVP: tempo przy zadanych 600 | ±3% | 600 | WebKit, symulator iOS |
| RSVP: ruch litery środkowej | < 0,7 px | 0,15–0,16 px | WebKit, symulator iOS |
| Pozycja po zmianie pisma, marginesu, interlinii i motywu | ten sam znak | 6 z 6 | symulator iOS |
| Pozycja po przejściu przez klasyczny, autoscroll i RSVP | ten sam znak | 0 znaków różnicy w 5 książkach | WebKit |
| Tekst na ekranie zgodny z zapisanym | 0 różnic | 0 w 5 książkach | WebKit |
| Otwarcie książki | < 500 ms | 117–218 ms | WebKit |
| Zmiana wyglądu | < 300 ms | 80–231 ms | WebKit |
| Import | < 10 s | 1,1–4,1 s („Wojna i pokój”: 556 845 słów) | WebKit |

Komputer testowy to Mac z procesorem Intel i9. Czasy na telefonie będą inne.

## Testy
- Jednostkowe: 60 z 60 (27 grudnia, wersja 1.2.0).
- WebKit na macOS: 38 testów (27 grudnia, wersja 1.2.0). W pełnym przebiegu 36 z 38: jeden test miał błąd we własnym kodzie, a w autoscrollu z tłumaczeniem raz zdarzyła się klatka 1,4 s przy obciążonym komputerze. Po poprawce oba przeszły po 3 razy z rzędu. W zestawie jest pięć prawdziwych książek, praca offline przy wyłączonym serwerze, nagłe zamknięcie, złośliwy EPUB, bomba ZIP, DRM i odtworzenie kopii.
- Po poprawce tłumacza przy okładce (27 grudnia, wersja 1.2.1): jednostkowe 60 z 60. Pełny przebieg WebKit 38 z 39, zawiódł tylko nowy test przez błąd w sprawdzeniu; po zmianie przeszedł 2 razy. Test RSVP i Lektora po polsku zawodził czasem tak samo przed poprawką i po niej, bo mierzył tekst w trakcie przewijania do nowego zdania (najwyżej 0,13 s); teraz czeka na jego koniec. Symulator iOS: 25 sprawdzeń, bez błędów.
- Klucz Google: opublikowana wersja wysyła go do Cloud Translation (celowo błędny klucz daje 400 „API key not valid”). Odmowa 403 `ACCESS_DENIED` z prawdziwym kluczem pochodzi od Google, przyczyna nieznana.
- WebKit iOS w symulatorze iPhone'a 17 Pro: wszystkie sprawdzenia skryptu. Ręcznie: biblioteka, przesunięcie strony, paski, profile, arkusz wyglądu.

- Opublikowana wersja w WebKicie na macOS: import, otwarcie książki bez sieci, brak obcych połączeń (`tests/live.mjs`).
- Opublikowana wersja w Safari na iOS (symulator): instalacja na ekranie głównym, ikona, pełny ekran, import EPUB z aplikacji Pliki, przesuwanie stron, powrót na tę samą stronę po zabiciu procesu.

- Aktualizacja zainstalowanej aplikacji z 1.0 do 1.0.1 na iOS (symulator): komunikat w Ustawieniach, biblioteka zachowana.

## Tłumacz
**Dlaczego tak prosto.** Próba z modelem językowym, który pamięta całą książkę, okazała się zbyt ciężka i nie została opublikowana. Użytkownik wybrał Google Translate i linię między językami.

| Sprawdzenie | Wynik | Gdzie |
| --- | --- | --- |
| Autoscroll z tłumaczeniem: błąd kroku p95 | 0,000 px | WebKit, symulator iOS |
| Granica języków względem linii w autoscrollu | do 0,01 px | WebKit, symulator iOS |
| Granica względem linii przy spokojnym przewijaniu palcem | zwykle 1–5 px, po zatrzymaniu 0 | nagranie z symulatora iOS |

Przy przewijaniu palcem iOS przesuwa tekst sam, a skrypt odpowiada ok. 40 ms później. Granica wyprzedza więc ruch o 25 ms. Przy szybkim machnięciu nadal widać opóźnienie.

**Niesprawdzone:** prawdziwe tłumaczenie Google (testy używają zastępczego), prawdziwy telefon, bateria.

**Ograniczenia:** akapit ma wysokość dłuższej wersji, więc pod krótszą zostaje przerwa. Zaznaczenie w polskim tekście obejmuje cały akapit. Zaznaczony fragment krótszy niż akapit widać tylko w oryginale.

## Lektor
**Dlaczego głos z chmury.** Pierwsza próba tworzyła mowę w telefonie. Na iPhonie użytkownika przez 20 minut bateria spadła z 47% do 32%, telefon mocno się nagrzał, a po zablokowaniu ekranu dźwięk stawał od razu (5 z 5 razy). Tryb oszczędny dodawał też zniekształcone dźwięki. Użytkownik wybrał głos Google, Algieba, polski i angielski (USA, Wielka Brytania).

**iPhone użytkownika, strona próbna 1.0.7 w Safari:** 5:46 słuchania bez przerw, pierwsze słowo po 1,8 s, odpowiedź Google zwykle 0,9 s i najdłużej 2,3 s. Przy zablokowanym ekranie grał 3:49 z 3:49. Ocena: „działa super”.

**Zużycie:** ok. 1000 znaków na minutę mowy, więc 900 tys. to ok. 14 godzin miesięcznie. W próbie wyszło więcej (18 712 znaków na 5:46), bo każdy z trzech głosów pobierał 5 minut zapasu.

**Symulator iOS, wersja 1.1.0 z podstawionym głosem:** aplikacja z ikony i Safari; czytanie, podświetlanie i przewijanie, pauza, czytanie od dotkniętego zdania, zablokowany ekran, powrót w to samo miejsce, ustawienia. Adres strony (referer) dochodzi do serwera, więc klucz można ograniczyć do domeny.

**Niesprawdzone w wersji 1.1.0:** prawdziwy głos Google w samym czytniku, aplikacja z ikony na prawdziwym telefonie, bateria. Symulator pokazuje na ekranie blokady szare pole zamiast okładki i nie rysuje przycisków, niezależnie od formatu obrazka.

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
| Poprzednie zdanie Lektora i usunięte zaznaczenia zostawały na ekranie iOS | WebKit nie odświeża miejsca po podmianie ani usunięciu obiektu Highlight, tylko po jego opróżnieniu |
| Granica tłumaczenia mijała się z linią po otwarciu książki | czytnik wchodził z animacją skali, a pomiary w jej trakcie są zaniżone |
| Granica tłumaczenia była przesunięta o 62 px | liczona od wysokości ekranu, a iOS potrafi przesunąć całą stronę; teraz mierzona od linii |
| Lektor nie podświetlał zdania | WebKit nie rysuje zaznaczeń na tekście z `user-select: none` |
| Kolor zaznaczeń nie działał | był wpisany na stałe w CSS |

## Następny krok
Przejść część „Lektor” z checklisty na telefonie, w aplikacji z ikony.
