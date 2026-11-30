import { beforeEach, describe, expect, it } from 'vitest';
import type { AnalysisResult } from './analysisSchema';
import {
  HISTORY_LIMIT,
  HISTORY_STORAGE_KEY,
  addToHistory,
  clearHistory,
  loadHistory,
  removeFromHistory,
  type HistoryStorage,
  type NewHistoryEntry,
} from './history';

/** Magazyn w pamięci z opcjonalnym limitem rozmiaru (symulacja QuotaExceededError). */
class MemoryStorage implements HistoryStorage {
  data = new Map<string, string>();
  private readonly maxBytes: number;
  constructor(maxBytes = Infinity) {
    this.maxBytes = maxBytes;
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (value.length > this.maxBytes) throw new DOMException('full', 'QuotaExceededError');
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

/** Magazyn, który rzuca przy każdym dostępie (np. zablokowane cookies). */
const brokenStorage: HistoryStorage = {
  getItem: () => {
    throw new DOMException('denied', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('denied', 'SecurityError');
  },
  removeItem: () => {
    throw new DOMException('denied', 'SecurityError');
  },
};

function result(fileName: string): AnalysisResult {
  return {
    document: { fileName, pages: 2, language: 'pl', type: 'umowa', title: null, date: null },
    summary: 'Zdanie pierwsze. Zdanie drugie. Zdanie trzecie.',
    keyPoints: ['a', 'b', 'c'],
    entities: { organizations: [], people: [] },
    amounts: [],
    dates: [],
    keywords: [],
  };
}

function entry(fileName: string, fileSize = 1000): NewHistoryEntry {
  return {
    fileSize,
    model: 'gemini-test',
    durationMs: 4000,
    truncated: false,
    analyzedPages: 2,
    result: result(fileName),
  };
}

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 30, 12, minutes));

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
});

describe('historia analiz (F-09)', () => {
  it('zapisuje i odczytuje wpisy, najnowsze pierwsze', () => {
    addToHistory(storage, entry('a.pdf'), at(1));
    addToHistory(storage, entry('b.pdf'), at(2));
    const names = loadHistory(storage).map((e) => e.result.document.fileName);
    expect(names).toEqual(['b.pdf', 'a.pdf']);
  });

  it(`przechowuje najwyżej ${String(HISTORY_LIMIT)} wpisów`, () => {
    for (let i = 0; i < HISTORY_LIMIT + 3; i += 1)
      addToHistory(storage, entry(`${String(i)}.pdf`), at(i));
    const history = loadHistory(storage);
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0]?.result.document.fileName).toBe(`${String(HISTORY_LIMIT + 2)}.pdf`);
  });

  it('ponowna analiza tego samego pliku (nazwa + rozmiar) zastępuje stary wpis', () => {
    addToHistory(storage, entry('umowa.pdf', 500), at(1));
    addToHistory(storage, entry('inny.pdf'), at(2));
    addToHistory(storage, entry('umowa.pdf', 500), at(3));
    const history = loadHistory(storage);
    expect(history.map((e) => e.result.document.fileName)).toEqual(['umowa.pdf', 'inny.pdf']);
  });

  it('plik o tej samej nazwie, ale innym rozmiarze to osobny wpis', () => {
    addToHistory(storage, entry('umowa.pdf', 500), at(1));
    addToHistory(storage, entry('umowa.pdf', 900), at(2));
    expect(loadHistory(storage)).toHaveLength(2);
  });

  it('usuwa pojedynczy wpis i czyści całą historię', () => {
    addToHistory(storage, entry('a.pdf'), at(1));
    const [b] = addToHistory(storage, entry('b.pdf'), at(2));
    removeFromHistory(storage, b?.id ?? '');
    expect(loadHistory(storage).map((e) => e.result.document.fileName)).toEqual(['a.pdf']);
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBeNull();
  });
});

describe('historia — dane niezaufane i awarie magazynu', () => {
  it('uszkodzony JSON → pusta historia zamiast wyjątku', () => {
    storage.setItem(HISTORY_STORAGE_KEY, '{nie json');
    expect(loadHistory(storage)).toEqual([]);
  });

  it('niepoprawne wpisy są pomijane, poprawne zostają (walidacja Zod przy odczycie)', () => {
    addToHistory(storage, entry('dobry.pdf'), at(1));
    const valid: unknown[] = JSON.parse(storage.getItem(HISTORY_STORAGE_KEY) ?? '[]') as unknown[];
    const tampered = {
      ...(valid[0] as object),
      id: 'zly',
      result: { ...result('zly.pdf'), document: { ...result('zly.pdf').document, type: 'list' } },
    };
    storage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([...valid, tampered, { foo: 1 }, null, '<script>']),
    );
    expect(loadHistory(storage).map((e) => e.result.document.fileName)).toEqual(['dobry.pdf']);
  });

  it('wpis zapisany w starym kształcie (amounts/dates w entities) jest uaktualniany przy odczycie', () => {
    addToHistory(storage, entry('stary.pdf'), at(1));
    const [saved] = JSON.parse(storage.getItem(HISTORY_STORAGE_KEY) ?? '[]') as [
      { result: AnalysisResult },
    ];
    const { amounts, dates, entities, ...rest } = saved.result;
    const legacy = { ...saved, result: { ...rest, entities: { ...entities, amounts, dates } } };
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([legacy]));

    const [loaded] = loadHistory(storage);
    expect(loaded?.result.document.fileName).toBe('stary.pdf');
    expect(loaded?.result.amounts).toEqual(amounts);
    expect(loaded?.result.entities).not.toHaveProperty('amounts');
  });

  it('wartość, która nie jest tablicą → pusta historia', () => {
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({ entries: [] }));
    expect(loadHistory(storage)).toEqual([]);
  });

  it('przepełniony magazyn → usuwa najstarsze wpisy, aż zapis się uda', () => {
    const roomy = new MemoryStorage();
    addToHistory(roomy, entry('a.pdf'), at(1));
    const oneEntrySize = (roomy.getItem(HISTORY_STORAGE_KEY) ?? '').length;
    const tight = new MemoryStorage(oneEntrySize * 2 + 10);
    addToHistory(tight, entry('a.pdf'), at(1));
    addToHistory(tight, entry('b.pdf'), at(2));
    const saved = addToHistory(tight, entry('c.pdf'), at(3));
    expect(saved.map((e) => e.result.document.fileName)).toEqual(['c.pdf', 'b.pdf']);
    expect(loadHistory(tight)).toHaveLength(2);
  });

  it('magazyn niedostępny (null lub rzuca wyjątki) → aplikacja działa dalej', () => {
    expect(loadHistory(null)).toEqual([]);
    expect(loadHistory(brokenStorage)).toEqual([]);
    expect(() => addToHistory(brokenStorage, entry('a.pdf'))).not.toThrow();
    expect(() => {
      clearHistory(brokenStorage);
    }).not.toThrow();
  });
});
