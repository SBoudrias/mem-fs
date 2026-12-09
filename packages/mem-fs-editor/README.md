# mem-fs-editor

[![NPM version](https://badge.fury.io/js/mem-fs-editor.svg)](http://badge.fury.io/js/mem-fs-editor)
[![Coverage Status](https://codecov.io/gh/SBoudrias/mem-fs-editor/branch/master/graph/badge.svg)](https://codecov.io/gh/SBoudrias/mem-fs-editor)

File edition helpers working on top of [mem-fs](https://github.com/SBoudrias/mem-fs)

## Usage

```js
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const store = createMemFs();
const fs = createEditor(store);

fs.write('somefile.js', 'var a = 1;');
await fs.commit();
```

### `#read(filepath, [options])`

Read a file and return its contents as a string.

You can alternatively get the raw contents buffer if you pass `options.raw = true`.

By default, calling `read()` on a file path that does not exist throws error. You can, however, pass `options.defaults = 'your default content'` to get a default content you pass in, if you prefer to not deal with try/catch.

### `#readJSON(filepath, [defaults])`

Read a file and parse its contents as JSON.

`readJSON()` internally calls `read()` but will not throw an error if the file path you pass in does not exist. If you pass in an optional `defaults`, the `defaults` content will be returned in case of the target file is missing, instead of `undefined`. (Error would still be thrown if `JSON.parse` failed to parse your target file.)

### `#write(filepath, contents[, options])`

Replace the content of a file (existing or new) with a string or a buffer.

Optionally pass an `options` object:

- `options.stat`: A `fs.Stats` object to attach to the file.
- `options.metadata`: An arbitrary object attached to the file as `editorMetadata`, available during `store.each()` and commit transforms. See [File metadata](#file-metadata).

> **Deprecated:** Passing a bare `fs.Stats` as the third argument (`write(filepath, contents, stat)`) is deprecated. Use the `WriteOptions` object form instead: `write(filepath, contents, { stat })`.

### `#writeJSON(filepath, contents[, replacer [, space]])`

Replace the content of a file (existing or new) with an object that is to be converted by calling `JSON.stringify()`.

`contents` should usually be a JSON object, but it can technically be anything that is acceptable by [JSON.stringify](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify).

Optionally pass `replacer` and `space` as the last two arguments, as defined by [JSON.stringify](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify). `spacer` is used to format the output string (prettify).

Default value for `space` is `2`, when not specified.

### `#append(filepath, contents, [options])`

Append the new contents to the current file contents.

- `options.trimEnd` (default `true`). Trim trailing whitespace of the current file contents.
- `options.separator` (default `os.EOL`). Separator to insert between current and new contents.
- `options.create` (default `false`). Create the file if doesn't exists.
- `options.metadata`: An arbitrary object attached to the file as `editorMetadata`. See [File metadata](#file-metadata).

### `#appendTpl(filepath, contents, data[, options])`

Render `contents` as an [EJS](https://ejs.co/) template using `data`, then append the result to `filepath`. To use another template engine, see [Templates](#templates).

- `options.trimEnd` (default `true`). Trim trailing whitespace from the current file contents.
- `options.separator` (default `os.EOL`). Separator inserted between the current and new contents.
- `options.transformOptions`. Options passed to the template engine, like in `copyTpl`.

### `#extendJSON(filepath, contents[, replacer [, space]])`

Extend the content of an existing JSON file with the partial objects provided as argument.

Optionally take the same JSON formatting arguments than `#writeJSON()`.

### `#delete(filepath, [options])`

Delete a file or a directory.

`filePath` can also be a `glob` (or an array of globs, including negated `!` patterns). You can optionally pass `options.fromBasePath` and `options.globOptions`, as in [`#glob`](#globpatterns-options).

### `#copy(from, to, [options])`

Copy file(s) from the `from` path to the `to` path.
When passing array, you should pass `options.fromBasePath` to be used to calculate the `to` relative path. The common directory will be detected and used as `fromBasePath` otherwise.

Optionally, pass an `options.fileTransform` function that transforms both the destination path and file contents. The function receives a single object parameter with the following properties:

- `destinationPath`: The resolved destination file path (string)
- `sourcePath`: The source file path (string)
- `contents`: The file contents as a `Buffer`
- `data`: Optional data passed via `options.transformData`
- `options`: Optional options passed via `options.transformOptions`

The function should return an object `{ path, contents }` where:

- `path`: The transformed destination path (string)
- `contents`: The transformed file contents (string | Buffer)

Example:

```js
fs.copy('source.txt', 'dest.txt', {
  fileTransform({ destinationPath, sourcePath, contents, data, options }) {
    const newPath = destinationPath.replace('.txt', '.md');
    const newContents = contents.toString().toUpperCase();
    return { path: newPath, contents: newContents };
  },
});
```

`options.ignoreNoMatch` can be used to silence the error thrown if no files match the `from` pattern.
`options.append` can be used to append `from` contents to `to` instead of copying, when the file is already loaded in mem-fs (safe for regeneration).
`options.metadata` can be used to attach an arbitrary object to the copied file as `editorMetadata`. When omitted, the source file's `editorMetadata` (if any) is carried forward to the copy. See [File metadata](#file-metadata).

`from` can be a glob pattern that'll be match against the file system. If that's the case, then `to` must be an output directory. For a globified `from`, you can optionally pass in an `options.globOptions` object to change its pattern matching behavior, as in [`#glob`](#globpatterns-options).

`options.noGlob` can be used to by bypass glob matching entirely. In that case, `from` will directly match file paths against the file system.

### `#copyAsync(from, to, [options])`

Async version of `copy`.

`copy` loads `from` to memory and copy its contents to `to`.
`copyAsync` copies directly from the disk to `to`, falling back to `copy` behavior if the file doesn't exists on disk.

Same parameters of `copy`. The `fileTransform` function can also return a `Promise<{ path: string; contents: string | Buffer }>` for async transformations.

See [copy() documentation for more details](#copyfrom-to-options).

### `#copyTpl(from, to, data[, options])`

Copy files from `from` to `to` and render their paths and contents as [EJS](https://ejs.co/) templates using `data`. Binary files are copied as-is. To use another template engine, see [Templates](#templates).

Pass `options.transformOptions` to send options to the template engine (this replaces the old `tplOptions` parameter). All [`copy()` options](#copyfrom-to-options) are also supported.

With the default EJS engine, template syntax looks like this:

```
<%= value %>
<%- include('partial.ejs', { name: 'Simon' }) %>
```

Directory and file names can use templates too:

```
/some/path/dir<%= value %>/...
```

See the [EJS documentation](https://ejs.co/) for full syntax.

### `#copyTplAsync(from, to, data[, options])`

Async version of `copyTpl` built on `copyAsync`. It supports async templates, such as EJS with `{ transformOptions: { async: true } }`.

When a custom template engine is set, `copyTplAsync` calls `template.renderAsync` if provided, and falls back to `template.render`.

Accepts the same arguments as [`copyTpl()`](#copytplfrom-to-data-options).

### `#move(from, to, [options])`

Move/rename a file from the `from` path to the `to` path.

`#move` internally uses `#copy` and `#delete`, so `from` can be a glob pattern, and you can provide `options.globOptions` with it. `options.metadata` is passed through to the copy (see [File metadata](#file-metadata)).

### `#glob(patterns, [options])`

Returns the absolute paths, sorted, of the files matching `patterns` (a glob or an array of globs), on disk and in the `mem-fs` store. A path is returned when it matches a pattern and none of the negated (`!`) ones, whatever their order. Files deleted in the store are left out.

- `options.fromBasePath`: folder the relative patterns are resolved from, as in `copy`, defaults to `process.cwd()`.
- `options.globOptions`: glob matching options. `braceExpansion`, `caseSensitiveMatch`, `dot`, `extglob` and `globstar` apply to the disk and the store files; `debug`, `deep`, `expandDirectories` and `followSymbolicLinks` to the disk only. Use `fromBasePath` instead of `cwd`.

### `#globAsync(patterns, [options])`

Async version of `glob`, which globs the disk asynchronously.

### `#exists(filepath)`

Returns `true` if a file exists. Returns `false` if the file is not found or deleted.

### `#commit([options,] [...transforms])`

Pass stored files through a pipeline and persist every changes made to files in the mem-fs store to disk.

If provided, `options` is the pipeline options.
By default only modified files are passed through the pipeline.
Pass a custom filter `options.filter` to customize files passed through the pipeline.
If provided, `...transforms` is a vararg of TransformStream to be applied on a stream of vinyl files (like gulp plugins).
`commitTransform` is appended to `transforms` and persists modified files to disk, non modified files are passed through.

Each file passed through the pipeline carries its `editorMetadata` (if any), so transforms can read it to drive content processing. See [File metadata](#file-metadata).

returns promise that is resolved once the pipeline is finished.

### `getChange(file)`

> **Experimental** This API is experimental and may change without a major version bump.

Resolve the pending change staged for a store file, asynchronously and without touching the disk.

This is the primary building block for inspecting or persisting pending changes yourself: call it inside a concurrent `#commit()` or `store.pipeline()` transform (e.g. a `p-transform` processing several files at once) to resolve each file as soon as it is ready, instead of waiting for the previous file.

```js
import { Duplex } from 'node:stream';
import { getChange } from 'mem-fs-editor';

await fs.commit(
  Duplex.from(async function* (source) {
    for await (const file of source) {
      const change = await getChange(file);
      // { path, contents, original, stat, state, changed, file, markCommitted(), discard() }
      yield file;
    }
  }),
);
```

The resolved change carries:

- `path`: The absolute file path (string)
- `contents`: The pending contents (Buffer, `null` for deletions)
- `stat`: The pending stat (e.g. `mode`) staged by the write, `null` or `undefined` when the write staged none
- `original`: The on-disk baseline as a vinyl `File` (`path`, `contents`, `stat`), or `undefined` when the path is absent from disk (new files). For a deleted directory the vinyl has `contents: null` and `isDirectory() === true`
- `state`: `'added'` (nothing on the disk at that path), `'modified'`, or `'deleted'`
- `changed`: `false` when the pending contents and mode are identical to the on-disk ones, `true` otherwise. Always `true` for `'added'` and `'deleted'` changes
- `file`: The underlying store file, carrying the resolved `original`
- `markCommitted()`: The same bookkeeping `commit()` performs once a file is persisted, without writing to the disk. Sets `committed` and `stateCleared`, and clears `file.original`. Returns `true` when applied
- `discard()`: Drop the pending change in memory, without writing to the disk. Restores `contents`/`stat` from `original` and clears `file.original`. Does **not** set `committed`/`stateCleared`. Returns `true` when applied

`state` is a discriminated union: narrowing on it refines `contents`, `original` and `changed`. On a `'modified'` change `original` is a vinyl `File` whose `contents` is a `Buffer`.

The resolved change is a snapshot taken when `getChange()` is called: `path`, `state`, `contents` and `stat` are captured then. Call it in a terminal transform, after the transforms that mutate `file.contents` have run, so the change reflects what will be persisted.

`changed` is derived by comparing the file against `original` in memory: contents byte for byte (`Buffer.equals`) and mode bits (`& 0o777`). `original.stat` comes from `fs.stat`, not `lstat`.

It resolves to `undefined` when the file has no pending change to persist: no staged state, a deletion of a path that does not exist on the disk, or a pending state cleared while the disk read was in flight.

It throws when persisting the change would fail on any channel, the same way `commit()` does: writing an empty file (`contents` is `null`), or writing over a path holding a directory — that last one throws an `EISDIR` error (`code: 'EISDIR'`, `path`), with `file.original` populated with the directory vinyl.

#### `markCommitted()` vs `discard()`

Both stop the change from being persisted later, and neither writes to the disk nor calls `store.add()`, so neither emits a store `'change'` event. They differ in what the store keeps in memory:

- `markCommitted()` sets `committed` and `stateCleared` (and clears the pending state and `file.original`): the in-memory contents stay in the store as the baseline for subsequent writes. Use it once you persisted the change yourself, or for a no-op write where `changed` is `false` — keeping `stateCleared` lets `#dump()` and dry-run reporting still show the file.
- `discard()` clears the pending state without setting `committed` or `stateCleared`: it restores the file's `contents` and `stat` from `original` and drops `file.original`, so the store goes back to the disk baseline. Use it to skip a _changed_ file you decide not to persist (e.g. a conflict you keep as-is): `read()` returns the disk contents again, and a later `commit()` leaves the file untouched.

Both return a boolean and are guarded by a snapshot: they act only if the file's `path`, `state`, `contents` and `stat` still match what `getChange()` resolved for it, and return `false` (a no-op) when the file changed since then — so a write staged in between is never lost or half-applied.

#### Skipping unchanged files in a `commit()` transform

```js
import { Duplex } from 'node:stream';
import { getChange } from 'mem-fs-editor';

await fs.commit(
  Duplex.from(async function* (source) {
    for await (const file of source) {
      const change = await getChange(file);
      if (change && !change.changed) {
        // Nothing to write: mark it handled so commit() skips it, while
        // stateCleared still reports the file in dump()/dry runs.
        change.markCommitted();
      }

      yield file;
    }
  }),
);
```

To skip a _changed_ file instead — a conflict you keep as-is — call `change.discard()`, which reverts the store to the disk baseline and leaves the file untouched on the next `commit()`.

`commit()` appends its own persist transform after yours, and the staged state decides what it writes: a change you marked committed or discarded is no longer pending, so its file is left as-is while the remaining pending files are persisted normally.

### `markCommitted(file)`

> **Experimental** This API is experimental and may change without a major version bump.

Standalone helper (also exported from `mem-fs/state`) that marks a store file as committed without writing to the disk: it sets `committed` and `stateCleared` (defaulting `stateCleared` to `'modified'` when the file has no pending state), clears the pending state, and drops any resolved originals so the next modification resolves a fresh baseline from disk.

Use it for custom persistence when you do not need a `FileChange` first, and to adopt a file that was created directly on disk outside the store — `store.get(path)` loads it, and from then on the editor treats it as in sync with the disk:

```js
import { markCommitted } from 'mem-fs-editor';

writeFileDirectly(path, contents); // your own write, outside the editor
markCommitted(fs.store.get(path)); // adopt it: in sync with the disk from here on

fs.write(path, 'updated'); // next getChange() diffs against the adopted file on disk
```

Like `FileChange.markCommitted()`, it does not call `store.add()` and emits no `'change'` event.

### `#stream([options])`

> **Experimental** This API is experimental and may change without a major version bump.

Sequential async-generator wrapper over [`getChange()`](#getchangefile): it yields each pending change one at a time, letting you decide what to persist, and how.

For concurrent processing (e.g. `p-transform` inside `#commit()` or `store.pipeline()`), call `getChange(file)` directly inside your transform instead: `stream()` resolves one file at a time, in store order.

```js
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const fs = createEditor(createMemFs());

fs.write('existing.txt', updatedContents);
fs.write('new-file.txt', 'brand new');

for await (const change of fs.stream()) {
  // {
  //   path,                  // absolute file path
  //   contents,              // pending contents (Buffer, null for deletions)
  //   original,              // on-disk baseline as a vinyl File (path, contents, stat), undefined for new files
  //   stat,                  // pending stat (e.g. mode) staged by the write
  //   state,                 // 'added' | 'modified' | 'deleted'
  //   changed,               // false when contents and mode are identical to the on-disk ones
  //   file,                  // underlying store file, carrying the resolved original
  //   markCommitted(),       // mark the change as handled (commit() bookkeeping, no disk write)
  //   discard(),             // drop the pending change, keeping the store in sync with the disk
  // }
}
```

`stream()` never writes to the disk and does not reset the pending state: `commit()` still works after streaming, and streamed files remain pending until you call `markCommitted()` or `discard()` on the yielded change.

It does not run `#commit()`'s pipeline transforms: it only reads the store, so a file that still needs a content transform must go through `#commit()`. It iterates sequentially over a snapshot of the pending files taken when the generator starts, in store order: files written while you iterate are not yielded.

Note that a `write()` with contents identical to the file on disk still marks the file as `modified` (backwards compatible with `commit()`); use `changed` to detect writes that would be a no-op, including mode-only changes (e.g. making a script executable).

Pass `options.filter` to narrow the stream to matching pending files; it never widens it to files without a staged change.

#### Skipping unchanged files

```js
for await (const change of fs.stream()) {
  if (change.changed) {
    await persist(change.path, change.contents); // your own persistence
  }

  change.markCommitted();
}
```

#### Diffing against the original

```js
for await (const change of fs.stream()) {
  if (change.state === 'modified') {
    const patch = diff(change.original.contents, change.contents);
    console.log(change.path, patch);
  }
}
```

The on-disk baseline is tracked on the store's file object as a single vinyl `File` in `original` (`path`, `contents`, `stat`), also reachable through `store.get()` and commit transforms. Resolution is always lazy and from the disk:

- `write()` and `delete()` resolve nothing: no disk I/O happens, and no buffer from a previous `read()` is retained. `original` stays `undefined` while a change is only staged.
- It is resolved once, asynchronously from disk, when the change is inspected through `await getChange(file)` (or `stream()`), then memoized on the file. Concurrent `getChange()` calls for the same file share a single load.
- `original.path` records the path it was resolved for. If a transform renames `file.path`, the recorded original is stale (`file.path !== file.original.path`) and `getChange()` re-resolves from disk for the new path — dropping it entirely when nothing exists there.
- `original` is cleared when the file's state is reset (e.g. by `commit()`, `markCommitted()`, `clearFileState()`, `resetFile()` or `discard()`), so each modification cycle resolves a fresh baseline from disk.

A file carrying its original can be moved to another store with `store.add(file)`: it travels with the file, and `getChange()` keeps using it as long as `file.path` is unchanged.

## File metadata

Editor actions that create or copy files (`write`, `writeJSON`, `extendJSON`, `append`, `appendTpl`, `copy`, `copyAsync`, `copyTpl`, `copyTplAsync`, `move`) accept an optional `metadata` option. The object is attached to the underlying mem-fs Vinyl file as `editorMetadata` and remains available during `store.each()`, `store.all()`, and commit transforms.

```js
import { Duplex } from 'node:stream';

fs.write('src/app.js', sourceContent, {
  metadata: {
    cleanupMarks: true,
  },
});

await fs.commit(
  Duplex.from(async function* (generator) {
    for await (const file of generator) {
      if (file.contents && file.editorMetadata?.cleanupMarks) {
        file.contents = cleanupMarks(file.contents);
      }

      yield file;
    }
  }),
);
```

When copying, an explicit `metadata` option overrides the source file's metadata; when omitted, the source file's `editorMetadata` (if any) is carried forward to the copy.

When a file already in memory is written again, the new `metadata` is merged over its existing `editorMetadata` (a shallow merge), so metadata attached by previous actions is kept; set a key to `undefined` to clear it. When omitted, the existing `editorMetadata` is kept.

When metadata is not provided, behavior is unchanged and no `editorMetadata` is set.

### `#dump([cwd,] [filter])`

Dump files to compare expected result.
Provide a `cwd` for relative path. Allows to omit temporary path.
Provide a `filter` function or a pattern to focus on specific files.
`dump` returns only modified (committed or not) files when no filter or a pattern is provided.

## Templates

`copyTpl()`, `copyTplAsync()`, and `appendTpl()` render [EJS](https://ejs.co/) templates out of the box. You do not need to install or configure anything:

```js
fs.copyTpl('templates/index.js.ejs', 'src/index.js', { name: 'my-app' });
```

### Use another template engine

Pass a `template` function to `create(store, { template })` to use any engine (Handlebars, Eta, Mustache, etc.):

```js
import Handlebars from 'handlebars';
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const fs = createEditor(createStore(), {
  template: (file, data) => ({
    contents: Handlebars.compile(file.contents.toString())(data),
  }),
});
```

That function runs for `copyTpl()`, `appendTpl()`, and `copyTplAsync()`.

If you need async templates in `copyTplAsync()`, pass `{ render, renderAsync }` instead. `render` handles `copyTpl()` and `appendTpl()` (and `copyTplAsync()` when `renderAsync` is omitted). `renderAsync` handles `copyTplAsync()` and may return a promise.

Your function receives `(file, data, options)`:

- `file.contents`: file contents as a `Buffer`. Every copied file is passed, including binary files, so skip files you do not want to render.
- `file.sourcePath`: source template path, or `undefined` for inline templates from `appendTpl()`.
- `file.destinationPath`: destination path before rendering.
- `file.to`: the `to` argument passed to the method (so you can keep an extension like `.ejs` when `to` ends with it).
- `data`: template variables.
- `options`: `options.transformOptions` from the call (TypeScript infers its type from your function).

Return `{ contents, path? }`. `path` is optional and defaults to `file.destinationPath`. `appendTpl()` ignores `path` and always appends to `to`.

### Configure EJS or build a full adapter

Use [`@mem-fs/ejs`](../ejs/README.md) to set default EJS options, pin your own EJS version, or see a full reference adapter:

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejs } from '@mem-fs/ejs';

const fs = createEditor(createStore(), { template: ejs({ delimiter: '?' }) });
```

## Custom JSON handling (JSONC)

Files like `tsconfig.json` allow comments and trailing commas, which `JSON.parse` cannot read and `JSON.stringify` strips. Use [`@mem-fs/jsonc`](../jsonc/README.md) to read and patch JSONC files while keeping comments and formatting intact:

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { jsonc } from '@mem-fs/jsonc';

const fs = createEditor(createStore(), { json: jsonc });

const config = fs.readJSON('tsconfig.json');
fs.extendJSON('tsconfig.json', { compilerOptions: { strict: true } });
```

To plug in a different parser, pass `{ json: { parse, stringify } }` to `create(store, options)` (both functions are required):

- `parse(text)`: returns the parsed value and throws on invalid input.
- `stringify(value, { originalText, replacer, space })`: returns the text to write as-is. `originalText` is the current file text (or `undefined` for a new file), and `replacer` / `space` come from `writeJSON()` and `extendJSON()`.

## File state

File-state helpers (`isFilePending`, `setModifiedFileState`, `clearFileState`, etc.) live in [`mem-fs/state`](../mem-fs/README.md#file-state-mem-fsstate). The `mem-fs-editor/state` subpath is deprecated and re-exports them from `mem-fs/state` for backwards compatibility — import directly from `mem-fs/state` instead.
