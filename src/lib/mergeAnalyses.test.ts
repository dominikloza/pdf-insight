import { describe, expect, it } from 'vitest';
import { aiAnalysisSchema, type AiAnalysis } from './analysisSchema';
import { mapWithConcurrency } from './concurrency';
import {
  MERGED_ENTITY_LIMIT,
  MERGED_KEYWORD_LIMIT,
  interleave,
  mergeDocumentMeta,
  mergePartialAnalyses,
} from './mergeAnalyses';

function part(
  overrides: Partial<AiAnalysis> & { doc?: Partial<AiAnalysis['document']> },
): AiAnalysis {
  const { doc, ...rest } = overrides;
  return {
    document: { language: 'pl', type: 'umowa', title: null, date: null, ...doc },
    summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
    keyPoints: ['a', 'b', 'c'],
    entities: { organizations: [], people: [], amounts: [], dates: [] },
    keywords: [],
    ...rest,
  };
}

const MERGED = {
  summary: 'Połączone pierwsze. Połączone drugie. Połączone trzecie.',
  keyPoints: ['x', 'y', 'z'],
};

describe('mergeDocumentMeta', () => {
  it('tytuł i data: pierwsza niepusta wartość (zwykle z początku dokumentu)', () => {
    const meta = mergeDocumentMeta([
      part({ doc: { title: 'Umowa ramowa', date: null } }),
      part({ doc: { title: 'Załącznik nr 2', date: '2026-03-12' } }),
    ]);
    expect(meta).toMatchObject({ title: 'Umowa ramowa', date: '2026-03-12' });
  });

  it('typ: najczęstszy konkretny; „inne” tylko gdy żaden fragment nie rozpoznał typu', () => {
    expect(
      mergeDocumentMeta([
        part({ doc: { type: 'inne' } }),
        part({ doc: { type: 'faktura' } }),
        part({ doc: { type: 'inne' } }),
      ]).type,
    ).toBe('faktura');
    expect(
      mergeDocumentMeta([part({ doc: { type: 'inne' } }), part({ doc: { type: 'inne' } })]).type,
    ).toBe('inne');
  });

  it('język: najczęstszy, remis → pierwszy fragment', () => {
    expect(
      mergeDocumentMeta([
        part({ doc: { language: 'en' } }),
        part({ doc: { language: 'pl' } }),
        part({ doc: { language: 'pl' } }),
      ]).language,
    ).toBe('pl');
    expect(
      mergeDocumentMeta([part({ doc: { language: 'en' } }), part({ doc: { language: 'pl' } })])
        .language,
    ).toBe('en');
  });
});

