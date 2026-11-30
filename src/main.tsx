import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import type { AnalysisState } from './lib/useAnalysis';

async function bootstrap() {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Nie znaleziono elementu #root.');
  }

  // Podgląd stanów tylko w dev — `import.meta.env.DEV` to stała, więc w produkcji
  // cała gałąź (i moduły podglądu) zostaje usunięta z bundla.
  let initialState: AnalysisState | undefined;
  let devBar = null;
  if (import.meta.env.DEV) {
    const [{ getPreviewState }, { DevPreviewBar }] = await Promise.all([
      import('./lib/devPreview'),
      import('./components/DevPreviewBar'),
    ]);
    initialState = getPreviewState(window.location.search);
    devBar = <DevPreviewBar />;
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App initialState={initialState} />
      {devBar}
    </StrictMode>,
  );
}

void bootstrap();
