import type { Store } from 'mem-fs';
import type Vinyl from 'vinyl';
import read from './actions/read.ts';
import readJSON from './actions/read-json.ts';
import exists from './actions/exists.ts';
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
import dump from './actions/dump.ts';
import { globFiles, globFilesAsync, type GlobOptions } from './glob.ts';
import { DEFAULT_JSON, type JSONOptions } from './json.ts';
import {
  resolveTemplate,
  type DefaultTemplateOptions,
  type ResolvedTemplate,
  type Template,
  type TemplateData,
  type TemplateOptions,
} from './template.ts';

export type { PipelineOptions, FileTransform } from 'mem-fs';
export type { GlobOptions } from './glob.ts';

export interface MemFsEditorFile {
  path: string;
  stat?: { mode?: number } | null;
  contents: Buffer | null;

  committed?: boolean;
  isNew?: boolean;
  state?: 'modified' | 'deleted';
  stateCleared?: 'modified' | 'deleted';

  editorMetadata?: Record<string, unknown>;
}

// We don't support StreamFile and stat is not guaranteed to be a fs.Stat instance
export interface VinylMemFsEditorFile
  extends Omit<Vinyl, 'contents' | 'stat'>, MemFsEditorFile {}

// Declaration merging: the interface below adds methods to the class.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export class MemFsEditor<
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
> {
  store: Store<EditorFile>;
  readonly json: JSONOptions;
  /**
   * Template renderer(s) used by `copyTpl()`, `copyTplAsync()` and
   * `appendTpl()`, set at construction time via `create(store, { template })`.
   */
  readonly template: ResolvedTemplate<TemplateTransformOptions>;

  constructor(
    store: Store<EditorFile>,
    options: {
      json?: JSONOptions;
      template?:
        | Template<TemplateTransformOptions>
        | TemplateOptions<TemplateTransformOptions>
        | undefined;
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
}

export interface MemFsEditor<
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
> {
  read: typeof read;
  readJSON: typeof readJSON;
  exists: typeof exists;
  // Referencing the function type, not the deprecated overload.
  // oxlint-disable-next-line typescript/no-deprecated
  write: typeof write;
  writeJSON: typeof writeJSON;
  extendJSON: typeof extendJSON;
  append: typeof append;
  appendTpl: (
    to: string,
    contents: string | Buffer,
    data?: TemplateData,
    options?: AppendTplOptions<TemplateTransformOptions>,
  ) => void;
  delete: typeof deleteAction;
  copy: typeof copy;
  copyTpl: (
    from: string | string[],
    to: string,
    data?: TemplateData,
    options?: CopyTplOptions<TemplateTransformOptions>,
    compatOptions?: CopyTplCompatOptions,
  ) => void;
  copyAsync: typeof copyAsync;
  copyTplAsync: (
    from: string | string[],
    to: string,
    data?: TemplateData,
    options?: CopyTplAsyncOptions<TemplateTransformOptions>,
    compatOptions?: CopyTplAsyncCompatOptions,
  ) => Promise<void>;
  move: typeof move;
  commit: typeof commit<EditorFile>;
  dump: typeof dump<EditorFile>;
}

MemFsEditor.prototype.read = read;
MemFsEditor.prototype.readJSON = readJSON;
MemFsEditor.prototype.exists = exists;
// Referencing the function, not the deprecated overload.
// oxlint-disable-next-line typescript/no-deprecated
MemFsEditor.prototype.write = write;
MemFsEditor.prototype.writeJSON = writeJSON;
MemFsEditor.prototype.extendJSON = extendJSON;
MemFsEditor.prototype.append = append;
MemFsEditor.prototype.appendTpl = appendTpl;
MemFsEditor.prototype.delete = deleteAction;
MemFsEditor.prototype.copy = copy;
MemFsEditor.prototype.copyTpl = copyTpl;
MemFsEditor.prototype.copyAsync = copyAsync;
MemFsEditor.prototype.copyTplAsync = copyTplAsync;
MemFsEditor.prototype.move = move;
MemFsEditor.prototype.commit = commit;
MemFsEditor.prototype.dump = dump;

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
): MemFsEditor<T, TemplateTransformOptions>;
export function create<
  T extends MemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
>(
  store: Store<T>,
  options?: {
    json?: JSONOptions;
    template?:
      | Template<TemplateTransformOptions>
      | TemplateOptions<TemplateTransformOptions>
      | undefined;
  },
): MemFsEditor<T, TemplateTransformOptions> {
  return new MemFsEditor<T, TemplateTransformOptions>(store, options);
}