describe('mergePartialAnalyses', () => {
  it('bierze podsumowanie i punkty z kroku łączenia, a wynik przechodzi schemat Zod', () => {
    const result = mergePartialAnalyses([part({}), part({})], MERGED);
    expect(result.summary).toBe(MERGED.summary);
    expect(result.keyPoints).toEqual(MERGED.keyPoints);
    expect(aiAnalysisSchema.safeParse(result).success).toBe(true);
  });

  it('usuwa duplikaty organizacji i osób mimo różnic w zapisie', () => {
    const result = mergePartialAnalyses(
      [
        part({
          entities: {
            organizations: ['Nordwave Logistics sp. z o.o.'],
            people: ['Anna Kowalczyk'],
            amounts: [],
            dates: [],
          },
        }),
        part({
          entities: {
            organizations: ['NORDWAVE LOGISTICS Sp. z o.o', 'Kwadrat Software S.A.'],
            people: ['Anna  Kowalczyk', 'Marek Zieliński'],
            amounts: [],
            dates: [],
          },
        }),
      ],
      MERGED,
    );
    expect(result.entities.organizations).toEqual([
      'Nordwave Logistics sp. z o.o.',
      'Kwadrat Software S.A.',
    ]);
    expect(result.entities.people).toEqual(['Anna Kowalczyk', 'Marek Zieliński']);
  });

  it('ta sama firma z formą prawną i bez niej to jedna pozycja (pierwszy zapis wygrywa)', () => {
    const orgs = (organizations: string[]) =>
      part({ entities: { organizations, people: [], amounts: [], dates: [] } });
    const result = mergePartialAnalyses(
      [
        orgs(['Nordwave Logistics sp. z o.o.', 'Kwadrat Software S.A.']),
        orgs(['Nordwave Logistics', 'Kwadrat Software', 'Northwind GmbH', 'SAP']),
        orgs(['Northwind', 'SAP Business One']),
      ],
      MERGED,
    );
    expect(result.entities.organizations).toEqual([
      'Nordwave Logistics sp. z o.o.',
      'Kwadrat Software S.A.',
      'Northwind GmbH',
      'SAP',
      'SAP Business One',
    ]);
  });

  it('kwoty: ta sama wartość i waluta z kilku fragmentów to jedna pozycja; inna waluta — osobna', () => {
    const result = mergePartialAnalyses(
      [
        part({
          entities: {
            organizations: [],
            people: [],
            amounts: [{ value: 184500, currency: 'PLN', context: 'wynagrodzenie' }],
            dates: [],
          },
        }),
        part({
          entities: {
            organizations: [],
            people: [],
            amounts: [
              { value: 184500, currency: 'PLN', context: 'razem w harmonogramie' },
              { value: 184500, currency: 'EUR', context: 'inna waluta' },
            ],
            dates: [],
          },
        }),
      ],
      MERGED,
    );
    expect(result.entities.amounts).toEqual([
      { value: 184500, currency: 'PLN', context: 'wynagrodzenie' },
      { value: 184500, currency: 'EUR', context: 'inna waluta' },
    ]);
  });

  it(`kwoty i daty: przeplatane między fragmentami i ograniczone do ${String(MERGED_ENTITY_LIMIT)}`, () => {
    const amounts = (prefix: number) =>
      Array.from({ length: 12 }, (_, i) => ({
        value: prefix * 1000 + i,
        currency: 'PLN' as const,
        context: `${String(prefix)}-${String(i)}`,
      }));
    const result = mergePartialAnalyses(
      [
        part({ entities: { organizations: [], people: [], amounts: amounts(1), dates: [] } }),
        part({ entities: { organizations: [], people: [], amounts: amounts(2), dates: [] } }),
      ],
      MERGED,
    );
    expect(result.entities.amounts).toHaveLength(MERGED_ENTITY_LIMIT);
    // Najważniejsze pozycje obu fragmentów na początku.
    expect(result.entities.amounts.slice(0, 4).map((a) => a.context)).toEqual([
      '1-0',
      '2-0',
      '1-1',
      '2-1',
    ]);
  });

  it('daty bez wartości (null) deduplikowane po kontekście, nie zlewane w jedną', () => {
    const result = mergePartialAnalyses(
      [
        part({
          entities: {
            organizations: [],
            people: [],
            amounts: [],
            dates: [
              { date: null, context: 'po podpisaniu' },
              { date: '2026-03-12', context: 'zawarcie' },
            ],
          },
        }),
        part({
          entities: {
            organizations: [],
            people: [],
            amounts: [],
            dates: [
              { date: null, context: 'Po podpisaniu' },
              { date: null, context: 'po odbiorze' },
              { date: '2026-03-12', context: 'data umowy' },
            ],
          },
        }),
      ],
      MERGED,
    );
    expect(result.entities.dates.map((d) => d.context)).toEqual([
      'po podpisaniu',
      'zawarcie',
      'po odbiorze',
    ]);
  });

  it(`słowa kluczowe: najczęstsze pierwsze, bez duplikatów, maks. ${String(MERGED_KEYWORD_LIMIT)}`, () => {
    const result = mergePartialAnalyses(
      [
        part({ keywords: ['CRM', 'wdrożenie', 'SLA', 'a1', 'a2', 'a3'] }),
        part({ keywords: ['crm', 'SLA', 'b1', 'b2', 'b3', 'b4', 'b5'] }),
      ],
      MERGED,
    );
    expect(result.keywords).toHaveLength(MERGED_KEYWORD_LIMIT);
    expect(result.keywords.slice(0, 2)).toEqual(['CRM', 'SLA']);
  });
});

describe('interleave', () => {
  it('przeplata listy różnej długości', () => {
    expect(interleave([[1, 2, 3], [4], [5, 6]])).toEqual([1, 4, 5, 2, 6, 3]);
  });
});

describe('mapWithConcurrency', () => {
  it('zachowuje kolejność wyników i nie przekracza limitu równoległości', async () => {
    let running = 0;
    let maxRunning = 0;
    const result = await mapWithConcurrency([30, 10, 20, 5], 2, async (ms, index) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, ms));
      running -= 1;
      return index * 10;
    });
    expect(result).toEqual([0, 10, 20, 30]);
    expect(maxRunning).toBe(2);
  });

  it('pierwszy błąd odrzuca całość', async () => {
    await expect(
      mapWithConcurrency([1, 2, 3], 2, (n) =>
        n === 2 ? Promise.reject(new Error('fail')) : Promise.resolve(n),
      ),
    ).rejects.toThrow('fail');
  });
});
