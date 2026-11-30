import { z } from 'zod';
import {
  aiAnalysisSchema,
  mergeResultSchema,
  type DocumentPart,
  type MergeRequest,
  type ScanRequest,
} from '../../src/lib/analysisSchema';
import { ApiError } from './http';
import {
  MERGE_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
  buildMergePrompt,
  buildScanPrompt,
  buildUserPrompt,
} from './prompt';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = Record<string, JsonValue>;

/** Słowa kluczowe JSON Schema, których Gemini nie obsługuje lub ignoruje — usuwamy je. */
const UNSUPPORTED_KEYWORDS = new Set(['$schema', 'pattern', 'minLength', 'maxLength']);

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Dostosowuje JSON Schema z `z.toJSONSchema()` do podzbioru obsługiwanego przez Gemini:
 *  - `anyOf: [X, {type: "null"}]` → X z `type: [X.type, "null"]` (zalecany zapis nullable),
 *  - usuwa nieobsługiwane słowa kluczowe (`pattern`, `minLength`, …).
 * Dzięki temu jedynym źródłem prawdy o strukturze pozostaje schemat Zod z `src/lib`.
 */
export function toGeminiSchema(schema: JsonValue): JsonValue {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!isJsonObject(schema)) return schema;

  const anyOf = schema.anyOf;
  if (Array.isArray(anyOf) && anyOf.length === 2) {
    const nonNull = anyOf.find((option) => !(isJsonObject(option) && option.type === 'null'));
    const hasNull = anyOf.some((option) => isJsonObject(option) && option.type === 'null');
    if (hasNull && isJsonObject(nonNull) && typeof nonNull.type === 'string') {
      const { anyOf: _anyOf, ...rest } = schema;
      return toGeminiSchema({ ...nonNull, ...rest, type: [nonNull.type, 'null'] });
    }
  }

  const result: JsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (UNSUPPORTED_KEYWORDS.has(key)) continue;
    // Wewnątrz `properties` klucze to nazwy pól, nie słowa kluczowe — nie filtrujemy ich.
    result[key] =
      key === 'properties' && isJsonObject(value)
        ? Object.fromEntries(
            Object.entries(value).map(([name, sub]) => [name, toGeminiSchema(sub)]),
          )
        : toGeminiSchema(value);
  }
  return result;
}

export const GEMINI_RESPONSE_SCHEMA = toGeminiSchema(z.toJSONSchema(aiAnalysisSchema) as JsonValue);
/** F-08: schemat kroku łączenia (tylko summary + keyPoints) — również generowany z Zod. */
export const GEMINI_MERGE_SCHEMA = toGeminiSchema(z.toJSONSchema(mergeResultSchema) as JsonValue);

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().optional(), thought: z.boolean().optional() }))
              .optional(),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
});

const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
]);

/** Konfiguracja wywołania Gemini wspólna dla analizy i łączenia wyników. */
export interface GeminiConfig {
  apiKey: string;
  models: readonly string[];
  fetchFn: typeof fetch;
  timeoutMs: number;
  /** Opcjonalny poziom „myślenia” Gemini 3+ (MINIMAL/LOW/MEDIUM/HIGH); brak = domyślne zachowanie modelu. */
  thinkingLevel?: ThinkingLevel;
}

export const THINKING_LEVELS = ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export function parseThinkingLevel(value: string | undefined): ThinkingLevel | undefined {
  const normalized = value?.trim().toUpperCase();
  return THINKING_LEVELS.find((level) => level === normalized);
}

export interface GenerateResult {
  analysis: unknown;
  model: string;
}

function extractAnalysis(payload: unknown): unknown {
  const parsed = geminiResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiError(502, 'AI_UPSTREAM_ERROR', 'Usługa AI zwróciła nieoczekiwaną odpowiedź.');
  }

  const { candidates, promptFeedback } = parsed.data;
  const candidate = candidates?.[0];
  if (promptFeedback?.blockReason || BLOCKED_FINISH_REASONS.has(candidate?.finishReason ?? '')) {
    throw new ApiError(
      422,
      'AI_BLOCKED',
      'Usługa AI odmówiła analizy tego dokumentu (filtr bezpieczeństwa).',
    );
  }

  const text = (candidate?.content?.parts ?? [])
    .filter((part) => part.thought !== true)
    .map((part) => part.text ?? '')
    .join('');

  try {
    return JSON.parse(text);
  } catch {
    // Np. odpowiedź ucięta przez MAX_TOKENS. Frontend wykona 1 automatyczny retry.
    throw new ApiError(502, 'AI_INVALID_OUTPUT', 'Usługa AI zwróciła niepoprawny JSON.');
  }
}

