import { z } from 'zod';
import {
  aiAnalysisResponseSchema,
  mergeResultSchema,
  type AiAnalysis,
  type DocumentPart,
  type MergeRequest,
  type MergeResult,
  type ScanRequest,
} from '../lib/analysisSchema';
import { AppError, type AppErrorCode } from '../lib/errors';

/** Worker kończy wywołanie AI po 25 s; dajemy zapas na transfer i ewentualny fallback modelu. */
const CLIENT_TIMEOUT_MS = 45_000;
/** F-10: Worker daje modelowi 45 s na odczyt obrazów stron. */
const CLIENT_SCAN_TIMEOUT_MS = 60_000;
/** CLAUDE.md §4: po nieudanej walidacji Zod dokładnie 1 automatyczna ponowna próba. */
const MAX_ATTEMPTS = 2;

const successBodySchema = z.object({ analysis: z.unknown(), model: z.string() });
const errorBodySchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

interface WorkerErrorMapping {
  code: AppErrorCode;
  retryable: boolean;
}

const WORKER_ERRORS: Record<string, WorkerErrorMapping> = {
  RATE_LIMITED: { code: 'RATE_LIMITED', retryable: true },
  AI_QUOTA_EXCEEDED: { code: 'AI_QUOTA', retryable: true },
  AI_TIMEOUT: { code: 'TIMEOUT', retryable: true },
  AI_BLOCKED: { code: 'AI_BLOCKED', retryable: false },
  AI_INVALID_OUTPUT: { code: 'AI_INVALID', retryable: true },
  TEXT_TOO_LONG: { code: 'TEXT_TOO_LONG', retryable: false },
  PAYLOAD_TOO_LARGE: { code: 'TEXT_TOO_LONG', retryable: false },
};

export interface ValidatedResponse<T> {
  analysis: T;
  model: string;
  attempts: number;
}

export type AnalysisResponse = ValidatedResponse<AiAnalysis>;

export interface RequestOptions {
  apiUrl: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  /** Wywoływane przed automatyczną ponowną próbą — UI pokazuje wtedy „Ponawiam…”. */
  onRetry?: () => void;
  /** Nadpisanie limitu czasu jednego żądania (domyślnie CLIENT_TIMEOUT_MS). */
  timeoutMs?: number;
}

interface RawAnalysis {
  analysis: unknown;
  model: string;
}

/** Zwraca `null`, gdy odpowiedź AI jest niepoprawna i kwalifikuje się do automatycznej ponownej próby. */
async function callApi(
  path: string,
  payload: unknown,
  options: RequestOptions,
): Promise<RawAnalysis | null> {
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const timeout = AbortSignal.timeout(options.timeoutMs ?? CLIENT_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetchFn(`${options.apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch {
    if (options.signal?.aborted) throw new AppError('ABORTED', 'Analiza została anulowana.', true);
    if (timeout.aborted) {
      throw new AppError(
        'TIMEOUT',
        'Serwer analizy nie odpowiedział na czas. Spróbuj ponownie.',
        true,
      );
    }
    throw new AppError(
      'NETWORK',
      'Nie udało się połączyć z serwerem analizy. Sprawdź połączenie z internetem.',
      true,
    );
  }

  const body: unknown = await response.json().catch(() => null);

  if (response.ok) {
    const parsed = successBodySchema.safeParse(body);
    // Brak pola `analysis` traktujemy jak niepoprawną odpowiedź AI — kwalifikuje się do retry.
    return parsed.success ? parsed.data : null;
  }

  const workerError = errorBodySchema.safeParse(body);
  const mapping = workerError.success ? WORKER_ERRORS[workerError.data.error.code] : undefined;
  if (mapping?.code === 'AI_INVALID') return null;
  if (mapping && workerError.success) {
    throw new AppError(mapping.code, workerError.data.error.message, mapping.retryable);
  }
  throw new AppError(
    'SERVER',
    workerError.success
      ? workerError.data.error.message
      : 'Serwer analizy zwrócił błąd. Spróbuj ponownie za chwilę.',
    true,
  );
}

/**
 * Wysyła żądanie do Workera i waliduje odpowiedź Zodem (F-04). Jeśli odpowiedź nie przejdzie walidacji
 * (albo Worker zgłosi niepoprawny JSON od modelu), wykonuje 1 automatyczną ponowną próbę,
 * a dopiero potem zgłasza błąd użytkownikowi (CLAUDE.md §4).
 */
async function postValidated<T>(
  path: string,
  payload: unknown,
  schema: z.ZodType<T>,
  options: RequestOptions,
): Promise<ValidatedResponse<T>> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 1) options.onRetry?.();

    const raw = await callApi(path, payload, options);
    const parsed = schema.safeParse(raw?.analysis);
    if (raw && parsed.success) {
      return { analysis: parsed.data, model: raw.model, attempts: attempt };
    }
    if (import.meta.env.DEV) {
      console.warn(
        `Próba ${String(attempt)}: odpowiedź AI nie przeszła walidacji`,
        parsed.error?.issues,
      );
    }
  }

  throw new AppError(
    'AI_INVALID',
    'Model AI dwukrotnie zwrócił dane niezgodne ze schematem. Spróbuj ponownie.',
    true,
  );
}

/** Analiza całego dokumentu albo jego fragmentu (F-08: `part`). */
export function requestAnalysis(
  text: string,
  options: RequestOptions & { part?: DocumentPart },
): Promise<AnalysisResponse> {
  const payload = options.part ? { text, part: options.part } : { text };
  return postValidated('/api/analyze', payload, aiAnalysisResponseSchema, options);
}

/** F-08: połączenie cząstkowych podsumowań w jedno — ta sama walidacja Zod i automatyczny retry. */
export function requestMerge(
  request: MergeRequest,
  options: RequestOptions,
): Promise<ValidatedResponse<MergeResult>> {
  return postValidated('/api/merge', request, mergeResultSchema, options);
}

/**
 * F-10: skan bez warstwy tekstowej — obrazy stron do odczytu przez model. Odpowiedź ma ten sam schemat
 * co analiza tekstu, więc przechodzi tę samą walidację Zod i automatyczny retry.
 */
export function requestScan(
  request: ScanRequest,
  options: RequestOptions,
): Promise<AnalysisResponse> {
  return postValidated('/api/analyze-scan', request, aiAnalysisResponseSchema, {
    timeoutMs: CLIENT_SCAN_TIMEOUT_MS,
    ...options,
  });
}
