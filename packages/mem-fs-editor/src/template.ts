import { ejs as createDefaultEjs } from '@mem-fs/ejs';

/**
 * The template context: the variable names available inside the template.
 */
// The context of any template engine, typed like ejs.Data so any object is accepted.
// oxlint-disable-next-line typescript/no-explicit-any
export type TemplateData = Record<string, any>;

/**
 * A file to render, given to the `template` renderers.
 * Aligned with `RenderFile` so format adapters work in both places.
 */
export type TemplateFile = {
  /**
   * The template file path, or `undefined` when rendering inline contents from
   * `appendTpl()`.
   */
  sourcePath?: string;
  /** The path the file is written to, before rendering. */
  destinationPath: string;
  /** The destination given to `copyTpl()`, `copyTplAsync()` or `appendTpl()`. */
  to: string;
  /** The template contents. */
  contents: Buffer;
};

/**
 * The rendered file: `path` defaults to `file.destinationPath` (`appendTpl()` ignores it).
 */
export type TemplateResult = { path?: string; contents: string | Buffer };

/**
 * Renders the templates of `copyTpl()` and `appendTpl()`.
 */
export type Template<TOptions = unknown> = (
  file: TemplateFile,
  data?: TemplateData,
  options?: TOptions,
) => TemplateResult;

/**
 * Renders the templates of `copyTplAsync()`.
 */
export type AsyncTemplate<TOptions = unknown> = (
  file: TemplateFile,
  data?: TemplateData,
  options?: TOptions,
) => TemplateResult | Promise<TemplateResult>;

/**
 * Template renderers configured via `create(store, { template })`.
 */
export type TemplateOptions<TOptions = unknown> = {
  /**
   * The template renderer of `copyTpl()` and `appendTpl()`, and of
   * `copyTplAsync()` without `renderAsync`.
   */
  render?: Template<TOptions>;
  /**
   * The template renderer of `copyTplAsync()`, which may return a promise.
   */
  renderAsync?: AsyncTemplate<TOptions>;
};

export type ResolvedTemplate<TOptions = unknown> = {
  render: Template<TOptions> | undefined;
  renderAsync: AsyncTemplate<TOptions> | undefined;
};

/**
 * Default EJS template adapter (`@mem-fs/ejs`), used when
 * `create(store, { template })` is omitted.
 */
export const DEFAULT_TEMPLATE = createDefaultEjs();

/**
 * Options type accepted by the default `@mem-fs/ejs` template adapter.
 */
export type DefaultTemplateOptions = NonNullable<
  Parameters<typeof DEFAULT_TEMPLATE.render>[2]
>;

/**
 * Derive the `transformOptions` type for `copyTpl()`, `copyTplAsync()`, and
 * `appendTpl()` from an editor's `template` property.
 */
export type ExtractTemplateOptions<T> =
  T extends ResolvedTemplate<infer O>
    ? [O] extends [never]
      ? DefaultTemplateOptions
      : O
    : DefaultTemplateOptions;

/**
 * Normalize the `template` option (omitted, a single sync renderer, or
 * `{ render, renderAsync }`) into `{ render, renderAsync }`.
 */
export function resolveTemplate(
  option: Template<never> | TemplateOptions<never> | undefined,
): ResolvedTemplate<never> {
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
 * Extract the 4-field `TemplateFile` from a `copy()` / `copyAsync()` transform input.
 */
export function toTemplateFile(
  file: { sourcePath: string; destinationPath: string; contents: Buffer },
  to: string,
): TemplateFile {
  return {
    sourcePath: file.sourcePath,
    destinationPath: file.destinationPath,
    to,
    contents: file.contents,
  };
}

/**
 * Normalize a renderer result so omitted `path` defaults to `destinationPath`.
 */
export function toFileTransformResult(
  destinationPath: string,
  result: TemplateResult,
): { path: string; contents: string | Buffer } {
  return {
    path: result.path ?? destinationPath,
    contents: result.contents,
  };
}

/**
 * The renderer a method needs, or an error telling how to configure it.
 */
export function requireTemplate(
  template: Template<never> | undefined,
  method: string,
): Template;
export function requireTemplate(
  template: AsyncTemplate<never> | undefined,
  method: string,
): AsyncTemplate;
export function requireTemplate(
  template: Template<never> | AsyncTemplate<never> | undefined,
  method: string,
): Template | AsyncTemplate {
  if (template === undefined) {
    throw new Error(
      `${method}() needs a template renderer: configure template.render on create(store, { template })`,
    );
  }

  // Callers pass options typed via `ExtractTemplateOptions<this['template']>`,
  // matching the runtime renderer's actual options type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return template as Template | AsyncTemplate;
}
