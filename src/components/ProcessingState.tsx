import { useEffect, useRef, useState } from 'react';
import type { AnalysisProgress, AnalysisStage } from '../lib/analyzeDocument';
import { cx } from '../lib/cx';
import { formatSeconds } from '../lib/format';
import { Button } from './Button';
import { FileChip } from './FileChip';
import { CheckIcon, Spinner } from './icons';

interface ProcessingStateProps {
  file: File;
  stage: AnalysisStage;
  /** F-08: postęp fragmentów długiego dokumentu; null = analiza w jednym kroku. */
  progress: AnalysisProgress | null;
  /** F-10: dokument okazał się skanem — analiza obrazów stron. */
  ocr: boolean;
  startedAt: number;
  onCancel: () => void;
}

type StepKey = 'reading' | 'rendering' | 'analyzing' | 'merging';

interface Step {
  key: StepKey;
  label: string;
}

function useElapsed(startedAt: number): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(performance.now());
    }, 100);
    return () => {
      window.clearInterval(id);
    };
  }, []);
  return Math.max(0, now - startedAt);
}

/** Etap przebiegu → wiersz listy (ponowna próba to nadal etap analizy). */
const STAGE_STEP: Record<AnalysisStage, StepKey> = {
  reading: 'reading',
  rendering: 'rendering',
  analyzing: 'analyzing',
  retrying: 'analyzing',
  merging: 'merging',
};

function buildSteps(progress: AnalysisProgress | null, ocr: boolean): Step[] {
  if (ocr) {
    return [
      { key: 'reading', label: 'Odczyt tekstu z PDF — brak warstwy tekstowej (skan)' },
      { key: 'rendering', label: 'Przygotowanie obrazów stron' },
      { key: 'analyzing', label: 'Odczyt skanu (OCR) i analiza AI' },
    ];
  }
  if (progress !== null && progress.total > 1) {
    return [
      { key: 'reading', label: 'Odczyt tekstu z PDF' },
      { key: 'analyzing', label: `Analiza AI w ${String(progress.total)} częściach` },
      { key: 'merging', label: 'Łączenie wyników w jeden raport' },
    ];
  }
  return [
    { key: 'reading', label: 'Odczyt tekstu z PDF' },
    { key: 'analyzing', label: 'Analiza AI: podsumowanie i dane' },
  ];
}

/** F-06: stan ładowania z etapami — użytkownik widzi, co się dzieje, a nie tylko spinner. */
export function ProcessingState({
  file,
  stage,
  progress,
  ocr,
  startedAt,
  onCancel,
}: ProcessingStateProps) {
  const elapsed = useElapsed(startedAt);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inParts = progress !== null && progress.total > 1;
  const steps = buildSteps(progress, ocr);
  const activeIndex = steps.findIndex((step) => step.key === STAGE_STEP[stage]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="processing-heading"
      aria-busy="true"
      className="rounded-3xl border border-line bg-surface p-5 animate-enter sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2
          id="processing-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none sm:text-xl"
        >
          Analizuję dokument…
        </h2>
        {/* tabular-nums: licznik nie „skacze” przy zmianie cyfr. */}
        <p className="text-sm text-muted tabular-nums" aria-hidden="true">
          {formatSeconds(elapsed)}
        </p>
      </div>

      <div className="mt-4">
        <FileChip file={file} />
      </div>

      <ol className="mt-6 space-y-3">
        {steps.map((step, index) => {
          const done = index < activeIndex;
          const active = index === activeIndex;
          return (
            <li key={step.key} className="flex items-start gap-3">
              <span
                className={cx(
                  'grid size-6 shrink-0 place-items-center rounded-full',
                  done && 'bg-success text-surface',
                  active && 'text-accent',
                  !done && !active && 'border border-line-strong',
                )}
              >
                {done && <CheckIcon className="size-4" strokeWidth={2.5} />}
                {active && <Spinner className="size-6" />}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={cx('text-[15px]', active ? 'font-medium' : done ? '' : 'text-muted')}>
                  {step.label}
                  <span className="sr-only">
                    {done ? ' — zakończono' : active ? ' — w toku' : ' — oczekuje'}
                  </span>
                </p>

                {step.key === 'analyzing' && inParts && (
                  <div className="mt-2 max-w-xs">
                    {/* Postęp przez transform: scaleX — animujemy tylko transform (emil-design-eng). */}
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-subtle"
                      role="progressbar"
                      aria-label="Postęp analizy fragmentów"
                      aria-valuemin={0}
                      aria-valuemax={progress.total}
                      aria-valuenow={progress.completed}
                    >
                      <div
                        className="h-full origin-left rounded-full bg-accent transition-transform duration-300 ease-out-strong"
                        style={{
                          transform: `scaleX(${String(progress.completed / progress.total)})`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted tabular-nums">
                      {/* „z N części” — dopełniacz ma tę samą formę dla każdej liczby. */}
                      Ukończono {progress.completed} z {progress.total} części
                    </p>
                  </div>
                )}

                {active && stage === 'retrying' && (
                  <p className="mt-0.5 text-sm text-warning-ink animate-enter">
                    Odpowiedź AI nie przeszła walidacji — automatycznie ponawiam.
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-6 text-sm text-muted">
        {ocr
          ? 'Odczyt skanu trwa dłużej niż analiza tekstu — zwykle 10–40 sekund.'
          : inParts
            ? 'Długi dokument jest analizowany w częściach — może to potrwać do minuty.'
            : 'Zwykle trwa to 5–15 sekund.'}
      </p>

      <div className="mt-4 border-t border-line pt-4">
        <Button variant="ghost" onClick={onCancel} className="-ml-2">
          Anuluj
        </Button>
      </div>
    </section>
  );
}
