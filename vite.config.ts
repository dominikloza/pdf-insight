import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// GitHub Pages serwuje aplikację pod podścieżką /<nazwa-repo>/.
// W GitHub Actions nazwa repo pochodzi z GITHUB_REPOSITORY ("owner/repo"),
// lokalnie używamy domyślnej nazwy. Dzięki temu zmiana nazwy repo nie psuje deployu.
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'pdf-insight';

// Windows: terminal VS Code startuje z "c:\…", a Vitest rozwiązuje moduły jako "C:/…".
// W pulach `forks`/`threads` różna wielkość litery dysku ładuje `vitest` dwukrotnie i testy padają na
// "Cannot read properties of undefined (reading 'config')". Pula `vmThreads` nie ma tego problemu.
// CI (Linux) używa domyślnej puli.
const testPool = process.platform === 'win32' ? 'vmThreads' : 'forks';

export default defineConfig({
  base: `/${repoName}/`,
  plugins: [react(), tailwindcss()],
  test: {
    pool: testPool,
    include: ['src/**/*.test.{ts,tsx}', 'worker/src/**/*.test.ts'],
    environment: 'node',
  },
});
