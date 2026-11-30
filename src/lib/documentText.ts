import { MAX_DOCUMENT_PARTS } from './analysisSchema';

/**
 * Limit tekstu jednego żądania — zgodny z MAX_TEXT_CHARS w worker/wrangler.jsonc (backend wymusza go
 * niezależnie). Fragmenty (CHUNK_CHARS) są celowo mniejsze, więc nigdy go nie przekraczają.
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

/**
 * F-08: rozmiar fragmentu długiego dokumentu. Mniejszy niż limit Workera (MAX_TEXT_CHARS), żeby
 * fragment zawsze przeszedł walidację backendu; ok. 25–35 tys. tokenów — szybka odpowiedź modelu.
 */
export const CHUNK_CHARS = 100_000;

export interface TextChunks {
  /** Fragmenty tekstu w kolejności dokumentu (1 fragment = krótki dokument). */
  chunks: string[];
  /** Liczba stron (od początku), których tekst w całości trafił do analizy. */
  analyzedPages: number;
  /** Tekst przekroczył `maxChunks` × `chunkChars` — dalsza część nie została przeanalizowana. */
  truncated: boolean;
}

/** Tnie zbyt długą pojedynczą stronę na kawałki, najlepiej na granicy słowa. */
function splitLongPage(page: string, chunkChars: number): string[] {
  const pieces: string[] = [];
  let rest = page;
  while (rest.length > chunkChars) {
    const space = rest.lastIndexOf(' ', chunkChars);
    const cut = space > chunkChars * 0.8 ? space : chunkChars;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/**
 * Dzieli tekst dokumentu na fragmenty po granicach stron (strona nigdy nie jest rozdzielana między
 * fragmenty, chyba że sama przekracza `chunkChars`). Po `maxChunks` fragmentach reszta jest pomijana
 * i zgłaszana jako `truncated` — UI informuje, które strony przeanalizowano.
 */
export function splitIntoChunks(
  pages: readonly string[],
  chunkChars: number = CHUNK_CHARS,
  maxChunks: number = MAX_DOCUMENT_PARTS,
): TextChunks {
  const chunks: string[] = [];
  let current = '';
  let analyzedPages = 0;
  const full = () => chunks.length >= maxChunks;

  for (const page of pages.map(normalizeText)) {
    const candidate = current ? `${current}${PAGE_SEPARATOR}${page}` : page;
    if (candidate.length <= chunkChars) {
      current = candidate;
      analyzedPages += 1;
      continue;
    }

    // Bieżący fragment jest pełny — zamykamy go; `current` zostanie nadpisane poniżej.
    if (current) {
      chunks.push(current);
      if (full()) return { chunks, analyzedPages, truncated: true };
    }

    const pieces = splitLongPage(page, chunkChars);
    const last = pieces.pop() ?? '';
    for (const piece of pieces) {
      chunks.push(piece);
      if (full()) return { chunks, analyzedPages, truncated: true };
    }
    current = last;
    analyzedPages += 1;
  }

  if (current.trim()) chunks.push(current);
  return { chunks, analyzedPages, truncated: false };
}
