import { z } from 'zod';
import { ISO_4217_CODES, ISO_639_1_CODES } from './isoCodes';
import { countSentences } from './sentences';

/**
 * Schemat wyniku analizy — struktura z briefu (sekcja 04 „Format wyniku”).
 *
 * Dwie warstwy:
 *  - `aiAnalysisSchema` — to, co generuje LLM. Nie zawiera `fileName` ani `pages`,
 *    bo te wartości zna frontend (nazwa pliku, liczba stron z pdf.js) — model nie powinien ich zgadywać.
 *  - `analysisResultSchema` — pełny wynik eksportowany do .json (dokładnie struktura z briefu:
 *    `entities` = organizacje i osoby; `amounts` i `dates` na najwyższym poziomie, obok `keywords`).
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

// Opisy (.describe) trafiają przez z.toJSONSchema() do schematu wysyłanego do LLM jako instrukcje
// dla poszczególnych pól — dlatego są po angielsku (język promptu), a nie po polsku (język UI).
const aiDocumentSchema = z.object({
  language: languageSchema.describe('ISO 639-1 code of the main language of the document.'),
  type: documentTypeSchema.describe(
    'Document category: faktura (invoice), umowa (contract/agreement), oferta (offer/quote), raport (report), inne (anything else).',
  ),
  title: nonEmptyString
    .nullable()
    .describe(
      "The document's own title from its main heading (usually on the first page), or null if it has none. Not a running page header/footer, not a file name.",
    ),
  date: isoDateOrNull.describe(
    'Main date of the document (issue/signing date) as YYYY-MM-DD, or null if not stated.',
  ),
});

export const aiAnalysisSchema = z.object({
  document: aiDocumentSchema,
  summary: summarySchema.describe(
    `Summary of ${String(SUMMARY_MIN_SENTENCES)} to ${String(SUMMARY_MAX_SENTENCES)} full sentences in the document's language, using only facts stated in the document.`,
  ),
  keyPoints: z
    .array(nonEmptyString)
    .min(KEY_POINTS_MIN, {
      error: `Wymagane są co najmniej ${String(KEY_POINTS_MIN)} kluczowe punkty.`,
    })
    .max(KEY_POINTS_MAX, {
      error: `Dozwolone jest najwyżej ${String(KEY_POINTS_MAX)} kluczowych punktów.`,
    })
    .describe('Most important facts from the document, short phrases in the document language.'),
  entities: z.object({
    organizations: z
      .array(nonEmptyString)
      .describe('Names of companies and institutions mentioned in the document.'),
    people: z.array(nonEmptyString).describe('Full names of people mentioned in the document.'),
  }),
  amounts: z
    .array(amountSchema)
    .describe(
      'Monetary amounts: numeric value (dot as decimal separator), ISO 4217 currency, short context.',
    ),
  dates: z
    .array(dateEntitySchema)
    .describe('Dates mentioned in the document as YYYY-MM-DD with short context.'),
  keywords: z
    .array(nonEmptyString)
    .describe('Up to 10 keywords describing the topic of the document.'),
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
export type LanguageCode = z.infer<typeof languageSchema>;

/*
 * F-08: długie dokumenty. Kontrakt wspólny dla frontendu i Workera — obie strony walidują te same schematy.
 */

/** Najwięcej fragmentów jednego dokumentu (≈ 4 × 100 tys. znaków); dłuższy tekst jest przycinany z informacją w UI. */
export const MAX_DOCUMENT_PARTS = 4;

/** „To jest część `index` z `total`” — dołączane do żądania analizy fragmentu. */
export const documentPartSchema = z
  .object({
    index: z.number().int().min(1),
    total: z.number().int().min(2).max(MAX_DOCUMENT_PARTS),
  })
  .refine((part) => part.index <= part.total, { error: 'Numer części większy niż liczba części.' });

export type DocumentPart = z.infer<typeof documentPartSchema>;

/** Wynik kroku „reduce”: jedno podsumowanie i punkty kluczowe dla całego dokumentu. */
export const mergeResultSchema = aiAnalysisSchema.pick({ summary: true, keyPoints: true });
export type MergeResult = z.infer<typeof mergeResultSchema>;

