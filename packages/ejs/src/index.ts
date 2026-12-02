import ejs from 'ejs';
import { isBinary } from './is-binary.ts';

export { isBinary } from './is-binary.ts';

/**
 * A file to render, as mem-fs-editor gives it to its `template` and
 * `templateAsync` renderers.
 */
export type EjsTemplateFile = {
  /** The template file. */
  sourcePath: string;
  /** The path the file is written to, itself rendered as a template. */
  destinationPath: string;
  /** The destination given to `copyTpl()`, `copyTplAsync()` or `appendTpl()`. */
  to: string;
  /** The template contents. */
  contents: Buffer;
  /** The template context: the variable names available inside the template. */
  data?: ejs.Data;
  /** The ejs options, from `options.transformOptions`. */
  options?: ejs.Options;
};

export type EjsTemplateResult = { path: string; contents: string | Buffer };

/**
 * Removes the `.ejs` extension of the rendered path, but when the destination
 * given ends with `.ejs`: the output is then expected to be an `.ejs` file.
 */
const removeEjsExtension = (renderedPath: string, to: string): string =>
  to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/.ejs$/v, '');

/**
 * The ejs renderer of `copyTpl()` and `appendTpl()`: renders the destination
 * path and, but for binary files, the contents, then removes the `.ejs`
 * extension. The template file is the `filename` of ejs, so templates can
 * include partials.
 *
 * ```js
 * const editor = create(store, { template: ejsTemplate() });
 * ```
 */
export function ejsTemplate(): (file: EjsTemplateFile) => EjsTemplateResult {
  return ({ destinationPath, sourcePath, to, contents, data, options }) => {
    if (options?.async === true) {
      throw new Error('Async EJS rendering is not supported');
    }

    const renderedPath = ejs.render(destinationPath, data, {
      ...options,
      cache: false, // Cache uses filename as key, which is not provided in this case.
      async: false,
    });
    const processedContent = isBinary(sourcePath, contents)
      ? contents
      : ejs.render(contents.toString(), data, {
          // Setting filename by default allow including partials.
          filename: sourcePath,
          ...options,
          async: false,
        });

    return { path: removeEjsExtension(renderedPath, to), contents: processedContent };
  };
}

/**
 * The ejs renderer of `copyTplAsync()`, like `ejsTemplate()`, which also
 * renders the async templates of ejs when `options.transformOptions.async` is
 * `true`.
 *
 * ```js
 * const editor = create(store, {
 *   template: ejsTemplate(),
 *   templateAsync: ejsTemplateAsync(),
 * });
 * ```
 */
export function ejsTemplateAsync(): (
  file: EjsTemplateFile,
) => Promise<EjsTemplateResult> {
  return async ({ destinationPath, sourcePath, to, contents, data, options }) => {
    const renderedPath = await ejs.render(destinationPath, data, {
      ...options,
      cache: false, // Cache uses filename as key, which is not provided in this case.
    });
    const processedContent = isBinary(sourcePath, contents)
      ? contents
      : await ejs.render(contents.toString(), data, {
          // Setting filename by default allow including partials.
          filename: sourcePath,
          // Async option cannot be set to true because `include()` then also become async which change the behaviors of templates.
          // Users must pass async value in transformOptions if they want to use async features of ejs.
          ...options,
        });

    return { path: removeEjsExtension(renderedPath, to), contents: processedContent };
  };
}
