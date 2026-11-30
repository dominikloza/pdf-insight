import { formatFileSize, truncateMiddle } from '../lib/format';
import { FileIcon } from './icons';

/**
 * break-ui: nazwy plików różnią się zwykle końcówką ("…v12-final.pdf"), więc skracamy je w środku,
 * a pełną nazwę pokazujemy w atrybucie title i dla czytników ekranu.
 */
export function FileChip({ file }: { file: File }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-subtle px-3 py-2.5">
      <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-accent">
        <FileIcon className="size-5" />
      </div>
      <div className="min-w-0">
        {/* `relative`: element sr-only (absolute) musi być przycięty przez overflow tego akapitu,
            inaczej rozpycha stronę w poziomie (wykryte testem break-ui przy 360 px). */}
        <p className="relative truncate text-sm font-medium" title={file.name}>
          {/* Długość skrótu dopasowana do szerokości: telefon / szerszy ekran. */}
          <span aria-hidden="true" className="sm:hidden">
            {truncateMiddle(file.name, 24)}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">
            {truncateMiddle(file.name, 52)}
          </span>
          <span className="sr-only">{file.name}</span>
        </p>
        <p className="text-xs text-muted tabular-nums">{formatFileSize(file.size)}</p>
      </div>
    </div>
  );
}
