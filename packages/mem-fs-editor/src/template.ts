import { ejs as defaultEjsTemplate } from '@mem-fs/ejs';

/**
 * The template context: the variable names available inside the template.
 */
// The context of any template engine, typed like ejs.Data so any object is accepted.
// oxlint-disable-next-line typescript/no-explicit-any
export type TemplateData = Record<string, any>;

/**
 * A file to render, given to the `template` renderers.
 */
export type TemplateFile<TOptions = unknown> = {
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
  options?: TOptions;
};

/**
 * The rendered file: its path (`appendTpl()` ignores it) and its contents.
 */
export type TemplateResult = { path: string; contents: string | Buffer };

/**
 * Renders the templates of `copyTpl()` and `appendTpl()`.
 */
export type Template<TOptions = unknown> = (
  file: TemplateFile<TOptions>,
) => TemplateResult;

/**
 * Renders the templates of `copyTplAsync()`.
 */
export type AsyncTemplate<TOptions = unknown> = (
  file: TemplateFile<TOptions>,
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
  Parameters<typeof defaultEjsTemplate.render>[0]['options']
>;

/**
 * Default EJS template adapter (`@mem-fs/ejs`), used when
 * `create(store, { template })` is omitted.
 */
export const DEFAULT_TEMPLATE: ResolvedTemplate<DefaultTemplateOptions> =
  defaultEjsTemplate;

/**
 * Normalize the `template` option (omitted, a single sync renderer, or
 * `{ render, renderAsync }`) into `{ render, renderAsync }`.
 */
export function resolveTemplate<TOptions = DefaultTemplateOptions>(
  option: Template<TOptions> | TemplateOptions<TOptions> | undefined,
): ResolvedTemplate<TOptions> {
  if (option === undefined) {
    // Public constructor/create() overloads bind TOptions to DefaultTemplateOptions
    // whenever `template` is omitted, matching DEFAULT_TEMPLATE.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return DEFAULT_TEMPLATE as unknown as ResolvedTemplate<TOptions>;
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
export function requireTemplate<T>(template: T | undefined, method: string): T {
  if (template === undefined) {
    throw new Error(
      `${method}() needs a template renderer: configure template.render on create(store, { template })`,
    );
  }

  return template;
}
