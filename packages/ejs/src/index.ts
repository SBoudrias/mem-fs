import { createHash, randomUUID } from 'node:crypto';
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

type CompiledTemplate = {
  // The options EJS compiled the template with: the compiled function reads
  // `context`, the `this` of the template, from them at each call.
  options: ejsEngine.Options;
  render: ejsEngine.TemplateFunction;
};

// The templates compiled by every adapter, so a template rendered again, like
// one rendered for every entity, or by another generation in the same
// process, is not compiled again. Past the limit, the least recently used one
// is dropped.
const COMPILED_TEMPLATES_LIMIT = 2000;
const compiledTemplates = new Map<string, CompiledTemplate>();
const functionIds = new WeakMap<object, string>();

const getFunctionId = (fn: object): string => {
  let id = functionIds.get(fn);
  if (id === undefined) {
    id = randomUUID();
    functionIds.set(fn, id);
  }

  return id;
};

const getCompiledTemplate = (
  text: string,
  options: ejsEngine.Options,
): CompiledTemplate => {
  const template = new ejsEngine.Template(text, { ...options, context: undefined });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `opts`, the options EJS compiles with, is not typed
  const { opts } = template as unknown as { opts: ejsEngine.Options };
  // A compiled template depends on its text and on the options EJS keeps,
  // with its defaults applied: the filename, the delimiters, the functions...
  const key = `${createHash('sha1').update(text).digest('hex')} ${JSON.stringify(
    opts,
    (_key, value: unknown) =>
      typeof value === 'function' ? getFunctionId(value) : value,
  )}`;
  let compiled = compiledTemplates.get(key);
  if (compiled) {
    // Moved to the end, as the most recently used.
    compiledTemplates.delete(key);
  } else {
    compiled = {
      options: opts,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a template compiled without `async` is a TemplateFunction
      render: template.compile() as ejsEngine.TemplateFunction,
    };
    // Past the limit, drop the least recently used one, the first of the map.
    for (const leastRecentlyUsed of compiledTemplates.keys()) {
      if (compiledTemplates.size < COMPILED_TEMPLATES_LIMIT) {
        break;
      }

      compiledTemplates.delete(leastRecentlyUsed);
    }
  }

  compiledTemplates.set(key, compiled);
  return compiled;
};

/**
 * Render a sync template with a compiled template from the cache, applying the
 * `context` of this render for the time of the call.
 */
function renderSync(
  text: string,
  data: TemplateData | undefined,
  options: ejsEngine.Options & { async: false },
): string {
  // `scope`, the name of `context` in EJS 1, is still read by ejs.render().
  const context: unknown = options.context ?? Reflect.get(options, 'scope');
  const compiled = getCompiledTemplate(text, options);
  const previousContext: unknown = compiled.options.context;
  compiled.options.context = context;
  try {
    return compiled.render(data);
  } finally {
    compiled.options.context = previousContext;
  }
}

// Every EJS tag has the delimiter: a text without it renders as itself, unless
// `rmWhitespace` trims it.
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
                ? renderSync(file.destinationPath, data, {
                    ...merged,
                    cache: false,
                    async: false,
                  })
                : file.destinationPath,
              file.to,
            );

      const outputContents = shouldSkipBinary(file)
        ? file.contents
        : renderSync(file.contents.toString(), data, { ...merged, async: false });

      return { path: outputPath, contents: outputContents };
    },

    async renderAsync(file, data, options) {
      const merged = resolveOptions(file, options);
      // An async template is compiled for each render: it can include a
      // partial after an `await`, when a shared compiled template could have
      // the context of another render.
      const renderText = (
        text: string,
        textOptions: ejsEngine.Options,
      ): string | Promise<string> =>
        merged.async === true
          ? ejsEngine.render(text, data, { ...textOptions, async: true })
          : renderSync(text, data, { ...textOptions, async: false });
      const outputPath =
        file.sourcePath === undefined
          ? file.destinationPath
          : stripEjsSuffix(
              hasEjsTags(file.destinationPath, merged)
                ? await renderText(file.destinationPath, { ...merged, cache: false })
                : file.destinationPath,
              file.to,
            );

      const outputContents = shouldSkipBinary(file)
        ? file.contents
        : await renderText(file.contents.toString(), merged);

      return { path: outputPath, contents: outputContents };
    },
  };
}
