# Compat harness

Backward compatibility tests: runs the pinned **published** versions of
mem-fs-editor (see [`matrix.json`](./matrix.json)) against a tarball of mem-fs
packed from the current repository head.

This guards cross-version compatibility between `mem-fs` and `mem-fs-editor`:
a new `mem-fs` release must not break the older `mem-fs-editor` versions that
consumers (e.g. yeoman-generator) still pin, whether those editors declare
`mem-fs` as a peer dependency (`<= 13.0.x`) or depend on `mem-fs` directly for
`mem-fs/state` (`>= 13.1.x`).

## Run

```sh
yarn workspace @repo/compat test
# or
node tools/compat/run.ts
```

Requires a Node.js runtime with native type stripping (`>= 22.18`) —
`run.ts` is executed directly, without a build step.

## How it works

1. Builds `packages/mem-fs` (`dist/`) and packs it with `npm pack`.
2. Patches the packed manifest to apply `publishConfig` — `npm pack` doesn't do
   it, but lerna does at publish time; the resulting tarball matches the
   published artifact.
3. For each `matrix.json` entry, scaffolds a throwaway project in the OS
   temp dir (outside the repo, so workspaces can't influence resolution) that
   depends on the mem-fs tarball plus the pinned published packages, then runs
   the shared suite in `tests/`.

   `npm install --legacy-peer-deps` is essential: older published editors
   declare `mem-fs: ^4.0.0` as a peer and npm would otherwise install a nested
   mem-fs@4 — making the tests pass against the wrong package.
   `tests/compat-resolution.spec.ts` guards this at runtime.

4. Fails if any matrix entry's tests fail.

## Pairs entries

A matrix entry with `writer` and `committer` keys (npm aliases pinning two
published mem-fs-editor versions) runs the pairs suite instead: two editors
built on one shared store, one writing, the other committing — the mixed-store
shape of [issue #180](https://github.com/SBoudrias/mem-fs/issues/180), where
a yeoman environment commits with its own editor version while each generator
writes with its. The suite ports the issue's eleven scenarios; whatever the
writer and the committer versions, the pair must leave the same disk. npm
aliases cannot point at file tarballs, so both versions are pinned published
ones; the head mem-fs tarball is always the shared store.

## Maintenance

- New consumer to cover? Add an entry to `matrix.json`. The suite only requires
  `mem-fs-editor` to be present; additional packages can be added per entry.
- New editor major? Bump the pinned versions (or add a new entry) — keep at
  least the oldest supported line and `latest` covered.
