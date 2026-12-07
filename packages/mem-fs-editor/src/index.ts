import type { Store } from 'mem-fs';
import type { StatefulFile } from 'mem-fs/state';
import type Vinyl from 'vinyl';
import read from './actions/read.ts';
import readJSON from './actions/read-json.ts';
import write from './actions/write.ts';
import writeJSON from './actions/write-json.ts';
import extendJSON from './actions/extend-json.ts';
import append from './actions/append.ts';
import appendTpl, { type AppendTplOptions } from './actions/append-tpl.ts';
import deleteAction from './actions/delete.ts';
import { copy } from './actions/copy.ts';
import {
  copyTpl,
  type CopyTplCompatOptions,
  type CopyTplOptions,
} from './actions/copy-tpl.ts';
import { copyAsync } from './actions/copy-async.ts';
import copyTplAsync, {
  type CopyTplAsyncCompatOptions,
  type CopyTplAsyncOptions,
} from './actions/copy-tpl-async.ts';
import move from './actions/move.ts';
import commit from './actions/commit.ts';
import { globFiles, globFilesAsync, type GlobOptions } from './glob.ts';
import { dumpFiles, type MemFsEditorFileDump } from './dump.ts';
import { DEFAULT_JSON, type JSONOptions } from './json.ts';
import {
  resolveTemplate,
  type ExtractTemplateOptions,
  type ResolvedTemplate,
  type Template,
  type TemplateData,
  type TemplateOptions,
} from './template.ts';

export type { PipelineOptions, FileTransform } from 'mem-fs';
export type { GlobOptions } from './glob.ts';

export interface MemFsEditorFile extends StatefulFile {
  stat?: { mode?: number } | null;
  contents: Buffer | null;

  editorMetadata?: Record<string, unknown>;
}

// We don't support StreamFile and stat is not guaranteed to be a fs.Stat instance
export interface VinylMemFsEditorFile
  extends Omit<Vinyl, 'contents' | 'stat'>, MemFsEditorFile {}

// Declaration merging: the interface below adds methods to the class.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export class MemFsEditor<EditorFile extends MemFsEditorFile = VinylMemFsEditorFile> {
  store: Store<EditorFile>;
  readonly json: JSONOptions;
  /**
   * Template renderer(s) used by `copyTpl()`, `copyTplAsync()` and
   * `appendTpl()`, set at construction time via `create(store, { template })`.
   */
  readonly template: ResolvedTemplate<never>;

  constructor(
    store: Store<EditorFile>,
    options: {
      json?: JSONOptions;
      template?: Template<never> | TemplateOptions<never> | undefined;
    } = {},
  ) {
    this.store = store;
    this.template = resolveTemplate(options.template);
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

  appendTpl(
    this: MemFsEditor,
    to: string,
    contents: string | Buffer,
    data?: TemplateData,
    options?: AppendTplOptions<ExtractTemplateOptions<this['template']>>,
  ): void {
    appendTpl(this, to, contents, data, options);
  }

  copyTpl(
    this: MemFsEditor,
    from: string | string[],
    to: string,
    data?: TemplateData,
    options?: CopyTplOptions<ExtractTemplateOptions<this['template']>>,
    compatOptions?: CopyTplCompatOptions,
  ): void {
    copyTpl(this, from, to, data, options, compatOptions);
  }

  copyTplAsync(
    this: MemFsEditor,
    from: string | string[],
    to: string,
    data?: TemplateData,
    options?: CopyTplAsyncOptions<ExtractTemplateOptions<this['template']>>,
    compatOptions?: CopyTplAsyncCompatOptions,
  ): Promise<void> {
    return copyTplAsync(this, from, to, data, options, compatOptions);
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
}

export interface MemFsEditor<EditorFile extends MemFsEditorFile = VinylMemFsEditorFile> {
  read: typeof read;
  readJSON: typeof readJSON;
  // Referencing the function type, not the deprecated overload.
  // oxlint-disable-next-line typescript/no-deprecated
  write: typeof write;
  writeJSON: typeof writeJSON;
  extendJSON: typeof extendJSON;
  append: typeof append;
  delete: typeof deleteAction;
  copy: typeof copy;
  copyAsync: typeof copyAsync;
  move: typeof move;
  commit: typeof commit<EditorFile>;
}

MemFsEditor.prototype.read = read;
MemFsEditor.prototype.readJSON = readJSON;
// Referencing the function, not the deprecated overload.
// oxlint-disable-next-line typescript/no-deprecated
MemFsEditor.prototype.write = write;
MemFsEditor.prototype.writeJSON = writeJSON;
MemFsEditor.prototype.extendJSON = extendJSON;
MemFsEditor.prototype.append = append;
MemFsEditor.prototype.delete = deleteAction;
MemFsEditor.prototype.copy = copy;
MemFsEditor.prototype.copyAsync = copyAsync;
MemFsEditor.prototype.move = move;
MemFsEditor.prototype.commit = commit;

export function create<T extends MemFsEditorFile>(
  store: Store<T>,
  options?: { json?: JSONOptions; template?: undefined },
): MemFsEditor<T>;
export function create<T extends MemFsEditorFile, TemplateTransformOptions = unknown>(
  store: Store<T>,
  options: {
    json?: JSONOptions;
    template?:
      | Template<TemplateTransformOptions>
      | TemplateOptions<TemplateTransformOptions>
      | undefined;
  },
): MemFsEditor<T> & { readonly template: ResolvedTemplate<TemplateTransformOptions> };
export function create<T extends MemFsEditorFile>(
  store: Store<T>,
  options?: {
    json?: JSONOptions;
    template?: Template<never> | TemplateOptions<never> | undefined;
  },
): MemFsEditor<T> {
  return new MemFsEditor<T>(store, options);
}
