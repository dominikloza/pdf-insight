import { useEffect, useRef, useState } from 'react';
import type { AnalysisStage } from '../lib/analyzeDocument';
import { cx } from '../lib/cx';
import { formatSeconds } from '../lib/format';
import { Button } from './Button';
import { FileChip } from './FileChip';
import { CheckIcon, Spinner } from './icons';

interface ProcessingStateProps {
  file: File;
  stage: AnalysisStage;
  startedAt: number;
  onCancel: () => void;
}

const STEPS = [
  { key: 'reading', label: 'Odczyt tekstu z PDF' },
  { key: 'analyzing', label: 'Analiza AI: podsumowanie i dane' },
] as const;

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

/** F-06: stan ładowania z etapami — użytkownik widzi, co się dzieje, a nie tylko spinner. */
export function ProcessingState({ file, stage, startedAt, onCancel }: ProcessingStateProps) {
  const elapsed = useElapsed(startedAt);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const activeIndex = stage === 'reading' ? 0 : 1;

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
        {STEPS.map((step, index) => {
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
              <div className="min-w-0 pt-0.5">
                <p className={cx('text-[15px]', active ? 'font-medium' : done ? '' : 'text-muted')}>
                  {step.label}
                  <span className="sr-only">
                    {done ? ' — zakończono' : active ? ' — w toku' : ' — oczekuje'}
                  </span>
                </p>
                {active && step.key === 'analyzing' && stage === 'retrying' && (
                  <p className="mt-0.5 text-sm text-warning-ink animate-enter">
                    Odpowiedź AI nie przeszła walidacji — automatycznie ponawiam (1/1).
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-6 text-sm text-muted">Zwykle trwa to 5–15 sekund.</p>

      <div className="mt-4 border-t border-line pt-4">
        <Button variant="ghost" onClick={onCancel} className="-ml-2">
          Anuluj
        </Button>
      </div>
    </section>
  );
}
