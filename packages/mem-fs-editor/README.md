# mem-fs-editor

[![NPM version](https://badge.fury.io/js/mem-fs-editor.svg)](http://badge.fury.io/js/mem-fs-editor)
[![Coverage Status](https://codecov.io/gh/SBoudrias/mem-fs-editor/branch/master/graph/badge.svg)](https://codecov.io/gh/SBoudrias/mem-fs-editor)

File edition helpers working on top of [mem-fs](https://github.com/SBoudrias/mem-fs)

## Install

```sh
npm install mem-fs-editor
```

## Usage

```js
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const store = createMemFs();
const fs = createEditor(store);

fs.write('somefile.js', 'var a = 1;');
await fs.commit();
```

### `createEditor(store, { cwd })`

Set the folder the editor works in, so every path you pass can be written relative to it.

```js
const store = createMemFs();
const fs = createEditor(store, { cwd: '/path/to/project' });

fs.read('package.json'); // reads /path/to/project/package.json
fs.write('src/new-file.js', 'console.log("hello");'); // writes into /path/to/project/src/
```

This applies to every method that takes a path: `read()`, `write()`, `append()`, `appendTpl()`, `exists()`, `stat()`, `statAsync()`, `readJSON()`, `writeJSON()`, `extendJSON()`, `glob()`, `delete()`, `copy()`, `copyAsync()`, `copyTpl()`, `move()` and `dump()`.

Absolute paths are used as-is. Without the option, relative paths keep resolving against `process.cwd()` like before.

### `#path(...segments)`

Turn path segments into one absolute path inside the project folder. Every method above uses this internally.

```js
const fs = createEditor(store, { cwd: '/path/to/project' });
fs.path('src', 'a.js'); // '/path/to/project/src/a.js'
fs.path(); // '/path/to/project'
fs.path('/other/dir'); // '/other/dir' — an absolute path wins
fs.path(undefined, 'a.js'); // undefined segments are skipped
```

### `fromBasePath` options

On `glob()` and `delete()`, `fromBasePath` is **deprecated**: it does the same job as `cwd` and `#path()`. It still works, but new code should resolve the patterns with `fs.path()` before the call.

On `copy()` and `copyAsync()`, `fromBasePath` stays supported: it sets the folder the copied files keep their relative structure from, which is useful when copying from outside the project folder. `dump()`'s `cwd` argument still selects the folder its output paths are relative to.

### `#read(filepath, [options])`

Read a file and return its contents as a string.

You can alternatively get the raw contents buffer if you pass `options.raw = true`.

By default, calling `read()` on a file path that does not exist throws error. You can, however, pass `options.defaults = 'your default content'` to get a default content you pass in, if you prefer to not deal with try/catch.

### `#readJSON(filepath, [defaults])`

Read a file and parse its contents as JSON.

`readJSON()` internally calls `read()` but will not throw an error if the file path you pass in does not exist. If you pass in an optional `defaults`, the `defaults` content will be returned in case of the target file is missing, instead of `undefined`. (Error would still be thrown if `JSON.parse` failed to parse your target file.)

Pass an explicit generic, like `readJSON<TsConfig>(...)`, to type the parsed value instead of the default `object`; a `defaults` argument types both the default and the return.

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

Returns the text it wrote, like `#writeJSON()` does — so you can see what the new file looks like without reading it back.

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

- `options.fromBasePath`: folder the relative patterns are resolved from, as in `copy`. Defaults to the editor `cwd` when configured, `process.cwd()` otherwise.
- `options.globOptions`: glob matching options. `braceExpansion`, `caseSensitiveMatch`, `dot`, `extglob` and `globstar` apply to the disk and the store files; `debug`, `deep`, `expandDirectories` and `followSymbolicLinks` to the disk only. Use `fromBasePath` instead of `cwd`.

### `#globAsync(patterns, [options])`

Async version of `glob`, which globs the disk asynchronously.

### `#exists(filepath)`

Returns `true` if a file exists. Returns `false` if the file is not found or deleted.

### `#stat(filepath, [options])`

Return a standard `fs.Stats` object for `filepath`, or `undefined` if the path is absent or inaccessible.

By default, pending changes in the store take precedence: pending deletes return `undefined`, pending files return their `stat` (upgrading mode-only stats to `fs.Stats` and caching the resolved stat on `file.stat`; when a modified file carries no `stat` over an existing disk file, the disk file's `fs.Stats` is returned and cached to match `commit()`'s mode-preservation rule), and unmodified paths fall back to disk without loading contents into the store.

Pass `{ uncommitted: false }` to read the on-disk `fs.Stats` directly, ignoring pending store state without mutating `file.stat`.

### `#statAsync(filepath, [options])`

Async version of `stat`, using `node:fs/promises` for disk lookups.

### `#commit([options,] [...transforms])`

Pass stored files through a pipeline and persist every changes made to files in the mem-fs store to disk.

If provided, `options` is the pipeline options.
By default only modified files are passed through the pipeline.
Pass a custom filter `options.filter` to customize files passed through the pipeline.
If provided, `...transforms` is a vararg of TransformStream to be applied on a stream of vinyl files (like gulp plugins).
`commitTransform` is appended to `transforms` and persists modified files to disk, non modified files are passed through.

Each file passed through the pipeline carries its `editorMetadata` (if any), so transforms can read it to drive content processing. See [File metadata](#file-metadata).

returns promise that is resolved once the pipeline is finished.

### `#processChanges(handler[, options])`

Persist or inspect pending changes yourself instead of calling `#commit()`. `processChanges()` passes each staged file to `handler` concurrently and settles each file as its handler resolves:

```js
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const fs = createEditor(createMemFs());

fs.write('existing.txt', updatedContents);
fs.write('new-file.txt', 'brand new');

await fs.processChanges(async (file) => {
  if (file.state === 'error') {
    if (file.error.code === 'EISDIR') {
      return 'discarded'; // conflict with a directory on disk: skip and keep the directory
    }

    throw file.error;
  }

  if (file.state === 'deleted') {
    await removeRemote(file.path);
    return 'committed';
  }

  if (file.changed) {
    await uploadRemote(file.path, file.contents);
  }

  return 'committed';
});
```

Your handler (sync or async) must return one of three statuses for each file:

- `'committed'` — you persisted it (or nothing needed writing). Marks the file committed so `#commit()` will skip it and `#dump()` still sees it.
- `'discarded'` — put the file back to what is on disk and drop the pending change. Use this when you skip a _changed_ file you do not want to persist (such as a conflict you keep as-is).
- `'pending'` — leave the file in the store as pending for a later `#processChanges()` or `#commit()`.

Handlers run concurrently with a fixed internal pool of 8 (not configurable); a failed handler (thrown error or invalid return value) stops starting new files, files already being processed are settled individually, and the error is rethrown (wrapped in an `AggregateError` if multiple in-flight handlers fail).

Each `file` passed to `handler` is a discriminated-union change snapshot (typed as `FileChange | FileChangeError`, both exported as types from `mem-fs-editor` when writing standalone handler functions):

- `path`: absolute file path
- `contents`: pending contents (`Buffer`, or `null` for deletions/errors)
- `stat`: pending stat (e.g. `mode`), or `null`/`undefined` if none was staged
- `original`: plain `{ path, contents, stat }` baseline snapshot (`original.path` is always absolute — use `path.relative(base, original.path)` if you need a relative path), or `undefined` when `state` is `'added'` (or if reading disk failed)
- `state`: `'added'`, `'modified'`, `'deleted'`, or `'error'` (narrows `contents`, `original`, `changed`, and `error`)
- `changed`: `false` when pending contents (byte-for-byte) and mode (`& 0o777`) match `original`, `true` otherwise (omitted when `state` is `'error'`)
- `error`: present only when `state` is `'error'` (e.g. `EISDIR` when writing over a directory, `EINVAL` for a FIFO, or a disk read/stat error) — return a status to handle it per file (returning `'discarded'` when `original` could not be read clears pending state without overwriting `file.contents`), or throw `file.error` to abort
- `file`: the underlying store file

`processChanges()` never writes to disk and does not run `#commit()` pipeline transforms. It snapshots the pending files when called, so writes made inside `handler` are not visited in the same run. Pass `{ filter }` as the second argument to narrow which pending files are visited.

### `getChange(file)`

For concurrent pipelines (`#commit()` or `store.pipeline()` with transforms like `p-transform`), call `getChange(file)` directly instead of `#processChanges()`. It resolves the same `FileChange` snapshot asynchronously for one store file, plus `change.markCommitted()` and `change.discard()` methods to settle it:

```js
import { Duplex } from 'node:stream';
import { getChange } from 'mem-fs-editor';

await fs.commit(
  Duplex.from(async function* (source) {
    for await (const file of source) {
      const change = await getChange(file);
      if (change && !change.changed) {
        change.markCommitted();
      }

      yield file;
    }
  }),
);
```

- `change.markCommitted()` sets `committed` and `stateCleared` and clears pending state (without writing to disk or emitting a store `'change'` event). Use it after persisting a file yourself or for a no-op write (`changed === false`).
- `change.discard()` restores `contents` and `stat` from `original` and clears pending state without setting `committed` or `stateCleared`. Use it to skip a _changed_ file so the store matches disk again.
- Both return a `boolean` and are no-ops (`false`) if `path`, `state`, `contents`, or `stat` changed after `getChange()` resolved, so a newer write is never lost.

`getChange()` resolves to `undefined` when a file has no pending state or deletes a path absent from disk. It throws when persisting would fail: `EISDIR` when writing over a directory, `EINVAL` when writing over another non-regular file (such as a FIFO), or an error when writing `null` contents.

#### Custom baselines (`file.original`)

By default, `getChange()` (and `#processChanges()`) loads the on-disk baseline lazily once per modification cycle as a plain `{ path, contents, stat }` object on `file.original` (`path` is always absolute; derive any relative path with `path.relative(base, original.path)`). Concurrent calls share one read, renaming `file.path` marks a prior `file.original` stale, and resetting state (`commit()`, `markCommitted()`, `clearFileState()`, `resetFile()`, `discard()`) clears `file.original`. `write()` and `delete()` also drop stale disk-resolved originals if an older copy cleared `file.state` without clearing `file.original`; for full cross-cycle guarantees when multiple copies share a store, every state helper acting on the file should still come from this version of `mem-fs`.

Setting `file.original` by hand before calling `getChange()` is supported for custom baselines (such as a git tree or archive) and skips disk reads:

```js
const file = fs.store.get(filepath);
file.original = { path: file.path, contents: Buffer.from('previous'), stat: null };
// Use { path: file.path, contents: null, stat: null } when the file is absent from the baseline.
```

### `markCommitted(file)`

Mark a store file as committed directly without resolving a `FileChange` or writing to disk (exported from `mem-fs/state`). Useful when adopting a file created outside the editor so subsequent writes diff against it — note that because absent paths are memoized on `file.original`, an `'added'` file stays `'added'` if the file appears on disk mid-cycle until its state is reset (e.g. with `markCommitted()`):

```js
import { markCommitted } from 'mem-fs/state';

writeFileDirectly(filepath, contents);
markCommitted(fs.store.get(filepath));
```

`markCommitted(file)` (from `mem-fs/state`) settles a file in full — it sets `committed = true`, clears pending state and `file.original` (defaulting `stateCleared` to `'modified'`), and emits no `'change'` event (and `change.markCommitted()` on a change from `getChange()` also guards against newer writes). If you only need to flip the raw flag in a custom pipeline, set `file.committed = true` directly.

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

File-state helpers (`setFileState`, `isFilePending`, `clearFileState`, `markCommitted`, `resetFile`) live in [`mem-fs/state`](../mem-fs/README.md#file-state-mem-fsstate). The `mem-fs-editor/state` subpath is deprecated and kept for backwards compatibility — import directly from `mem-fs/state` instead.
