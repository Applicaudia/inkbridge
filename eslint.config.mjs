// inkbridge monorepo eslint flat config.
// Ported guardrails from the source product repo, adapted to the library:
// - import boundaries: the framework-free core never imports react/react-
//   native; the web entry never imports react-native; the native entry never
//   imports react-native-web; nothing imports product design-system aliases.
// - examples import the package by NAME, never deep paths into its src/.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const FRAMEWORK_FREE_CORE_PATTERNS = [
  { group: ['react', 'react-dom', 'react-native', 'react-native/*', 'react-native-web', 'react-native-svg', 'react-native-gesture-handler', 'react-native-view-shot'], message: 'core/ stays framework-free: no react/react-native imports.' },
  { group: ['@common/*', '@abstractions/*'], message: 'product path aliases never enter the library; import by relative path or package name.' },
];

const WEB_ENTRY_PATTERNS = [
  { group: ['react-native', 'react-native/*', 'react-native-web', 'react-native-svg', 'react-native-gesture-handler', 'react-native-view-shot'], message: 'the web entry must not import react-native packages.' },
  { group: ['@common/*', '@abstractions/*'], message: 'product path aliases never enter the library; import by relative path or package name.' },
];

const NATIVE_ENTRY_PATTERNS = [
  { group: ['react-native-web', 'react-dom'], message: 'the native entry must not import react-native-web/react-dom.' },
  { group: ['@common/*', '@abstractions/*'], message: 'product path aliases never enter the library; import by relative path or package name.' },
];

const EXAMPLE_DEEP_IMPORT_PATTERNS = [
  { group: ['@applicaudia/inkbridge/src/**', '@applicaudia/inkbridge/jest/**'], message: 'examples resolve the package by NAME via the exports map, never deep paths into src/.' },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.expo/**',
      'examples/*/android/**',
      'examples/*/ios/**',
      '**/*.cjs',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['packages/inkbridge/src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: FRAMEWORK_FREE_CORE_PATTERNS }],
    },
  },
  {
    files: ['packages/inkbridge/src/web/**/*.{ts,tsx}', 'packages/inkbridge/src/index.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: WEB_ENTRY_PATTERNS }],
    },
  },
  {
    files: ['packages/inkbridge/src/native/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: NATIVE_ENTRY_PATTERNS }],
    },
  },
  {
    files: ['examples/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: EXAMPLE_DEEP_IMPORT_PATTERNS }],
    },
  },
  {
    // Metro/expo config files are plain Node JS by convention.
    files: ['**/metro.config.js', '**/babel.config.*'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'prefer-const': 'error',
    },
  },
);
