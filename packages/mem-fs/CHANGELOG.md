# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [6.1.0](https://github.com/SBoudrias/mem-fs/compare/mem-fs%406.0.0...mem-fs%406.1.0) (2026-12-09)

### Features

- **state:** add the `./state` subpath with the file-state contract: `setFileState`, `isFilePending`, `clearFileState`, `markCommitted` and `resetFile`, plus the `FileState` and `StatefulFile` types. The state helpers previously shipped by `mem-fs-editor/state` (now a deprecated re-export) live here; the eleven one-line helpers stay in the editor's shim so released consumers are unaffected.
