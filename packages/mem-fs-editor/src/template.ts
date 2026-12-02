/**
 * The template context: the variable names available inside the template.
 */
// The context of any template engine, typed like ejs.Data so any object is accepted.
// oxlint-disable-next-line typescript/no-explicit-any
export type TemplateData = Record<string, any>;

/**
 * A file to render, given to the `template` and `templateAsync` renderers.
 */
export type TemplateFile = {
  /** The template file. */
  sourcePath: string;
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

export type MemFsEditorOptions = {
  /**
   * The template renderer of `copyTpl()` and `appendTpl()`, and of
   * `copyTplAsync()` without `templateAsync`. Those methods throw without one.
   * `ejsTemplate()` of `@mem-fs/ejs` renders ejs templates.
   */
  template?: Template;
  /**
   * The template renderer of `copyTplAsync()`, which may return a promise.
   * `ejsTemplateAsync()` of `@mem-fs/ejs` renders ejs templates.
   */
  templateAsync?: AsyncTemplate;
};

/**
 * The renderer a method needs, or an error telling how to configure it.
 */
export function requireTemplate<T extends Template | AsyncTemplate>(
  template: T | undefined,
  method: string,
): T {
  if (template === undefined) {
    throw new Error(
      `${method}() needs a template renderer: create the editor with create(store, { template }), like ejsTemplate() of @mem-fs/ejs`,
    );
  }

  return template;
}
