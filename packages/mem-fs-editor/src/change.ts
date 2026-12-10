import fs from 'node:fs/promises';
import { markCommitted, setFileState, type StatefulFile } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';

type FileOriginal = NonNullable<StatefulFile['original']>;

type PendingOriginalLoad = {
  path: string;
  cycle: number;
  promise: Promise<FileOriginal>;
};

const STATE_CYCLE = Symbol.for('mem-fs.state.cycle');
const RESOLVED_ORIGINAL = Symbol.for('mem-fs.original.resolved');

const pendingOriginalLoads = new WeakMap<MemFsEditorFile, PendingOriginalLoad>();

function getStateCycle(file: MemFsEditorFile): number {
  const current: unknown = Object.getOwnPropertyDescriptor(file, STATE_CYCLE)?.value;
  return typeof current === 'number' ? current : 0;
}

function markResolvedOriginal(original: FileOriginal, committed: boolean): void {
  Object.defineProperty(original, RESOLVED_ORIGINAL, {
    value: committed,
    configurable: true,
  });
}

function getResolvedOriginalCommitted(
  original: FileOriginal | undefined,
): boolean | undefined {
  if (original === undefined) {
    return undefined;
  }

  const value: unknown = Object.getOwnPropertyDescriptor(
    original,
    RESOLVED_ORIGINAL,
  )?.value;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * Drop a previously disk-resolved `file.original` when starting a new
 * modification cycle on a file with no pending state. Guards against older
 * copies of `mem-fs` or `mem-fs-editor` clearing `file.state` without dropping
 * `file.original`, while preserving custom baselines set manually before
 * `write()` / `delete()`.
 */
export function clearStaleOriginalOnStage(file: MemFsEditorFile): void {
  if (file.state == null && getResolvedOriginalCommitted(file.original) !== undefined) {
    delete file.original;
    setFileState(file, undefined);
  }
}

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

function hasBufferContents(
  original: FileOriginal,
): original is FileOriginal & { contents: Buffer } {
  return Buffer.isBuffer(original.contents);
}

function isAbsentOriginal(original: FileOriginal): boolean {
  return original.contents === null && original.stat == null;
}

function createNotAFileError(
  filepath: string,
  stat: NonNullable<FileOriginal['stat']>,
): NodeJS.ErrnoException {
  if ('isDirectory' in stat && stat.isDirectory()) {
    const error: NodeJS.ErrnoException = new Error(`${filepath} is a directory`);
    error.code = 'EISDIR';
    error.path = filepath;
    return error;
  }

  const error: NodeJS.ErrnoException = new Error(`${filepath} is not a regular file`);
  error.code = 'EINVAL';
  error.path = filepath;
  return error;
}

/**
 * Load the on-disk original asynchronously as a plain `FileOriginal` object. A
 * missing path resolves to `{ path, contents: null, stat: null }` (representing
 * an absent baseline so repeated calls do not re-stat disk); anything else
 * (permissions, ...) propagates, as persisting through any channel would fail
 * the same way `commit()` does.
 */
async function loadOriginalFromDisk(filepath: string): Promise<FileOriginal> {
  try {
    const stat = await fs.stat(filepath);

    // Non-files (directories, FIFOs, ...) resolve to null contents with their
    // real stat: deleting them is a legitimate pending change, while writing
    // over them fails with EISDIR (directory) or EINVAL (other non-files).
    if (!stat.isFile()) {
      return {
        path: filepath,
        stat,
        contents: null,
      };
    }

    return {
      path: filepath,
      stat,
      contents: await fs.readFile(filepath),
    };
  } catch (error) {
    if (isMissingPathError(error)) {
      return {
        path: filepath,
        stat: null,
        contents: null,
      };
    }

    throw error;
  }
}

/**
 * Resolve the baseline original lazily via `fs/promises`: reuses a matching
 * `file.original` whose `path` matches `file.path`, deduplicates concurrent
 * loads for the same file, path, and state cycle by memoizing the in-flight
 * promise, and re-resolves if `file.path` changed or a new modification cycle
 * started while the disk read was in flight.
 */
async function resolveOriginal(file: MemFsEditorFile): Promise<FileOriginal | undefined> {
  const resolvedCommitted = getResolvedOriginalCommitted(file.original);
  if (
    file.original !== undefined &&
    file.original.path === file.path &&
    !(resolvedCommitted === false && Boolean(file.committed))
  ) {
    return file.original;
  }

  const loadPath = file.path;
  const loadCycle = getStateCycle(file);
  let entry = pendingOriginalLoads.get(file);
  if (entry?.path !== loadPath || entry.cycle !== loadCycle) {
    const promise = loadOriginalFromDisk(loadPath).finally(() => {
      if (pendingOriginalLoads.get(file)?.promise === promise) {
        pendingOriginalLoads.delete(file);
      }
    });
    entry = { path: loadPath, cycle: loadCycle, promise };
    pendingOriginalLoads.set(file, entry);
  }

  const original = await entry.promise;
  if (file.state == null) {
    return undefined;
  }

  // If a transform renamed the file or a new modification cycle started while
  // the disk read was in flight, re-resolve instead of attaching stale data.
  if (file.path !== loadPath || getStateCycle(file) !== loadCycle) {
    return resolveOriginal(file);
  }

  markResolvedOriginal(original, Boolean(file.committed));
  file.original = original;
  return original;
}

/**
 * Whether persisting the pending stat would chmod the file, mirroring what
 * `commit()` does: a write staged without a stat never chmods, one with a
 * stat chmods when the mode differs from the on-disk mode.
 */
function isModeChanged(
  stat: { mode?: number } | null | undefined,
  originalStat: { mode?: number } | null | undefined,
): boolean {
  const mode = stat?.mode;
  if (mode == null) {
    return false;
  }

  const originalMode = originalStat?.mode;
  return originalMode == null || (mode & 0o777) !== (originalMode & 0o777);
}

type FileChangeBase<EditorFile extends MemFsEditorFile> = {
  /**
   * The absolute path of the file.
   */
  path: string;

  /**
   * The pending stat of the file (carrying e.g. `mode`), `null` or `undefined`
   * when the write staged no stat.
   */
  stat: EditorFile['stat'] | undefined;

  /**
   * The store's file object, carrying the pending state and the resolved
   * `original` baseline (with `contents: null` and `stat: null` when absent
   * from disk).
   */
  file: EditorFile;

  /**
   * Mark this change as committed: the same bookkeeping `commit()` performs
   * after persisting a file (sets `committed = true` and `stateCleared`,
   * clears pending state and `file.original`), without touching the disk or
   * emitting a store `'change'` event.
   *
   * Acts only if the file still matches the snapshot captured when
   * `getChange()` resolved (`path`, `state`, `contents`, `stat`); returns
   * `true` when applied and `false` if the file changed since then so newer
   * writes are never lost.
   *
   * Call this once you persisted the change, or when skipping a no-op where
   * `changed` is `false`. To skip a changed file without persisting it, call
   * `discard()` instead so the store stays in sync with the disk.
   */
  markCommitted: () => boolean;

  /**
   * Discard this pending change in memory without touching the disk or
   * emitting a store `'change'` event: restores `contents` and `stat` from
   * `original` (or `null` when absent from disk) and clears pending state and
   * `file.original` (without setting `committed` or `stateCleared`), keeping
   * the store in sync with the disk.
   *
   * Acts only if the file still matches the snapshot captured when
   * `getChange()` resolved (`path`, `state`, `contents`, `stat`); returns
   * `true` when applied and `false` if the file changed since then so newer
   * writes are never lost.
   */
  discard: () => boolean;
};

/**
 * A pending change snapshot staged in the editor, as returned by `getChange()`
 * and passed to the `editor.processChanges()` handler.
 *
 * Narrowing on `state` refines `contents`, `original`, and `changed`.
 * `changed` is derived by comparing the file against `original` in memory:
 * bytes (`Buffer.equals`) and mode bits (`& 0o777`), with `original.stat` from
 * `fs.stat` (not `lstat`).
 */
export type FileChange<EditorFile extends MemFsEditorFile = MemFsEditorFile> =
  FileChangeBase<EditorFile> &
    (
      | {
          /**
           * The file doesn't exist on the disk.
           */
          state: 'added';
          contents: Buffer;
          original: undefined;
          changed: true;
        }
      | {
          /**
           * The file exists on the disk.
           */
          state: 'modified';
          contents: Buffer;
          original: FileOriginal & { contents: Buffer };
          /**
           * `false` when the pending contents (byte-for-byte) and mode
           * (`& 0o777`) match `original`.
           */
          changed: boolean;
        }
      | {
          /**
           * The pending change removes an existing path from the disk.
           */
          state: 'deleted';
          contents: null;
          /**
           * The baseline file (`contents` is a `Buffer` for regular files,
           * `null` with a non-null `stat` for directories and other non-files).
           */
          original: FileOriginal;
          changed: true;
        }
    );

export type FileChangeError<EditorFile extends MemFsEditorFile = MemFsEditorFile> =
  FileChangeBase<EditorFile> & {
    /**
     * Resolving the change failed (e.g. `EISDIR` when writing over a directory,
     * `EINVAL` for another non-regular file, a disk read/stat error, or empty
     * contents).
     */
    state: 'error';
    contents: EditorFile['contents'];
    original: FileOriginal | undefined;
    error: NodeJS.ErrnoException;
  };

function createChangeSnapshot<EditorFile extends MemFsEditorFile>(
  file: EditorFile,
  original: FileOriginal | undefined,
): {
  snapshotPath: string;
  snapshotContents: EditorFile['contents'];
  snapshotStat: EditorFile['stat'] | undefined;
  markCommitted: () => boolean;
  discard: () => boolean;
} {
  const snapshotPath = file.path;
  const snapshotState = file.state;
  const snapshotContents = file.contents;
  const snapshotStat = file.stat;

  const isCurrent = (): boolean =>
    file.path === snapshotPath &&
    file.state === snapshotState &&
    file.contents === snapshotContents &&
    file.stat === snapshotStat;

  const markChangeCommitted = (): boolean => {
    if (!isCurrent()) {
      return false;
    }

    markCommitted(file);
    return true;
  };

  const discard = (): boolean => {
    if (!isCurrent()) {
      return false;
    }

    if (original !== undefined) {
      file.contents = original.contents;
      file.stat = original.stat ?? null;
    }

    setFileState(file, undefined);
    delete file.isNew;
    delete file.original;
    return true;
  };

  return {
    snapshotPath,
    snapshotContents,
    snapshotStat,
    markCommitted: markChangeCommitted,
    discard,
  };
}

export function createErrorChange<EditorFile extends MemFsEditorFile>(
  file: EditorFile,
  error: unknown,
): FileChangeError<EditorFile> | undefined {
  if (file.state == null) {
    return undefined;
  }

  const { original } = file;
  const {
    snapshotPath,
    snapshotContents,
    snapshotStat,
    markCommitted: markChangeCommitted,
    discard,
  } = createChangeSnapshot(file, original);

  const normalizedError: NodeJS.ErrnoException =
    error instanceof Error ? error : new Error(String(error));

  return {
    path: snapshotPath,
    contents: snapshotContents,
    stat: snapshotStat,
    original,
    state: 'error',
    error: normalizedError,
    file,
    markCommitted: markChangeCommitted,
    discard,
  };
}

/**
 * Resolve a snapshot of the pending change for a store file without touching
 * the disk.
 *
 * Usable directly inside concurrent `commit()` / `store.pipeline()` transforms:
 * the on-disk baseline is resolved lazily once via `fs/promises` as a plain
 * `{ path, contents, stat }` object with an absolute `path` (deduplicated
 * across concurrent calls in the same modification cycle) and memoized on
 * `file.original` (`{ path, contents: null, stat: null }` when absent from
 * disk). Setting `file.original` manually before calling `getChange()` supplies
 * a custom baseline without reading disk. If a transform renames `file.path`,
 * `file.original.path !== file.path` treats it as stale and re-resolves for the
 * new path.
 *
 * Returns `undefined` when the file has no pending change to persist (no
 * staged state, or a deletion of a path that does not exist on the disk).
 * Throws an `EISDIR` error (`code: 'EISDIR'`, `path`) when a modified file
 * targets a directory on disk, or `EINVAL` (`code: 'EINVAL'`, `path`) for
 * other non-regular files (e.g. a FIFO), with `file.original` populated.
 */
export async function getChange<EditorFile extends MemFsEditorFile>(
  file: EditorFile,
): Promise<FileChange<EditorFile> | undefined> {
  if (file.state == null) {
    return undefined;
  }

  const original = await resolveOriginal(file);

  if (original === undefined) {
    return undefined;
  }

  const {
    snapshotPath,
    snapshotContents,
    snapshotStat,
    markCommitted: markChangeCommitted,
    discard,
  } = createChangeSnapshot(file, original);

  if (file.state === 'deleted') {
    // Deleting a path that doesn't exist on the disk (e.g. written then
    // deleted before committing) is not a pending change.
    if (isAbsentOriginal(original)) {
      return undefined;
    }

    return {
      path: snapshotPath,
      contents: null,
      stat: snapshotStat,
      original,
      state: 'deleted',
      changed: true,
      file,
      markCommitted: markChangeCommitted,
      discard,
    };
  }

  if (!hasBufferContents(original) && original.stat != null) {
    // The path on the disk holds a directory or other non-regular file:
    // persisting through any channel would fail, the same way `commit()` does.
    throw createNotAFileError(snapshotPath, original.stat);
  }

  if (snapshotContents == null) {
    throw new Error(`mem-fs-editor: cannot write ${snapshotPath} with null contents`);
  }

  if (!hasBufferContents(original)) {
    return {
      path: snapshotPath,
      contents: snapshotContents,
      stat: snapshotStat,
      original: undefined,
      state: 'added',
      changed: true,
      file,
      markCommitted: markChangeCommitted,
      discard,
    };
  }

  const changed =
    !snapshotContents.equals(original.contents) ||
    isModeChanged(snapshotStat, original.stat);

  return {
    path: snapshotPath,
    contents: snapshotContents,
    stat: snapshotStat,
    original,
    state: 'modified',
    changed,
    file,
    markCommitted: markChangeCommitted,
    discard,
  };
}
