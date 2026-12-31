/**
 * Root config: repo-wide format, lint and staged passes, and the aggregate
 * `ci`, `check`, `check:dist` and `test:coverage` tasks. Builds and test
 * suites live in each package's own vite.config.ts.
 */

import { recommended } from '@effect/tsgo/oxlint-presets';
import effect from '@enfect/oxlint';
import { defineConfig } from 'vite-plus';
import eslintPluginSvelte from 'eslint-plugin-svelte';

/** The Effect code: the only files the Effect lint rules apply to. */
const EFFECT_FILES = [
  'packages/prosekit-utilities/src/**/*.ts',
  'packages/prosekit-utilities/tests/**/*.ts',
  'packages/prosekit-flowchart/src/lib/node/**/*.ts',
  'packages/prosekit-flowchart/tests/node/**/*.ts',
];

/** A preset's rules with every `warn` raised to `error`. */
const atError = (rules: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(rules ?? {}).map(([name, level]) => [
      name,
      level === 'warn'
        ? 'error'
        : Array.isArray(level) && level[0] === 'warn'
          ? ['error', ...level.slice(1)]
          : level,
    ]),
  );

// eslint-plugin-svelte's `recommended` rules. oxlint lints only the `<script>`
// blocks, so its template rules never fire.
const svelteRecommended = Object.assign(
  {},
  ...eslintPluginSvelte.configs.recommended.flatMap((c) =>
    c.name === 'svelte:recommended:rules' ? [c.rules] : [],
  ),
);

