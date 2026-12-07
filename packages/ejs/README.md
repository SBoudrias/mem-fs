# @mem-fs/ejs

EJS template adapter for [mem-fs-editor](../mem-fs-editor/README.md) — and a reference implementation showing how to build your own template adapter.

> **Note:** `mem-fs-editor` uses `@mem-fs/ejs` as its default template engine out of the box, so you don't need to install it separately for standard EJS usage. Use it directly when you want to pin your own EJS version, or copy its structure when writing an adapter for another engine (Handlebars, Eta, Mustache, Nunjucks, etc.).

## Install

```sh
npm install mem-fs mem-fs-editor @mem-fs/ejs
```

## Usage

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejs } from '@mem-fs/ejs';

const fs = createEditor(createStore(), { template: ejs() });

fs.copyTpl('templates/**', 'out', { name: 'my-app' });
await fs.copyTplAsync(
  'templates/index.js.ejs',
  'out/index.js',
  { name: 'my-app' },
  { transformOptions: { async: true } },
);
```

`ejs(defaultOptions)` returns `{ render, renderAsync }` and applies `defaultOptions` to every render (overridable per call via `options.transformOptions`):

```js
const fs = createEditor(createStore(), {
  template: ejs({ delimiter: '?' }),
});
```

## Writing your own adapter

Pass `{ template: render }` (sync only, also used by `copyTplAsync()`) or `{ template: { render, renderAsync } }` to `create(store, options)`.

Each function has the signature `(file, data?, options?) => { contents, path? }` (the same `RenderFormat` shape used for format adapters):

- `file.sourcePath`: source template path for `copyTpl()` / `copyTplAsync()`, or `undefined` for inline templates from `appendTpl()`.
- `file.destinationPath`: resolved destination path before rendering.
- `file.to`: destination argument passed to the method (handy for keeping an extension when `to` explicitly ends with it).
- `file.contents`: template `Buffer` (every copied file is passed, binary files included).
- `data`: template context object.
- `options`: caller's `options.transformOptions` (inferred automatically on `copyTpl()`, `copyTplAsync()`, and `appendTpl()`).

`path` is optional in the return value and defaults to `file.destinationPath`.

A minimal custom adapter (for example, Handlebars with `.hbs` templates):

```js
import path from 'node:path';
import Handlebars from 'handlebars';

export function handlebars(defaultOptions = {}) {
  return {
    render(file, data, options) {
      const merged = { ...defaultOptions, ...options };
      // Inline template from appendTpl(): no sourcePath, always render.
      if (file.sourcePath === undefined) {
        return {
          contents: Handlebars.compile(file.contents.toString(), merged)(data),
        };
      }

      // Only render .hbs files; copy everything else (including binaries) untouched.
      if (path.extname(file.sourcePath) !== '.hbs') {
        return { contents: file.contents };
      }

      return {
        path: file.to.endsWith('.hbs')
          ? file.destinationPath
          : file.destinationPath.replace(/\.hbs$/, ''),
        contents: Handlebars.compile(file.contents.toString(), merged)(data),
      };
    },
  };
}
```

See [`src/index.ts`](./src/index.ts) for the full sync + async reference implementation with binary detection, path rendering, and EJS partial resolution.
