import { describe, expect, it } from 'vitest';
import {
  aiAnalysisSchema,
  analysisResultSchema,
  buildAnalysisResult,
  type AiAnalysis,
  type AnalysisResult,
} from './analysisSchema';

/** Przykład dokładnie z CLAUDE.md §4 (z podsumowaniem wydłużonym do 3 zdań). */
function validResult(): AnalysisResult {
  return {
    document: {
      fileName: 'umowa.pdf',
      pages: 4,
      language: 'pl',
      type: 'umowa',
      title: 'Umowa serwisowa',
      date: '2026-09-01',
    },
    summary:
      'Umowa określa zasady świadczenia usług serwisowych. Wynagrodzenie wynosi 12 500 PLN. Umowa obowiązuje przez 12 miesięcy.',
    keyPoints: ['Okres umowy 12 mies.', 'Wynagrodzenie 12 500 PLN', 'SLA 24 godziny'],
    entities: {
      organizations: ['Przykład sp. z o.o.'],
      people: [],
      amounts: [{ value: 12500.0, currency: 'PLN', context: 'wynagrodzenie' }],
      dates: [{ date: '2026-10-01', context: 'termin płatności' }],
    },
    keywords: ['serwis', 'SLA'],
  };
}

function validAi(): AiAnalysis {
  const { language, type, title, date } = validResult().document;
  return { ...validResult(), document: { language, type, title, date } };
}

/** Zwraca kopię wyniku z podmienioną wartością pod ścieżką, np. ['document', 'type']. */
function withValue(path: (string | number)[], value: unknown): unknown {
  const copy: unknown = structuredClone(validResult());
  let node = copy as Record<string | number, unknown>;
  for (const key of path.slice(0, -1)) node = node[key] as Record<string | number, unknown>;
  const last = path.at(-1);
  if (last === undefined) throw new Error('Pusta ścieżka');
  if (value === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- celowe usunięcie klucza w teście
    delete node[last];
  } else {
    node[last] = value;
  }
  return copy;
}

