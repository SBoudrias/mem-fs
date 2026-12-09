# Repository Guidelines

## Project Structure & Module Organization

This repository is a Yarn 4 workspaces monorepo (`packages/*`, `tools/*`).

- `packages/core` (`@mem-fs/core`): the types of a store (`Store`, `FileTransform`, `PipelineOptions`, `isFileTransform`) and the file-state contract (`./state`) shared by `mem-fs` and the tools working on a store; no store, no dependency.
- `packages/mem-fs` (`mem-fs`): vinyl-backed in-memory file store (`Store`, `loadFile`, `isFileTransform`, `create`).
- `packages/mem-fs-editor` (`mem-fs-editor`): high-level file editing helpers (`MemFsEditor`, `create`, `./state`, `./transform`) built on top of a store, depending on `@mem-fs/core` only (`mem-fs` is a development dependency).
- `packages/jsonc` (`@mem-fs/jsonc`): comment-preserving JSONC adapter (`jsonc`, `parse`, `stringify`) for `mem-fs-editor`.
- `packages/ejs` (`@mem-fs/ejs`): EJS template adapter factory (`ejs(options)`) and reference template adapter for `mem-fs-editor`.
- `tools/tsconfig` (`@repo/tsconfig`): shared private TypeScript configuration extending `@sindresorhus/tsconfig`.
- `tools/compat` (`@repo/compat`): backward-compatibility harness that tests published `mem-fs-editor` versions against packed `mem-fs` tarballs (`node tools/compat/run.ts`).

Treat `packages/*/dist` as generated build output.

## Build, Test, and Development Commands

- `yarn install` — install dependencies (Yarn 4 with `enableScripts: false` and `npmMinimalAgeGate`).
- `yarn dev` — Turbo-powered incremental TypeScript builds (`turbo watch tsc`).
- `yarn tsc` — compile all packages to `dist/` via Turbo and type-check root, test, and tool files (`turbo tsc && tsc -p tsconfig.json`).
- `yarn lint` — run the Turbo-cached lint pipeline (`lint:oxlint`, `lint:oxfmt`, `lint:package`, `lint:jscpd`).
- `yarn pretest` — run `yarn tsc && yarn lint`.
- `yarn test` — run Vitest with V8 coverage (`vitest run --coverage`); **100% coverage** is enforced across `packages/*/src/**/*.ts`.
- `yarn vitest run` — faster unit test run without coverage while iterating.
- `yarn oxfmt` / `yarn oxlint --fix` — format and auto-fix lint violations.

## Architecture & Package-Specific Patterns

### Typed `this` Actions (`packages/mem-fs-editor/src/actions/`)

Each editor method lives in its own module under `packages/mem-fs-editor/src/actions/` and declares an explicit `this: MemFsEditor` parameter (for example, `function read(this: MemFsEditor, filepath: string, ...)`).

`packages/mem-fs-editor/src/index.ts` wires these modules onto `MemFsEditor` via two coordinated steps:

1. TypeScript class/interface declaration merging (`export interface MemFsEditor`) exposes the typed method signatures on `MemFsEditor`.
2. `MemFsEditor.prototype.<action> = <action>` attaches each implementation at runtime.

When adding or changing an action, update both the `interface MemFsEditor` declaration and the `MemFsEditor.prototype` assignment in `packages/mem-fs-editor/src/index.ts`.

### ESM-First TypeScript & Imports

- Every workspace uses `"type": "module"`. `@repo/tsconfig` enables `allowImportingTsExtensions` and `rewriteRelativeImportExtensions`, so relative source imports use explicit `.ts` extensions (for example, `import read from './actions/read.ts'`).
- Always use the `node:` protocol prefix for Node.js built-in modules (`import path from 'node:path'`, `import fs from 'node:fs'`).
- Use inline `type` specifiers for mixed value/type imports (`import { type Store, create } from 'mem-fs'`) and `import type` for type-only imports.

## Coding Style, Linting & Formatting

- `oxfmt` (`oxfmt.config.ts`: single quotes, 90-character print width, `sortPackageJson: true`) owns formatting — run `yarn oxfmt` rather than formatting by hand.
- `oxlint` (`oxlint.config.ts`) runs type-aware linting (`oxlint-tsgolint`) across all 7 categories (`correctness`, `suspicious`, `pedantic`, `perf`, `style`, `restriction`, `nursery`) plus `vitest` rules, with `reportUnusedDisableDirectives: 'error'`.
- Do not add `oxlint-disable` comments without a clear justification explaining why the rule cannot be satisfied cleanly (for example, intentional class/interface declaration merging or the public `EventEmitter` API). Never leave unused disable directives or marker comments (`TODO`, `FIXME`, `XXX`, `@nocommit`).
- Exported functions must declare explicit return types; prefix intentionally unused variables or parameters with `_`.
- `== null` / `!= null` is permitted for nullish checks; use strict equality everywhere else.
- `jscpd` (`.jscpd.json`) enforces a copy-paste duplication ceiling on `packages/` and `tools/` (excluding tests, fixtures, and snapshots).

## Testing Guidelines

- Unit tests live in `packages/<pkg>/test/*.spec.ts` (and `*.test.ts`), with fixtures in `test/fixtures/` and snapshots in `test/__snapshots__/`.
- `tools/compat` specs are excluded from the monorepo Vitest run and executed independently via `node tools/compat/run.ts`.
- Vitest enforces **100% coverage** (`thresholds: { '100': true }`) on `packages/*/src/**/*.ts` with `pool: 'forks'` and a 5-second test timeout. Every new branch in `src/` must be covered by tests.
- Keep tests focused on observable behavior and reuse existing fixtures and helpers (`packages/mem-fs-editor/test/fixtures.ts`). Update snapshots with `yarn vitest run --update`.

## Commit & Pull Request Guidelines

- Follow Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`, `ci:`). `commitlint` enforces stock `@commitlint/config-conventional` both locally in the `pre-push` hook and in CI (`.github/workflows/commitlint.yml`).
- The `pre-commit` hook runs `nano-staged` (`oxfmt` and `oxlint --fix`); the `pre-push` hook runs `commitlint`, `CI=true yarn pretest`, and `yarn test`.
- Keep PR descriptions clear about what changed, why, and which verification commands were run (`yarn pretest`, `yarn test`).
