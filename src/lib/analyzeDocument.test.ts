import { describe, expect, it, vi } from 'vitest';
import type { AnalysisResponse, ValidatedResponse } from '../api/client';
import {
  analysisResultSchema,
  type AiAnalysis,
  type DocumentPart,
  type MergeRequest,
  type MergeResult,
  type ScanRequest,
  MAX_SCAN_PAGES,
} from './analysisSchema';
import { analyzeDocument, type AnalysisProgress, type AnalysisStage } from './analyzeDocument';
import { jsonFileName } from './download';
import type { RenderedScan } from './pdfText';
import { AppError } from './errors';

const AI: AiAnalysis = {
  document: { language: 'pl', type: 'umowa', title: 'Umowa', date: '2026-03-12' },
  summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
  keyPoints: ['a', 'b', 'c'],
  entities: { organizations: ['Firma sp. z o.o.'], people: [] },
  amounts: [],
  dates: [],
  keywords: ['umowa'],
};

const pdfFile = () => new File(['%PDF-1.7 ...'], 'umowa.pdf', { type: 'application/pdf' });
const PAGE = 'Umowa serwisowa zawarta pomiędzy stronami w Gdańsku.';

const MERGED: MergeResult = {
  summary: 'Połączone pierwsze. Połączone drugie. Połączone trzecie.',
  keyPoints: ['x', 'y', 'z'],
};

function deps(pages: string[] = [PAGE, PAGE], chunkChars?: number) {
  const stages: AnalysisStage[] = [];
  const progress: AnalysisProgress[] = [];
  const request = vi.fn(
    (
      _text: string,
      options: { onRetry?: () => void; part?: DocumentPart },
    ): Promise<AnalysisResponse> => {
      if (!options.part) options.onRetry?.();
      const title = options.part ? `Część ${String(options.part.index)}` : 'Umowa';
      return Promise.resolve({
        analysis: { ...AI, document: { ...AI.document, title } },
        model: 'gemini-test',
        attempts: 1,
      });
    },
  );
  const merge = vi.fn<(request: MergeRequest) => Promise<ValidatedResponse<MergeResult>>>(() =>
    Promise.resolve({ analysis: MERGED, model: 'gemini-merge', attempts: 1 }),
  );
  const scanPages = Math.min(pages.length, MAX_SCAN_PAGES);
  const renderScan = vi.fn<(data: ArrayBuffer, maxPages: number) => Promise<RenderedScan>>(() =>
    Promise.resolve({
      images: Array.from({ length: scanPages }, () => ({
        mimeType: 'image/jpeg' as const,
        data: '/9j/abc',
      })),
      pageCount: pages.length,
    }),
  );
  const requestScan = vi.fn<(request: ScanRequest) => Promise<AnalysisResponse>>(() =>
    Promise.resolve({
      analysis: { ...AI, document: { ...AI.document, type: 'faktura' } },
      model: 'gemini-scan',
      attempts: 1,
    }),
  );
  return {
    stages,
    progress,
    request,
    merge,
    renderScan,
    requestScan,
    value: {
      extract: () => Promise.resolve({ pages, pageCount: pages.length }),
      request,
      merge,
      renderScan,
      requestScan,
      apiUrl: 'https://api.example.test',
      chunkChars,
      onStage: (stage: AnalysisStage) => stages.push(stage),
      onProgress: (next: AnalysisProgress) => progress.push(next),
    },
  };
}

