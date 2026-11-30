/**
 * Heurystyczne liczenie zdań — potrzebne do reguły „summary: 3–5 zdań” (CLAUDE.md §4).
 *
 * Dlaczego nie Intl.Segmenter: dzieli tekst po każdej kropce, więc „Przykład sp. z o.o.”
 * czy „prof. Nowak” dawałyby fałszywe zdania, a poprawne podsumowanie byłoby odrzucane
 * (i niepotrzebnie ponawiane). Zamiast tego granicą zdania jest znak końca zdania, po którym:
 *  - następuje koniec tekstu, albo
 *  - spacja i wielka litera (opcjonalnie poprzedzona cudzysłowem/nawiasem).
 * Dodatkowo kropka po inicjale („J. Kowalski”) lub popularnym skrócie tytułu („prof. Nowak”)
 * nie kończy zdania. Znaki CJK (。！？) zawsze kończą zdanie.
 */

const ABBREVIATIONS = new Set([
  // polskie
  'prof',
  'dr',
  'mgr',
  'inż',
  'hab',
  'ul',
  'al',
  'os',
  'św',
  'płk',
  'gen',
  // angielskie
  'mr',
  'mrs',
  'ms',
  'st',
  'jr',
  'sr',
  'vs',
  'no',
]);

const TERMINATOR = /[.!?…。！？]+/gu;
const CJK_TERMINATOR = /[。！？]/u;
const END_OF_TEXT = /^["'”»)\]]*\s*$/u;
const NEXT_SENTENCE_START = /^["'”»)\]]*\s+["'„“«(]*\p{Lu}/u;
const HAS_CONTENT = /[\p{L}\p{N}]/u;

function isBoundary(text: string, start: number, end: number): boolean {
  const terminator = text.slice(start, end);
  const after = text.slice(end);

  if (CJK_TERMINATOR.test(terminator)) return true;
  if (END_OF_TEXT.test(after)) return true;
  if (!NEXT_SENTENCE_START.test(after)) return false;

  // Skróty i inicjały dotyczą tylko kropki, nie „!” ani „?”.
  if (terminator !== '.') return true;

  const precedingWord = (/[\p{L}.]+$/u.exec(text.slice(0, start))?.[0] ?? '').replace(/^\.+/, '');
  const isInitial = /^\p{Lu}$/u.test(precedingWord);
  const isAbbreviation = ABBREVIATIONS.has(precedingWord.toLowerCase());
  return !isInitial && !isAbbreviation;
}

export function countSentences(text: string): number {
  const trimmed = text.trim();
  if (!HAS_CONTENT.test(trimmed)) return 0;

  let count = 0;
  let lastBoundaryEnd = 0;
  for (const match of trimmed.matchAll(TERMINATOR)) {
    const end = match.index + match[0].length;
    if (isBoundary(trimmed, match.index, end)) {
      // Pomijamy „zdania” bez treści, np. samo „...”.
      if (HAS_CONTENT.test(trimmed.slice(lastBoundaryEnd, match.index))) count += 1;
      lastBoundaryEnd = end;
    }
  }

  // Ostatnie zdanie bez znaku końca (np. „Umowa obowiązuje 12 miesięcy”).
  if (HAS_CONTENT.test(trimmed.slice(lastBoundaryEnd))) count += 1;
  return count;
}
