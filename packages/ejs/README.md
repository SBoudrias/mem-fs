# @mem-fs/ejs

The [ejs](http://ejs.co/) template renderers of [mem-fs-editor](../mem-fs-editor/README.md): give them to the editor, and its `copyTpl()`, `copyTplAsync()` and `appendTpl()` render ejs templates.

```js
import { create as createMemFs } from 'mem-fs';
import { create as createEditor } from 'mem-fs-editor';
import { ejsTemplate, ejsTemplateAsync } from '@mem-fs/ejs';

const fs = createEditor(createMemFs(), {
  template: ejsTemplate(),
  templateAsync: ejsTemplateAsync(),
});

fs.copyTpl('templates/**', 'out', { name: 'my-app' });
```

The ejs version is this package's: an ejs major is a major of `@mem-fs/ejs`, not of mem-fs-editor.

## `ejsTemplate()`

The renderer of `copyTpl()` and `appendTpl()`:

- renders the destination path, and the contents but for binary files;
- removes the `.ejs` extension of the destination, but when the destination given ends with `.ejs`;
- sets the template file as the ejs `filename` option, so templates can include partials.

`options.transformOptions` of the editor methods are the ejs options. It throws with `async: true`.

## `ejsTemplateAsync()`

The renderer of `copyTplAsync()`, like `ejsTemplate()`, which also renders the async templates of ejs when `options.transformOptions.async` is `true`.

## `isBinary(filePath, [contents])`

Whether a file is binary, by its extension, else by its contents on the disk or the `contents` given: the detection `ejsTemplate()` skips the binary files with, for renderers of other engines.
