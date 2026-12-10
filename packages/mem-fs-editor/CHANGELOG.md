# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [13.0.0](https://github.com/SBoudrias/mem-fs/compare/mem-fs-editor%4012.1.0...mem-fs-editor%4013.0.0) (2026-12-09)

### ⚠ Breaking

- **match:** store and disk file matching now use picomatch (previously minimatch/multimatch) ([#126](https://github.com/SBoudrias/mem-fs/pull/126)):
  - `storeMatchOptions` is removed from `copy()`/`copyAsync()` — pass its options (`dot`, `nocase`, …) in `globOptions` instead; passing it now throws.
  - `globOptions.cwd` is removed — use `fromBasePath`, which resolves patterns for both the disk and the store.
  - Negated patterns (`!`) now exclude a path in any order, matching disk globbing; a later positive pattern no longer re-includes a negated path.
  - `copy()`/`copyAsync()` skip globbed files deleted in the store instead of throwing "Trying to copy from a source that does not exist".
  - The peer dependency on `mem-fs` is now `>=6.1.0` (for the `./state` subpath).
  - See the migration notes in the README.

### Features

- **glob:** new `glob()` and `globAsync()` methods matching patterns against the disk and the store as sorted absolute paths ([#126](https://github.com/SBoudrias/mem-fs/pull/126)).
- **json:** `create(store, { json })` accepts a custom JSON parser/serializer; `@mem-fs/jsonc` provides a comment-preserving JSONC adapter for `tsconfig.json`-style files ([#106](https://github.com/SBoudrias/mem-fs/pull/106)).
- **template:** `create(store, { template })` accepts a custom template engine (EJS remains the default, zero setup); `@mem-fs/ejs` is the reference adapter ([#128](https://github.com/SBoudrias/mem-fs/pull/128)).

### Bug Fixes

- **read:** `read(path, { defaults: undefined })` returns `undefined` instead of coercing to `null` ([#138](https://github.com/SBoudrias/mem-fs/pull/138)).
- **types:** satisfy `exactOptionalPropertyTypes` under `@sindresorhus/tsconfig@9` ([#136](https://github.com/SBoudrias/mem-fs/pull/136)).

### Internal

- Every editor method is now a native class member (`exists`, `dump`, `read`, `delete`, `move`, `append`, `write`, `copy`, `copyAsync`, `readJSON`, `writeJSON`, `extendJSON`, `glob`, `globAsync`) instead of a prototype assignment; no behavioral change.
- Dropped `minimatch`, `multimatch`, `commondir`, `normalize-path` and their type packages from the dependency tree.
