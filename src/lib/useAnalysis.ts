import { useCallback, useEffect, useRef, useState } from 'react';
import { requestAnalysis, requestMerge, requestScan } from '../api/client';
import { getApiUrl } from '../api/config';
import {
  analyzeDocument,
  type AnalysisOutcome,
  type AnalysisProgress,
  type AnalysisStage,
} from './analyzeDocument';
import { AppError, toAppError } from './errors';
import { pickSingleFile } from './fileValidation';
import { extractPdfText, renderPdfPages } from './pdfText';

/**
 * F-06: jawna maszyna stanów — każdy stan UI ma dokładnie jedną reprezentację.
 * `success.savedAt` ≠ null oznacza wynik otwarty z historii (F-09) — bez obiektu File i bez wywołania API.
 */
export type AnalysisState =
  | { status: 'idle'; fileError: AppError | null }
  | {
      status: 'processing';
      file: File;
      stage: AnalysisStage;
      /** F-08: postęp fragmentów długiego dokumentu; null = analiza w jednym kroku. */
      progress: AnalysisProgress | null;
      /** F-10: dokument okazał się skanem — analiza obrazów stron (OCR). */
      ocr: boolean;
      startedAt: number;
    }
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

/**
 * TYLKO DEV: `?chunkChars=8000` wymusza mniejsze fragmenty, żeby przetestować F-08 na krótkim pliku
 * przykładowym. W produkcji `import.meta.env.DEV` jest stałą `false` i cała gałąź znika z bundla.
 */
function devChunkChars(): number | undefined {
  if (!import.meta.env.DEV) return undefined;
  const value = Number(new URLSearchParams(window.location.search).get('chunkChars'));
  return Number.isFinite(value) && value >= 1000 ? value : undefined;
}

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
    let stage: AnalysisStage = 'reading';
    let progress: AnalysisProgress | null = null;
    let ocr = false;
    const publish = () => {
      if (!controller.signal.aborted) {
        setState({ status: 'processing', file, stage, progress, ocr, startedAt });
      }
    };
    publish();

    try {
      const outcome = await analyzeDocument(file, {
        extract: extractPdfText,
        request: requestAnalysis,
        merge: requestMerge,
        renderScan: renderPdfPages,
        requestScan,
        apiUrl: getApiUrl(),
        signal: controller.signal,
        chunkChars: devChunkChars(),
        onStage: (next) => {
          stage = next;
          if (next === 'rendering') ocr = true;
          publish();
        },
        onProgress: (next) => {
          progress = next;
          // Ukończony fragment kończy ewentualną ponowną próbę — komunikat „ponawiam” znika.
          if (stage === 'retrying') stage = 'analyzing';
          publish();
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
