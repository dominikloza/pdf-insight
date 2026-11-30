import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiAnalysis } from '../lib/analysisSchema';
import { AppError } from '../lib/errors';
import { requestAnalysis, requestMerge } from './client';
import { resolveApiUrl } from './config';

const VALID: AiAnalysis = {
  document: { language: 'pl', type: 'umowa', title: 'Umowa', date: '2026-03-12' },
  summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
  keyPoints: ['a', 'b', 'c'],
  entities: { organizations: [], people: [] },
  amounts: [],
  dates: [],
  keywords: [],
};

/** Odpowiedź przechodzi JSON, ale nie przechodzi Zod (1 zdanie, zły typ dokumentu). */
const INVALID = {
  ...VALID,
  summary: 'Jedno zdanie.',
  document: { ...VALID.document, type: 'list' },
};

const ok = (analysis: unknown) => Response.json({ analysis, model: 'gemini-test' });
const workerError = (status: number, code: string, message = 'Komunikat z serwera.') =>
  Response.json({ error: { code, message } }, { status });

const fetchFn = vi.fn<typeof fetch>();
const options = () => ({ apiUrl: 'https://api.example.test', fetchFn });

beforeEach(() => {
  fetchFn.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

async function expectAppError(promise: Promise<unknown>, code: string): Promise<AppError> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

describe('requestAnalysis — walidacja Zod i automatyczny retry (brief, sekcja 04)', () => {
  it('poprawna odpowiedź → wynik po 1 próbie', async () => {
    fetchFn.mockResolvedValueOnce(ok(VALID));
    const result = await requestAnalysis('tekst', options());
    expect(result).toEqual({ analysis: VALID, model: 'gemini-test', attempts: 1 });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example.test/api/analyze');
    expect(init?.body).toBe(JSON.stringify({ text: 'tekst' }));
  });

  it('odpowiedź Workera w starym kształcie (amounts/dates w entities) → przyjęta bez retry', async () => {
    const { amounts, dates, entities, ...rest } = VALID;
    fetchFn.mockResolvedValueOnce(ok({ ...rest, entities: { ...entities, amounts, dates } }));
    const result = await requestAnalysis('tekst', options());
    expect(result).toEqual({ analysis: VALID, model: 'gemini-test', attempts: 1 });
  });

  it('niepoprawna odpowiedź → 1 automatyczny retry → sukces', async () => {
    const onRetry = vi.fn();
    fetchFn.mockResolvedValueOnce(ok(INVALID)).mockResolvedValueOnce(ok(VALID));
    const result = await requestAnalysis('tekst', { ...options(), onRetry });
    expect(result.attempts).toBe(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('2× niepoprawna odpowiedź → błąd dla użytkownika (bez trzeciej próby)', async () => {
    fetchFn.mockResolvedValue(ok(INVALID));
    const error = await expectAppError(requestAnalysis('tekst', options()), 'AI_INVALID');
    expect(error.retryable).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('AI_INVALID_OUTPUT z Workera (niepoprawny JSON) też uruchamia retry', async () => {
    fetchFn
      .mockResolvedValueOnce(workerError(502, 'AI_INVALID_OUTPUT'))
      .mockResolvedValueOnce(ok(VALID));
    const result = await requestAnalysis('tekst', options());
    expect(result.attempts).toBe(2);
  });

  it('odpowiedź 200 bez pola analysis → retry', async () => {
    fetchFn.mockResolvedValueOnce(Response.json({ foo: 1 })).mockResolvedValueOnce(ok(VALID));
    expect((await requestAnalysis('tekst', options())).attempts).toBe(2);
  });
});

describe('requestAnalysis — błędy bez automatycznego retry', () => {
  it.each([
    [429, 'RATE_LIMITED', 'RATE_LIMITED'],
    [429, 'AI_QUOTA_EXCEEDED', 'AI_QUOTA'],
    [504, 'AI_TIMEOUT', 'TIMEOUT'],
    [422, 'AI_BLOCKED', 'AI_BLOCKED'],
    [413, 'TEXT_TOO_LONG', 'TEXT_TOO_LONG'],
  ])('HTTP %i %s → %s, komunikat z Workera', async (status, code, expected) => {
    fetchFn.mockResolvedValueOnce(workerError(status, code, 'Polski komunikat.'));
    const error = await expectAppError(requestAnalysis('tekst', options()), expected);
    expect(error.message).toBe('Polski komunikat.');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('odpowiedź spoza kontraktu (np. strona HTML Cloudflare) → ogólny błąd serwera', async () => {
    fetchFn.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    await expectAppError(requestAnalysis('tekst', options()), 'SERVER');
  });

  it('brak sieci → NETWORK', async () => {
    fetchFn.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expectAppError(requestAnalysis('tekst', options()), 'NETWORK');
  });

  it('anulowanie przez użytkownika → ABORTED', async () => {
    const controller = new AbortController();
    controller.abort();
    fetchFn.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    await expectAppError(
      requestAnalysis('tekst', { ...options(), signal: controller.signal }),
      'ABORTED',
    );
  });
});

describe('resolveApiUrl (CLAUDE.md §3: adres tylko z VITE_API_URL)', () => {
  it('usuwa końcowe ukośniki', () => {
    expect(resolveApiUrl(' https://api.example.test/ ')).toBe('https://api.example.test');
  });

  it.each([undefined, '', '   ', 'api.example.test'])('odrzuca %j błędem konfiguracji', (raw) => {
    expect(() => resolveApiUrl(raw)).toThrow(AppError);
  });
});

describe('F-08: części i łączenie wyników', () => {
  it('requestAnalysis z `part` wysyła numer części', async () => {
    fetchFn.mockResolvedValueOnce(ok(VALID));
    await requestAnalysis('fragment', { ...options(), part: { index: 2, total: 3 } });
    expect(fetchFn.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ text: 'fragment', part: { index: 2, total: 3 } }),
    );
  });

  it('requestMerge: /api/merge, walidacja schematu łączenia i 1 retry', async () => {
    const merged = { summary: VALID.summary, keyPoints: VALID.keyPoints };
    fetchFn
      .mockResolvedValueOnce(ok({ summary: 'Za krótko.', keyPoints: ['a'] }))
      .mockResolvedValueOnce(ok(merged));
    const request = {
      language: 'pl' as const,
      partials: [
        { summary: 'A.', keyPoints: [] },
        { summary: 'B.', keyPoints: [] },
      ],
    };
    const result = await requestMerge(request, options());
    expect(result).toEqual({ analysis: merged, model: 'gemini-test', attempts: 2 });
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://api.example.test/api/merge');
  });
});
