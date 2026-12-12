import ejsEngine from 'ejs';
import { isBinaryFileSync } from 'isbinaryfile';

// Structural types matching mem-fs-editor's template/render format contract so
// @mem-fs/ejs stays self-contained with no runtime dependency on mem-fs-editor.
// oxlint-disable-next-line typescript/no-explicit-any
type TemplateData = Record<string, any>;

type RenderFile = {
  sourcePath?: string;
  destinationPath: string;
  to: string;
  contents: Buffer;
};

type RenderResult = {
  path?: string;
  contents: string | Buffer;
};

type EjsAdapter = {
  render: (
    file: RenderFile,
    data?: TemplateData,
    options?: ejsEngine.Options,
  ) => RenderResult;
  renderAsync: (
    file: RenderFile,
    data?: TemplateData,
    options?: ejsEngine.Options,
  ) => Promise<RenderResult>;
};

function stripEjsSuffix(renderedPath: string, to: string): string {
  return to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/v, '');
}

function shouldSkipBinary(file: RenderFile): boolean {
  return file.sourcePath !== undefined && isBinaryFileSync(file.contents);
}

// Every EJS tag has the delimiter: a text without it renders as itself, unless
// `rmWhitespace` trims it. Checking the delimiter alone, and not `<%`, keeps the
// paths EJS changes without an opening tag: it drops a stray `%>`.
function hasEjsTags(text: string, options: ejsEngine.Options): boolean {
  return (
    options.rmWhitespace === true ||
    text.includes(options.delimiter ?? ejsEngine.delimiter ?? '%')
  );
}

/**
 * Create an EJS template adapter for `create(store, { template: ejs() })`
 * (and compatible with `RenderFormat`: `{ render, renderAsync }` taking
 * `(file, data?, options?)` and returning `{ contents, path? }`).
 *
 * `defaultOptions` apply to every render and can be overridden per call.
 */
export function ejs(defaultOptions: ejsEngine.Options = {}): EjsAdapter {
  const resolveOptions = (
    file: RenderFile,
    options?: ejsEngine.Options,
  ): ejsEngine.Options => ({
    filename: file.sourcePath ?? file.destinationPath,
    ...defaultOptions,
    ...options,
  });

  return {
    render(file, data, options) {
      const merged = resolveOptions(file, options);
      if (merged.async === true) {
        throw new Error(
          '@mem-fs/ejs: render() does not support async EJS rendering; use renderAsync() (or copyTplAsync()) instead',
        );
      }

      const outputPath =
        file.sourcePath === undefined
          ? file.destinationPath
          : stripEjsSuffix(
              hasEjsTags(file.destinationPath, merged)
                ? ejsEngine.render(file.destinationPath, data, {
                    ...merged,
                    cache: false,
                    async: false,
                  })
                : file.destinationPath,
              file.to,
            );

      const outputContents = shouldSkipBinary(file)
        ? file.contents
        : ejsEngine.render(file.contents.toString(), data, {
            ...merged,
            async: false,
          });

      return { path: outputPath, contents: outputContents };
    },

    async renderAsync(file, data, options) {
      const merged = resolveOptions(file, options);
      const outputPath =
        file.sourcePath === undefined
          ? file.destinationPath
          : stripEjsSuffix(
              hasEjsTags(file.destinationPath, merged)
                ? await ejsEngine.render(file.destinationPath, data, {
                    ...merged,
                    cache: false,
                  })
                : file.destinationPath,
              file.to,
            );

      const outputContents = shouldSkipBinary(file)
        ? file.contents
        : await ejsEngine.render(file.contents.toString(), data, merged);

      return { path: outputPath, contents: outputContents };
    },
  };
}
