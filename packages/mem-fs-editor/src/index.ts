import type { Store } from 'mem-fs';
import type { StatefulFile } from 'mem-fs/state';
import type Vinyl from 'vinyl';
import extend from 'deep-extend';
import read from './actions/read.ts';
import write, { type WriteOptions } from './actions/write.ts';
import append from './actions/append.ts';
import appendTpl from './actions/append-tpl.ts';
import deleteAction from './actions/delete.ts';
import { copy } from './actions/copy.ts';
import { copyTpl } from './actions/copy-tpl.ts';
import { copyAsync } from './actions/copy-async.ts';
import copyTplAsync from './actions/copy-tpl-async.ts';
import move from './actions/move.ts';
import commit from './actions/commit.ts';
import { globFiles, globFilesAsync, type GlobOptions } from './glob.ts';
import { dumpFiles, type MemFsEditorFileDump } from './dump.ts';
import { DEFAULT_JSON, type JSONOptions, type JSONReplacer } from './json.ts';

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

  constructor(store: Store<EditorFile>, options: { json?: JSONOptions } = {}) {
    this.store = store;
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

  /**
   * Dump the store files, modified or cleared, as relative paths to their contents and state.
   */
  dump(
    cwd = process.cwd(),
    filter?: string | ((file: EditorFile, cwd: string) => boolean),
  ): Record<string, MemFsEditorFileDump> {
    return dumpFiles(this, cwd, filter);
  }

  readJSON(filepath: string, defaults?: undefined): object | undefined;
  readJSON<T>(filepath: string, defaults: T): object | T;
  readJSON(filepath: string, defaults?: unknown): unknown {
    if (this.exists(filepath)) {
      // `read` is a prototype action typed against the default `MemFsEditor`
      // (`this: MemFsEditor`), which the generic class cannot satisfy, and TS2352 forces
      // the assertion through `unknown`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const editor = this as unknown as MemFsEditor;
      const content = editor.read(filepath);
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
    // `read` and `write` are prototype actions typed against the default `MemFsEditor`
    // (`this: MemFsEditor`), which the generic class cannot satisfy, and TS2352 forces
    // the assertion through `unknown`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const editor = this as unknown as MemFsEditor;
    return editor.write(
      filepath,
      this.json.stringify(contents, {
        originalText: editor.read(filepath, { defaults: undefined }),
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
}

export interface MemFsEditor<EditorFile extends MemFsEditorFile = VinylMemFsEditorFile> {
  read: typeof read;
  // Referencing the function type, not the deprecated overload.
  // oxlint-disable-next-line typescript/no-deprecated
  write: typeof write;
  append: typeof append;
  appendTpl: typeof appendTpl;
  delete: typeof deleteAction;
  copy: typeof copy;
  copyTpl: typeof copyTpl;
  copyAsync: typeof copyAsync;
  copyTplAsync: typeof copyTplAsync;
  move: typeof move;
  commit: typeof commit<EditorFile>;
}

MemFsEditor.prototype.read = read;
// Referencing the function, not the deprecated overload.
// oxlint-disable-next-line typescript/no-deprecated
MemFsEditor.prototype.write = write;
MemFsEditor.prototype.append = append;
MemFsEditor.prototype.appendTpl = appendTpl;
MemFsEditor.prototype.delete = deleteAction;
MemFsEditor.prototype.copy = copy;
MemFsEditor.prototype.copyTpl = copyTpl;
MemFsEditor.prototype.copyAsync = copyAsync;
MemFsEditor.prototype.copyTplAsync = copyTplAsync;
MemFsEditor.prototype.move = move;
MemFsEditor.prototype.commit = commit;

export function create<T extends MemFsEditorFile>(
  store: Store<T>,
  options?: { json?: JSONOptions },
): MemFsEditor<T> {
  return new MemFsEditor<T>(store, options);
}
