import { describe, expect, it, vi } from 'vitest';
import type { AnalysisResponse } from '../api/client';
import { analysisResultSchema, type AiAnalysis } from './analysisSchema';
import { analyzeDocument, type AnalysisStage } from './analyzeDocument';
import { jsonFileName } from './download';
import { AppError } from './errors';

const AI: AiAnalysis = {
  document: { language: 'pl', type: 'umowa', title: 'Umowa', date: '2026-03-12' },
  summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
  keyPoints: ['a', 'b', 'c'],
  entities: { organizations: ['Firma sp. z o.o.'], people: [], amounts: [], dates: [] },
  keywords: ['umowa'],
};

const pdfFile = () => new File(['%PDF-1.7 ...'], 'umowa.pdf', { type: 'application/pdf' });
const PAGE = 'Umowa serwisowa zawarta pomiędzy stronami w Gdańsku.';

function deps(pages: string[] = [PAGE, PAGE]) {
  const stages: AnalysisStage[] = [];
  const request = vi.fn(
    (_text: string, options: { onRetry?: () => void }): Promise<AnalysisResponse> => {
      options.onRetry?.();
      return Promise.resolve({ analysis: AI, model: 'gemini-test', attempts: 2 });
    },
  );
  return {
    stages,
    request,
    value: {
      extract: () => Promise.resolve({ pages, pageCount: pages.length }),
      request,
      apiUrl: 'https://api.example.test',
      onStage: (stage: AnalysisStage) => stages.push(stage),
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
    expect(stages).toEqual(['reading', 'analyzing', 'retrying']);
  });

  it('PDF bez warstwy tekstowej → PDF_NO_TEXT, bez wywołania API', async () => {
    const { value, request } = deps([' ', '\n']);
    const error = await analyzeDocument(pdfFile(), value).catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe('PDF_NO_TEXT');
    expect(request).not.toHaveBeenCalled();
  });

  it('plik spoza walidacji (np. .png) → błąd przed odczytem', async () => {
    const { value, request } = deps();
    const png = new File(['x'], 'zdjecie.png', { type: 'image/png' });
    const error = await analyzeDocument(png, value).catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe('FILE_TYPE');
    expect(request).not.toHaveBeenCalled();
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
