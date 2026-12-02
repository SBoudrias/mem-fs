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

export type { PipelineOptions, FileTransform } from 'mem-fs';
export { getChange, type FileChange } from './change.ts';
export type { StreamOptions } from './actions/stream.ts';

export interface MemFsEditorFile {
  path: string;
  stat?: { mode?: number } | null;
  contents: Buffer | null;

  committed?: boolean;
  isNew?: boolean;
  state?: 'modified' | 'deleted';
  stateCleared?: 'modified' | 'deleted';

  /**
   * The contents the file had before its first modification through the
   * editor, alongside `originalStat`. For files already tracked in memory
   * when they were first modified, it is the same Buffer reference as their
   * previous `contents` (mutating that Buffer in place mutates the original
   * too). For files written without being loaded first, it remains
   * `undefined` until resolved from the disk once via `getChange()` (or
   * `stream()`). `null` when the file doesn't exist on the disk.
   *
   * Cleared when the file's state is reset (e.g. by `commit()`,
   * `markCommitted()`, or `discard()`), so each modification cycle captures a
   * fresh original.
   */
  originalContents?: Buffer | null;

  /**
   * The stat the file had before its first modification through the editor,
   * captured alongside `originalContents`. `null` for new files.
   */
  originalStat?: { mode?: number } | null;

  editorMetadata?: Record<string, unknown>;
}

// We don't support StreamFile and stat is not guaranteed to be a fs.Stat instance
export interface VinylMemFsEditorFile
  extends Omit<Vinyl, 'contents' | 'stat'>, MemFsEditorFile {}

// Declaration merging: the interface below adds methods to the class. oxlint's
// no-redeclare doesn't support typescript-eslint's `ignoreDeclarationMerge`.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging eslint/no-redeclare
export class MemFsEditor<EditorFile extends MemFsEditorFile = VinylMemFsEditorFile> {
  store: Store<EditorFile>;

  constructor(store: Store<EditorFile>) {
    this.store = store;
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

export function create<T extends MemFsEditorFile>(store: Store<T>): MemFsEditor<T> {
  return new MemFsEditor<T>(store);
}
