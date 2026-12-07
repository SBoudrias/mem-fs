import fs from 'node:fs';
import path from 'node:path';
import binaryextensions from 'binaryextensions';
import { render, type Data, type Options } from 'ejs';
import { isBinaryFileSync } from 'isbinaryfile';
import type { RenderFile, RenderFormat, RenderResult } from 'mem-fs-editor';
import textextensions from 'textextensions';

export type EjsData = Data;
export type EjsOptions = Options;

const isBinary = (filePath: string, contents: Buffer): boolean => {
  const extension = path.extname(filePath).slice(1) || path.basename(filePath);
  if (binaryextensions.includes(extension)) {
    return true;
  }

  return (
    !textextensions.includes(extension) &&
    ((fs.existsSync(filePath) && isBinaryFileSync(filePath)) ||
      isBinaryFileSync(contents))
  );
};

/** A file copied as it is, or the text EJS renders with its options. */
type Prepared = { path: string; contents?: Buffer; text: string; options: Options };

/**
 * EJS render format for `create(store, { renderFormats: { '*.ejs': ejs() } })`, rendering as
 * `copyTpl()` of mem-fs-editor does:
 * - the template is the `filename`, so includes are relative to it;
 * - the destination path is rendered too, and loses its `.ejs` extension, unless the destination
 *   given to `render()` ends with `.ejs`;
 * - a binary file is copied as it is.
 *
 * `defaultOptions` are the EJS options of every render, under the `renderOptions` of each call.
 */
export function ejs(defaultOptions: Options = {}): RenderFormat<Data, Options> {
  const prepare = (
    { sourcePath, destinationPath, to, contents }: RenderFile,
    data: Data = {},
    renderOptions?: Options,
  ): Prepared => {
    const options = { filename: sourcePath, ...defaultOptions, ...renderOptions };
    // The cache uses the filename as key, and the path is not the template.
    const renderedPath = render(destinationPath, data, {
      ...options,
      cache: false,
      async: false,
    });
    return {
      // If the destination ends with .ejs, the output is expected to be an .ejs file.
      path: to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/v, ''),
      ...(isBinary(sourcePath, contents) ? { contents } : {}),
      text: contents.toString(),
      options,
    };
  };

  return {
    render(file, data, renderOptions): RenderResult {
      const {
        path: renderedPath,
        contents,
        text,
        options,
      } = prepare(file, data, renderOptions);
      if (options.async === true) {
        throw new Error('Async EJS rendering is not supported, use renderAsync()');
      }

      return {
        path: renderedPath,
        contents: contents ?? render(text, data, { ...options, async: false }),
      };
    },
    async renderAsync(file, data, renderOptions): Promise<RenderResult> {
      const {
        path: renderedPath,
        contents,
        text,
        options,
      } = prepare(file, data, renderOptions);
      return {
        path: renderedPath,
        contents: contents ?? (await render(text, data, options)),
      };
    },
  };
}
