import fs from 'node:fs/promises';
import type { MemFsEditorFile } from './index.ts';
import { clearOriginalFields, trackReset } from './original-tracking.ts';
import { hasState, isFileStateDeleted, markCommitted, resetFileState } from './state.ts';

type FileStat = { mode?: number } | null;

type Original = {
  contents: Buffer | null;
  stat: FileStat;
};

type PendingOriginalLoad = {
  path: string;
  promise: Promise<Original>;
};

const pendingOriginalLoads = new WeakMap<MemFsEditorFile, PendingOriginalLoad>();

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

function createDirectoryError(filepath: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(`${filepath} is not a file`);
  error.code = 'EISDIR';
  error.path = filepath;
  return error;
}

/**
 * Load the original (on-disk) contents and stat of a file asynchronously. A
 * missing path resolves to `null`s; anything else (permissions, ...) propagates,
 * as persisting through any channel would fail the same way `commit()` does.
 */
async function loadOriginalFromDisk(filepath: string): Promise<Original> {
  try {
    const stat = await fs.stat(filepath);

    // Directories resolve to null contents but keep their stat: deleting a
    // directory is a legitimate pending change (`commit()` does a recursive
    // rm), while writing over one fails on persist, like `commit()` does.
    if (!stat.isFile()) {
      return { contents: null, stat };
    }

    return { contents: await fs.readFile(filepath), stat };
  } catch (error) {
    if (isMissingPathError(error)) {
      return { contents: null, stat: null };
    }

    throw error;
  }
}

/**
 * Resolve the original contents and stat of a pending file: reuses a valid
 * original captured/resolved for the current `file.path`, deduplicates
 * concurrent loads for the same file and path by memoizing the in-flight
 * promise, and re-resolves from the disk when `file.path` changed.
 */
async function resolveOriginalContents(file: MemFsEditorFile): Promise<Original> {
  if (
    file.originalContents !== undefined &&
    (file.originalPath === undefined || file.originalPath === file.path)
  ) {
    return { contents: file.originalContents, stat: file.originalStat ?? null };
  }

  const loadPath = file.path;
  let entry = pendingOriginalLoads.get(file);
  if (entry?.path !== loadPath) {
    const promise = loadOriginalFromDisk(loadPath).finally(() => {
      if (pendingOriginalLoads.get(file)?.promise === promise) {
        pendingOriginalLoads.delete(file);
      }
    });
    entry = { path: loadPath, promise };
    pendingOriginalLoads.set(file, entry);
  }

  const original = await entry.promise;
  // If a transform renamed the file while the disk read was in flight,
  // re-resolve for the new path instead of memoizing stale data onto it.
  if (file.path !== loadPath) {
    return resolveOriginalContents(file);
  }

  if (hasState(file)) {
    file.originalContents = original.contents;
    file.originalStat = original.stat;
    file.originalPath = loadPath;
  }

  return original;
}

/**
 * Whether persisting the pending stat would chmod the file, mirroring what
 * `commit()` does: a write staged without a stat never chmods, one with a
 * stat chmods when the mode differs from the on-disk mode.
 */
function isModeChanged(
  stat: { mode?: number } | null | undefined,
  originalStat: FileStat,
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
   * `originalContents`/`originalStat`.
   */
  file: EditorFile;

  /**
   * Mark this change as committed: the same bookkeeping `commit()` performs
   * after persisting a file (sets `committed = true` and `stateCleared`,
   * clears pending state and captured originals), without touching the disk
   * or emitting a store `'change'` event.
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
   * emitting a store `'change'` event: restores the file's
   * `originalContents` and `originalStat` and clears its pending state
   * (without setting `committed` or `stateCleared`), keeping the store in
   * sync with the disk.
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
 * and yielded by `editor.stream()`.
 *
 * Narrowing on `state` refines `contents`, `originalContents`, `originalStat`,
 * and `changed`. `changed` compares bytes (`Buffer.equals`) and mode bits
 * (`& 0o777`), and `originalStat` comes from `fs.stat` (not `lstat`).
 *
 * @experimental This API is experimental and may change without a major
 * version bump, like `copy()`'s `fileTransform`.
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
          originalContents: null;
          originalStat: null;
          changed: true;
        }
      | {
          /**
           * The file exists on the disk.
           */
          state: 'modified';
          contents: Buffer;
          originalContents: Buffer;
          originalStat: FileStat;
          /**
           * `false` when the pending contents (byte-for-byte) and mode
           * (`& 0o777`) are identical to the on-disk ones.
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
           * `Buffer` for files, `null` for directories (with a real
           * `originalStat`).
           */
          originalContents: Buffer | null;
          originalStat: FileStat;
          changed: true;
        }
    );

/**
 * Resolve a snapshot of the pending change for a store file without touching
 * the disk.
 *
 * Usable directly inside concurrent `commit()` / `store.pipeline()` transforms:
 * for files written without being loaded first, the on-disk original is read
 * once via `fs/promises` (deduplicated across concurrent calls) and memoized on
 * the file as `originalContents`/`originalStat`/`originalPath`. If a transform
 * renames `file.path`, the memoized original is treated as stale and
 * re-resolved for the new path.
 *
 * Returns `undefined` when the file has no pending change to persist (no
 * staged state, or a deletion of a path that does not exist on the disk).
 * Throws an `EISDIR` error (`code: 'EISDIR'`, `path`) when a modified file
 * targets a directory on disk, with `file.originalStat` populated.
 *
 * @experimental This API is experimental and may change without a major
 * version bump, like `copy()`'s `fileTransform`.
 */
export async function getChange<EditorFile extends MemFsEditorFile>(
  file: EditorFile,
): Promise<FileChange<EditorFile> | undefined> {
  if (!hasState(file)) {
    return undefined;
  }

  const { contents: originalContents, stat: originalStat } =
    await resolveOriginalContents(file);

  if (!hasState(file)) {
    return undefined;
  }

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

    file.contents = originalContents;
    file.stat = originalStat;
    resetFileState(file);
    delete file.isNew;
    clearOriginalFields(file);
    trackReset(file);
    return true;
  };

  if (isFileStateDeleted(file)) {
    // Deleting a path that doesn't exist on the disk (e.g. written then
    // deleted before committing) is not a pending change.
    if (originalContents == null && originalStat == null) {
      return undefined;
    }

    return {
      path: snapshotPath,
      contents: null,
      originalContents,
      stat: snapshotStat,
      originalStat,
      state: 'deleted',
      changed: true,
      file,
      markCommitted: markChangeCommitted,
      discard,
    };
  }

  if (originalContents == null && originalStat != null) {
    // The path on the disk holds a directory: persisting through any
    // channel would fail, the same way `commit()` does.
    throw createDirectoryError(snapshotPath);
  }

  if (snapshotContents == null) {
    throw new Error(`${snapshotPath} cannot write an empty file`);
  }

  if (originalContents == null) {
    return {
      path: snapshotPath,
      contents: snapshotContents,
      originalContents: null,
      stat: snapshotStat,
      originalStat: null,
      state: 'added',
      changed: true,
      file,
      markCommitted: markChangeCommitted,
      discard,
    };
  }

  const changed =
    !snapshotContents.equals(originalContents) ||
    isModeChanged(snapshotStat, originalStat);

  return {
    path: snapshotPath,
    contents: snapshotContents,
    originalContents,
    stat: snapshotStat,
    originalStat,
    state: 'modified',
    changed,
    file,
    markCommitted: markChangeCommitted,
    discard,
  };
}
