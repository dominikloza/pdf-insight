import type { DocumentType } from './analysisSchema';

/** Interfejs jest po polsku, więc formatujemy zawsze w locale pl-PL (CLAUDE.md §6). */
const LOCALE = 'pl-PL';

/** Twarda spacja budowana z kodu znaku — w źródle pozostaje widoczna i jednoznaczna. */
const NBSP = String.fromCharCode(0xa0);

/**
 * Polska typografia tylko do wyświetlania (eksport JSON zostaje bez zmian):
 *  - liczba nie rozdziela się od kolejnej grupy cyfr ani od jednostki/słowa: „184 500,00 zł”, „12 października”, „2026 r.”,
 *  - jednoliterowe spójniki i przyimki (a, i, o, u, w, z) nie zostają na końcu wiersza.
 */
export function polishTypography(text: string): string {
  let result = text.replace(/(\d) (?=[\d\p{L}%€$])/gu, `$1${NBSP}`);
  // Dwa przebiegi: przy sąsiadujących spójnikach („a i w”) pierwszy przebieg konsumuje separator.
  for (let pass = 0; pass < 2; pass += 1) {
    result = result.replace(/(^|[\s(„"])([aiouwzAIOUWZ]) /g, `$1$2${NBSP}`);
  }
  return result;
}

const pluralRules = new Intl.PluralRules(LOCALE);

/** Polska odmiana: 1 strona, 2 strony, 5 stron, 22 strony (Intl.PluralRules zamiast ręcznych warunków). */
export function pluralPl(count: number, forms: { one: string; few: string; many: string }): string {
  const category = pluralRules.select(count);
  if (category === 'one') return forms.one;
  if (category === 'few') return forms.few;
  return forms.many;
}

const integerFormat = new Intl.NumberFormat(LOCALE);

export function formatPages(count: number): string {
  return `${integerFormat.format(count)} ${pluralPl(count, { one: 'strona', few: 'strony', many: 'stron' })}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${integerFormat.format(bytes)} B`;
  if (bytes < 1024 * 1024) return `${integerFormat.format(Math.round(bytes / 1024))} KB`;
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}

export function formatSeconds(ms: number): string {
  return `${new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000)} s`;
}

export function formatAmount(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(LOCALE, { style: 'currency', currency }).format(value);
  } catch {
    return `${new Intl.NumberFormat(LOCALE).format(value)} ${currency}`;
  }
}

/** "2026-03-12" → "12 marca 2026". Parsujemy jako UTC, żeby strefa czasowa nie przesunęła dnia. */
export function formatIsoDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return isoDate;
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

const relativeTime = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * break-ui: czas względny tylko dla świeżych wpisów („5 minut temu”, „wczoraj”),
 * po tygodniu data bezwzględna — „340 dni temu” nic nie mówi.
 */
export function formatRelativeDate(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < MINUTE) return 'przed chwilą';
  if (abs < HOUR) return relativeTime.format(Math.round(diff / MINUTE), 'minute');
  if (abs < DAY) return relativeTime.format(Math.round(diff / HOUR), 'hour');
  if (abs < 7 * DAY) return relativeTime.format(Math.round(diff / DAY), 'day');
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    date,
  );
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

const languageNames = new Intl.DisplayNames([LOCALE], { type: 'language' });

export function formatLanguage(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  faktura: 'Faktura',
  umowa: 'Umowa',
  oferta: 'Oferta',
  raport: 'Raport',
  inne: 'Inny dokument',
};

export function formatDocumentType(type: DocumentType): string {
  return DOCUMENT_TYPE_LABELS[type];
}

/**
 * Skraca nazwę pliku w środku, zachowując końcówkę i rozszerzenie:
 * "Q3 Board Deck — FINAL (revised) v12.pdf" → "Q3 Board Dec…revised) v12.pdf".
 * Pliki różnią się zwykle końcówką (wersja, data), więc ucinanie końca ukryłoby różnicę.
 * Operuje na grafemach, żeby nie przeciąć emoji ani znaków złożonych.
 */
export function truncateMiddle(text: string, maxLength: number): string {
  const graphemes = Array.from(
    new Intl.Segmenter(LOCALE, { granularity: 'grapheme' }).segment(text),
    (part) => part.segment,
  );
  if (graphemes.length <= maxLength) return text;
  const keep = maxLength - 1;
  const tail = Math.ceil(keep / 2);
  const head = keep - tail;
  return `${graphemes.slice(0, head).join('')}…${graphemes.slice(-tail).join('')}`;
}
