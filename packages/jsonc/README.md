# @mem-fs/jsonc

Comment-preserving JSONC adapter for [mem-fs-editor](../mem-fs-editor/README.md), powered by [jsonc-parser](https://github.com/microsoft/node-jsonc-parser).

## Install

```sh
npm install mem-fs mem-fs-editor @mem-fs/jsonc
```

## Usage

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { jsonc } from '@mem-fs/jsonc';

const fs = createEditor(createStore(), { json: jsonc });

const config = fs.readJSON('tsconfig.json');
fs.extendJSON('tsconfig.json', { compilerOptions: { strict: true } });
```

To use JSONC for some files only, register it as a merge format by file name pattern. The other JSON files stay plain JSON:

```js
const fs = createEditor(createStore(), {
  mergeFormats: { 'tsconfig.json': jsonc, 'tsconfig.*.json': jsonc },
});

const config = fs.parse('tsconfig.json');
fs.merge('tsconfig.json', { compilerOptions: { strict: true } });
```

Reads comments and trailing commas, and patches existing files in place so comments and formatting stay intact. Also exports `parse` and `stringify` individually.
