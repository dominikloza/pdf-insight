import { useCallback, useEffect, useState } from 'react';
import {
  HISTORY_STORAGE_KEY,
  addToHistory,
  clearHistory,
  getBrowserStorage,
  loadHistory,
  removeFromHistory,
  type HistoryEntry,
  type NewHistoryEntry,
} from './history';

/** Stan historii zsynchronizowany z localStorage, także między kartami (zdarzenie `storage`). */
export function useHistory() {
  const [storage] = useState(getBrowserStorage);
  const [entries, setEntries] = useState<HistoryEntry[]>(() => loadHistory(storage));

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === HISTORY_STORAGE_KEY) setEntries(loadHistory(storage));
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, [storage]);

  const add = useCallback(
    (entry: NewHistoryEntry) => {
      setEntries(addToHistory(storage, entry));
    },
    [storage],
  );

  const remove = useCallback(
    (id: string) => {
      setEntries(removeFromHistory(storage, id));
    },
    [storage],
  );

  const clear = useCallback(() => {
    clearHistory(storage);
    setEntries([]);
  }, [storage]);

  return { entries, add, remove, clear, available: storage !== null };
}
