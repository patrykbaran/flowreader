# Stan projektu

Aktualizacja: 30 grudnia 2026. Opublikowana jest wersja 1.3.0 z połączeniem z telewizorem: https://patrykbaran.github.io/flowreader/.

## Gotowe
Biblioteka, import EPUB i TXT, cztery tryby (klasyczny, autoscroll, RSVP, Lektor), wspólna pozycja, profile, wyszukiwanie, zakładki, zaznaczenia, notatki, przypisy, statystyki i cele, kopia zapasowa, tryb offline, aktualizacje.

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
- Jednostkowe: 55 z 55 (30 grudnia, wersja 1.3.0).
- WebKit na macOS: 40 z 40 (30 grudnia, wersja 1.3.0), w tym pięć prawdziwych książek, praca offline przy wyłączonym serwerze, nagłe zamknięcie, złośliwy EPUB, bomba ZIP, DRM i odtworzenie kopii.
- WebKit iOS w symulatorze iPhone'a 17 Pro: 23 z 23 sprawdzeń skryptu (30 grudnia, wersja 1.3.0). Ręcznie: biblioteka, przesunięcie strony, paski, profile, arkusz wyglądu.

- Opublikowana wersja w WebKicie na macOS: import, otwarcie książki bez sieci, brak obcych połączeń (`tests/live.mjs`).
- Opublikowana wersja w Safari na iOS (symulator): instalacja na ekranie głównym, ikona, pełny ekran, import EPUB z aplikacji Pliki, przesuwanie stron, powrót na tę samą stronę po zabiciu procesu.

- Aktualizacja zainstalowanej aplikacji z 1.0 do 1.0.1 na iOS (symulator): komunikat w Ustawieniach, biblioteka zachowana.

- Aktualizacja z 1.2.1 do 1.2.2 w WebKicie na macOS: książka, miejsce i klucz zostają. Czyste 1.1.0 po 1.2.1 nie otwiera biblioteki, bo ma niższą wersję bazy, dlatego krok bazy tłumacza zostaje w `core/db.ts`.

- Myślniki u Lektora na pięciu prawdziwych książkach: po poprawce zostają tylko łączniki, zakresy i numery (w „Lalce” zmienia się 3620 z 5531 akapitów). Niesprawdzone z prawdziwym głosem Google.

## Telewizor
**Połączenie z telefonem (1.3.0, aplikacja na telewizor 0.2).** Sprawdzone w WebKicie na dwóch osobnych przeglądarkach z atrapą bazy Firebase (`tests/firebase.mjs`), 4 testy: parowanie i zły kod, książka z ilustracją, pilot, to samo miejsce w obie strony po zamknięciu obu urządzeń, polecenie wydane w chwili zerwania połączenia, rozłączenie z obu stron, brak czytelnego tekstu w bazie.

- Prawdziwa baza Firebase (30 grudnia, opublikowana 1.3.0 i strona telewizora w WebKicie na Macu): parowanie 2,2 s, cała „Lalka” na telewizorze po 1,7 s, polecenia z telefonu po 80–130 ms, miejsce zgodne po powrocie do telefonu, reguły odrzucają przeglądanie i zapis poza `pair` i `room`.
- iPhone i telewizor użytkownika: połączenie działa (potwierdzone przez użytkownika 30 grudnia). Dłuższe czytanie jeszcze bez oceny.
- Naprawione po drodze: telewizor ustawiał miejsce przed wczytaniem kroju pisma i mylił się o kilka linii; polecenie wydane podczas utraty sieci przepadało.

### Próba (wcześniejszy krok)
Strona próbna została usunięta z internetu 30 grudnia, po potwierdzeniu połączenia. Poniższe wyniki pochodzą z niej i z aplikacji 0.1.

Cel: książka na Android TV, telefon jako pilot, wspólne miejsce. Najpierw osobna strona `tv/`, która sprawdza to, czego nie da się sprawdzić bez telewizora: płynność autoscrolla, czytelność z kanapy i przyciski pilota.

- Chromecast odpada: Google nie obsługuje wysyłania z przeglądarek na iPhonie.
- Sprawdzone: 4 testy w WebKicie (960 × 540 i 1920 × 1080) oraz ręcznie w Chrome 156 na Macu.
- Aplikacja na Android TV (od wersji 7.0): `tv/android/build.sh` tworzy `build/flowreader-tv.apk`. Potrzebne są Java 17 i narzędzia Androida (platforma 34, build-tools 35.0.1), bez Gradle. Podpis to zwykły klucz deweloperski z tego komputera, więc po budowaniu na innym trzeba najpierw odinstalować starą wersję.
- Sprawdzone w APK 0.1: podpis, brak uprawnień, zawartość zgodna z `dist/tv`, obsługa przycisków w teście WebKit. Wersja 0.2 ma uprawnienie do internetu, tylko dla bazy Firebase.
- Sprawdzone na telewizorze (Android 11, 1920 × 1080, gęstość 2, WebView 159), wgrane przez adb: start 1,5 s; OK, strzałki, „Wstecz” i odtwarzanie/pauza; autoscroll, RSVP i „Wynik”; ekran nie gaśnie podczas ruchu. Autoscroll: 1501 klatek w 25 s (60/s), zero pominiętych odświeżeń. Android oznacza 57% klatek jako spóźnione, bo ich przygotowanie trwa 17–22 ms, ale wyświetla je co odświeżenie.
- Niezmierzone: równość ruchu widziana okiem. Nagrywanie ekranu na tym telewizorze daje tylko 11 klatek/s.

## Tłumacz (wycofany)
Działał w testach z podstawionym Google (polski nad cienką linią, oryginał pod nią), ale na koncie użytkownika Cloud Translation odmawiało: 403 `ACCESS_DENIED`, mimo że Lektor działał z tym samym kluczem. Przyczyna nieznana. Użytkownik zdecydował o cofnięciu. Kod jest w historii, w commicie `d673d0a`.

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
| Lektor nie podświetlał zdania | WebKit nie rysuje zaznaczeń na tekście z `user-select: none` |
| Kolor zaznaczeń nie działał | był wpisany na stałe w CSS |

## Następny krok
Przejść część „Lektor” z checklisty na telefonie, w aplikacji z ikony.
