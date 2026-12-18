import js from '@eslint/js';
import globals from 'globals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-e2e', 'code', 'documentation',  'coverage', 'playwright-report', 'test-results', 'src/api/generated', 'e2e/mint-tokens.cjs'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.strict.rules,
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
      // roadmap A-3.1: no console, no any
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // roadmap A-4.2: user-written text is never rendered as HTML
      'no-restricted-syntax': ['error', { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Never render HTML from data (roadmap A-4.2).' }],
    },
  },
  {
    // tests and the Playwright files: the test helpers use looser patterns
    files: ['**/*.test.{ts,tsx}', 'src/test/**', 'e2e/**', 'playwright.config.ts', 'vite.config.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // plain Node files: not part of the TypeScript project, so no type-aware rules
    files: ['scripts/**/*.mjs', '*.config.js', 'postcss.config.cjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  { files: ['scripts/**/*.mjs', '*.config.js', 'postcss.config.cjs'], ...tseslint.configs.disableTypeChecked },
);
