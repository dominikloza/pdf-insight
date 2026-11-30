import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerEnv } from './env';
import type { ErrorBody } from './http';
import { handleRequest } from './index';

const ORIGIN = 'https://dominikloza.github.io';
const URL_ANALYZE = 'https://api.example.workers.dev/api/analyze';

const AI_ANALYSIS = {
  document: { language: 'pl', type: 'umowa', title: 'Umowa', date: '2026-09-01' },
  summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
  keyPoints: ['a', 'b', 'c'],
  entities: { organizations: [], people: [], amounts: [], dates: [] },
  keywords: [],
};

function geminiOk(payload: unknown = AI_ANALYSIS): Response {
  return Response.json({
    candidates: [
      {
        content: { parts: [{ text: JSON.stringify(payload) }] },
        finishReason: 'STOP',
      },
    ],
  });
}

let rateLimitSuccess: boolean;
let env: WorkerEnv;
const fetchFn = vi.fn<typeof fetch>();

beforeEach(() => {
  rateLimitSuccess = true;
  fetchFn.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  env = {
    GEMINI_API_KEY: 'test-key',
    ALLOWED_ORIGINS: `${ORIGIN},http://localhost:5173`,
    GEMINI_MODELS: 'model-a,model-b',
    MAX_TEXT_CHARS: '1000',
    RATE_LIMITER: { limit: () => Promise.resolve({ success: rateLimitSuccess }) },
  };
});

function analyze(
  body: unknown,
  init: { origin?: string | null; contentType?: string; method?: string } = {},
): Promise<Response> {
  const headers = new Headers({ 'Content-Type': init.contentType ?? 'application/json' });
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin !== null) headers.set('Origin', origin);
  const method = init.method ?? 'POST';
  const request = new Request(URL_ANALYZE, {
    method,
    headers,
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : null,
  });
  return handleRequest(request, env, { fetchFn });
}

async function errorCode(response: Response): Promise<string> {
  const body: ErrorBody = await response.json();
  return body.error.code;
}

