import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// GitHub Pages serwuje aplikację pod podścieżką /<nazwa-repo>/.
// W GitHub Actions nazwa repo pochodzi z GITHUB_REPOSITORY ("owner/repo"),
// lokalnie używamy domyślnej nazwy. Dzięki temu zmiana nazwy repo nie psuje deployu.
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'pdf-insight';

export default defineConfig({
  base: `/${repoName}/`,
  plugins: [react(), tailwindcss()],
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
