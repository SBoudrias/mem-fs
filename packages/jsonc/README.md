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

Reads comments and trailing commas, and patches existing files in place so comments and formatting stay intact. Also exports `parse` and `stringify` individually.