describe('CORS i routing', () => {
  it('preflight z dozwolonego originu → 204 z nagłówkami CORS', async () => {
    const response = await analyze(null, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
  });

  it('obcy origin → 403 bez nagłówka Allow-Origin', async () => {
    const response = await analyze({ text: 'x' }, { origin: 'https://evil.example' });
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('brak nagłówka Origin (np. curl) → 403', async () => {
    const response = await analyze({ text: 'x' }, { origin: null });
    expect(response.status).toBe(403);
  });

  it('nieznana ścieżka → 404, zła metoda → 405 z Allow', async () => {
    const notFound = await handleRequest(new Request('https://api.example/x'), env, { fetchFn });
    expect(notFound.status).toBe(404);

    const wrongMethod = await analyze(null, { method: 'GET' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('POST, OPTIONS');
  });

  it('GET /health → 200', async () => {
    const response = await handleRequest(new Request('https://api.example/health'), env, {
      fetchFn,
    });
    expect(response.status).toBe(200);
  });
});

describe('limity i walidacja żądania', () => {
  it('przekroczony rate limit → 429 RATE_LIMITED, bez wywołania AI', async () => {
    rateLimitSuccess = false;
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(429);
    expect(await errorCode(response)).toBe('RATE_LIMITED');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('zły Content-Type → 415', async () => {
    const response = await analyze('text', { contentType: 'text/plain' });
    expect(response.status).toBe(415);
  });

  it('niepoprawny JSON → 400', async () => {
    const response = await analyze('{nie json');
    expect(response.status).toBe(400);
  });

  it.each([{}, { text: '' }, { text: '   ' }, { text: 123 }])('body %j → 400', async (body) => {
    const response = await analyze(body);
    expect(response.status).toBe(400);
  });

  it('tekst dłuższy niż MAX_TEXT_CHARS → 413 TEXT_TOO_LONG', async () => {
    const response = await analyze({ text: 'a'.repeat(1001) });
    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe('TEXT_TOO_LONG');
  });

  it('brak klucza API → 500 SERVER_MISCONFIGURED (bez szczegółów w odpowiedzi)', async () => {
    delete env.GEMINI_API_KEY;
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(500);
    expect(await errorCode(response)).toBe('SERVER_MISCONFIGURED');
  });
});

describe('wywołanie Gemini', () => {
  it('sukces → 200 z analizą, CORS i poprawnym żądaniem do Gemini', async () => {
    fetchFn.mockResolvedValueOnce(geminiOk());
    const response = await analyze({ text: 'Treść umowy' });

    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(await response.json()).toEqual({ analysis: AI_ANALYSIS, model: 'model-a' });

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/model-a:generateContent',
    );
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('test-key');
    expect(typeof init?.body).toBe('string');
    const sent = JSON.parse(init?.body as string) as {
      contents: { parts: { text: string }[] }[];
      generationConfig: { responseMimeType: string; responseJsonSchema: unknown };
    };
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
    expect(sent.generationConfig.responseJsonSchema).toBeDefined();
    expect(sent.contents[0]?.parts[0]?.text).toContain('<document_content>\nTreść umowy\n');
  });

  it('GEMINI_THINKING_LEVEL trafia do thinkingConfig (z większym limitem wyjścia)', async () => {
    env.GEMINI_THINKING_LEVEL = 'medium';
    fetchFn.mockResolvedValueOnce(geminiOk());
    await analyze({ text: 'x' });
    const sent = JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string) as {
      generationConfig: { thinkingConfig?: { thinkingLevel: string }; maxOutputTokens: number };
    };
    expect(sent.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'MEDIUM' });
    expect(sent.generationConfig.maxOutputTokens).toBe(16384);
  });

  it('nieznany lub pusty GEMINI_THINKING_LEVEL → brak thinkingConfig', async () => {
    env.GEMINI_THINKING_LEVEL = 'turbo';
    fetchFn.mockResolvedValueOnce(geminiOk());
    await analyze({ text: 'x' });
    const sent = JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string) as {
      generationConfig: Record<string, unknown>;
    };
    expect(sent.generationConfig).not.toHaveProperty('thinkingConfig');
  });

  it('klucz API nie trafia do odpowiedzi dla klienta', async () => {
    fetchFn.mockResolvedValueOnce(geminiOk());
    const response = await analyze({ text: 'x' });
    expect(await response.text()).not.toContain('test-key');
  });

  it('429 z pierwszego modelu → próba kolejnego modelu', async () => {
    fetchFn.mockResolvedValueOnce(new Response('quota', { status: 429 }));
    fetchFn.mockResolvedValueOnce(geminiOk());
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(200);
    expect((await response.json<{ model: string }>()).model).toBe('model-b');
  });

  it('429 ze wszystkich modeli → 429 AI_QUOTA_EXCEEDED', async () => {
    fetchFn.mockResolvedValue(new Response('quota', { status: 429 }));
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(429);
    expect(await errorCode(response)).toBe('AI_QUOTA_EXCEEDED');
  });

  it('400 od Gemini (błąd żądania) → 502 bez próby kolejnego modelu', async () => {
    fetchFn.mockResolvedValue(new Response('bad', { status: 400 }));
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(502);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('odpowiedź, która nie jest JSON-em → 502 AI_INVALID_OUTPUT', async () => {
    fetchFn.mockResolvedValueOnce(
      Response.json({ candidates: [{ content: { parts: [{ text: '{"summary": "ucięte' }] } }] }),
    );
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(502);
    expect(await errorCode(response)).toBe('AI_INVALID_OUTPUT');
  });

  it('pomija części „thought” przy składaniu odpowiedzi', async () => {
    fetchFn.mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              parts: [{ text: 'myślę...', thought: true }, { text: JSON.stringify(AI_ANALYSIS) }],
            },
          },
        ],
      }),
    );
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(200);
  });

  it('blokada filtra bezpieczeństwa → 422 AI_BLOCKED', async () => {
    fetchFn.mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason: 'SAFETY' } }));
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(422);
    expect(await errorCode(response)).toBe('AI_BLOCKED');
  });

  it('timeout → 504 AI_TIMEOUT', async () => {
    fetchFn.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    const response = await analyze({ text: 'x' });
    expect(response.status).toBe(504);
    expect(await errorCode(response)).toBe('AI_TIMEOUT');
  });
});