describe('analyzeDocument — pełny przepływ', () => {
  it('składa wynik zgodny z pełnym schematem: fileName i pages z frontendu', async () => {
    const { value, stages } = deps();
    const outcome = await analyzeDocument(pdfFile(), value);

    expect(analysisResultSchema.safeParse(outcome.result).success).toBe(true);
    expect(outcome.result.document.fileName).toBe('umowa.pdf');
    expect(outcome.result.document.pages).toBe(2);
    expect(outcome.truncated).toBe(false);
    expect(outcome.parts).toBe(1);
    expect(stages).toEqual(['reading', 'analyzing', 'retrying']);
  });

  it('PDF z tekstem nie uruchamia ścieżki OCR', async () => {
    const { value, renderScan, requestScan } = deps();
    const outcome = await analyzeDocument(pdfFile(), value);
    expect(outcome.ocr).toBe(false);
    expect(renderScan).not.toHaveBeenCalled();
    expect(requestScan).not.toHaveBeenCalled();
  });

  it('plik spoza walidacji (np. .png) → błąd przed odczytem', async () => {
    const { value, request } = deps();
    const png = new File(['x'], 'zdjecie.png', { type: 'image/png' });
    const error = await analyzeDocument(png, value).catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe('FILE_TYPE');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('analyzeDocument — długi dokument w częściach (F-08)', () => {
  const pages = Array.from({ length: 6 }, (_, i) => `Strona ${String(i + 1)}. ${PAGE}`);

  it('dzieli tekst, analizuje każdą część z numerem i łączy wyniki', async () => {
    const { value, request, merge, stages, progress } = deps(pages, 130);
    const outcome = await analyzeDocument(pdfFile(), value);

    expect(outcome.parts).toBe(3);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls.map(([, options]) => options.part)).toEqual([
      { index: 1, total: 3 },
      { index: 2, total: 3 },
      { index: 3, total: 3 },
    ]);
    expect(merge).toHaveBeenCalledTimes(1);
    expect(merge.mock.calls[0]?.[0]).toMatchObject({ language: 'pl' });
    expect(merge.mock.calls[0]?.[0].partials).toHaveLength(3);

    // Wynik: podsumowanie z łączenia, tytuł z pierwszej części, pełny schemat z §4.
    expect(outcome.result.summary).toBe(MERGED.summary);
    expect(outcome.result.document.title).toBe('Część 1');
    expect(outcome.result.document.pages).toBe(6);
    expect(analysisResultSchema.safeParse(outcome.result).success).toBe(true);
    expect(outcome.model).toBe('gemini-merge');

    expect(stages).toEqual(['reading', 'analyzing', 'merging']);
    expect(progress.at(0)).toEqual({ completed: 0, total: 3 });
    expect(progress.at(-1)).toEqual({ completed: 3, total: 3 });
  });

  it('błąd jednej części przerywa analizę bez wywołania łączenia', async () => {
    const { value, request, merge } = deps(pages, 130);
    request.mockImplementationOnce(() =>
      Promise.reject(new AppError('RATE_LIMITED', 'Zbyt wiele żądań.', true)),
    );
    const error = await analyzeDocument(pdfFile(), value).catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe('RATE_LIMITED');
    expect(merge).not.toHaveBeenCalled();
  });

  it('krótki dokument nie wywołuje łączenia', async () => {
    const { value, merge } = deps([PAGE]);
    await analyzeDocument(pdfFile(), value);
    expect(merge).not.toHaveBeenCalled();
  });
});

describe('jsonFileName', () => {
  it.each([
    ['umowa.pdf', 'umowa-analiza.json'],
    ['Umowa 14/2026.PDF', 'Umowa 14_2026-analiza.json'],
    ['a:b*c?.pdf', 'a_b_c_-analiza.json'],
    ['.pdf', 'dokument-analiza.json'],
  ])('%s → %s', (input, expected) => {
    expect(jsonFileName(input)).toBe(expected);
  });
});

describe('analyzeDocument — skan bez warstwy tekstowej (F-10)', () => {
  it('brak tekstu → obrazy stron do /api/analyze-scan, wynik oznaczony jako OCR', async () => {
    const { value, request, renderScan, requestScan, stages } = deps([' ', '\n', '']);
    const outcome = await analyzeDocument(pdfFile(), value);

    expect(request).not.toHaveBeenCalled();
    expect(renderScan).toHaveBeenCalledWith(expect.any(ArrayBuffer), MAX_SCAN_PAGES);
    expect(requestScan.mock.calls[0]?.[0].images).toHaveLength(3);
    expect(outcome).toMatchObject({
      ocr: true,
      truncated: false,
      analyzedPages: 3,
      model: 'gemini-scan',
    });
    expect(outcome.result.document).toMatchObject({
      fileName: 'umowa.pdf',
      pages: 3,
      type: 'faktura',
    });
    expect(analysisResultSchema.safeParse(outcome.result).success).toBe(true);
    expect(stages).toEqual(['reading', 'rendering', 'analyzing']);
  });

  it('skan dłuższy niż limit stron → analiza pierwszych stron z informacją o przycięciu', async () => {
    const { value } = deps(Array.from({ length: 9 }, () => ''));
    const outcome = await analyzeDocument(pdfFile(), value);
    expect(outcome).toMatchObject({ ocr: true, truncated: true, analyzedPages: MAX_SCAN_PAGES });
    expect(outcome.result.document.pages).toBe(9);
  });

  it('błąd odczytu skanu trafia do użytkownika', async () => {
    const { value, requestScan } = deps(['']);
    requestScan.mockImplementationOnce(() =>
      Promise.reject(new AppError('AI_QUOTA', 'Wyczerpano limit.', true)),
    );
    const error = await analyzeDocument(pdfFile(), value).catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe('AI_QUOTA');
  });
});
