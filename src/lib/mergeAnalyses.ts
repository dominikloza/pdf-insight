import type { AiAnalysis, LanguageCode, MergeResult } from './analysisSchema';

/**
 * F-08: deterministyczne łączenie wyników fragmentów długiego dokumentu.
 *
 * Encje, kwoty, daty i słowa kluczowe łączymy W KODZIE (bez AI) — to czysta operacja na danych,
 * więc nie ma tu miejsca na halucynacje i da się ją dokładnie przetestować. Model AI łączy tylko
 * to, czego nie da się złączyć mechanicznie: podsumowanie i punkty kluczowe (`MergeResult`).
 */

export const MERGED_ENTITY_LIMIT = 15;
export const MERGED_KEYWORD_LIMIT = 10;

/** Klucz porównania nazw: bez wielkości liter, interpunkcji i nadmiarowych spacji. */
function normalizeName(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('pl')
    .replace(/[.,;:"'„”“«»()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formy prawne na końcu nazwy firmy — ta sama firma bywa zapisana raz z formą, raz bez
 * („Nordwave Logistics sp. z o.o.” w nagłówku umowy, „Nordwave Logistics” w dalszej części).
 * Dopasowanie na znormalizowanym tekście (bez kropek i wielkich liter).
 */
const LEGAL_FORM_SUFFIX =
  /\s+(sp z oo|spółka z ograniczoną odpowiedzialnością|sa|spółka akcyjna|sp j|sp k|ska|sc|gmbh|ag|ltd|limited|llc|inc|plc|sas|sarl|bv|nv)$/u;

function normalizeOrganization(value: string): string {
  return normalizeName(value).replace(LEGAL_FORM_SUFFIX, '').trim();
}

/**
 * Przeplata listy z kolejnych fragmentów (1. element każdej części, potem 2., …) — model porządkuje
 * kwoty i daty od najważniejszych w obrębie fragmentu, więc najważniejsze pozycje każdej części
 * trafiają na początek połączonej listy, zanim zadziała limit.
 */
export function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const result: T[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) {
      const item = list[index];
      if (item !== undefined) result.push(item);
    }
  }
  return result;
}

function uniqueBy<T>(items: readonly T[], key: (item: T) => string, limit = Infinity): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const itemKey = key(item);
    if (seen.has(itemKey)) continue;
    seen.add(itemKey);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}

/** Najczęstsza wartość; remis rozstrzyga kolejność wystąpienia (wcześniejszy fragment wygrywa). */
function mostFrequent<T extends string>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: T | undefined;
  let bestCount = 0;
  for (const value of values) {
    const count = counts.get(value) ?? 0;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

export function mergeDocumentMeta(parts: readonly AiAnalysis[]): AiAnalysis['document'] {
  const first = parts[0];
  if (!first) throw new Error('Brak wyników fragmentów do połączenia.');
  const types = parts.map((part) => part.document.type);
  const specificTypes = types.filter((type) => type !== 'inne');
  return {
    language: mostFrequent(parts.map((part) => part.document.language)) ?? first.document.language,
    // „inne” tylko wtedy, gdy żaden fragment nie rozpoznał konkretnego typu.
    type: mostFrequent(specificTypes) ?? 'inne',
    // Tytuł i data zwykle są na początku dokumentu — bierzemy pierwszą niepustą wartość.
    title: parts.find((part) => part.document.title !== null)?.document.title ?? null,
    date: parts.find((part) => part.document.date !== null)?.document.date ?? null,
  };
}

export function mergeLanguage(parts: readonly AiAnalysis[]): LanguageCode {
  return mergeDocumentMeta(parts).language;
}

export function mergeKeywords(parts: readonly AiAnalysis[]): string[] {
  const counts = new Map<string, { label: string; count: number; order: number }>();
  let order = 0;
  for (const part of parts) {
    for (const keyword of part.keywords) {
      const key = normalizeName(keyword);
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { label: keyword, count: 1, order: order++ });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, MERGED_KEYWORD_LIMIT)
    .map((entry) => entry.label);
}

export function mergePartialAnalyses(
  parts: readonly AiAnalysis[],
  merged: MergeResult,
): AiAnalysis {
  const entities = parts.map((part) => part.entities);
  return {
    document: mergeDocumentMeta(parts),
    summary: merged.summary,
    keyPoints: merged.keyPoints,
    entities: {
      // Pierwsze wystąpienie wygrywa — zwykle pełna nazwa z formą prawną z początku dokumentu.
      organizations: uniqueBy(
        entities.flatMap((e) => e.organizations),
        normalizeOrganization,
      ),
      people: uniqueBy(
        entities.flatMap((e) => e.people),
        normalizeName,
      ),
      // Ta sama kwota w tej samej walucie z kilku fragmentów to zwykle ta sama pozycja (np. suma w tabeli i w tekście).
      amounts: uniqueBy(
        interleave(entities.map((e) => e.amounts)),
        (amount) => `${String(amount.value)}|${amount.currency}`,
        MERGED_ENTITY_LIMIT,
      ),
      dates: uniqueBy(
        interleave(entities.map((e) => e.dates)),
        (entry) => entry.date ?? `null|${normalizeName(entry.context)}`,
        MERGED_ENTITY_LIMIT,
      ),
    },
    keywords: mergeKeywords(parts),
  };
}