function issuePaths(data: unknown): string[] {
  const result = analysisResultSchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('analysisResultSchema — poprawne dane', () => {
  it('akceptuje przykład z CLAUDE.md §4', () => {
    expect(analysisResultSchema.safeParse(validResult()).success).toBe(true);
  });

  it('akceptuje wszystkie typy dokumentów', () => {
    for (const type of ['faktura', 'umowa', 'oferta', 'raport', 'inne']) {
      expect(issuePaths(withValue(['document', 'type'], type))).toEqual([]);
    }
  });

  it('akceptuje 5 zdań podsumowania i 7 punktów kluczowych (górne granice)', () => {
    const data = validResult();
    data.summary = 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie. Zdanie czwarte. Zdanie piąte.';
    data.keyPoints = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(analysisResultSchema.safeParse(data).success).toBe(true);
  });

  it('akceptuje ujemne i ułamkowe kwoty (np. korekta faktury)', () => {
    expect(issuePaths(withValue(['entities', 'amounts', 0, 'value'], -199.99))).toEqual([]);
  });

  it('usuwa nieznane klucze zamiast przepuszczać je dalej', () => {
    const data = { ...validResult(), injected: '<script>' };
    const parsed = analysisResultSchema.parse(data);
    expect(parsed).not.toHaveProperty('injected');
  });
});

describe('analysisResultSchema — brak danych jako null / []', () => {
  it('akceptuje null w polach pojedynczych i [] w tablicach', () => {
    const data = validResult();
    data.document.title = null;
    data.document.date = null;
    data.entities = { organizations: [], people: [], amounts: [], dates: [] };
    data.keywords = [];
    expect(analysisResultSchema.safeParse(data).success).toBe(true);
  });

  it('akceptuje null jako datę w entities.dates', () => {
    expect(issuePaths(withValue(['entities', 'dates', 0, 'date'], null))).toEqual([]);
  });

  it('odrzuca brakujący klucz (brak informacji musi być jawnym null)', () => {
    expect(issuePaths(withValue(['document', 'title'], undefined))).toEqual(['document.title']);
    expect(issuePaths(withValue(['document', 'date'], undefined))).toEqual(['document.date']);
  });

  it('odrzuca brakującą tablicę (brak informacji musi być jawnym [])', () => {
    expect(issuePaths(withValue(['entities', 'people'], undefined))).toEqual(['entities.people']);
    expect(issuePaths(withValue(['keywords'], undefined))).toEqual(['keywords']);
  });

  it('odrzuca null zamiast tablicy', () => {
    expect(issuePaths(withValue(['entities', 'amounts'], null))).toEqual(['entities.amounts']);
  });

  it('odrzuca pusty tekst zamiast null', () => {
    expect(issuePaths(withValue(['document', 'title'], '   '))).toEqual(['document.title']);
  });
});

describe('analysisResultSchema — błędny typ dokumentu', () => {
  it.each(['Umowa', 'contract', 'invoice', 'list', '', null])('odrzuca type = %j', (type) => {
    expect(issuePaths(withValue(['document', 'type'], type))).toEqual(['document.type']);
  });
});

describe('analysisResultSchema — błędne daty', () => {
  it.each([
    '01.10.2026',
    '2026/10/01',
    '2026-10-1',
    '2026-13-01',
    '2026-02-30',
    '2026-02-29',
    '2026-10-01T12:00:00Z',
    'wrzesień 2026',
    '',
  ])('odrzuca document.date = %j', (date) => {
    expect(issuePaths(withValue(['document', 'date'], date))).toEqual(['document.date']);
  });

  it('akceptuje 29 lutego w roku przestępnym', () => {
    expect(issuePaths(withValue(['document', 'date'], '2028-02-29'))).toEqual([]);
  });

  it('odrzuca błędną datę w entities.dates', () => {
    expect(issuePaths(withValue(['entities', 'dates', 0, 'date'], '1 października'))).toEqual([
      'entities.dates.0.date',
    ]);
  });
});

describe('analysisResultSchema — błędne waluty i kwoty', () => {
  it.each(['zł', 'pln', 'PLNN', 'ABC', '€', 'XXX', '', null])(
    'odrzuca currency = %j',
    (currency) => {
      expect(issuePaths(withValue(['entities', 'amounts', 0, 'currency'], currency))).toEqual([
        'entities.amounts.0.currency',
      ]);
    },
  );

  it.each(['EUR', 'USD', 'GBP', 'CHF'])('akceptuje currency = %j', (currency) => {
    expect(issuePaths(withValue(['entities', 'amounts', 0, 'currency'], currency))).toEqual([]);
  });

  it.each(['12500', '12 500,00 zł', Number.NaN, Number.POSITIVE_INFINITY])(
    'odrzuca value = %j',
    (value) => {
      expect(issuePaths(withValue(['entities', 'amounts', 0, 'value'], value))).toEqual([
        'entities.amounts.0.value',
      ]);
    },
  );
});

describe('analysisResultSchema — język', () => {
  it.each(['PL', 'pol', 'polish', 'zz', 'pl-PL', ''])('odrzuca language = %j', (language) => {
    expect(issuePaths(withValue(['document', 'language'], language))).toEqual([
      'document.language',
    ]);
  });

  it.each(['en', 'de', 'uk', 'zh'])('akceptuje language = %j', (language) => {
    expect(issuePaths(withValue(['document', 'language'], language))).toEqual([]);
  });
});

describe('analysisResultSchema — długość podsumowania i punktów', () => {
  it('odrzuca podsumowanie z 2 zdaniami', () => {
    expect(issuePaths(withValue(['summary'], 'Zdanie pierwsze. Zdanie drugie.'))).toEqual([
      'summary',
    ]);
  });

  it('odrzuca podsumowanie z 6 zdaniami', () => {
    expect(
      issuePaths(withValue(['summary'], 'A jest. B jest. C jest. D jest. E jest. F jest.')),
    ).toEqual(['summary']);
  });

  it('odrzuca 2 i 8 punktów kluczowych', () => {
    expect(issuePaths(withValue(['keyPoints'], ['a', 'b']))).toEqual(['keyPoints']);
    expect(issuePaths(withValue(['keyPoints'], ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']))).toEqual([
      'keyPoints',
    ]);
  });

  it('komunikat błędu jest po polsku', () => {
    const result = analysisResultSchema.safeParse(withValue(['summary'], 'Jedno zdanie.'));
    expect(result.error?.issues[0]?.message).toBe('Podsumowanie musi mieć od 3 do 5 zdań.');
  });
});

describe('analysisResultSchema — pola znane frontendowi', () => {
  it.each([0, -1, 2.5, '4'])('odrzuca pages = %j', (pages) => {
    expect(issuePaths(withValue(['document', 'pages'], pages))).toEqual(['document.pages']);
  });

  it('odrzuca pusty fileName', () => {
    expect(issuePaths(withValue(['document', 'fileName'], ''))).toEqual(['document.fileName']);
  });
});

describe('aiAnalysisSchema i buildAnalysisResult', () => {
  it('odpowiedź AI nie wymaga fileName ani pages', () => {
    expect(aiAnalysisSchema.safeParse(validAi()).success).toBe(true);
  });

  it('buduje pełny wynik zgodny ze schematem i z kolejnością kluczy z §4', () => {
    const result = buildAnalysisResult(validAi(), { fileName: 'umowa.pdf', pages: 4 });
    expect(result).toEqual(validResult());
    expect(Object.keys(result.document)).toEqual([
      'fileName',
      'pages',
      'language',
      'type',
      'title',
      'date',
    ]);
  });

  it('fileName i pages z frontendu nadpisują ewentualne wartości od modelu', () => {
    const aiWithExtras = { ...validAi(), document: { ...validAi().document, pages: 999 } };
    const parsed = aiAnalysisSchema.parse(aiWithExtras);
    expect(buildAnalysisResult(parsed, { fileName: 'a.pdf', pages: 2 }).document.pages).toBe(2);
  });
});
