import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { AnalysisOutcome } from '../lib/analyzeDocument';
import { downloadJson, serializeResult } from '../lib/download';
import {
  formatAmount,
  formatDateTime,
  formatDocumentType,
  formatIsoDate,
  formatLanguage,
  formatPages,
  formatSeconds,
  polishTypography,
  truncateMiddle,
} from '../lib/format';
import { Button } from './Button';
import { CheckIcon, ClockIcon, CopyIcon, DownloadIcon } from './icons';
import { Tabs } from './Tabs';

interface ResultViewProps {
  outcome: AnalysisOutcome;
  durationMs: number;
  /** Ustawione, gdy wynik otwarto z historii (F-09). */
  savedAt: string | null;
  onReset: () => void;
}

type TabKey = 'results' | 'json';

const TABS = [
  { key: 'results', label: 'Wyniki' },
  { key: 'json', label: 'JSON' },
] as const;

/** Stagger wejścia sekcji: krótkie, nierówne odstępy (emil-design-eng: 30–80 ms). */
function enterDelay(ms: number): CSSProperties {
  return { '--enter-delay': `${String(ms)}ms` } as CSSProperties;
}

function Card({
  title,
  delay,
  className,
  children,
}: {
  title: string;
  delay: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      style={enterDelay(delay)}
      className={`min-w-0 rounded-3xl border border-line bg-surface p-5 animate-enter sm:p-6 ${className ?? ''}`}
    >
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** break-ui: pusta lista to stan, a nie „—”. */
function Empty() {
  return <p className="text-sm text-muted">Brak w dokumencie</p>;
}

function ChipList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <Empty />;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item, index) => (
        <li
          key={`${item}-${String(index)}`}
          className="max-w-full rounded-lg border border-line bg-subtle px-2.5 py-1 text-sm wrap-anywhere"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

function MetaItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  );
}

function useCopyFeedback(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
    return () => {
      window.clearTimeout(id);
    };
  }, [copied]);
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
    });
  };
  return [copied, copy];
}

