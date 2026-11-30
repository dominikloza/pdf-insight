import { useState } from 'react';
import type { HistoryEntry } from '../lib/history';
import { formatDocumentType, formatPages, formatRelativeDate, truncateMiddle } from '../lib/format';
import { Button } from './Button';
import { FileIcon, TrashIcon } from './icons';

interface HistoryListProps {
  entries: readonly HistoryEntry[];
  onOpen: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

/**
 * F-09: ostatnie analizy zapisane w tej przeglądarce. Otwarcie wpisu nie wywołuje API.
 * Każdy wiersz to przycisk (klawiatura: Tab + Enter) z osobnym przyciskiem usuwania (44 px).
 * „Wyczyść historię” wymaga potwierdzenia w miejscu — bez modalnego window.confirm.
 */
export function HistoryList({ entries, onOpen, onRemove, onClear }: HistoryListProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  if (entries.length === 0) return null;

  return (
    <section
      aria-labelledby="history-heading"
      className="rounded-3xl border border-line bg-surface p-5 animate-enter sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="history-heading" className="text-base font-semibold">
          Ostatnie analizy
        </h2>
        <p className="text-xs text-muted">Zapisane tylko w tej przeglądarce</p>
      </div>

      <ul className="mt-3 divide-y divide-line">
        {entries.map((entry) => {
          const { document } = entry.result;
          const name = document.title ?? document.fileName;
          return (
            <li key={entry.id} className="flex items-center gap-1 py-1.5">
              <button
                type="button"
                onClick={() => {
                  onOpen(entry);
                }}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-150 hover:bg-subtle"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                  <FileIcon className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium" title={name}>
                    {name}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {formatDocumentType(document.type)} · {formatPages(document.pages)} ·{' '}
                    <time dateTime={entry.savedAt}>{formatRelativeDate(entry.savedAt)}</time>
                    {document.title && (
                      <span title={document.fileName}>
                        {' '}
                        · {truncateMiddle(document.fileName, 28)}
                      </span>
                    )}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onRemove(entry.id);
                }}
                aria-label={`Usuń z historii: ${name}`}
                className="grid size-11 shrink-0 place-items-center rounded-xl text-muted transition-colors duration-150 hover:bg-danger-soft hover:text-danger"
              >
                <TrashIcon className="size-[18px]" />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {confirmingClear ? (
          <>
            <span className="text-sm text-muted">Usunąć wszystkie zapisane analizy?</span>
            <Button
              variant="secondary"
              className="h-9 px-3 text-sm text-danger"
              onClick={() => {
                onClear();
                setConfirmingClear(false);
              }}
            >
              Tak, wyczyść
            </Button>
            <Button
              variant="ghost"
              className="h-9 px-3 text-sm"
              onClick={() => {
                setConfirmingClear(false);
              }}
            >
              Anuluj
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            className="-ml-2 h-9 px-3 text-sm"
            onClick={() => {
              setConfirmingClear(true);
            }}
          >
            Wyczyść historię
          </Button>
        )}
      </div>
    </section>
  );
}
