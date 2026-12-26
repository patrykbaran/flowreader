# Design system

Jeden atrament na jednym papierze. Kolor wnoszą okładki.

## Zasady
1. Najpierw treść. Podczas czytania na ekranie jest tylko tekst; elementy sterujące pokazuje dotknięcie.
2. Hierarchię budują rozmiar pisma, odstęp i kolejność. Ramki, cienie i tła są ostatecznością.
3. Jedna główna czynność na ekranie.
4. Ikona tylko tam, gdzie iOS ma utrwalony znak. W pozostałych miejscach słowo.
5. Bez gradientów, kolorowych przycisków, emoji i ozdobnych kart.

## Kolory
Zmienne w `src/styles/app.css`, cztery motywy: jasny, ciemny, czarny (OLED), sepia.

| Zmienna | Rola | Jasny | Ciemny | Sepia |
| --- | --- | --- | --- | --- |
| `--bg` | papier | `#fff` | `#000` | `#f6eedd` |
| `--fg` | tekst i główny przycisk | `#1c1c1e` | `#f2f2f7` | `#43341f` |
| `--fg2` | tekst pomocniczy | `#6c6c70` | `#98989f` | `#7a6a51` |
| `--fill` | pola i segmenty | `#f2f2f7` | `#1c1c1e` | `#ece2cc` |
| `--sheet`, `--card` | arkusz i lista w arkuszu | `#f2f2f7`, `#fff` | `#1c1c1e`, `#2c2c2e` | `#f1e7d3`, `#faf4e6` |
| `--red` | wyłącznie usuwanie | `#c9342b` | `#ff6961` | `#a83a24` |

W czytniku kolory pochodzą z profilu. Wyjątkami od monochromatyczności są litera środkowa w RSVP i zaznaczenia; oba kolory wybiera się w profilu.

## Pismo
- Interfejs: systemowe San Francisco. Tytuł ekranu 34/700, sekcja 21/650, treść 17/400, podpis 12–15.
- Książka: New York, Literata (dołączona, działa offline), Charter, San Francisco i inne kroje systemowe.
- Akapity w książce rozdziela odstęp 0,7 em. Wcięcia można włączyć w profilu.
- Liczby, które się zmieniają, mają `tabular-nums`, żeby nie drgały.

## Układ
- Margines boczny 20 px, cel dotyku co najmniej 44 × 44 px.
- Wszystkie krawędzie uwzględniają `env(safe-area-inset-*)`.
- Szerokość wiersza w książce do 680 px; na szerokim ekranie w poziomie dwie kolumny.

## Składniki
Są w `src/ui/kit.tsx`: arkusz, lista, wiersz, segmenty, suwak, przełącznik, krokownik, wybór koloru.
- **Arkusz** wysuwa się od dołu, daje się ściągnąć palcem i nie piętrzy się na innym arkuszu.
- **Usuwanie** zawsze prosi o potwierdzenie i mówi, co zniknie.

## Ruch
- Krzywa `cubic-bezier(.32, .72, 0, 1)`, 180–340 ms.
- Przewracanie stron zostawiamy przewijaniu systemowemu.
- `prefers-reduced-motion` wyłącza przejścia.
- Wibracje: Safari na iOS nie udostępnia `navigator.vibrate`, więc aplikacja ich nie obiecuje. Systemowy przełącznik (`switch`) ma własną.

## Język
Krótko i po polsku: nazwa rzeczy albo skutek („Zapisz jako nowy profil”). Błąd mówi, co się stało i co można zrobić.
