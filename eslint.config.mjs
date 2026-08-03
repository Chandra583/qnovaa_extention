// QNovaa ESLint flat config — typescript-eslint strict + stylistic.
// Enforces the rules.md 🔒 boundaries: core is platform-free (no React, no chrome.*),
// no console in core, no `any` anywhere. Do not disable rules file-wide (rules.md §1).
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  // history-proxy is a standalone Cloudflare Worker with its own toolchain + types (see its README);
  // it is not part of the extension bundle and is linted/typed by wrangler, not the workspace.
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/playwright-report/**', 'history-proxy/**'] },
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
        { name: 'window', message: '🔒 core is platform-free — no DOM globals (rules.md §2).' },
        { name: 'document', message: '🔒 core is platform-free — no DOM globals (rules.md §2).' },
        { name: 'self', message: '🔒 core must not use worker globals — keep logic pure (rules.md §2).' },
        { name: 'postMessage', message: '🔒 core must not use worker globals — keep logic pure (rules.md §2).' },
        { name: 'importScripts', message: '🔒 core must not use worker globals (rules.md §2).' },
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
    // 🔒 Main-thread code (popup + background) must NEVER import the crypto entry —
    // zero crypto on the main thread (rules.md, phases.md 1.2 DONE, ESLint-enforced).
    files: ['apps/extension/src/popup/**/*.{ts,tsx}', 'apps/extension/src/background/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@qnovaa/core/crypto', '@qnovaa/core/crypto/*'],
              message: '🔒 crypto is worker-only — never import it on the main thread (rules.md, DONE 1.2).',
            },
          ],
        },
      ],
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
    // Node-context config, e2e files, repo scripts (the security gate), and tools/ — the
    // non-workspace scratch tools (see tools/poqeth-kat). Linted, not ignored: they are not
    // shipped, but they are still code someone will read and trust.
    files: ['**/*.config.{ts,mjs}', 'apps/extension/e2e/**/*.ts', 'apps/extension/playwright.config.ts', 'scripts/**/*.mjs', 'tools/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);
