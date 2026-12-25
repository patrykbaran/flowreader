export type ImportCode = 'drm' | 'corrupt' | 'unsafe' | 'empty' | 'format' | 'pdf' | 'quota'
const text: Record<ImportCode, string> = {
  drm: 'Plik jest zabezpieczony (DRM). FlowReader otwiera tylko książki bez zabezpieczeń.',
  corrupt: 'Nie udało się odczytać pliku. Może być uszkodzony lub niepełny.',
  unsafe: 'Plik wygląda na nieprawidłowe archiwum i ze względów bezpieczeństwa nie został otwarty.',
  empty: 'W pliku nie ma tekstu do czytania.',
  format: 'Ten format nie jest obsługiwany. Wybierz plik EPUB lub TXT.',
  pdf: 'PDF nie jest jeszcze obsługiwany. Wybierz plik EPUB lub TXT.',
  quota: 'Brakuje miejsca w pamięci. Usuń nieużywane książki i spróbuj ponownie.',
}
export class ImportError extends Error {
  code: ImportCode
  constructor(code: ImportCode) { super(text[code]); this.code = code }
}
