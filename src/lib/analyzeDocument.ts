import type { AnalysisResponse, RequestOptions } from '../api/client';
import { buildAnalysisResult, type AnalysisResult } from './analysisSchema';
import { hasMeaningfulText, limitText } from './documentText';
import { AppError } from './errors';
import { validatePdfFile } from './fileValidation';
import type { ExtractedPdf } from './pdfText';

export type AnalysisStage = 'reading' | 'analyzing' | 'retrying';

export interface AnalysisOutcome {
  result: AnalysisResult;
  model: string;
  /** Tekst przekroczył limit — przeanalizowano `analyzedPages` z `result.document.pages` stron. */
  truncated: boolean;
  analyzedPages: number;
}

export interface AnalyzeDependencies {
  extract: (data: ArrayBuffer) => Promise<ExtractedPdf>;
  request: (text: string, options: RequestOptions) => Promise<AnalysisResponse>;
  apiUrl: string;
  signal?: AbortSignal;
  onStage?: (stage: AnalysisStage) => void;
}

/**
 * Pełny przepływ (CLAUDE.md §1): walidacja → odczyt tekstu → analiza AI (+ walidacja Zod i retry)
 * → złożenie wyniku z faktami znanymi frontendowi (nazwa pliku, liczba stron).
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

  const limited = limitText(extracted.pages);
  if (!hasMeaningfulText(limited.text)) {
    throw new AppError(
      'PDF_NO_TEXT',
      'Ten PDF nie zawiera warstwy tekstowej (to prawdopodobnie skan). Wgraj dokument z tekstem, który da się zaznaczyć.',
      false,
    );
  }

  deps.onStage?.('analyzing');
  const response = await deps.request(limited.text, {
    apiUrl: deps.apiUrl,
    signal: deps.signal,
    onRetry: () => deps.onStage?.('retrying'),
  });

  return {
    result: buildAnalysisResult(response.analysis, {
      fileName: file.name,
      pages: extracted.pageCount,
    }),
    model: response.model,
    truncated: limited.truncated,
    analyzedPages: limited.analyzedPages,
  };
}
