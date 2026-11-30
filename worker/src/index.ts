import { corsHeaders, isOriginAllowed, parseAllowedOrigins } from './cors';
import type { WorkerEnv } from './env';
import { generateAnalysis, parseThinkingLevel, type GenerateResult } from './gemini';
import { ApiError, errorResponse, jsonResponse } from './http';
import { readAnalyzeRequest } from './request';

const ANALYZE_PATH = '/api/analyze';
const HEALTH_PATH = '/health';
/** DoD: wynik w < 30 s. Zostawiamy zapas na odczyt PDF i transfer. */
const AI_TIMEOUT_MS = 25_000;
const DEFAULT_MAX_TEXT_CHARS = 120_000;

export interface Dependencies {
  fetchFn: typeof fetch;
}

function parseModels(value: string): string[] {
  return value
    .split(',')
    .map((model) => model.trim())
    .filter((model) => model.length > 0);
}

function parseMaxTextChars(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_TEXT_CHARS;
}

async function handleAnalyze(
  request: Request,
  env: WorkerEnv,
  deps: Dependencies,
): Promise<GenerateResult> {
  // Klucz limitu: IP klienta (nagłówek ustawiany przez Cloudflare, nie do podrobienia przez klienta).
  const clientIp = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { success } = await env.RATE_LIMITER.limit({ key: clientIp });
  if (!success) {
    throw new ApiError(429, 'RATE_LIMITED', 'Zbyt wiele żądań. Spróbuj ponownie za minutę.');
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('GEMINI_API_KEY is not configured');
    throw new ApiError(500, 'SERVER_MISCONFIGURED', 'Serwer nie jest poprawnie skonfigurowany.');
  }

  const models = parseModels(env.GEMINI_MODELS);
  if (models.length === 0) {
    console.error('GEMINI_MODELS is empty');
    throw new ApiError(500, 'SERVER_MISCONFIGURED', 'Serwer nie jest poprawnie skonfigurowany.');
  }

  const { text } = await readAnalyzeRequest(request, parseMaxTextChars(env.MAX_TEXT_CHARS));
  return generateAnalysis({
    apiKey,
    models,
    text,
    fetchFn: deps.fetchFn,
    timeoutMs: AI_TIMEOUT_MS,
    thinkingLevel: parseThinkingLevel(env.GEMINI_THINKING_LEVEL),
  });
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  deps: Dependencies,
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const cors = isOriginAllowed(origin, allowedOrigins) ? corsHeaders(origin) : {};

  try {
    if (url.pathname === HEALTH_PATH && request.method === 'GET') {
      return jsonResponse({ status: 'ok' }, 200, cors);
    }

    if (url.pathname !== ANALYZE_PATH) {
      throw new ApiError(404, 'NOT_FOUND', 'Nie znaleziono zasobu.');
    }

    // Żądania spoza dozwolonych originów (także bez nagłówka Origin, np. curl) są odrzucane.
    // Origin da się podrobić poza przeglądarką — dlatego dodatkowo działa rate limiting.
    if (!isOriginAllowed(origin, allowedOrigins)) {
      throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Niedozwolone źródło żądania.');
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== 'POST') {
      throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Niedozwolona metoda HTTP.');
    }

    // Nagłówki CORS muszą być także na odpowiedzi 200 — inaczej przeglądarka ją zablokuje.
    return jsonResponse(await handleAnalyze(request, env, deps), 200, cors);
  } catch (error) {
    if (error instanceof ApiError) {
      const headers = new Headers(cors);
      if (error.status === 405) headers.set('Allow', 'POST, OPTIONS');
      return errorResponse(error, headers);
    }
    console.error('Unexpected error', error instanceof Error ? error.name : typeof error);
    return errorResponse(
      new ApiError(500, 'INTERNAL_ERROR', 'Wystąpił nieoczekiwany błąd serwera.'),
      cors,
    );
  }
}

export default {
  fetch(request, env) {
    // Wrapper zamiast przekazania `fetch` wprost — unika „Illegal invocation” w runtime Workers.
    return handleRequest(request, env, { fetchFn: (input, init) => fetch(input, init) });
  },
} satisfies ExportedHandler<WorkerEnv>;
