import { z } from 'zod';
import {
  MAX_SCAN_PAGES,
  SCAN_IMAGE_MAX_CHARS,
  documentPartSchema,
  mergeRequestSchema,
  scanRequestSchema,
  type DocumentPart,
  type MergeRequest,
  type ScanRequest,
} from '../../src/lib/analysisSchema';
import { ApiError } from './http';

/**
 * Limit surowego body. Tekst MAX_TEXT_CHARS znaków to w UTF-8 maks. 4 bajty/znak
 * plus escapowanie JSON — 1 MB to bezpieczny górny limit dla 120 tys. znaków.
 */
export const MAX_BODY_BYTES = 1_000_000;
/** F-10: limit body dla skanu — MAX_SCAN_PAGES obrazów po maks. SCAN_IMAGE_MAX_CHARS znaków base64. */
export const MAX_SCAN_BODY_BYTES = MAX_SCAN_PAGES * SCAN_IMAGE_MAX_CHARS + 10_000;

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
async function readJsonBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Żądanie musi mieć typ application/json.');
  }

  const declaredLength = Number(request.headers.get('Content-Length') ?? '0');
  if (declaredLength > maxBytes) {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Przesłane dane są zbyt duże.');
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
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

/** F-10: obrazy stron skanu (1–5, JPEG/PNG, limit rozmiaru, sygnatura zgodna z typem). */
export async function readScanRequest(request: Request): Promise<ScanRequest> {
  const parsed = scanRequestSchema.safeParse(await readJsonBody(request, MAX_SCAN_BODY_BYTES));
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Nieprawidłowe obrazy stron dokumentu.');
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
