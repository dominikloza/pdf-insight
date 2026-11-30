import { useCallback, useEffect, useState } from 'react';
import { AppFooter } from './components/AppFooter';
import { AppHeader } from './components/AppHeader';
import { ErrorState } from './components/ErrorState';
import { FileDropzone, type SampleKind } from './components/FileDropzone';
import { HistoryList } from './components/HistoryList';
import { PrivacyNotice } from './components/PrivacyNotice';
import { ProcessingState } from './components/ProcessingState';
import { ResultView } from './components/ResultView';
import { AppError } from './lib/errors';
import type { HistoryEntry } from './lib/history';
import { useAnalysis, type AnalysisState, type CompletedAnalysis } from './lib/useAnalysis';
import { useHistory } from './lib/useHistory';

/** Pliki przykładowe w public/: umowa z warstwą tekstową i skan faktury bez niej (F-10). */
const SAMPLE_FILES: Record<SampleKind, string> = {
  contract: 'przyklad-umowa.pdf',
  scan: 'przyklad-skan-faktura.pdf',
};

/** Komunikat dla czytników ekranu przy każdej zmianie stanu (aria-live). */
function liveMessage(state: AnalysisState): string {
  switch (state.status) {
    case 'idle':
      return state.fileError?.message ?? '';
    case 'processing':
      if (state.stage === 'reading') return 'Odczytuję tekst z pliku PDF.';
      if (state.stage === 'rendering')
        return 'Dokument to skan bez tekstu — przygotowuję obrazy stron.';
      return 'Trwa analiza AI.';
    case 'success':
      return state.savedAt
        ? 'Otwarto zapisany wynik z historii.'
        : 'Analiza zakończona. Wyniki są gotowe.';
    case 'error':
      return `Błąd: ${state.error.message}`;
  }
}

/**
 * Aplikacja jednoekranowa — bez routera, więc bez problemów z History API na GitHub Pages
 * (CLAUDE.md §3, pułapka 2).
 */
export function App({ initialState }: { initialState?: AnalysisState }) {
  const history = useHistory();
  const { add: addToHistory } = history;
  const onSuccess = useCallback(
    ({ file, outcome, durationMs }: CompletedAnalysis) => {
      addToHistory({
        fileSize: file.size,
        model: outcome.model,
        durationMs,
        truncated: outcome.truncated,
        analyzedPages: outcome.analyzedPages,
        parts: outcome.parts,
        ocr: outcome.ocr,
        result: outcome.result,
      });
    },
    [addToHistory],
  );
  const { state, selectFiles, retry, reset, showSaved } = useAnalysis({ initialState, onSuccess });

  const openFromHistory = (entry: HistoryEntry) => {
    showSaved(
      {
        result: entry.result,
        model: entry.model,
        truncated: entry.truncated,
        analyzedPages: entry.analyzedPages,
        parts: entry.parts ?? 1,
        ocr: entry.ocr ?? false,
      },
      entry.durationMs,
      entry.savedAt,
    );
  };
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState<AppError | null>(null);

  // Upuszczenie pliku poza strefą nie może otworzyć PDF-a w karcie (i porzucić aplikacji).
  useEffect(() => {
    const prevent = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const loadSample = async (kind: SampleKind) => {
    const fileName = SAMPLE_FILES[kind];
    setSampleLoading(true);
    setSampleError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}${fileName}`);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      selectFiles([new File([blob], fileName, { type: 'application/pdf' })]);
    } catch {
      setSampleError(
        new AppError(
          'NETWORK',
          'Nie udało się pobrać przykładowego pliku. Spróbuj ponownie.',
          true,
        ),
      );
    } finally {
      setSampleLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-svh max-w-3xl flex-col gap-8 px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:gap-10 sm:px-6 sm:pt-16">
      <AppHeader />

      <main className="flex-1 space-y-4">
        {state.status === 'idle' && (
          <>
            <FileDropzone
              error={state.fileError ?? sampleError}
              onFiles={(files) => {
                setSampleError(null);
                selectFiles(files);
              }}
              onUseSample={(kind) => void loadSample(kind)}
              sampleLoading={sampleLoading}
            />
            <HistoryList
              entries={history.entries}
              onOpen={openFromHistory}
              onRemove={history.remove}
              onClear={history.clear}
            />
            <PrivacyNotice />
          </>
        )}

        {state.status === 'processing' && (
          <ProcessingState
            file={state.file}
            stage={state.stage}
            progress={state.progress}
            ocr={state.ocr}
            startedAt={state.startedAt}
            onCancel={reset}
          />
        )}

        {state.status === 'error' && (
          <ErrorState file={state.file} error={state.error} onRetry={retry} onReset={reset} />
        )}

        {state.status === 'success' && (
          <ResultView
            outcome={state.outcome}
            durationMs={state.durationMs}
            savedAt={state.savedAt}
            onReset={reset}
          />
        )}

        <p className="sr-only" aria-live="polite">
          {liveMessage(state)}
        </p>
      </main>

      <AppFooter />
    </div>
  );
}
