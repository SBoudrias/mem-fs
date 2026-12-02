import fs from 'node:fs/promises';
import type { MemFsEditorFile } from './index.ts';
import {
  clearFileState,
  hasState,
  isFileStateDeleted,
  resetFileState,
  setCommittedFile,
} from './state.ts';

type FileStat = { mode?: number } | null;

type Original = {
  contents: Buffer | null;
  stat: FileStat;
};

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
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
 * Capture the original contents and stat of a file tracked in memory: its
 * current contents and stat are the pre-modification originals. Tracked on
 * the file itself (`originalContents`/`originalStat`) until the file's state
 * is reset (e.g. by `commit()`).
 *
 * The first capture wins: subsequent modifications of an already pending
 * file keep the original of its first modification.
 *
 * Callers must ensure the file holds no pending state: pending files either
 * carry their captured original already, or resolve it from the disk lazily.
 */
export const captureOriginalContents = (file: MemFsEditorFile): void => {
  file.originalContents = file.contents;
  file.originalStat = file.stat ?? null;
};

/**
 * Resolve the original contents and stat of a pending file never captured
 * from memory (written without being loaded in the store first): read from
 * the disk once via `fs/promises`, memoized on the file.
 */
async function resolveOriginalContents(file: MemFsEditorFile): Promise<Original> {
  if (file.originalContents === undefined) {
    const original = await loadOriginalFromDisk(file.path);
    file.originalContents = original.contents;
    file.originalStat = original.stat;
  }

  return { contents: file.originalContents, stat: file.originalStat ?? null };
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
  stat: EditorFile['stat'];

  /**
   * The store's file object, carrying the pending state and the resolved
   * `originalContents`/`originalStat`.
   */
  file: EditorFile;

  /**
   * Mark this change as committed: the same bookkeeping `commit()` performs
   * after persisting a file, without touching the disk.
   *
   * Call this once you persisted the change, or when skipping a no-op where
   * `changed` is `false`. The in-memory contents stay in the store as the
   * baseline for subsequent writes; to skip a changed file without persisting
   * it, call `discard()` instead so the store stays in sync with the disk.
   */
  markCommitted: () => void;

  /**
   * Discard this pending change in memory without touching the disk: restores
   * the file's `originalContents` and `originalStat` and clears its pending
   * state (without marking it committed), keeping the store in sync with the
   * disk.
   */
  discard: () => void;
};

/**
 * A pending change staged in the editor, as returned by `getChange()` and
 * yielded by `editor.stream()`.
 *
 * Narrowing on `state` refines `contents`, `originalContents`, `originalStat`,
 * and `changed`.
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
           * `false` when the pending contents and mode are identical to the
           * on-disk ones.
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
 * Resolve the pending change for a store file without touching the disk.
 *
 * Usable directly inside concurrent `commit()` / `store.pipeline()` transforms:
 * for files written without being loaded first, the on-disk original is read
 * once via `fs/promises` and memoized on the file as
 * `originalContents`/`originalStat`.
 *
 * Returns `undefined` when the file has no pending change to persist (no
 * staged state, or a deletion of a path that does not exist on the disk).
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

  const markCommitted = (): void => {
    setCommittedFile(file);
    clearFileState(file);
  };

  const discard = (): void => {
    file.contents = originalContents;
    file.stat = originalStat;
    resetFileState(file);
    delete file.isNew;
    delete file.originalContents;
    delete file.originalStat;
  };

  if (isFileStateDeleted(file)) {
    // Deleting a path that doesn't exist on the disk (e.g. written then
    // deleted before committing) is not a pending change.
    if (originalContents == null && originalStat == null) {
      return undefined;
    }

    return {
      path: file.path,
      contents: null,
      originalContents,
      stat: file.stat,
      originalStat,
      state: 'deleted',
      changed: true,
      file,
      markCommitted,
      discard,
    };
  }

  if (originalContents == null && originalStat != null) {
    // The path on the disk holds a directory: persisting through any
    // channel would fail, the same way `commit()` does.
    throw new Error(`${file.path} is not a file`);
  }

  const { contents, stat } = file;
  if (contents == null) {
    throw new Error(`${file.path} cannot write an empty file`);
  }

  if (originalContents == null) {
    return {
      path: file.path,
      contents,
      originalContents: null,
      stat,
      originalStat: null,
      state: 'added',
      changed: true,
      file,
      markCommitted,
      discard,
    };
  }

  const changed = !contents.equals(originalContents) || isModeChanged(stat, originalStat);

  return {
    path: file.path,
    contents,
    originalContents,
    stat,
    originalStat,
    state: 'modified',
    changed,
    file,
    markCommitted,
    discard,
  };
}
