import ejsEngine from 'ejs';
import { isBinaryFileSync } from 'isbinaryfile';

// Structural types matching mem-fs-editor's template contract so @mem-fs/ejs
// stays self-contained and has no runtime dependency on mem-fs-editor.
// oxlint-disable-next-line typescript/no-explicit-any
type TemplateData = Record<string, any>;

type TemplateFile = {
  sourcePath?: string;
  destinationPath: string;
  to: string;
  contents: Buffer;
  data?: TemplateData;
  options?: ejsEngine.Options;
};

type TemplateResult = {
  path: string;
  contents: string | Buffer;
};

function stripEjsSuffix(renderedPath: string, to: string): string {
  return to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/v, '');
}

function shouldSkipBinary(file: TemplateFile): boolean {
  return file.sourcePath !== undefined && isBinaryFileSync(file.contents);
}

function contentOptions(file: TemplateFile): ejsEngine.Options {
  return {
    filename: file.sourcePath ?? file.destinationPath,
    ...file.options,
  };
}

/**
 * Synchronously render a file path and contents with EJS.
 * Used by `copyTpl()`, `appendTpl()`, and as a fallback by `copyTplAsync()`.
 */
export function render(file: TemplateFile): TemplateResult {
  const pathOptions: ejsEngine.Options = { ...file.options };
  if (pathOptions.async === true) {
    throw new Error('Async EJS rendering is not supported');
  }

  const outputPath =
    file.sourcePath === undefined
      ? file.destinationPath
      : stripEjsSuffix(
          ejsEngine.render(file.destinationPath, file.data, {
            ...pathOptions,
            cache: false,
            async: false,
          }),
          file.to,
        );

  const outputContents = shouldSkipBinary(file)
    ? file.contents
    : ejsEngine.render(file.contents.toString(), file.data, {
        ...contentOptions(file),
        async: false,
      });

  return { path: outputPath, contents: outputContents };
}

/**
 * Asynchronously render a file path and contents with EJS.
 * Supports `{ transformOptions: { async: true } }` in `copyTplAsync()`.
 */
export async function renderAsync(file: TemplateFile): Promise<TemplateResult> {
  const pathOptions: ejsEngine.Options = { ...file.options, cache: false };
  const outputPath =
    file.sourcePath === undefined
      ? file.destinationPath
      : stripEjsSuffix(
          await ejsEngine.render(file.destinationPath, file.data, pathOptions),
          file.to,
        );

  const outputContents = shouldSkipBinary(file)
    ? file.contents
    : await ejsEngine.render(file.contents.toString(), file.data, contentOptions(file));

  return { path: outputPath, contents: outputContents };
}

/**
 * Ready-to-use `template` option for `create(store, { template: ejs })`.
 */
export const ejs = {
  render,
  renderAsync,
};
