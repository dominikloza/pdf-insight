import { useCallback, useEffect, useRef, useState } from 'react';
import { requestAnalysis } from '../api/client';
import { getApiUrl } from '../api/config';
import { analyzeDocument, type AnalysisOutcome, type AnalysisStage } from './analyzeDocument';
import { AppError, toAppError } from './errors';
import { pickSingleFile } from './fileValidation';
import { extractPdfText } from './pdfText';

/**
 * F-06: jawna maszyna stanów — każdy stan UI ma dokładnie jedną reprezentację.
 * `success.savedAt` ≠ null oznacza wynik otwarty z historii (F-09) — bez obiektu File i bez wywołania API.
 */
export type AnalysisState =
  | { status: 'idle'; fileError: AppError | null }
  | { status: 'processing'; file: File; stage: AnalysisStage; startedAt: number }
  | { status: 'success'; outcome: AnalysisOutcome; durationMs: number; savedAt: string | null }
  | { status: 'error'; file: File; error: AppError };

export interface CompletedAnalysis {
  file: File;
  outcome: AnalysisOutcome;
  durationMs: number;
}

interface UseAnalysisOptions {
  initialState?: AnalysisState;
  /** Wywoływane po każdej udanej analizie (np. zapis do historii). */
  onSuccess?: (completed: CompletedAnalysis) => void;
}

const INITIAL_STATE: AnalysisState = { status: 'idle', fileError: null };

export function useAnalysis({ initialState = INITIAL_STATE, onSuccess }: UseAnalysisOptions = {}) {
  const [state, setState] = useState<AnalysisState>(initialState);
  const controllerRef = useRef<AbortController | null>(null);
  // Ref zamiast zależności: `run` pozostaje stabilny, a zawsze woła najnowszy callback.
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = useCallback(async (file: File) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const startedAt = performance.now();
    setState({ status: 'processing', file, stage: 'reading', startedAt });

    try {
      const outcome = await analyzeDocument(file, {
        extract: extractPdfText,
        request: requestAnalysis,
        apiUrl: getApiUrl(),
        signal: controller.signal,
        onStage: (stage) => {
          if (!controller.signal.aborted)
            setState({ status: 'processing', file, stage, startedAt });
        },
      });
      if (controller.signal.aborted) return;
      const durationMs = performance.now() - startedAt;
      setState({ status: 'success', outcome, durationMs, savedAt: null });
      onSuccessRef.current?.({ file, outcome, durationMs });
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({ status: 'error', file, error: toAppError(error) });
    }
  }, []);

  /** Wybór pliku: błędy walidacji zostają w stanie pustym (inline przy polu), reszta uruchamia analizę. */
  const selectFiles = useCallback(
    (files: ArrayLike<File>) => {
      const picked = pickSingleFile(files);
      if (picked instanceof AppError) {
        setState({ status: 'idle', fileError: picked });
        return;
      }
      void run(picked);
    },
    [run],
  );

  const retry = useCallback(() => {
    if (state.status === 'error') void run(state.file);
  }, [run, state]);

  /** F-09: pokazuje zapisany wynik bez ponownej analizy. */
  const showSaved = useCallback((outcome: AnalysisOutcome, durationMs: number, savedAt: string) => {
    controllerRef.current?.abort();
    setState({ status: 'success', outcome, durationMs, savedAt });
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    setState(INITIAL_STATE);
  }, []);

  return { state, selectFiles, retry, reset, showSaved };
}
