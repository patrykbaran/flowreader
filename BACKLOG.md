# Backlog

## Najbliższe
- Poprawki po [checkliście](docs/IPHONE_CHECKLIST.md) z fizycznego iPhone'a.
- Powiększanie ilustracji dotknięciem.
- Eksport zaznaczeń i notatek jednej książki do tekstu.

## Formaty
- PDF: osobny silnik (pdf.js) i osobny model pozycji, bo strony mają stały układ. Dziś import wyjaśnia, że format nie jest obsługiwany.
- FB2: niewielki parser do tego samego znormalizowanego HTML.
- MOBI i AZW3 bez DRM: konwersja przy imporcie; foliate-js ma gotowy parser na licencji MIT.
- EPUB o stałym układzie (komiksy, albumy).

## Czytanie
- Podział na słowa dla języków bez spacji (chiński, japoński, tajski) w RSVP i licznikach.
- Pismo od prawej do lewej w trybie stron.
- Skróty klawiatury na iPadzie.
- Lektor: własny limit znaków, także płatny, jeśli 900 tys. miesięcznie okaże się za mało. Minutnik snu.

## Na przyszłość, celowo niezaczęte
- Streszczenia AI, słownik, trening szybkości.
- Tłumacz: gotowy kod w commicie `d673d0a`, wycofany przez odmowę Google (403). Sprawdzona alternatywa to Microsoft Translator: działa prosto z przeglądarki, 2 mln znaków miesięcznie za darmo, wymaga konta Azure z kartą.
- Punkt zaczepienia jest wspólny: tekst sekcji i pozycja `{s, o}`. Żadna z tych funkcji nie wymaga zmiany modelu danych.
- Synchronizacja między urządzeniami wymagałaby zewnętrznego miejsca na pliki; dziś zastępuje ją kopia zapasowa.
