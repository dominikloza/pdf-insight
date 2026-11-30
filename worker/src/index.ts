import { corsHeaders, isOriginAllowed, parseAllowedOrigins } from './cors';
import type { WorkerEnv } from './env';
import {
  generateAnalysis,
  generateMerge,
  generateScanAnalysis,
  parseThinkingLevel,
  type GeminiConfig,
  type GenerateResult,
} from './gemini';
import { ApiError, errorResponse, jsonResponse } from './http';
import { readAnalyzeRequest, readMergeRequest, readScanRequest } from './request';

const ANALYZE_PATH = '/api/analyze';
/** F-08: łączenie wyników fragmentów długiego dokumentu. */
const MERGE_PATH = '/api/merge';
/** F-10: skan bez warstwy tekstowej — obrazy stron odczytywane przez model. */
const SCAN_PATH = '/api/analyze-scan';
const API_PATHS = new Set([ANALYZE_PATH, MERGE_PATH, SCAN_PATH]);
const HEALTH_PATH = '/health';
/** DoD: wynik w < 30 s. Zostawiamy zapas na odczyt PDF i transfer. */
const AI_TIMEOUT_MS = 25_000;
/** Odczyt kilku obrazów stron trwa dłużej niż analiza tekstu (F-10 jest poza ścieżką DoD < 30 s). */
const AI_SCAN_TIMEOUT_MS = 45_000;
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

/** Wspólne dla obu endpointów AI: rate limit per IP i kompletna konfiguracja serwera. */
async function prepareGemini(
  request: Request,
  env: WorkerEnv,
  deps: Dependencies,
): Promise<GeminiConfig> {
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

  return {
    apiKey,
    models,
    fetchFn: deps.fetchFn,
    timeoutMs: AI_TIMEOUT_MS,
    thinkingLevel: parseThinkingLevel(env.GEMINI_THINKING_LEVEL),
  };
}

async function handleApi(
  path: string,
  request: Request,
  env: WorkerEnv,
  deps: Dependencies,
): Promise<GenerateResult> {
  const config = await prepareGemini(request, env, deps);
  if (path === SCAN_PATH) {
    return generateScanAnalysis(
      { ...config, timeoutMs: AI_SCAN_TIMEOUT_MS },
      await readScanRequest(request),
    );
  }
  if (path === MERGE_PATH) {
    return generateMerge(config, await readMergeRequest(request));
  }
  const input = await readAnalyzeRequest(request, parseMaxTextChars(env.MAX_TEXT_CHARS));
  return generateAnalysis(config, input);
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

    if (!API_PATHS.has(url.pathname)) {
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
    return jsonResponse(await handleApi(url.pathname, request, env, deps), 200, cors);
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
