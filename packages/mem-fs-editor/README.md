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

### Templates

`copyTpl()`, `copyTplAsync()` and `appendTpl()` render templates using the renderer configured on `create(store, { template })`, and throw without one: mem-fs-editor has no built-in template engine.

Pass `template` as either:

- a single sync renderer function (`create(store, { template: render })`), used by `copyTpl()`, `appendTpl()`, and `copyTplAsync()`; or
- `{ render, renderAsync }`, where `render` is used by `copyTpl()` and `appendTpl()` (and as a fallback by `copyTplAsync()`), and `renderAsync` is used by `copyTplAsync()` and may return a promise.

A renderer receives `{ sourcePath, destinationPath, to, contents, data, options }` and returns `{ path, contents }`:

- `sourcePath`: the template file path for `copyTpl()` / `copyTplAsync()`, or `undefined` for inline templates from `appendTpl()`.
- `destinationPath`: the resolved destination path before rendering.
- `to`: the destination passed to the method (so a renderer can keep a `.ejs` suffix when `to` ends with `.ejs`).
- `contents`: the template `Buffer`. Every copied file is passed, binary files included; the renderer decides which ones to skip.
- `data`: the template context.
- `options`: the caller's `options.transformOptions`.

`appendTpl()` uses only the returned `contents` and always appends to `to`.

#### EJS recipe (compatible with previous `copyTpl` behavior)

This recipe matches mem-fs-editor's previous built-in [ejs](https://ejs.co/) behavior: it renders both destination paths and contents, skips binary files by extension, resolves `include()` partials relative to `sourcePath ?? destinationPath`, strips a trailing `.ejs` extension unless `to` ends with `.ejs`, and supports async rendering via `copyTplAsync()`:

```js
import ejs from 'ejs';
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';

const BINARY_FILE = /\.(?:bin|gif|ico|jpe?g|pdf|png|webp|woff2?|zip)$/i;

const stripEjsExt = (renderedPath, to) =>
  to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/, '');

const ejsRender = ({ sourcePath, destinationPath, to, contents, data, options }) => {
  const renderedPath = ejs.render(destinationPath, data, {
    ...options,
    cache: false,
    async: false,
  });
  const renderedContents =
    sourcePath && BINARY_FILE.test(sourcePath)
      ? contents
      : ejs.render(contents.toString(), data, {
          filename: sourcePath ?? destinationPath,
          ...options,
          async: false,
        });

  return { path: stripEjsExt(renderedPath, to), contents: renderedContents };
};

const ejsRenderAsync = async ({
  sourcePath,
  destinationPath,
  to,
  contents,
  data,
  options,
}) => {
  const renderedPath = await ejs.render(destinationPath, data, {
    ...options,
    cache: false,
  });
  const renderedContents =
    sourcePath && BINARY_FILE.test(sourcePath)
      ? contents
      : await ejs.render(contents.toString(), data, {
          filename: sourcePath ?? destinationPath,
          ...options,
        });

  return { path: stripEjsExt(renderedPath, to), contents: renderedContents };
};

const fs = createEditor(createMemFs(), {
  template: {
    render: ejsRender,
    renderAsync: ejsRenderAsync,
  },
});

// Sync-only shorthand (also used by copyTplAsync when renderAsync is omitted):
// const fs = createEditor(createMemFs(), { template: ejsRender });

fs.copyTpl('templates/**', 'out', { name: 'my-app' });
await fs.copyTplAsync(
  'templates/c.txt.ejs',
  'out/c.txt',
  { name: 'my-app' },
  { transformOptions: { async: true } },
);
```

Because a renderer receives `sourcePath` (or `undefined` for `appendTpl()`), you can also dispatch across multiple template engines by `path.extname(file.sourcePath)` and handle inline `appendTpl()` templates explicitly when `file.sourcePath === undefined`.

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

Append the new `contents` to the existing `filepath` content and render the new contents with the `template` renderer (see [Templates](#templates)), where `data` is the template context (the variable names available inside the template).

- `options.trimEnd` (default `true`). Trim trailing whitespace of the current file contents.
- `options.separator` (default `os.EOL`). Separator to insert between current and new contents.
- `options.transformOptions`. Options passed to the template renderer, similar to `copyTpl`.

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

Copy the `from` file and render its path and content with the `template` renderer (see [Templates](#templates)), where `data` is the template context (the variable names available inside the template).

`options.transformOptions` replaced the old `tplOptions` parameter and is passed to the renderer.

You can also optionally pass a `options` object (see [copy() documentation for more details](#copyfrom-to-options)).

With the ejs renderer of [Templates](#templates), templates syntax looks like this:

```
<%= value %>
<%- include('partial.ejs', { name: 'Simon' }) %>
```

Dir syntax looks like this:

```
/some/path/dir<%= value %>/...
```

Refer to the [ejs documentation](http://ejs.co/) for more details.

### `#copyTplAsync(from, to, data[, options])`

Async version of `copyTpl` that uses `copyAsync` instead of `copy`, and the `template.renderAsync` renderer (falling back to `template.render`), which can render async templates, like the ones of ejs with `async: true`.

Can be used for best performance. Reduces overheads.

Same parameters of `copyTpl` (see [copyTpl() documentation for more details](#copytplfrom-to-data-options)).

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
