import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Only the tool's OWN unit tests. Generated/benchmark tests run in isolated
    // child processes via the runner, never through this config.
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['node_modules', 'benchmark/corpus/**', 'dist'],
    environment: 'node',
  },
});
