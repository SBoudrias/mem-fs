# mem-fs

Simple in-memory vinyl file store.

## Usage

### Loading a file

You access a file using `store#get()` method. If the file is in memory, it will be used. Otherwise, we'll load the file from the file-system.

```js
import { create } from 'mem-fs';

const store = create();
store.get('/test/file.txt');
```

When trying to load a file we cannot read from disk, an empty Vinyl file will be returned. The `contents` of this file will be set to `null`.

Trying to get a directory or any invalid files will also return an empty Vinyl file pointer.

### Adding/updating a file

You update file references by using `store#add()` method. This method take a `vinyl` file object as parameter.

```js
import File from 'vinyl';
import { create } from 'mem-fs';

const coffeeFile = new File({
  cwd: '/',
  base: '/test/',
  path: '/test/file.coffee',
  contents: new Buffer('test = 123'),
});

const store = create();
store.add(coffeeFile);
```

### Iterating over the file system

Using `store#each(cb(file, index))`, you can iterate over every file stored in the file system.

### Get all files

Using `store#all()`, you can get every file stored in the file system.

### Check existence in the file system

Using `store#existsInMemory()`, you can check if the file already exists in the file system without loading it from disk.

### Stream every file stored in the file system

Using `store#stream()`, you can create a stream with every file stored in the file system.

### Pass stored files through a pipeline

`store#pipeline()` generates a new map with yielded files in transforms.
If no transform is passed, files references are updated.

## File state (`mem-fs/state`)

`mem-fs/state` provides lifecycle helpers for the file-state fields stored on file objects (`state`, `stateCleared`, `committed`, `isNew`, `pendingStates` and `stateHistory`). Tools sharing a `mem-fs` store (such as `mem-fs-editor` and conflict resolvers) use these fields to coordinate pending changes and commits without depending on an editor. Read the fields directly on `StatefulFile` (`file.state`, `file.stateCleared`, `file.committed`).

```js
import { create } from 'mem-fs';
import { isFilePending, markCommitted, setFileState } from 'mem-fs/state';

const store = create();
const file = store.get('/test/file.txt');

setFileState(file, 'modified');
isFilePending(file); // true

// After persisting to disk:
markCommitted(file);
isFilePending(file); // false
```

Available helpers:

- `setFileState(file, state)` — stage `'modified'` or `'deleted'`, or pass `undefined` to clear `file.state`.
- `isFilePending(file)` — returns `true` when the file is modified, or marked deleted and exists on disk.
- `clearFileState(file)` — clears the file without a commit (a conflict resolver skipping it): moves `file.state` to `file.stateCleared`, moves the pending states with `file.state` to the end of `file.stateHistory`, and clears `file.state`, `file.pendingStates` and `file.isNew`.
- `setPendingStates(file, states)` — merges `states` into the pending states of the file.
- `getPendingStates(file)` — the pending states of the file, or `undefined` when they are stale (see below).
- `markCommitted(file)` — marks the file committed (`committed = true`, defaulting `stateCleared` to `'modified'` when no state is pending) and clears its pending state, recording a commit in `file.stateHistory`.
- `resetFile(file)` — clears all state fields (`state`, `stateCleared`, `committed`, `isNew`, `pendingStates`, `stateHistory`).

### Pending states

`file.pendingStates` holds what is valid only until the next commit of the file, each tool under a key of its own. `markCommitted` and `clearFileState` move it, with the state of the file, to the end of `file.stateHistory`: the states of the earlier clears, the oldest first, each with `committed` telling whether it was a commit. A tool adding a state that must not survive a commit needs no clearing of its own.

```js
import {
  getPendingStates,
  markCommitted,
  setFileState,
  setPendingStates,
} from 'mem-fs/state';

setFileState(file, 'modified');
setPendingStates(file, { conflicter: { status: 'force' } });
getPendingStates(file); // { conflicter: { status: 'force' } }

markCommitted(file);
file.pendingStates; // undefined
file.stateHistory; // [{ conflicter: { status: 'force' }, state: 'modified', committed: true }]
```

A store may be committed by a tool that doesn't know `pendingStates`, such as an older `mem-fs-editor`: it clears `file.state` and sets `file.committed`, and leaves `file.pendingStates` behind. `setPendingStates` records what the file was when it set them, and `getPendingStates` drops them as stale when the file had a state and has none, or was not committed and is. Read the pending states with `getPendingStates`, not `file.pendingStates`, to get only the valid ones.
