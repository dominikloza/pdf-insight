import { useRef, useState, type DragEvent } from 'react';
import { cx } from '../lib/cx';
import type { AppError } from '../lib/errors';
import { Button } from './Button';
import { AlertIcon, UploadIcon } from './icons';

/** Przykładowe pliki: umowa z warstwą tekstową i skan faktury bez niej (F-10). */
export type SampleKind = 'contract' | 'scan';

const SAMPLE_LINK =
  'rounded font-medium text-accent underline decoration-accent/40 underline-offset-4 transition-colors hover:decoration-accent';

interface FileDropzoneProps {
  error: AppError | null;
  onFiles: (files: ArrayLike<File>) => void;
  onUseSample: (kind: SampleKind) => void;
  sampleLoading: boolean;
}

/**
 * F-01 + stan pusty (F-06). Cała strefa przyjmuje upuszczony plik, a przycisk otwiera systemowy
 * wybór pliku — działa myszą, dotykiem i klawiaturą (Tab → Enter/Spacja).
 * Licznik dragenter/dragleave zapobiega migotaniu podświetlenia nad elementami potomnymi.
 */
export function FileDropzone({ error, onFiles, onUseSample, sampleLoading }: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    if (event.dataTransfer.files.length > 0) onFiles(event.dataTransfer.files);
  };

  return (
    <section aria-labelledby="upload-heading" className="space-y-3">
      <div
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        className={cx(
          'relative flex flex-col items-center rounded-3xl border-[1.5px] border-dashed px-5 py-10 text-center sm:px-10 sm:py-14',
          'transition-[background-color,border-color] duration-200 ease-out-strong',
          isDragging
            ? 'border-accent bg-accent-soft'
            : error
              ? 'border-danger/60 bg-surface'
              : 'border-line-strong bg-surface',
        )}
      >
        <div
          className={cx(
            'mb-5 grid size-14 place-items-center rounded-2xl transition-colors duration-200',
            isDragging ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent',
          )}
        >
          <UploadIcon className="size-7" />
        </div>

        <h2 id="upload-heading" className="text-lg font-semibold sm:text-xl">
          {isDragging ? 'Upuść plik, aby rozpocząć analizę' : 'Przeciągnij i upuść plik PDF'}
        </h2>
        <p className="mt-1 text-sm text-muted">albo</p>

        <input
          ref={inputRef}
          id="pdf-input"
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const { files } = event.currentTarget;
            if (files && files.length > 0) onFiles(files);
            // Reset pozwala wybrać ten sam plik ponownie (np. po poprawieniu błędu).
            event.currentTarget.value = '';
          }}
        />
        <Button
          className="mt-3"
          onClick={() => inputRef.current?.click()}
          aria-describedby={error ? 'upload-hint upload-error' : 'upload-hint'}
        >
          Wybierz plik z dysku
        </Button>

        <p id="upload-hint" className="mt-4 text-sm text-muted">
          PDF z warstwą tekstową · maks. 10 MB
        </p>

        {error && (
          <p
            id="upload-error"
            role="alert"
            className="mt-4 flex max-w-full items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-left text-sm text-danger animate-enter"
          >
            <AlertIcon className="mt-px size-4 shrink-0" />
            <span className="min-w-0">{error.message}</span>
          </p>
        )}
      </div>

      <p className="text-center text-sm text-balance text-muted">
        {sampleLoading ? (
          'Wczytywanie przykładu…'
        ) : (
          <>
            Nie masz PDF-a pod ręką? Użyj{' '}
            <button
              type="button"
              onClick={() => {
                onUseSample('contract');
              }}
              className={SAMPLE_LINK}
            >
              przykładowej umowy
            </button>{' '}
            albo{' '}
            <button
              type="button"
              onClick={() => {
                onUseSample('scan');
              }}
              className={SAMPLE_LINK}
            >
              skanu faktury
            </button>
            .
          </>
        )}
      </p>
    </section>
  );
}
