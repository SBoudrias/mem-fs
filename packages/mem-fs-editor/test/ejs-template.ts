import ejs from 'ejs';
import type { TemplateFile, TemplateResult } from '../src/template.ts';

/** The binary files, by their extension, are not rendered. */
const BINARY_FILE = /\.(?:bin|gif|ico|jpe?g|pdf|png|webp|woff2?|zip)$/iv;

const isBinarySource = (sourcePath?: string): boolean =>
  sourcePath !== undefined && BINARY_FILE.test(sourcePath);

const ejsContentOptions = (
  sourcePath: string | undefined,
  destinationPath: string,
  options: ejs.Options,
): ejs.Options => ({
  filename: sourcePath ?? destinationPath,
  ...options,
});

/**
 * Removes the `.ejs` extension of the rendered path, but when the destination
 * given ends with `.ejs`: the output is then expected to be an `.ejs` file.
 */
const removeEjsExtension = (renderedPath: string, to: string): string =>
  to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/v, '');

/**
 * The ejs renderer of the tests, the rendering of `copyTpl()` before the
 * renderers were given to the editor: the path and the contents of the files
 * but the binary ones are rendered, with the template file as the ejs filename.
 */
export const ejsTemplate = ({
  destinationPath,
  sourcePath,
  to,
  contents,
  data,
  options,
}: TemplateFile): TemplateResult => {
  const ejsOptions: ejs.Options = { ...options };
  if (ejsOptions.async === true) {
    throw new Error('Async EJS rendering is not supported');
  }

  const renderedPath = ejs.render(destinationPath, data, {
    ...ejsOptions,
    cache: false, // Cache uses filename as key, which is not provided in this case.
    async: false,
  });
  const processedContent = isBinarySource(sourcePath)
    ? contents
    : ejs.render(contents.toString(), data, {
        ...ejsContentOptions(sourcePath, destinationPath, ejsOptions),
        async: false,
      });

  return { path: removeEjsExtension(renderedPath, to), contents: processedContent };
};

/**
 * The async ejs renderer of the tests, the rendering of `copyTplAsync()`.
 */
export const ejsTemplateAsync = async ({
  destinationPath,
  sourcePath,
  to,
  contents,
  data,
  options,
}: TemplateFile): Promise<TemplateResult> => {
  const ejsOptions: ejs.Options = { ...options };
  const renderedPath = await ejs.render(destinationPath, data, {
    ...ejsOptions,
    cache: false, // Cache uses filename as key, which is not provided in this case.
  });
  const processedContent = isBinarySource(sourcePath)
    ? contents
    : await ejs.render(
        contents.toString(),
        data,
        ejsContentOptions(sourcePath, destinationPath, ejsOptions),
      );

  return { path: removeEjsExtension(renderedPath, to), contents: processedContent };
};
