import type { Store } from 'mem-fs';
import type Vinyl from 'vinyl';
import read from './actions/read.ts';
import readJSON from './actions/read-json.ts';
import exists from './actions/exists.ts';
import write from './actions/write.ts';
import writeJSON from './actions/write-json.ts';
import extendJSON from './actions/extend-json.ts';
import append from './actions/append.ts';
import appendTpl from './actions/append-tpl.ts';
import deleteAction from './actions/delete.ts';
import { copy } from './actions/copy.ts';
import { copyTpl } from './actions/copy-tpl.ts';
import { copyAsync } from './actions/copy-async.ts';
import copyTplAsync from './actions/copy-tpl-async.ts';
import move from './actions/move.ts';
import commit from './actions/commit.ts';
import dump from './actions/dump.ts';
import stream from './actions/stream.ts';
import { globFiles, globFilesAsync, type GlobOptions } from './glob.ts';
import { DEFAULT_JSON, type JSONOptions } from './json.ts';

export type { PipelineOptions, FileTransform } from 'mem-fs';
export { getChange, type FileChange } from './change.ts';
export { markCommitted } from './state.ts';
export type { StreamOptions } from './actions/stream.ts';
export type { GlobOptions } from './glob.ts';

export interface MemFsEditorFile {
  path: string;
  stat?: { mode?: number } | null;
  contents: Buffer | null;

  committed?: boolean;
  isNew?: boolean;
  state?: 'modified' | 'deleted';
  stateCleared?: 'modified' | 'deleted';

  /**
   * The baseline contents for the current modification cycle, alongside
   * `originalStat` and `originalPath`.
   *
   * For files already tracked in memory and in sync with the disk when first
   * modified, this is captured from memory (the same Buffer reference as their
   * previous `contents` — mutating that Buffer in place mutates the original
   * too). For files written without being loaded first, or whose previous
   * state was cleared without committing, this stays `undefined` until
   * resolved from the disk once via `getChange()` (or `stream()`), where it
   * reflects the disk at resolution time. `null` when the file doesn't exist
   * on the disk.
   *
   * Cleared when the file's state is reset (e.g. by `commit()`,
   * `markCommitted()`, `clearFileState()`, `resetFile()`, or `discard()`), so
   * each modification cycle captures a fresh original.
   */
  originalContents?: Buffer | null;

  /**
   * The baseline stat (`fs.stat`, not `lstat`) captured or resolved alongside
   * `originalContents`. `null` for new files.
   */
  originalStat?: { mode?: number } | null;

  /**
   * The file path `originalContents` and `originalStat` were captured or
   * resolved for. When a transform renames `file.path`, `getChange()` treats
   * any original recorded for a different path as stale and re-resolves from
   * the disk.
   */
  originalPath?: string;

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

export interface MemFsEditor<EditorFile extends MemFsEditorFile = VinylMemFsEditorFile> {
  read: typeof read;
  readJSON: typeof readJSON;
  exists: typeof exists;
  // Referencing the function type, not the deprecated overload.
  // oxlint-disable-next-line typescript/no-deprecated
  write: typeof write;
  writeJSON: typeof writeJSON;
  extendJSON: typeof extendJSON;
  append: typeof append;
  appendTpl: typeof appendTpl;
  delete: typeof deleteAction;
  copy: typeof copy;
  copyTpl: typeof copyTpl;
  copyAsync: typeof copyAsync;
  copyTplAsync: typeof copyTplAsync;
  move: typeof move;
  commit: typeof commit<EditorFile>;
  dump: typeof dump<EditorFile>;
  stream: typeof stream<EditorFile>;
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
MemFsEditor.prototype.stream = stream;

export function create<T extends MemFsEditorFile>(
  store: Store<T>,
  options?: { json?: JSONOptions },
): MemFsEditor<T> {
  return new MemFsEditor<T>(store, options);
}
