# @mem-fs/core

What a [mem-fs](../mem-fs/README.md) store and the tools working on it share: the types of a store, and the file-state contract. It has no store, and no dependency.

A package which uses a store it did not create, like an editor given the store of its host, depends on `@mem-fs/core` and not on a version of `mem-fs`: any store with the shape of `Store` fits, whoever created it.

## Install

```sh
npm install @mem-fs/core
```

`mem-fs` and `mem-fs-editor` depend on it, and `mem-fs` exports all of it again (`mem-fs/state` included).

## Types

```ts
import type { FileTransform, PipelineOptions, Store, StreamOptions } from '@mem-fs/core';

function countFiles(store: Store): number {
  return store.all().length;
}
```

- `Store<StoreFile>` — the methods of a store: `get`, `existsInMemory`, `add`, `each`, `all`, `stream` and `pipeline`. The `Store` class of `mem-fs` implements it. The events of a store are not part of it.

  The types are the ones of `mem-fs` 6, the starting point of this contract. The stores of `mem-fs` 4 and 5 work the same at runtime, but they typed the source of a transform otherwise, so TypeScript needs a cast to take one as a `Store`.

- `FileTransform<StoreFile>`, `PipelineOptions<StoreFile>`, `StreamOptions<StoreFile>` — the arguments of `store.pipeline()` and `store.stream()`.
- `isFileTransform(value)` — whether the first argument of `store.pipeline()` is a transform and not its options.

A file is `{ path: string }` unless a type is given; `mem-fs` gives its own types a vinyl `File` as the default.

## File state (`@mem-fs/core/state`)

The lifecycle helpers of the file-state fields kept on the file objects (`state`, `stateCleared`, `committed` and `isNew`). The tools sharing a store (editors, conflict resolvers) coordinate pending changes and commits through these fields, so they have one owner, and tools of different versions work on the same files.

```js
import { isFilePending, markCommitted, setFileState } from '@mem-fs/core/state';

setFileState(file, 'modified');
isFilePending(file); // true

markCommitted(file);
isFilePending(file); // false
```

- `setFileState(file, state)` — stage `'modified'` or `'deleted'`, or pass `undefined` to clear `file.state`.
- `isFilePending(file)` — whether the file has a change to commit: modified, or deleted while existing on disk.
- `clearFileState(file)` — moves `file.state` to `file.stateCleared` and clears `file.state` and `file.isNew`.
- `markCommitted(file)` — marks the file committed (`committed = true`, defaulting `stateCleared` to `'modified'` when no state is pending) and clears its pending state.
- `resetFile(file)` — clears all state fields (`state`, `stateCleared`, `committed`, `isNew`).
