import { z } from 'zod';
import { storedAnalysisResultSchema } from './analysisSchema';

/**
 * F-09: historia ostatnich analiz w localStorage.
 *
 * - Klucz z wersją: zmiana formatu = nowy klucz, stare dane nie psują aplikacji.
 * - Odczyt waliduje KAŻDY wpis Zodem — localStorage to dane niezaufane (ręczna edycja, stara wersja
 *   schematu, inne rozszerzenia). Niepoprawne wpisy są pomijane, nie wywracają aplikacji.
 * - Każdy dostęp w try/catch: tryb prywatny, zablokowane cookies, przepełniony magazyn.
 */

export const HISTORY_STORAGE_KEY = 'pdf-insight:history:v1';
export const HISTORY_LIMIT = 10;

const historyEntrySchema = z.object({
  id: z.string().min(1),
  savedAt: z.iso.datetime(),
  fileSize: z.number().int().nonnegative(),
  model: z.string(),
  durationMs: z.number().nonnegative(),
  truncated: z.boolean(),
  analyzedPages: z.number().int().nonnegative(),
  // F-08 (dodane później): opcjonalne, żeby wpisy zapisane przed tą zmianą nadal przechodziły walidację.
  parts: z.number().int().positive().optional(),
  // F-10 (dodane później): opcjonalne z tego samego powodu.
  ocr: z.boolean().optional(),
  // Wpisy sprzed przeniesienia amounts/dates na najwyższy poziom są uaktualniane przy odczycie.
  result: storedAnalysisResultSchema,
});

export type HistoryEntry = z.infer<typeof historyEntrySchema>;

export type HistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Zwraca localStorage albo null, gdy przeglądarka blokuje dostęp (samo odwołanie potrafi rzucić wyjątek). */
export function getBrowserStorage(): HistoryStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadHistory(storage: HistoryStorage | null): HistoryEntry[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(HISTORY_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((item) => historyEntrySchema.safeParse(item))
    .filter((result) => result.success)
    .map((result) => result.data)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, HISTORY_LIMIT);
}

/** Zapisuje listę; przy przepełnieniu magazynu usuwa najstarsze wpisy aż do skutku. Zwraca to, co zapisano. */
function saveHistory(storage: HistoryStorage | null, entries: HistoryEntry[]): HistoryEntry[] {
  if (!storage) return entries;
  let toSave = entries;
  while (toSave.length > 0) {
    try {
      storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(toSave));
      return toSave;
    } catch {
      toSave = toSave.slice(0, -1);
    }
  }
  try {
    storage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Brak dostępu do magazynu — historia działa tylko w pamięci tej karty.
  }
  return [];
}

export type NewHistoryEntry = Omit<HistoryEntry, 'id' | 'savedAt'>;

/**
 * Dodaje wpis na początek. Ponowna analiza tego samego pliku (nazwa + rozmiar) zastępuje stary wpis,
 * zamiast dublować go na liście.
 */
export function addToHistory(
  storage: HistoryStorage | null,
  entry: NewHistoryEntry,
  now: Date = new Date(),
): HistoryEntry[] {
  const created: HistoryEntry = { ...entry, id: crypto.randomUUID(), savedAt: now.toISOString() };
  const isSameFile = (other: HistoryEntry) =>
    other.result.document.fileName === entry.result.document.fileName &&
    other.fileSize === entry.fileSize;
  const next = [created, ...loadHistory(storage).filter((other) => !isSameFile(other))].slice(
    0,
    HISTORY_LIMIT,
  );
  return saveHistory(storage, next);
}

export function removeFromHistory(storage: HistoryStorage | null, id: string): HistoryEntry[] {
  return saveHistory(
    storage,
    loadHistory(storage).filter((entry) => entry.id !== id),
  );
}

export function clearHistory(storage: HistoryStorage | null): void {
  try {
    storage?.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Jak wyżej — nic więcej nie da się zrobić.
  }
}
