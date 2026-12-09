# @mem-fs/ejs

Default [EJS](https://ejs.co/) template engine and render format for [mem-fs-editor](../mem-fs-editor/README.md).

`mem-fs-editor` already includes `@mem-fs/ejs`, so `copyTpl()`, `copyTplAsync()`, and `appendTpl()` work with EJS out of the box. Install `@mem-fs/ejs` directly when you want to:

- register EJS as a render format for `render()` and `renderAsync()`,
- set default EJS options for every render,
- pin your own `ejs` version, or
- use [`src/index.ts`](./src/index.ts) as a reference to write your own template engine.

## Install

```sh
npm install mem-fs mem-fs-editor @mem-fs/ejs
```

## Usage

### As a render format (`render()` / `renderAsync()`)

Register `ejs(defaultOptions)` under `renderFormats` so `.ejs` files are rendered with EJS and other files are copied as they are:

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejs } from '@mem-fs/ejs';

const fs = createEditor(createStore(), {
  renderFormats: { '*.ejs': ejs({ delimiter: '?' }) },
});

fs.render('templates/**', 'app', { name: 'app' });
await fs.renderAsync('templates/**', 'app', { name: 'app' });
```

Per-call `renderOptions` override `defaultOptions`.

### With `copyTpl()` / `copyTplAsync()` / `appendTpl()`

Pass `ejs(defaultOptions)` to `create(store, { template })` to apply EJS options to every render:

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejs } from '@mem-fs/ejs';

const fs = createEditor(createStore(), {
  template: ejs({ delimiter: '?' }),
});

fs.copyTpl('templates/**', 'out', { name: 'my-app' });
```

You can override default options on any call with `options.transformOptions`. For async EJS templates, use `copyTplAsync()` with `async: true`:

```js
await fs.copyTplAsync(
  'templates/index.js.ejs',
  'out/index.js',
  { name: 'my-app' },
  { transformOptions: { async: true } },
);
```

## Write your own template engine

Pass a sync function (`{ template: render }`) or an object (`{ template: { render, renderAsync } }`) to `create(store, options)`, or register the object under `renderFormats`. A single function handles `copyTpl()`, `appendTpl()`, and `copyTplAsync()`. Add `renderAsync` only if you need async rendering in `copyTplAsync()` or `renderAsync()`.

Each function takes `(file, data, options)` and returns `{ contents, path? }`:

- `file.contents`: file contents as a `Buffer`. Every copied file is passed, including binary files.
- `file.sourcePath`: source template path, or `undefined` for inline templates from `appendTpl()`.
- `file.destinationPath`: destination path before rendering.
- `file.to`: the `to` argument passed to the method (so you can keep an extension like `.hbs` when `to` ends with it).
- `data`: template variables.
- `options`: caller's `options.transformOptions` / `options.renderOptions` (TypeScript infers its type from your function).

`path` is optional in the return value and defaults to `file.destinationPath`.

Here is a small Handlebars engine that renders `.hbs` files and leaves all other files untouched:

```js
import path from 'node:path';
import Handlebars from 'handlebars';

export function handlebars(defaultOptions = {}) {
  return {
    render(file, data, options) {
      const merged = { ...defaultOptions, ...options };

      // Inline template from appendTpl(): always render.
      if (file.sourcePath === undefined) {
        return {
          contents: Handlebars.compile(file.contents.toString(), merged)(data),
        };
      }

      // Leave non-.hbs files (including binaries) untouched.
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

For a full sync + async example with binary detection, path rendering, and EJS partial resolution, see [`src/index.ts`](./src/index.ts).
