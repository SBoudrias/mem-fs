import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;

  /**
   * On-disk baseline contents for the current modification cycle, alongside
   * `originalStat` and `originalPath`. Populated lazily (e.g. by
   * `mem-fs-editor`'s `getChange()`) and cleared when the file's state is
   * reset (`clearFileState()`, `resetFile()`, `markCommitted()`).
   */
  originalContents?: Buffer | null;

  /**
   * On-disk baseline stat (`fs.stat`, not `lstat`) resolved alongside
   * `originalContents`. `null` for new files.
   */
  originalStat?: { mode?: number } | null;

  /**
   * The file path `originalContents` and `originalStat` were resolved for.
   */
  originalPath?: string;
}

const states: Record<'MODIFIED' | 'DELETED', FileState> = {
  MODIFIED: 'modified',
  DELETED: 'deleted',
};

const clearOriginalFields = (file: StatefulFile): void => {
  delete file.originalContents;
  delete file.originalStat;
  delete file.originalPath;
};

export const setFileState = (file: StatefulFile, state: StatefulFile['state']): void => {
  if (state === undefined) {
    delete file.state;
  } else {
    file.state = state;
  }
};

export const isFileNew = (file: StatefulFile): boolean => {
  file.isNew ??= !fs.existsSync(file.path);
  return file.isNew;
};

export const isFileStateModified = (file: StatefulFile): boolean =>
  file.state === states.MODIFIED;

export const setModifiedFileState = (file: StatefulFile): void => {
  setFileState(file, states.MODIFIED);
};

export const isFileStateDeleted = (file: StatefulFile): boolean =>
  file.state === states.DELETED;

export const setDeletedFileState = (file: StatefulFile): void => {
  setFileState(file, states.DELETED);
};

export const isFilePending = (file: StatefulFile): boolean =>
  isFileStateModified(file) || (isFileStateDeleted(file) && !isFileNew(file));

export const setCommittedFile = (file: StatefulFile): void => {
  file.committed = true;
};

export const isFileCommitted = (file: StatefulFile): boolean => Boolean(file.committed);

export const resetFileState = (file: StatefulFile): void => {
  delete file.state;
};

/**
 * Delete commit related states.
 */
export const resetFileCommitStates = (file: StatefulFile): void => {
  delete file.stateCleared;
  delete file.committed;
};

/**
 * Delete all file state properties.
 */
export const resetFile = (file: StatefulFile): void => {
  resetFileState(file);
  resetFileCommitStates(file);
  delete file.isNew;
  clearOriginalFields(file);
};

export const clearFileState = (file: StatefulFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  resetFileState(file);
  delete file.isNew;
  // Drop any resolved originals along with the state so the next
  // modification cycle resolves a fresh baseline from disk.
  clearOriginalFields(file);
};

export const hasState = (file: StatefulFile): boolean => Boolean(file.state);

export const hasClearedState = (file: StatefulFile): boolean =>
  Boolean(file.stateCleared);

/**
 * Mark a file as committed without writing to the disk: sets `committed` and
 * `stateCleared` (defaulting to `'modified'` when the file has no pending
 * state), clears its pending state, and drops resolved originals so the next
 * modification resolves a fresh baseline from disk.
 *
 * Useful both after custom persistence and to adopt a file created directly on
 * disk outside the store. Does not call `store.add()` and emits no `'change'`
 * event.
 */
export const markCommitted = (file: StatefulFile): void => {
  if (!hasState(file)) {
    setModifiedFileState(file);
  }

  setCommittedFile(file);
  clearFileState(file);
};
