import { z } from 'zod';
import { ISO_4217_CODES, ISO_639_1_CODES } from './isoCodes';
import { countSentences } from './sentences';

/**
 * Schemat wyniku analizy (CLAUDE.md §4).
 *
 * Dwie warstwy:
 *  - `aiAnalysisSchema` — to, co generuje LLM. Nie zawiera `fileName` ani `pages`,
 *    bo te wartości zna frontend (nazwa pliku, liczba stron z pdf.js) — model nie powinien ich zgadywać.
 *  - `analysisResultSchema` — pełny wynik eksportowany do .json (dokładnie struktura z §4).
 *
 * Zasady: brak informacji = `null` (pole pojedyncze) lub `[]` (tablica). Klucze są wymagane —
 * brakujący klucz to błąd, a nie „brak informacji”. Nieznane klucze są usuwane (domyślne zachowanie z.object).
 */

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const;

export const SUMMARY_MIN_SENTENCES = 3;
export const SUMMARY_MAX_SENTENCES = 5;
export const KEY_POINTS_MIN = 3;
export const KEY_POINTS_MAX = 7;

const nonEmptyString = z.string().trim().min(1, { error: 'Wartość nie może być pusta.' });

/** ISO 8601 (YYYY-MM-DD) z kontrolą kalendarza (np. 2026-02-30 jest odrzucane) albo null. */
const isoDateOrNull = z.iso
  .date({ error: 'Data musi mieć format ISO 8601 (RRRR-MM-DD) i być prawdziwą datą.' })
  .nullable();

const languageSchema = z.enum(ISO_639_1_CODES, {
  error: 'Język musi być kodem ISO 639-1 (np. "pl", "en").',
});

const currencySchema = z.enum(ISO_4217_CODES, {
  error: 'Waluta musi być kodem ISO 4217 (np. "PLN", "EUR").',
});

const documentTypeSchema = z.enum(DOCUMENT_TYPES, {
  error: `Typ dokumentu musi być jedną z wartości: ${DOCUMENT_TYPES.join(', ')}.`,
});

const summarySchema = nonEmptyString.refine(
  (text) => {
    const sentences = countSentences(text);
    return sentences >= SUMMARY_MIN_SENTENCES && sentences <= SUMMARY_MAX_SENTENCES;
  },
  {
    error: `Podsumowanie musi mieć od ${String(SUMMARY_MIN_SENTENCES)} do ${String(SUMMARY_MAX_SENTENCES)} zdań.`,
  },
);

const amountSchema = z.object({
  // W Zod 4 z.number() domyślnie odrzuca NaN i ±Infinity.
  value: z.number({ error: 'Kwota musi być skończoną liczbą.' }),
  currency: currencySchema,
  context: nonEmptyString,
});

const dateEntitySchema = z.object({
  date: isoDateOrNull,
  context: nonEmptyString,
});

const aiDocumentSchema = z.object({
  language: languageSchema,
  type: documentTypeSchema,
  title: nonEmptyString.nullable(),
  date: isoDateOrNull,
});

export const aiAnalysisSchema = z.object({
  document: aiDocumentSchema,
  summary: summarySchema,
  keyPoints: z
    .array(nonEmptyString)
    .min(KEY_POINTS_MIN, {
      error: `Wymagane są co najmniej ${String(KEY_POINTS_MIN)} kluczowe punkty.`,
    })
    .max(KEY_POINTS_MAX, {
      error: `Dozwolone jest najwyżej ${String(KEY_POINTS_MAX)} kluczowych punktów.`,
    }),
  entities: z.object({
    organizations: z.array(nonEmptyString),
    people: z.array(nonEmptyString),
    amounts: z.array(amountSchema),
    dates: z.array(dateEntitySchema),
  }),
  keywords: z.array(nonEmptyString),
});

export const analysisResultSchema = aiAnalysisSchema.extend({
  document: z.object({
    fileName: nonEmptyString,
    pages: z.number().int().positive({ error: 'Liczba stron musi być dodatnią liczbą całkowitą.' }),
    ...aiDocumentSchema.shape,
  }),
});

export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export type AiAnalysis = z.infer<typeof aiAnalysisSchema>;
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

/** Łączy odpowiedź AI z faktami znanymi frontendowi. Kolejność kluczy zgodna z §4. */
export function buildAnalysisResult(
  ai: AiAnalysis,
  file: { fileName: string; pages: number },
): AnalysisResult {
  return analysisResultSchema.parse({
    document: { fileName: file.fileName, pages: file.pages, ...ai.document },
    summary: ai.summary,
    keyPoints: ai.keyPoints,
    entities: ai.entities,
    keywords: ai.keywords,
  });
}
