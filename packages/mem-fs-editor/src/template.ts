import type { ejs as createDefaultEjs } from '@mem-fs/ejs';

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
 * Options type accepted by the default `@mem-fs/ejs` template adapter.
 */
export type DefaultTemplateOptions = NonNullable<
  Parameters<ReturnType<typeof createDefaultEjs>['render']>[2]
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