/** Analiza dokumentu albo jego fragmentu (F-08: `part`). */
export function generateAnalysis(
  config: GeminiConfig,
  input: { text: string; part?: DocumentPart },
): Promise<GenerateResult> {
  return callGemini(config, {
    systemPrompt: SYSTEM_PROMPT,
    userParts: [{ text: buildUserPrompt(input.text, input.part) }],
    responseSchema: GEMINI_RESPONSE_SCHEMA,
  });
}

/**
 * F-10: skan bez warstwy tekstowej — model odczytuje tekst z obrazów stron (OCR) i od razu zwraca JSON
 * wg tego samego schematu. Base64 przekazujemy dalej bez dekodowania (limit CPU Workera).
 */
export function generateScanAnalysis(
  config: GeminiConfig,
  request: ScanRequest,
): Promise<GenerateResult> {
  const { before, after } = buildScanPrompt(request.images.length);
  return callGemini(config, {
    systemPrompt: SYSTEM_PROMPT,
    userParts: [
      { text: before },
      ...request.images.map((image) => ({
        inlineData: { mimeType: image.mimeType, data: image.data },
      })),
      { text: after },
    ],
    responseSchema: GEMINI_RESPONSE_SCHEMA,
  });
}

/** F-08: połączenie cząstkowych podsumowań w jedno (krok „reduce”). */
export function generateMerge(
  config: GeminiConfig,
  request: MergeRequest,
): Promise<GenerateResult> {
  return callGemini(config, {
    systemPrompt: MERGE_SYSTEM_PROMPT,
    userParts: [{ text: buildMergePrompt(request) }],
    responseSchema: GEMINI_MERGE_SCHEMA,
  });
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

/**
 * Wywołuje Gemini (generateContent + Structured Output). Przy 429/5xx próbuje kolejnego modelu z listy —
 * każdy model ma osobny limit darmowego planu, co zwiększa dostępność demo.
 */
async function callGemini(
  options: GeminiConfig,
  prompt: { systemPrompt: string; userParts: GeminiPart[]; responseSchema: JsonValue },
): Promise<GenerateResult> {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: prompt.systemPrompt }] },
    contents: [{ role: 'user', parts: prompt.userParts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: prompt.responseSchema,
      // Tokeny „myślenia” wliczają się do limitu wyjścia — z thinkingiem dajemy większy zapas.
      maxOutputTokens: options.thinkingLevel ? 16384 : 8192,
      ...(options.thinkingLevel && { thinkingConfig: { thinkingLevel: options.thinkingLevel } }),
    },
  });

  let lastStatus = 0;
  for (const model of options.models) {
    let response: Response;
    try {
      response = await options.fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
          body,
          signal: AbortSignal.timeout(options.timeoutMs),
        },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new ApiError(
          504,
          'AI_TIMEOUT',
          'Usługa AI nie odpowiedziała na czas. Spróbuj ponownie.',
        );
      }
      throw new ApiError(502, 'AI_UPSTREAM_ERROR', 'Nie udało się połączyć z usługą AI.');
    }

    if (response.ok) {
      return { analysis: extractAnalysis(await response.json()), model };
    }

    lastStatus = response.status;
    // Logujemy tylko model i status — nigdy treści dokumentu ani klucza.
    console.error(`Gemini ${model} responded with HTTP ${String(response.status)}`);
    if (response.status !== 429 && response.status < 500) break;
  }

  if (lastStatus === 429) {
    throw new ApiError(
      429,
      'AI_QUOTA_EXCEEDED',
      'Wyczerpano limit darmowego API AI. Spróbuj ponownie później.',
    );
  }
  throw new ApiError(502, 'AI_UPSTREAM_ERROR', 'Usługa AI jest chwilowo niedostępna.');
}