/** Żądanie łączenia: cząstkowe podsumowania (pochodne niezaufanego dokumentu — limity długości). */
export const mergeRequestSchema = z.object({
  language: languageSchema,
  partials: z
    .array(
      z.object({
        summary: z.string().trim().min(1).max(4000),
        keyPoints: z.array(z.string().trim().min(1).max(600)).max(10),
      }),
    )
    .min(2)
    .max(MAX_DOCUMENT_PARTS),
});
export type MergeRequest = z.infer<typeof mergeRequestSchema>;

/*
 * F-10: skany bez warstwy tekstowej — strony renderowane do obrazów i odczytywane przez model (OCR).
 */

/** Najwięcej stron skanu w jednym żądaniu: czas odpowiedzi, rozmiar payloadu i limit CPU Workera. */
export const MAX_SCAN_PAGES = 5;
/** Limit jednego obrazu w base64 (~1,1 MB binarnie) — przy ~1240 px szerokości JPEG ma zwykle 150–350 KB. */
export const SCAN_IMAGE_MAX_CHARS = 1_500_000;

/** Sygnatury plików w base64: JPEG zaczyna się od FF D8 FF („/9j/”), PNG od 89 50 4E 47 („iVBORw0KGgo”). */
const IMAGE_BASE64_PREFIX = { 'image/jpeg': '/9j/', 'image/png': 'iVBORw0KGgo' } as const;

const scanImageSchema = z
  .object({
    mimeType: z.enum(['image/jpeg', 'image/png']),
    data: z.string().min(100).max(SCAN_IMAGE_MAX_CHARS),
  })
  // Tania kontrola (bez dekodowania całego base64 — limit CPU Workera): czy treść zgadza się z typem.
  .refine((image) => image.data.startsWith(IMAGE_BASE64_PREFIX[image.mimeType]), {
    error: 'Treść obrazu nie zgadza się z typem MIME.',
  });

export const scanRequestSchema = z.object({
  images: z.array(scanImageSchema).min(1).max(MAX_SCAN_PAGES),
});
export type ScanImage = z.infer<typeof scanImageSchema>;
export type ScanRequest = z.infer<typeof scanRequestSchema>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Poprzednia wersja kontraktu miała `amounts` i `dates` wewnątrz `entities`. Ta funkcja przenosi je
 * na najwyższy poziom, zanim zadziała walidacja Zod — dzięki temu:
 *  - wpisy historii zapisane w starym kształcie nadal się wczytują (F-09),
 *  - frontend i Worker można wdrażać niezależnie (nowy frontend przyjmie odpowiedź starego Workera).
 * Dane w nowym kształcie (albo inne niż obiekt) zwraca bez zmian — walidację i tak robi schemat.
 */
export function upgradeLegacyAnalysis(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.entities) || 'amounts' in value || 'dates' in value) {
    return value;
  }
  const { amounts, dates, ...entities } = value.entities;
  if (amounts === undefined && dates === undefined) return value;
  const { keywords, ...rest } = value;
  return { ...rest, entities, amounts, dates, keywords };
}

/** Odpowiedź AI z kompatybilnością wstecz (patrz `upgradeLegacyAnalysis`) — tylko do walidacji, nie dla modelu. */
export const aiAnalysisResponseSchema = z.preprocess(upgradeLegacyAnalysis, aiAnalysisSchema);
/** Pełny wynik z kompatybilnością wstecz — do odczytu historii. */
export const storedAnalysisResultSchema = z.preprocess(upgradeLegacyAnalysis, analysisResultSchema);

/** Łączy odpowiedź AI z faktami znanymi frontendowi. Kolejność kluczy zgodna z briefem. */
export function buildAnalysisResult(
  ai: AiAnalysis,
  file: { fileName: string; pages: number },
): AnalysisResult {
  return analysisResultSchema.parse({
    document: { fileName: file.fileName, pages: file.pages, ...ai.document },
    summary: ai.summary,
    keyPoints: ai.keyPoints,
    entities: ai.entities,
    amounts: ai.amounts,
    dates: ai.dates,
    keywords: ai.keywords,
  });
}
