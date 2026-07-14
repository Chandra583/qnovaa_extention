// QNovaa ESLint flat config — typescript-eslint strict + stylistic.
// Enforces the rules.md 🔒 boundaries: core is platform-free (no React, no chrome.*),
// no console in core, no `any` anywhere. Do not disable rules file-wide (rules.md §1).
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/playwright-report/**'] },
  eslint.configs.recommended,
  tseslint.configs.strict,
  tseslint.configs.stylistic,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // stub bodies keep locked signatures; underscore marks intentionally unused params
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // 🔒 packages/core is platform-free: no React, no chrome types, no console.
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: '🔒 core is platform-free (rules.md §2 Architecture).' },
            { name: 'react-dom', message: '🔒 core is platform-free (rules.md §2 Architecture).' },
          ],
          patterns: [
            { group: ['react/*', 'react-dom/*'], message: '🔒 core is platform-free.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'chrome', message: '🔒 core never touches chrome.* — use an adapter (rules.md §2).' },
      ],
      'no-console': 'error',
    },
  },
  {
    // Apps: browser + chrome extension globals; console.warn/error allowed during dev.
    files: ['apps/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, chrome: 'readonly' },
    },
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Worker-scoped files (module workers): worker globals, not window.
    files: ['apps/extension/src/worker/**/*.ts'],
    languageOptions: {
      globals: { ...globals.worker },
    },
  },
  {
    // Node-context config and e2e files.
    files: ['**/*.config.{ts,mjs}', 'apps/extension/e2e/**/*.ts', 'apps/extension/playwright.config.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);
