import { z } from 'zod';
import { ApiError } from './http';

/**
 * Limit surowego body. Tekst MAX_TEXT_CHARS znaków to w UTF-8 maks. 4 bajty/znak
 * plus escapowanie JSON — 1 MB to bezpieczny górny limit dla 120 tys. znaków.
 */
export const MAX_BODY_BYTES = 1_000_000;

const analyzeRequestSchema = z.object({
  text: z.string().trim().min(1),
});

export interface AnalyzeRequest {
  text: string;
}

/**
 * Wymuszanie limitów po stronie backendu (CLAUDE.md §5.3) — frontend da się obejść (np. curl),
 * więc Worker niezależnie sprawdza typ treści, rozmiar body i długość tekstu.
 */
export async function readAnalyzeRequest(
  request: Request,
  maxTextChars: number,
): Promise<AnalyzeRequest> {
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

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'INVALID_REQUEST', 'Nieprawidłowy format żądania (oczekiwano JSON).');
  }

  const parsed = analyzeRequestSchema.safeParse(json);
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

  return { text: parsed.data.text };
}
