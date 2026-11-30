import { describe, expect, it } from 'vitest';
import { GEMINI_RESPONSE_SCHEMA, toGeminiSchema } from './gemini';

describe('toGeminiSchema', () => {
  it('zamienia anyOf z null na tablicę typów i zachowuje opis', () => {
    expect(
      toGeminiSchema({
        description: 'Tytuł',
        anyOf: [{ type: 'string', minLength: 1 }, { type: 'null' }],
      }),
    ).toEqual({ type: ['string', 'null'], description: 'Tytuł' });
  });

  it('usuwa nieobsługiwane słowa kluczowe, ale nie pola o takich nazwach w properties', () => {
    expect(
      toGeminiSchema({
        $schema: 'x',
        type: 'object',
        properties: { pattern: { type: 'string', pattern: '^a$' } },
        required: ['pattern'],
      }),
    ).toEqual({
      type: 'object',
      properties: { pattern: { type: 'string' } },
      required: ['pattern'],
    });
  });
});

describe('GEMINI_RESPONSE_SCHEMA (generowany z Zod)', () => {
  const serialized = JSON.stringify(GEMINI_RESPONSE_SCHEMA);

  it('nie zawiera konstrukcji nieobsługiwanych przez Gemini', () => {
    expect(serialized).not.toContain('"anyOf"');
    expect(serialized).not.toContain('"pattern"');
    expect(serialized).not.toContain('"minLength"');
    expect(serialized).not.toContain('"$schema"');
  });

  it('zawiera wymagane pola, enum typu dokumentu, limity keyPoints i nullable', () => {
    expect(GEMINI_RESPONSE_SCHEMA).toMatchObject({
      type: 'object',
      required: ['document', 'summary', 'keyPoints', 'entities', 'amounts', 'dates', 'keywords'],
      properties: {
        document: {
          properties: {
            type: { enum: ['faktura', 'umowa', 'oferta', 'raport', 'inne'] },
            title: { type: ['string', 'null'] },
            date: { type: ['string', 'null'], format: 'date' },
          },
        },
        keyPoints: { minItems: 3, maxItems: 7 },
        entities: { required: ['organizations', 'people'] },
        amounts: { type: 'array' },
        dates: { type: 'array' },
      },
    });
  });

  it('nie prosi modelu o fileName ani pages (zna je frontend)', () => {
    expect(serialized).not.toContain('fileName');
    expect(serialized).not.toContain('"pages"');
  });
});
