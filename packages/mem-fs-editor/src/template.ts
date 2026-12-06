import ejs from 'ejs';
import { isBinary } from './util.ts';

/**
 * The template context: the variable names available inside the template.
 */
// The context of any template engine, typed like ejs.Data so any object is accepted.
// oxlint-disable-next-line typescript/no-explicit-any
export type TemplateData = Record<string, any>;

/**
 * A file to render, given to the `template` renderers.
 */
export type TemplateFile = {
  /**
   * The template file path, or `undefined` when rendering inline contents from
   * `appendTpl()`.
   */
  sourcePath?: string;
  /** The path the file is written to, before the renderer renders it. */
  destinationPath: string;
  /** The destination given to `copyTpl()`, `copyTplAsync()` or `appendTpl()`. */
  to: string;
  /** The template contents. */
  contents: Buffer;
  /** The template context, the `data` argument. */
  data?: TemplateData;
  /** The options of the renderer, from `options.transformOptions`. */
  options?: object;
};

/**
 * The rendered file: its path (`appendTpl()` ignores it) and its contents.
 */
export type TemplateResult = { path: string; contents: string | Buffer };

/**
 * Renders the templates of `copyTpl()` and `appendTpl()`.
 */
export type Template = (file: TemplateFile) => TemplateResult;

/**
 * Renders the templates of `copyTplAsync()`.
 */
export type AsyncTemplate = (
  file: TemplateFile,
) => TemplateResult | Promise<TemplateResult>;

/**
 * Template renderers configured via `create(store, { template })`.
 */
export type TemplateOptions = {
  /**
   * The template renderer of `copyTpl()` and `appendTpl()`, and of
   * `copyTplAsync()` without `renderAsync`.
   */
  render?: Template;
  /**
   * The template renderer of `copyTplAsync()`, which may return a promise.
   */
  renderAsync?: AsyncTemplate;
};

export type ResolvedTemplate = {
  render: Template | undefined;
  renderAsync: AsyncTemplate | undefined;
};

const stripEjsExtension = (renderedPath: string, to: string): string =>
  to.endsWith('.ejs') ? renderedPath : renderedPath.replace(/\.ejs$/v, '');

const isBinarySource = (sourcePath: string | undefined, contents: Buffer): boolean =>
  sourcePath !== undefined && isBinary(sourcePath, contents);

const buildEjsContentOptions = (file: TemplateFile): ejs.Options => ({
  filename: file.sourcePath ?? file.destinationPath,
  ...file.options,
});

const defaultRender: Template = (file) => {
  const ejsOptions: ejs.Options = { ...file.options };
  if (ejsOptions.async === true) {
    throw new Error('Async EJS rendering is not supported');
  }

  const renderedPath =
    file.sourcePath === undefined
      ? file.destinationPath
      : stripEjsExtension(
          ejs.render(file.destinationPath, file.data, {
            ...ejsOptions,
            cache: false, // Cache uses filename as key, which is not provided in this case.
            async: false,
          }),
          file.to,
        );

  const renderedContents = isBinarySource(file.sourcePath, file.contents)
    ? file.contents
    : ejs.render(file.contents.toString(), file.data, {
        ...buildEjsContentOptions(file),
        async: false,
      });

  return { path: renderedPath, contents: renderedContents };
};

const defaultRenderAsync: AsyncTemplate = async (file) => {
  const ejsOptions: ejs.Options = { ...file.options };
  const renderedPath = stripEjsExtension(
    await ejs.render(file.destinationPath, file.data, {
      ...ejsOptions,
      cache: false, // Cache uses filename as key, which is not provided in this case.
    }),
    file.to,
  );

  const renderedContents = isBinarySource(file.sourcePath, file.contents)
    ? file.contents
    : await ejs.render(file.contents.toString(), file.data, buildEjsContentOptions(file));

  return { path: renderedPath, contents: renderedContents };
};

/**
 * Default EJS template renderers used when `create(store, { template })` is
 * omitted.
 */
export const DEFAULT_TEMPLATE: ResolvedTemplate = {
  render: defaultRender,
  renderAsync: defaultRenderAsync,
};

/**
 * Normalize the `template` option (omitted, a single sync renderer, or
 * `{ render, renderAsync }`) into `{ render, renderAsync }`.
 */
export function resolveTemplate(
  option: Template | TemplateOptions | undefined,
): ResolvedTemplate {
  if (option === undefined) {
    return DEFAULT_TEMPLATE;
  }

  if (typeof option === 'function') {
    return { render: option, renderAsync: undefined };
  }

  return {
    render: option.render,
    renderAsync: option.renderAsync,
  };
}

/**
 * The renderer a method needs, or an error telling how to configure it.
 */
export function requireTemplate<T extends Template | AsyncTemplate>(
  template: T | undefined,
  method: string,
): T {
  if (template === undefined) {
    throw new Error(
      `${method}() needs a template renderer: configure template.render on create(store, { template })`,
    );
  }

  return template;
}
