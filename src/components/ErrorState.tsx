import { useEffect, useRef } from 'react';
import type { AppError } from '../lib/errors';
import { Button } from './Button';
import { FileChip } from './FileChip';
import { AlertIcon, ArrowLeftIcon, RefreshIcon } from './icons';

interface ErrorStateProps {
  file: File;
  error: AppError;
  onRetry: () => void;
  onReset: () => void;
}

const TITLES: Partial<Record<AppError['code'], string>> = {
  PDF_NO_TEXT: 'Nie znaleziono tekstu w dokumencie',
  PDF_PASSWORD: 'Dokument jest zabezpieczony hasłem',
  PDF_INVALID: 'Nie udało się odczytać pliku',
  RATE_LIMITED: 'Za dużo analiz w krótkim czasie',
  AI_QUOTA: 'Limit usługi AI został wyczerpany',
  CONFIG: 'Błąd konfiguracji aplikacji',
  ABORTED: 'Analiza została anulowana',
};

/** F-06: stan błędu z wyraźną opcją ponowienia (dla błędów, które ponowienie może naprawić). */
export function ErrorState({ file, error, onRetry, onReset }: ErrorStateProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      role="alert"
      aria-labelledby="error-heading"
      className="rounded-3xl border border-line bg-surface p-5 animate-enter sm:p-8"
    >
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger">
          <AlertIcon className="size-5" />
        </div>
        <div className="min-w-0 pt-1">
          <h2
            id="error-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-lg font-semibold outline-none sm:text-xl"
          >
            {TITLES[error.code] ?? 'Nie udało się przeanalizować dokumentu'}
          </h2>
          <p className="mt-1 max-w-[65ch] text-[15px] text-muted">{error.message}</p>
        </div>
      </div>

      <div className="mt-5">
        <FileChip file={file} />
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        {error.retryable && (
          <Button onClick={onRetry}>
            <RefreshIcon className="size-4.5" />
            Spróbuj ponownie
          </Button>
        )}
        <Button variant={error.retryable ? 'secondary' : 'primary'} onClick={onReset}>
          <ArrowLeftIcon className="size-4.5" />
          Wybierz inny plik
        </Button>
      </div>
    </section>
  );
}