/** F-05: czytelna prezentacja wyników, podgląd surowego JSON i pobranie pliku .json. */
export function ResultView({ outcome, durationMs, savedAt, onReset }: ResultViewProps) {
  const { result, truncated, analyzedPages, parts, ocr } = outcome;
  const { document, entities } = result;
  const [tab, setTab] = useState<TabKey>('results');
  const [copied, copy] = useCopyFeedback();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const json = serializeResult(result);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className="space-y-4">
      <section
        aria-labelledby="result-heading"
        className="rounded-3xl border border-line bg-surface p-5 animate-enter sm:p-8"
      >
        {savedAt ? (
          <p className="flex items-center gap-1.5 text-sm font-medium text-muted">
            <ClockIcon className="size-4" />Z historii · zapisano{' '}
            <time dateTime={savedAt}>{formatDateTime(savedAt)}</time>
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <CheckIcon className="size-4" strokeWidth={2.5} />
            Analiza gotowa w {formatSeconds(durationMs)}
          </p>
        )}
        <h2
          id="result-heading"
          ref={headingRef}
          tabIndex={-1}
          className="mt-2 text-2xl font-semibold outline-none wrap-anywhere sm:text-3xl"
        >
          {document.title ?? document.fileName}
        </h2>

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <MetaItem label="Typ" value={formatDocumentType(document.type)} />
          <MetaItem label="Język" value={formatLanguage(document.language)} />
          <MetaItem
            label="Data dokumentu"
            value={
              document.date ? (
                <time dateTime={document.date}>{formatIsoDate(document.date)}</time>
              ) : (
                <span className="font-normal text-muted">brak</span>
              )
            }
          />
          <MetaItem label="Liczba stron" value={formatPages(document.pages)} />
        </dl>
        <p className="mt-3 truncate text-sm text-muted" title={document.fileName}>
          Plik: {truncateMiddle(document.fileName, 36)}
        </p>

        {ocr && (
          <p className="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-ink">
            Dokument nie ma warstwy tekstowej (skan) — tekst odczytano z obrazów stron przy pomocy
            AI (OCR). Sprawdź kluczowe dane w oryginale.
          </p>
        )}
        {parts > 1 && (
          <p className="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-ink">
            Długi dokument — przeanalizowano go w {parts} częściach, a wyniki połączono w jeden
            raport.
          </p>
        )}
        {truncated && (
          <p className="mt-4 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning-ink">
            {analyzedPages > 0
              ? `Dokument przekracza limit analizy — przeanalizowano strony 1–${String(analyzedPages)} z ${String(document.pages)}.`
              : 'Dokument przekracza limit analizy — przeanalizowano tylko początek pierwszej strony.'}
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            onClick={() => {
              downloadJson(result);
            }}
          >
            <DownloadIcon className="size-4.5" />
            Pobierz JSON
          </Button>
          <Button variant="secondary" onClick={onReset}>
            Analizuj inny plik
          </Button>
        </div>
      </section>

      <Tabs tabs={TABS} active={tab} onChange={setTab} label="Widok wyniku">
        {tab === 'results' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title="Podsumowanie" delay={40} className="sm:col-span-2">
              <p className="max-w-[65ch] text-[17px] leading-relaxed">
                {polishTypography(result.summary)}
              </p>
            </Card>

            <Card title="Kluczowe punkty" delay={90} className="sm:col-span-2">
              <ol className="space-y-2.5">
                {result.keyPoints.map((point, index) => (
                  <li key={`${point}-${String(index)}`} className="flex gap-3">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 wrap-anywhere">{polishTypography(point)}</span>
                  </li>
                ))}
              </ol>
            </Card>

            <Card title="Kwoty" delay={130}>
              {entities.amounts.length === 0 ? (
                <Empty />
              ) : (
                <ul className="divide-y divide-line">
                  {entities.amounts.map((amount, index) => (
                    <li
                      key={`${amount.context}-${String(index)}`}
                      className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0"
                    >
                      <span className="min-w-0 text-sm text-muted wrap-anywhere">
                        {amount.context}
                      </span>
                      {/* break-ui: kwot nigdy nie ucinamy; tabular-nums wyrównuje cyfry. */}
                      <span className="shrink-0 text-right text-sm font-semibold whitespace-nowrap tabular-nums">
                        {formatAmount(amount.value, amount.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Daty" delay={160}>
              {entities.dates.length === 0 ? (
                <Empty />
              ) : (
                <ul className="divide-y divide-line">
                  {entities.dates.map((entry, index) => (
                    <li
                      key={`${entry.context}-${String(index)}`}
                      className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0"
                    >
                      <span className="min-w-0 text-sm text-muted wrap-anywhere">
                        {entry.context}
                      </span>
                      <span className="shrink-0 text-right text-sm font-semibold whitespace-nowrap tabular-nums">
                        {entry.date ? (
                          <time dateTime={entry.date}>{formatIsoDate(entry.date)}</time>
                        ) : (
                          <span className="font-normal text-muted">data nieokreślona</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Organizacje" delay={190}>
              <ChipList items={entities.organizations} />
            </Card>

            <Card title="Osoby" delay={220}>
              <ChipList items={entities.people} />
            </Card>

            <Card title="Słowa kluczowe" delay={250} className="sm:col-span-2">
              <ChipList items={result.keywords} />
            </Card>
          </div>
        ) : (
          <div className="rounded-3xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
              <p className="text-sm text-muted">Dane zgodne ze schematem, gotowe do pobrania.</p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="h-9 px-3 text-sm"
                  onClick={() => {
                    copy(json);
                  }}
                >
                  {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
                  {copied ? 'Skopiowano' : 'Kopiuj'}
                </Button>
                <Button
                  variant="secondary"
                  className="h-9 px-3 text-sm"
                  onClick={() => {
                    downloadJson(result);
                  }}
                >
                  <DownloadIcon className="size-4" />
                  Pobierz
                </Button>
              </div>
            </div>
            {/* React escapuje tekst — JSON wyświetlamy jako zwykły tekst (bez dangerouslySetInnerHTML). */}
            <pre className="max-h-128 overflow-auto p-4 font-mono text-[13px] leading-relaxed sm:p-5">
              <code>{json}</code>
            </pre>
          </div>
        )}
      </Tabs>
      <p className="sr-only" aria-live="polite">
        {copied ? 'Skopiowano JSON do schowka' : ''}
      </p>
    </div>
  );
}
