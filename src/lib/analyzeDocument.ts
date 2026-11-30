import type { AnalysisResponse, RequestOptions, ValidatedResponse } from '../api/client';
import {
  aiAnalysisSchema,
  buildAnalysisResult,
  type AiAnalysis,
  type AnalysisResult,
  type DocumentPart,
  type MergeRequest,
  type MergeResult,
  type ScanRequest,
  MAX_SCAN_PAGES,
} from './analysisSchema';
import { mapWithConcurrency } from './concurrency';
import { hasMeaningfulText, splitIntoChunks } from './documentText';
import { AppError } from './errors';
import { validatePdfFile } from './fileValidation';
import { mergeLanguage, mergePartialAnalyses } from './mergeAnalyses';
import type { ExtractedPdf, RenderedScan } from './pdfText';

export type AnalysisStage = 'reading' | 'rendering' | 'analyzing' | 'retrying' | 'merging';

export interface AnalysisProgress {
  completed: number;
  total: number;
}

export interface AnalysisOutcome {
  result: AnalysisResult;
  model: string;
  /** Tekst przekroczył limit — przeanalizowano `analyzedPages` z `result.document.pages` stron. */
  truncated: boolean;
  analyzedPages: number;
  /** F-08: liczba fragmentów, na które podzielono dokument (1 = analiza w jednym kroku). */
  parts: number;
  /** F-10: dokument bez warstwy tekstowej — tekst odczytany przez model z obrazów stron. */
  ocr: boolean;
}

export interface AnalyzeDependencies {
  extract: (data: ArrayBuffer) => Promise<ExtractedPdf>;
  request: (
    text: string,
    options: RequestOptions & { part?: DocumentPart },
  ) => Promise<AnalysisResponse>;
  merge: (
    request: MergeRequest,
    options: RequestOptions,
  ) => Promise<ValidatedResponse<MergeResult>>;
  /** F-10: renderowanie stron skanu do obrazów i ich analiza (OCR przez model). */
  renderScan: (data: ArrayBuffer, maxPages: number) => Promise<RenderedScan>;
  requestScan: (request: ScanRequest, options: RequestOptions) => Promise<AnalysisResponse>;
  apiUrl: string;
  signal?: AbortSignal;
  onStage?: (stage: AnalysisStage) => void;
  onProgress?: (progress: AnalysisProgress) => void;
  /** Tylko do testów i podglądu dev — domyślnie CHUNK_CHARS. */
  chunkChars?: number;
}

/** Ile fragmentów analizujemy równolegle — kompromis między czasem a limitami zapytań. */
const PART_CONCURRENCY = 2;
/** Limity długości z `mergeRequestSchema` — przycinamy defensywnie, zamiast ryzykować 400 z Workera. */
const PARTIAL_SUMMARY_MAX = 4000;
const PARTIAL_POINT_MAX = 600;

async function analyzeInParts(
  chunks: readonly string[],
  deps: AnalyzeDependencies,
): Promise<{ analysis: AiAnalysis; model: string }> {
  const total = chunks.length;
  const requestOptions = {
    apiUrl: deps.apiUrl,
    signal: deps.signal,
    onRetry: () => deps.onStage?.('retrying'),
  };

  let completed = 0;
  deps.onProgress?.({ completed, total });
  const partials = await mapWithConcurrency(chunks, PART_CONCURRENCY, async (chunk, index) => {
    const response = await deps.request(chunk, {
      ...requestOptions,
      part: { index: index + 1, total },
    });
    completed += 1;
    deps.onProgress?.({ completed, total });
    return response;
  });

  const analyses = partials.map((partial) => partial.analysis);
  deps.onStage?.('merging');
  const merged = await deps.merge(
    {
      language: mergeLanguage(analyses),
      partials: analyses.map((analysis) => ({
        summary: analysis.summary.slice(0, PARTIAL_SUMMARY_MAX),
        keyPoints: analysis.keyPoints.map((point) => point.slice(0, PARTIAL_POINT_MAX)),
      })),
    },
    requestOptions,
  );

  // Wynik złożony z fragmentów przechodzi tę samą walidację co odpowiedź z jednego wywołania.
  const combined = aiAnalysisSchema.safeParse(mergePartialAnalyses(analyses, merged.analysis));
  if (!combined.success) {
    throw new AppError(
      'AI_INVALID',
      'Nie udało się połączyć wyników fragmentów dokumentu. Spróbuj ponownie.',
      true,
    );
  }
  return { analysis: combined.data, model: merged.model };
}

/**
 * Pełny przepływ (CLAUDE.md §1): walidacja → odczyt tekstu → analiza AI (+ walidacja Zod i retry)
 * → złożenie wyniku z faktami znanymi frontendowi (nazwa pliku, liczba stron).
 * F-08: długi tekst jest dzielony na fragmenty analizowane osobno, a wyniki — łączone.
 * Zależności są wstrzykiwane, więc całość da się przetestować bez pdf.js i sieci.
 */
export async function analyzeDocument(
  file: File,
  deps: AnalyzeDependencies,
): Promise<AnalysisOutcome> {
  const validationError = validatePdfFile(file);
  if (validationError) throw validationError;

  deps.onStage?.('reading');
  const extracted = await deps.extract(await file.arrayBuffer());
  deps.signal?.throwIfAborted();

  const split = splitIntoChunks(extracted.pages, deps.chunkChars);
  if (!hasMeaningfulText(split.chunks.join('\n'))) {
    return analyzeScan(file, extracted.pageCount, deps);
  }

  deps.onStage?.('analyzing');
  const { analysis, model } =
    split.chunks.length > 1
      ? await analyzeInParts(split.chunks, deps)
      : await deps.request(split.chunks[0] ?? '', {
          apiUrl: deps.apiUrl,
          signal: deps.signal,
          onRetry: () => deps.onStage?.('retrying'),
        });

  return {
    result: buildAnalysisResult(analysis, {
      fileName: file.name,
      pages: extracted.pageCount,
    }),
    model,
    truncated: split.truncated,
    analyzedPages: split.analyzedPages,
    parts: split.chunks.length,
    ocr: false,
  };
}

/**
 * F-10: PDF bez warstwy tekstowej (skan). Pierwsze MAX_SCAN_PAGES stron renderujemy w przeglądarce
 * do JPEG i wysyłamy do modelu, który odczytuje tekst z obrazów i zwraca JSON wg tego samego schematu.
 */
async function analyzeScan(
  file: File,
  pageCount: number,
  deps: AnalyzeDependencies,
): Promise<AnalysisOutcome> {
  deps.onStage?.('rendering');
  // Świeża kopia bajtów — pdf.js przekazuje bufor do swojego workera (może go „odłączyć”).
  const scan = await deps.renderScan(await file.arrayBuffer(), MAX_SCAN_PAGES);
  deps.signal?.throwIfAborted();
  if (scan.images.length === 0) {
    throw new AppError('PDF_NO_TEXT', 'Dokument nie zawiera stron do odczytania.', false);
  }

  deps.onStage?.('analyzing');
  const response = await deps.requestScan(
    { images: scan.images },
    {
      apiUrl: deps.apiUrl,
      signal: deps.signal,
      onRetry: () => deps.onStage?.('retrying'),
    },
  );

  return {
    result: buildAnalysisResult(response.analysis, { fileName: file.name, pages: pageCount }),
    model: response.model,
    truncated: pageCount > scan.images.length,
    analyzedPages: scan.images.length,
    parts: 1,
    ocr: true,
  };
}
