import { useEffect, useState } from 'react';
import { AppFooter } from './components/AppFooter';
import { AppHeader } from './components/AppHeader';
import { ErrorState } from './components/ErrorState';
import { FileDropzone } from './components/FileDropzone';
import { PrivacyNotice } from './components/PrivacyNotice';
import { ProcessingState } from './components/ProcessingState';
import { ResultView } from './components/ResultView';
import { AppError } from './lib/errors';
import { useAnalysis, type AnalysisState } from './lib/useAnalysis';

const SAMPLE_FILE_NAME = 'przyklad-umowa.pdf';

/** Komunikat dla czytników ekranu przy każdej zmianie stanu (aria-live). */
function liveMessage(state: AnalysisState): string {
  switch (state.status) {
    case 'idle':
      return state.fileError?.message ?? '';
    case 'processing':
      return state.stage === 'reading' ? 'Odczytuję tekst z pliku PDF.' : 'Trwa analiza AI.';
    case 'success':
      return 'Analiza zakończona. Wyniki są gotowe.';
    case 'error':
      return `Błąd: ${state.error.message}`;
  }
}

/**
 * Aplikacja jednoekranowa — bez routera, więc bez problemów z History API na GitHub Pages
 * (CLAUDE.md §3, pułapka 2).
 */
export function App({ initialState }: { initialState?: AnalysisState }) {
  const { state, selectFiles, retry, reset } = useAnalysis(initialState);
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

  const loadSample = async () => {
    setSampleLoading(true);
    setSampleError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}${SAMPLE_FILE_NAME}`);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      selectFiles([new File([blob], SAMPLE_FILE_NAME, { type: 'application/pdf' })]);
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
              onUseSample={() => void loadSample()}
              sampleLoading={sampleLoading}
            />
            <PrivacyNotice />
          </>
        )}

        {state.status === 'processing' && (
          <ProcessingState
            file={state.file}
            stage={state.stage}
            startedAt={state.startedAt}
            onCancel={reset}
          />
        )}

        {state.status === 'error' && (
          <ErrorState file={state.file} error={state.error} onRetry={retry} onReset={reset} />
        )}

        {state.status === 'success' && (
          <ResultView outcome={state.outcome} durationMs={state.durationMs} onReset={reset} />
        )}

        <p className="sr-only" aria-live="polite">
          {liveMessage(state)}
        </p>
      </main>

      <AppFooter />
    </div>
  );
}
