# @mem-fs/ejs

[EJS](https://ejs.co) render format for [mem-fs-editor](../mem-fs-editor/README.md).

## Install

```sh
npm install mem-fs mem-fs-editor @mem-fs/ejs
```

## Usage

```js
import { create as createStore } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejs } from '@mem-fs/ejs';

const fs = createEditor(createStore(), { renderFormats: { '*.ejs': ejs() } });

fs.render('templates/**', 'app', { name: 'app' });
await fs.renderAsync('templates/**', 'app', { name: 'app' });
```

The `.ejs` files are rendered with EJS, and the other files are copied as they are. Rendering follows `copyTpl()` of `mem-fs-editor`:

- The template is the `filename` of EJS, so includes are relative to it.
- The destination path is rendered too, and loses its `.ejs` extension, unless the destination given to `render()` ends with `.ejs`.
- A binary file is copied as it is, which matters with a pattern matching every file, as `'*'`.
- `render()` refuses the async mode of EJS; `renderAsync()` renders with it.

`ejs(options)` takes the [EJS options](https://github.com/mde/ejs#options) of every render. The `renderOptions` of a call override them:

```js
const fs = createEditor(createStore(), {
  renderFormats: { '*.ejs': ejs({ delimiter: '?' }) },
});

fs.render('templates/**', 'app', data, { renderOptions: { rmWhitespace: true } });
```
