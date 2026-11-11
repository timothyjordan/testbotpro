import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      '.agents/**',
      // Generated at build time (baked GA4 config); see inject-telemetry-config.mjs.
      'src/generated/**',
      'benchmark/corpus/**',
      'coverage',
      // Gitignored run artifacts (generated tests, installed packages, work dirs).
      '.testbotpro/**',
      '.tmp-testbotpro/**',
      'benchmark/results/**',
      'study/.sweep/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Browser client script for the static site.
    files: ['site/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
);
