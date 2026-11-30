import { z } from 'zod';
import {
  documentPartSchema,
  mergeRequestSchema,
  type DocumentPart,
  type MergeRequest,
} from '../../src/lib/analysisSchema';
import { ApiError } from './http';

/**
 * Limit surowego body. Tekst MAX_TEXT_CHARS znaków to w UTF-8 maks. 4 bajty/znak
 * plus escapowanie JSON — 1 MB to bezpieczny górny limit dla 120 tys. znaków.
 */
export const MAX_BODY_BYTES = 1_000_000;

const analyzeRequestSchema = z.object({
  text: z.string().trim().min(1),
  part: documentPartSchema.optional(),
});

export interface AnalyzeRequest {
  text: string;
  part?: DocumentPart;
}

/**
 * Wymuszanie limitów po stronie backendu (CLAUDE.md §5.3) — frontend da się obejść (np. curl),
 * więc Worker niezależnie sprawdza typ treści i rozmiar body, zanim cokolwiek sparsuje.
 */
async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Żądanie musi mieć typ application/json.');
  }

  const declaredLength = Number(request.headers.get('Content-Length') ?? '0');
  if (declaredLength > MAX_BODY_BYTES) {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Przesłane dane są zbyt duże.');
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Przesłane dane są zbyt duże.');
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError(400, 'INVALID_REQUEST', 'Nieprawidłowy format żądania (oczekiwano JSON).');
  }
}

export async function readAnalyzeRequest(
  request: Request,
  maxTextChars: number,
): Promise<AnalyzeRequest> {
  const parsed = analyzeRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Żądanie musi zawierać niepusty tekst dokumentu.');
  }

  if (parsed.data.text.length > maxTextChars) {
    throw new ApiError(
      413,
      'TEXT_TOO_LONG',
      `Dokument jest zbyt długi (limit: ${String(maxTextChars)} znaków tekstu).`,
    );
  }

  return parsed.data;
}

/** F-08: żądanie połączenia wyników fragmentów (2–4 cząstkowe podsumowania z limitami długości). */
export async function readMergeRequest(request: Request): Promise<MergeRequest> {
  const parsed = mergeRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Nieprawidłowe dane do połączenia wyników.');
  }
  return parsed.data;
}
