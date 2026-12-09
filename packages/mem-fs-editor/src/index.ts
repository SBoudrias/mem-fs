import type { Store } from 'mem-fs';
import type { StatefulFile } from 'mem-fs/state';
import assert from 'node:assert';
import type fs from 'node:fs';
import { EOL } from 'node:os';
import path from 'node:path';
import File from 'vinyl';
import extend from 'deep-extend';
import { copyFiles, type CopyOptions } from './copy.ts';
import { copyFilesAsync, type CopyAsyncOptions } from './copy-async.ts';
import commit from './actions/commit.ts';
import { globFiles, globFilesAsync, type GlobOptions } from './glob.ts';
import { dumpFiles, type MemFsEditorFileDump } from './dump.ts';
import { deleteFiles } from './delete.ts';
import { writeInternal, resolveWriteOptions, type WriteOptions } from './write.ts';
import { ejs } from '@mem-fs/ejs';
import { DEFAULT_JSON, type JSONOptions, type JSONReplacer } from './json.ts';
import {
  createFormatMatcher,
  findFormat,
  type FormatMatcher,
  type MergeFormat,
  type RenderFormat,
} from './formats.ts';
import {
  renderFiles,
  renderFilesAsync,
  type RenderAsyncOptions,
  type RenderOptions,
} from './render.ts';
import { mergeFile, parseFile, type MergeOptions } from './merge.ts';
import type {
  DefaultTemplateOptions,
  Template,
  TemplateData,
  TemplateOptions,
} from './template.ts';

type AppendOptions = {
  create?: boolean;
  trimEnd?: boolean;
  separator?: string;
  metadata?: Record<string, unknown>;
};

type CopyTplCompatOptions = Omit<
  CopyOptions,
  'fileTransform' | 'transformData' | 'transformOptions'
>;

type CopyTplAsyncCompatOptions = Omit<
  CopyAsyncOptions,
  'fileTransform' | 'transformData' | 'transformOptions'
>;

function resolveCopyTplOptions<
  TCompat extends CopyTplCompatOptions | CopyTplAsyncCompatOptions,
  TOptions,
>(
  options: (TCompat & { transformOptions?: TOptions }) | undefined,
  compatOptions: TCompat | undefined,
): (TCompat & { transformOptions?: TOptions }) | undefined {
  /* v8 ignore next -- @preserve */
  if (compatOptions) {
    // Backward compatibility: in compat mode `options` carries the template
    // options at runtime despite its declared type.
    return {
      ...compatOptions,
      ...(options !== undefined && {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        transformOptions: options as unknown as TOptions,
      }),
    };
  }

  return options;
}

export type { PipelineOptions, FileTransform } from 'mem-fs';
export type { GlobOptions } from './glob.ts';
export type { MergeFormat, RenderFile, RenderFormat, RenderResult } from './formats.ts';
export type { RenderAsyncOptions, RenderOptions } from './render.ts';
export type { MergeOptions } from './merge.ts';

// A render format is typed by its own data and options, which the editor passes through.
// oxlint-disable-next-line typescript/no-explicit-any
type AnyRenderFormat = RenderFormat<any, any>;

export type MemFsEditorOptions = {
  json?: JSONOptions;
  /** The render formats by the file name pattern of the template, as `*.ejs`. */
  renderFormats?: Record<string, AnyRenderFormat>;
  /**
   * The merge formats by the file name pattern of the file, as `*.yml` or `tsconfig.*.json`.
   * `*.json` files without one use the `json` option.
   */
  mergeFormats?: Record<string, MergeFormat>;
};

/**
 * Edit the contents of a file: gets the current contents, returns the new ones.
 */
export type EditCallback = (contents: string, filepath: string) => string;

export type EditOptions = {
  /** Edit an empty file when the file doesn't exist. */
  create?: boolean;
  /** Do nothing when the file doesn't exist, instead of throwing. */
  ignoreNonExisting?: boolean;
};

export interface MemFsEditorFile extends StatefulFile {
  stat?: { mode?: number } | null;
  contents: Buffer | null;

  editorMetadata?: Record<string, unknown>;
}

// We don't support StreamFile and stat is not guaranteed to be a fs.Stat instance
export interface VinylMemFsEditorFile
  extends Omit<File, 'contents' | 'stat'>, MemFsEditorFile {}