export default defineConfig({
  // oxfmt can't format `.svelte`, so it is only linted. Lint runs without
  // `--fix`, so no type-aware autofix lands unverified.
  staged: {
    '*.{js,ts,css,json,md}': [
      'vp check --fix --no-lint',
      'vp check --no-fmt --no-error-on-unmatched-pattern',
    ],
    '*.svelte': 'vp lint --no-error-on-unmatched-pattern',
  },

  run: {
    tasks: {
      // The API reference the Pages workflow publishes. Examples are
      // rendered but not compiled (`tscExecutable: "true"` in docgen.json).
      docgen: {
        command: "echo 'docgen: every package documented'",
        dependsOn: [
          '@thomasfosterau/prosekit-utilities#docgen',
          '@thomasfosterau/prosekit-svelte#docgen',
          '@thomasfosterau/prosekit-flowchart#docgen',
        ],
        cache: false,
      },
      // Everything CI runs, fail-fast; `pnpm audit` needs the network. The
      // Svelte packages' tsconfigs extend `$app/tsconfig`, which `sync` writes.
      ci: {
        command: [
          'vp run -r sync',
          'vp check',
          'vp run check',
          'vp run --filter ./packages/prosekit-utilities test:coverage',
          "vp run --filter '!./packages/prosekit-utilities' test:unit",
          'vp run -r build',
          'vp run check:dist',
          'vp run --filter ./packages/prosekit-svelte storybook:build',
          'pnpm audit --audit-level high',
        ],
        cache: false,
      },
      // The `latest` CI leg: only what runs on Node, so the Node-independent
      // gates run once (create's docs/testing.md).
      'ci:node': {
        command:
          "vp run -r sync && vp run --filter ./packages/prosekit-utilities test:coverage && vp run --filter '!./packages/prosekit-utilities' test:unit && vp run -r build && vp run check:dist",
        cache: false,
      },
      // Every package's `check`, then the root project (this file and
      // `scripts/`).
      check: {
        command: 'tsc -p tsconfig.json',
        dependsOn: [{ from: 'dependencies', task: 'check' }],
        cache: false,
      },
      // Entry-point import boundaries and `"sideEffects": false`, on the
      // built `dist/`.
      'check:dist': {
        command: 'node scripts/check-dist-boundaries.ts',
        dependsOn: [{ from: 'dependencies', task: 'build' }],
        cache: false,
      },
      // The release job's publish script (.github/workflows/release.yml),
      // after every build and `check:dist`: pnpm publishes each public
      // package whose version is not on npm yet, in dependency order, under
      // OIDC trusted publishing, rewriting `workspace:` / `catalog:`
      // specifiers; then `changeset git-tag` tags each version not tagged yet
      // and reports the tags to `changesets/action` through
      // `CHANGESETS_OUTPUT`, which pushes them and creates the GitHub
      // releases. Uncached, so it sees the full environment; a failed publish
      // stops before tagging, and a re-run publishes only what is missing.
      release: {
        command: [
          'vp pm publish -r --access public --no-git-checks -- --ignore-scripts',
          'changeset git-tag',
        ],
        dependsOn: ['check:dist'],
        cache: false,
      },
      // What `release` would publish, without publishing or tagging.
      'release:dry-run': {
        command: 'vp pm publish -r --access public --dry-run --no-git-checks -- --ignore-scripts',
        dependsOn: ['check:dist'],
        cache: false,
      },
      fallow: { command: 'vp exec fallow --summary', cache: false },
      // The pre-commit gate; it reads the coverage map `test:coverage` writes.
      'fallow:audit': {
        command: 'vp exec fallow audit --base origin/trunk --quiet',
        dependsOn: ['test:coverage'],
        cache: false,
      },
      // Every suite under one istanbul map, which `fallow audit` reads. One
      // vitest process, so the builds and `svelte-kit sync` the suites need
      // are named explicitly.
      'test:coverage': {
        command: 'vp test run --coverage',
        dependsOn: [
          '@thomasfosterau/prosekit-utilities#build',
          '@thomasfosterau/prosekit-svelte#build',
          '@thomasfosterau/prosekit-flowchart#sync',
        ],
        cache: false,
      },
    },
  },

  lint: {
    ignorePatterns: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.svelte-kit/**',
      '**/storybook-static/**',
      '**/coverage/**',
    ],
    plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'import', 'promise', 'vitest', 'jsdoc'],
    categories: {
      correctness: 'error',
      suspicious: 'error',
      perf: 'error',
    },
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      // `_tag` is Effect's discriminant, read on every tagged value and error.
      'eslint/no-underscore-dangle': ['error', { allow: ['_tag'] }],
      // Vitest's `expect(value, message)` takes a failure message second.
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
      // `expectSurvives` reads Markdown back and asserts on what it means.
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'expectSurvives'] }],
      // `it.effect` bodies are test blocks; `expect` inside them is not
      // standalone.
      'vitest/no-standalone-expect': ['error', { additionalTestBlockFunctions: ['it.effect'] }],
      // Stylesheets, and jest-dom's matcher registration in test setup.
      'import/no-unassigned-import': [
        'error',
        { allow: ['**/*.css', '@testing-library/jest-dom/vitest'] },
      ],
      ...svelteRecommended,
    },
    jsPlugins: [
      { name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' },
      { name: 'svelte', specifier: 'eslint-plugin-svelte' },
      ...effect.configs.recommended.jsPlugins,
    ],
    overrides: [
      {
        files: EFFECT_FILES,
        plugins: recommended.plugins ?? [],
        rules: {
          ...atError(recommended.rules),
          ...atError(effect.configs.recommended.rules),
          'typescript/no-unsafe-type-assertion': 'error',
        },
      },
      // Schemas built at runtime from configuration have no static type to
      // decode into; each assertion carries a `SAFETY:` comment.
      {
        files: [
          'packages/prosekit-utilities/src/derive/Registry.ts',
          'packages/prosekit-utilities/src/prosekit/document-schema.ts',
          'packages/prosekit-utilities/src/document-envelope.ts',
          'packages/prosekit-utilities/tests/derive/Attribute.test.ts',
        ],
        rules: {
          'effect/casting-awareness': 'off',
          'typescript/no-unsafe-type-assertion': 'off',
        },
      },
      // Walks that run over every node of a document, per write or per
      // response. Loops with an early return and native sets took the
      // allow-list walk of a 500-paragraph document from 0.57 ms to 0.32 ms;
      // the Markdown inline pass edits its pieces in place as delimiters
      // resolve.
      {
        files: [
          'packages/prosekit-utilities/src/allow-list.ts',
          'packages/prosekit-utilities/src/markdown/inline.ts',
          'packages/prosekit-utilities/src/markdown/serialiser.ts',
        ],
        rules: {
          'effect/avoid-native-object-helpers': 'off',
          'effect/imperative-loops': 'off',
          'effect/prefer-option-over-null': 'off',
        },
      },
    ],
    // `typeCheck` stays off: tsrs can't type `.svelte` imports, so it
    // reports false errors in the Svelte suites. `vp run check` type-checks.
    options: {
      typeAware: true,
      typeCheck: false,
    },
  },

  test: {
    projects: ['packages/*/vite.config.ts'],
    coverage: {
      provider: 'istanbul',
      reporter: ['text-summary', 'json-summary', 'json'],
      reportsDirectory: './coverage',
      include: ['packages/*/src/lib/**/*.{ts,svelte}', 'packages/prosekit-utilities/src/**/*.ts'],
      exclude: ['**/*.d.ts'],
    },
  },

  fmt: {
    ignorePatterns: ['**/dist/**', '**/.svelte-kit/**', '**/storybook-static/**'],
    singleQuote: true,
    semi: true,
    sortTailwindcss: {},
    overrides: [
      {
        files: ['**/*.md'],
        options: {
          proseWrap: 'never',
        },
      },
    ],
  },
});
