/**
 * Limit tekstu wysyłanego do API — musi być zgodny z MAX_TEXT_CHARS w worker/wrangler.jsonc.
 * Backend wymusza go niezależnie; tutaj przycinamy tekst wcześniej, żeby długi dokument dał wynik
 * (z widoczną informacją o przycięciu) zamiast błędu 413.
 */
export const MAX_TEXT_CHARS = 120_000;

const PAGE_SEPARATOR = '\n\n';
const MIN_MEANINGFUL_CHARS = 20;

/** Usuwa znaki sterujące i nadmiarowe białe znaki — mniej tokenów, ten sam sens. */
export function normalizeText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- celowo usuwamy znaki sterujące z tekstu PDF
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/[ \t\u00A0]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

export function hasMeaningfulText(text: string): boolean {
  return (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_MEANINGFUL_CHARS;
}

export interface LimitedText {
  text: string;
  /** Liczba stron (od początku), których tekst w całości trafił do analizy. */
  analyzedPages: number;
  truncated: boolean;
}

/** Skleja strony do limitu znaków, ucinając na granicy strony (a gdy pierwsza strona jest za długa — w jej środku). */
export function limitText(
  pages: readonly string[],
  maxChars: number = MAX_TEXT_CHARS,
): LimitedText {
  const normalized = pages.map(normalizeText);
  let text = '';
  let analyzedPages = 0;

  for (const page of normalized) {
    const candidate = text === '' ? page : `${text}${PAGE_SEPARATOR}${page}`;
    if (candidate.length > maxChars) {
      if (analyzedPages === 0) text = candidate.slice(0, maxChars);
      return { text: text.trim(), analyzedPages, truncated: true };
    }
    text = candidate;
    analyzedPages += 1;
  }

  return { text: text.trim(), analyzedPages, truncated: false };
}
