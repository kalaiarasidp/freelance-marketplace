// Root ESLint config — applies to both /client and /server.
// Uses CommonJS (.cjs) so Node resolves it regardless of package "type".
//
// Design decision: one root config with per-glob overrides keeps rules
// consistent while letting client (React JSX) and server (Node only) differ.

module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'prettier', // must be last — disables rules that conflict with Prettier
  ],
  rules: {
    // Strict TypeScript — mirrors tsconfig "strict: true"
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/explicit-function-return-type': 'off', // inferred is fine
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    // Allow console.error/warn in server code; block bare console.log
    'no-console': ['warn', { allow: ['error', 'warn'] }],
  },
  overrides: [
    // ── Client (React + JSX) ─────────────────────────────────────────────────
    {
      files: ['client/src/**/*.ts', 'client/src/**/*.tsx'],
      extends: [
        'plugin:react/recommended',
        'plugin:react-hooks/recommended',
      ],
      settings: { react: { version: 'detect' } },
      rules: {
        'react/react-in-jsx-scope': 'off', // React 17+ JSX transform
      },
    },
    // ── Test files ───────────────────────────────────────────────────────────
    {
      files: ['**/*.test.ts', '**/*.spec.ts'],
      rules: {
        // Test assertions sometimes need non-null assertions
        '@typescript-eslint/no-non-null-assertion': 'off',
        // Allow require() in test helpers
        '@typescript-eslint/no-var-requires': 'off',
      },
    },
    // ── Config files (CJS) ───────────────────────────────────────────────────
    {
      files: ['*.cjs', '*.config.ts', '*.config.js'],
      rules: {
        '@typescript-eslint/no-var-requires': 'off',
      },
    },
  ],
  ignorePatterns: ['dist/', 'node_modules/', 'coverage/'],
};
