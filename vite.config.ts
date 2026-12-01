import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build works from any subpath (e.g. GitHub Pages).
  base: './',
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'] },
});
