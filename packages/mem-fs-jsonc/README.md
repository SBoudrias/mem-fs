# mem-fs-jsonc

Comment-preserving JSONC adapter for [mem-fs-editor](../mem-fs-editor/README.md), powered by [jsonc-parser](https://github.com/microsoft/node-jsonc-parser).

Reads files with comments and trailing commas (such as `tsconfig.json`) and patches writes in place so comments, key order, indentation, line endings, and leading BOM are preserved.

## Install

```sh
npm install mem-fs mem-fs-editor mem-fs-jsonc
```

## Usage

Pass `jsonc` to `mem-fs-editor`:

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { jsonc } from 'mem-fs-jsonc';

const fs = createEditor(createStore(), { json: jsonc });

const config = fs.readJSON('tsconfig.json');
fs.extendJSON('tsconfig.json', { compilerOptions: { strict: true } });
```

Or use `createJsoncEditor`:

```js
import { create as createStore } from 'mem-fs';
import { createJsoncEditor } from 'mem-fs-jsonc';

const fs = createJsoncEditor(createStore());
fs.extendJSON('tsconfig.json', { compilerOptions: { strict: true } });
```

## API

- `jsonc`: `{ parse, stringify }` adapter object for `create(store, { json: jsonc })`.
- `createJsoncEditor(store)`: convenience wrapper around `create(store, { json: jsonc })`.
- `parse(text)`: parses JSONC (comments and trailing commas allowed; strips a leading BOM) and throws on syntax errors.
- `stringify(value, context)`: diffs `value` against `context.original` and patches `context.originalText` in place. Falls back to `JSON.stringify` for new, empty, or unparseable files.