// Declaration merging: the interface below adds methods to the class.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export class MemFsEditor<
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
> {
  store: Store<EditorFile>;
  readonly json: JSONOptions;
  readonly renderFormats: FormatMatcher<AnyRenderFormat>;
  readonly mergeFormats: FormatMatcher<MergeFormat>;
  /**
   * Template renderer(s) used by `copyTpl()`, `copyTplAsync()` and
   * `appendTpl()`, set at construction time via `create(store, { template })`.
   */
  readonly template: TemplateOptions<TemplateTransformOptions>;

  constructor(
    store: Store<EditorFile>,
    options: MemFsEditorOptions & {
      template?:
        | Template<TemplateTransformOptions>
        | TemplateOptions<TemplateTransformOptions>
        | undefined;
    } = {},
  ) {
    this.store = store;
    this.renderFormats = createFormatMatcher(options.renderFormats ?? {});
    this.mergeFormats = createFormatMatcher(options.mergeFormats ?? {});
    if (options.template === undefined) {
      // Only reachable when `template` is omitted, where
      // `TemplateTransformOptions` defaults to `DefaultTemplateOptions`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      this.template = ejs() as TemplateOptions<TemplateTransformOptions>;
    } else if (typeof options.template === 'function') {
      this.template = { render: options.template };
    } else {
      this.template = options.template;
    }
    if (options.json === undefined) {
      this.json = DEFAULT_JSON;
    } else {
      if (
        typeof options.json.parse !== 'function' ||
        typeof options.json.stringify !== 'function'
      ) {
        throw new TypeError(
          'mem-fs-editor: json.parse and json.stringify are both required',
        );
      }

      this.json = options.json;
    }
  }

  /** Register a render format for the templates matching a file name pattern. */
  registerRenderFormat(pattern: string, format: AnyRenderFormat): this {
    this.renderFormats.push(...createFormatMatcher({ [pattern]: format }));
    return this;
  }

  /** Register a merge format for the files matching a file name pattern. */
  registerMergeFormat(pattern: string, format: MergeFormat): this {
    this.mergeFormats.push(...createFormatMatcher({ [pattern]: format }));
    return this;
  }

  /** The merge format of a file: the registered one, or the `json` option for a `*.json` file. */
  mergeFormatFor(filepath: string): MergeFormat {
    const format = findFormat(this.mergeFormats, filepath);
    if (format !== undefined) {
      return format;
    }

    if (filepath.endsWith('.json')) {
      return this.json;
    }

    throw new Error(`No merge format for ${filepath}`);
  }

  /** Check if a file exists in the store or on disk. */
  exists(filepath: string): boolean {
    const file = this.store.get(filepath);

    return file.contents !== null;
  }

  /**
   * Find the files matching the patterns, on disk and in the store, as absolute paths.
   * Files deleted in the store are left out.
   */
  glob(patterns: string | string[], options: GlobOptions = {}): string[] {
    return globFiles(this, patterns, options);
  }

  /**
   * Find the files matching the patterns, on disk and in the store, as absolute paths.
   * Files deleted in the store are left out.
   */
  globAsync(patterns: string | string[], options: GlobOptions = {}): Promise<string[]> {
    return globFilesAsync(this, patterns, options);
  }

  read(filepath: string, options?: never): string;
  read<const DefaultType extends string | null | undefined>(
    filepath: string,
    options: { raw?: false; defaults: DefaultType },
  ): string | DefaultType;
  read(filepath: string, options: { raw: true; defaults?: never }): Buffer;
  read<const DefaultType extends Buffer | null | undefined>(
    filepath: string,
    options: { raw: true; defaults: DefaultType },
  ): Buffer | DefaultType;
  read(
    filepath: string,
    options?: { raw?: boolean; defaults?: string | Buffer | null | undefined },
  ): Buffer | string | null | undefined {
    const resolvedOptions = options ?? { raw: false };
    const file = this.store.get(filepath);

    if (file.contents === null) {
      if ('defaults' in resolvedOptions) {
        return resolvedOptions.defaults;
      }

      throw new Error(`${filepath} doesn't exist`);
    }

    const raw = resolvedOptions.raw ?? false;
    return raw ? file.contents : file.contents.toString();
  }

  append(to: string, contents: string | Buffer, options?: AppendOptions): void {
    const opts = {
      create: false,
      trimEnd: true,
      separator: EOL,
      ...options,
    };

    if (!this.exists(to) && !opts.create) {
      throw new Error(`${to} doesn't exist`);
    }

    let currentContent = this.read(to, { defaults: '' });
    if (currentContent && opts.trimEnd) {
      currentContent = currentContent.trimEnd();
    }

    const newContent = currentContent
      ? currentContent + opts.separator + contents.toString()
      : contents;

    this.write(to, newContent, opts.metadata ? { metadata: opts.metadata } : undefined);
  }

  appendTpl(
    to: string,
    contents: string | Buffer,
    data?: TemplateData,
    options?: AppendOptions & { transformOptions?: TemplateTransformOptions },
  ): void {
    const { render } = this.template;
    if (!render) {
      throw new Error(
        'mem-fs-editor: appendTpl() requires a synchronous template renderer; pass template.render to create(store, { template })',
      );
    }

    // Inline template: no source file, and the file appended to is `to`.
    const { contents: rendered } = render(
      {
        destinationPath: path.resolve(to),
        to,
        contents: Buffer.from(contents),
      },
      data,
      options?.transformOptions,
    );

    this.append(to, rendered, options);
  }

  /**
   * @deprecated Pass a `WriteOptions` object instead: `write(filepath, contents, { stat })`.
   */
  write(filepath: string, contents: string | Buffer, stat: fs.Stats): string;
  write(filepath: string, contents: string | Buffer, options?: WriteOptions): string;
  write(
    filepath: string,
    contents: string | Buffer,
    options?: fs.Stats | WriteOptions,
  ): string {
    assert.ok(
      typeof contents === 'string' || Buffer.isBuffer(contents),
      'Expected `contents` to be a String or a Buffer',
    );

    const newContents = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
    const resolved = resolveWriteOptions(options);

    // The vinyl `File` cannot be proven to be an `EditorFile` subtype; the store was
    // previously typed through the default `MemFsEditor`, and TS2352 forces the
    // assertion through `unknown`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const file = new File({
      path: path.resolve(filepath),
      contents: newContents,
      stat: resolved.stat,
      editorMetadata: resolved.metadata,
    }) as unknown as EditorFile;

    writeInternal(this.store, file);

    return contents.toString();
  }
  /**
   * Dump the store files, modified or cleared, as relative paths to their contents and state.
   */
  dump(
    cwd = process.cwd(),
    filter?: string | ((file: EditorFile, cwd: string) => boolean),
  ): Record<string, MemFsEditorFileDump> {
    return dumpFiles(this, cwd, filter);
  }

  /**
   * Delete the files matching the paths or glob patterns, on disk and in the store.
   */
  delete(paths: string | string[], options: GlobOptions = {}): void {
    deleteFiles(this, paths, options);
  }

  /** Move a file to a new path, deleting the original. */
  move(from: string, to: string, options?: Parameters<MemFsEditor['copy']>[2]): void {
    this.copy(from, to, options);
    this.delete(from, options);
  }

  copy<const TransformData = unknown, const TransformOptions = unknown>(
    from: string | string[],
    to: string,
    options: CopyOptions<TransformData, TransformOptions> = {},
  ): void {
    copyFiles(this, from, to, options);
  }

  copyAsync<const TransformData = unknown, const TransformOptions = unknown>(
    from: string | string[],
    to: string,
    options: CopyAsyncOptions<TransformData, TransformOptions> = {},
  ): Promise<void> {
    return copyFilesAsync(this, from, to, options);
  }

  copyTpl(
    from: string | string[],
    to: string,
    data: TemplateData = {},
    options?: CopyTplCompatOptions & { transformOptions?: TemplateTransformOptions },
    compatOptions?: CopyTplCompatOptions,
  ): void {
    const { render } = this.template;
    if (!render) {
      throw new Error(
        'mem-fs-editor: copyTpl() requires a synchronous template renderer; pass template.render to create(store, { template }) or use copyTplAsync()',
      );
    }

    const resolvedOptions = resolveCopyTplOptions(options, compatOptions);

    copyFiles(this, from, to, {
      ...resolvedOptions,
      transformData: data,
      fileTransform: ({
        sourcePath,
        destinationPath,
        contents,
        data: fileData,
        options: fileOptions,
      }) => {
        const result = render(
          { sourcePath, destinationPath, to, contents },
          fileData,
          fileOptions,
        );
        return { path: result.path ?? destinationPath, contents: result.contents };
      },
    });
  }

  async copyTplAsync(
    from: string | string[],
    to: string,
    data: TemplateData = {},
    options?: CopyTplAsyncCompatOptions & {
      transformOptions?: TemplateTransformOptions;
    },
    compatOptions?: CopyTplAsyncCompatOptions,
  ): Promise<void> {
    const render = this.template.renderAsync ?? this.template.render;
    if (!render) {
      throw new Error(
        'mem-fs-editor: copyTplAsync() requires a template renderer; pass template.renderAsync or template.render to create(store, { template })',
      );
    }

    const resolvedOptions = resolveCopyTplOptions(options, compatOptions);

    await copyFilesAsync(this, from, to, {
      ...resolvedOptions,
      transformData: data,
      fileTransform: async ({
        sourcePath,
        destinationPath,
        contents,
        data: fileData,
        options: fileOptions,
      }) => {
        const result = await render(
          { sourcePath, destinationPath, to, contents },
          fileData,
          fileOptions,
        );
        return { path: result.path ?? destinationPath, contents: result.contents };
      },
    });
  }

  readJSON(filepath: string, defaults?: undefined): object | undefined;
  readJSON<T>(filepath: string, defaults: T): object | T;
  readJSON(filepath: string, defaults?: unknown): unknown {
    if (this.exists(filepath)) {
      const content = this.read(filepath);
      try {
        return this.json.parse(content);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Could not parse JSON in file: ${filepath}. Detail: ${detail}`, {
          cause: error,
        });
      }
    } else {
      return defaults;
    }
  }

  writeJSON(
    ...[filepath, contents, replacer, space, options]: [
      filepath: string,
      contents: unknown,
      replacer?: JSONReplacer,
      space?: string | number,
      options?: WriteOptions,
    ]
  ): string {
    return this.write(
      filepath,
      this.json.stringify(contents, {
        originalText: this.read(filepath, { defaults: undefined }),
        replacer,
        space,
      }),
      options,
    );
  }

  extendJSON(
    ...[filepath, contents, replacer, space, options]: [
      filepath: string,
      contents: Record<string, unknown>,
      replacer?: JSONReplacer,
      space?: string | number,
      options?: WriteOptions,
    ]
  ): void {
    const originalContent = this.readJSON(filepath, {});
    const newContent = extend({}, originalContent, contents);

    this.writeJSON(filepath, newContent, replacer, space, options);
  }

  /**
   * Copy templates to `to`, each rendered by the render format of its file name. A template
   * without a render format is copied as it is.
   */
  render(
    from: string | string[],
    to: string,
    data?: unknown,
    options?: RenderOptions,
  ): void {
    renderFiles(this, from, to, data, options);
  }

  /**
   * `render()` with the `renderAsync` of each render format, or its `render`.
   */
  renderAsync(
    from: string | string[],
    to: string,
    data?: unknown,
    options?: RenderAsyncOptions,
  ): Promise<void> {
    return renderFilesAsync(this, from, to, data, options);
  }

  /**
   * The value of a file, parsed by the merge format of its file name, or `defaults` when the file
   * doesn't exist.
   */
  parse(filepath: string, defaults?: unknown): unknown {
    return parseFile(this, filepath, defaults);
  }

  /**
   * Merge a value into a file with the merge format of its file name, into its current contents
   * (pending in-memory changes included), and create the file from the value when it doesn't exist.
   */
  merge(
    filepath: string,
    value: Record<string, unknown>,
    options?: MergeOptions,
  ): string {
    return mergeFile(this, filepath, value, options);
  }

  edit(filepath: string, ...callbacks: [EditCallback, ...EditCallback[]]): void;
  edit(
    filepath: string,
    options: EditOptions,
    ...callbacks: [EditCallback, ...EditCallback[]]
  ): void;
  /**
   * Edit a file with callbacks, each getting the contents the previous one returned, starting from
   * the current contents (pending in-memory changes included), and write the result once. Throws
   * when the file doesn't exist, unless `create` or `ignoreNonExisting` is set.
   */
  edit(filepath: string, ...optionsAndCallbacks: (EditOptions | EditCallback)[]): void {
    const callbacks = optionsAndCallbacks.filter(
      (argument) => typeof argument === 'function',
    );
    const options: EditOptions =
      optionsAndCallbacks.find((argument) => typeof argument !== 'function') ?? {};
    const current = this.read(filepath, { defaults: undefined });
    if (current === undefined && options.create !== true) {
      if (options.ignoreNonExisting === true) {
        return;
      }

      throw new Error(`${filepath} doesn't exist`);
    }

    let contents = current ?? '';
    for (const callback of callbacks) {
      contents = callback(contents, filepath);
    }

    this.write(filepath, contents);
  }
}

// Declaration merging: this interface adds the remaining prototype actions to the
// class above; it goes away as those actions become class methods.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export interface MemFsEditor<
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
  // oxlint-disable-next-line no-unused-vars
  TemplateTransformOptions = DefaultTemplateOptions,
> {
  commit: typeof commit<EditorFile>;
}

MemFsEditor.prototype.commit = commit;

export function create<T extends MemFsEditorFile>(
  store: Store<T>,
  options?: MemFsEditorOptions & { template?: undefined },
): MemFsEditor<T>;
export function create<T extends MemFsEditorFile, TemplateTransformOptions = unknown>(
  store: Store<T>,
  options: MemFsEditorOptions & {
    template:
      | Template<TemplateTransformOptions>
      | TemplateOptions<TemplateTransformOptions>;
  },
): MemFsEditor<T, TemplateTransformOptions>;
export function create<
  T extends MemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
>(
  store: Store<T>,
  options?: MemFsEditorOptions & {
    template?:
      | Template<TemplateTransformOptions>
      | TemplateOptions<TemplateTransformOptions>
      | undefined;
  },
): MemFsEditor<T, TemplateTransformOptions> {
  return new MemFsEditor<T, TemplateTransformOptions>(store, options);
}
