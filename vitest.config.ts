import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fsModuleCache: true,
    // `tools/compat` specs are run inside isolated projects by
    // `tools/compat/run.ts` — never as part of the monorepo test run.
    exclude: [...configDefaults.exclude, 'tools/compat/**'],
    // Affected-test selection (`vitest --changed`) resolves tests through the
    // import graph. Files that change how modules resolve or compile are
    // invisible to that graph, so they rerun the full suite instead.
    forceRerunTriggers: [
      '**/package.json',
      '**/{vitest,vite}.config.*',
      '**/tsconfig.json',
    ],
    pool: 'forks',
    include: ['packages/*/test/**/*.vitest.ts'],
    testTimeout: 5000,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      thresholds: {
        '100': true,
      },
    },
  },
});
