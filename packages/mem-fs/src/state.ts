import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

export interface FileOriginal {
  path: string;
  contents: Buffer | null;
  stat?: fs.Stats | { mode?: number } | null;
  cwd?: string;
  base?: string;
  readonly relative?: string;
}

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;

  /**
   * Baseline snapshot for the current modification cycle (built lazily from
   * disk as a vinyl `File`, or set manually for a custom baseline). Absent
   * (`undefined`) before resolution or after state is reset
   * (`clearFileState()`, `resetFile()`, `markCommitted()`). An absent baseline
   * on disk is represented by `contents: null` with `stat: null`.
   */
  original?: FileOriginal;
}

const STATE_CYCLE = Symbol.for('mem-fs.state.cycle');

const bumpStateCycle = (file: StatefulFile): void => {
  const current: unknown = Object.getOwnPropertyDescriptor(file, STATE_CYCLE)?.value;
  const next = typeof current === 'number' ? current + 1 : 1;
  Object.defineProperty(file, STATE_CYCLE, {
    value: next,
    writable: true,
    configurable: true,
  });
};

const states: Record<'MODIFIED' | 'DELETED', FileState> = {
  MODIFIED: 'modified',
  DELETED: 'deleted',
};

export const resetFileState = (file: StatefulFile): void => {
  delete file.state;
  bumpStateCycle(file);
};

export const setFileState = (file: StatefulFile, state: StatefulFile['state']): void => {
  if (state === undefined) {
    resetFileState(file);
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
  delete file.original;
};

export const clearFileState = (file: StatefulFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  resetFileState(file);
  delete file.isNew;
  // Drop any resolved original along with the state so the next
  // modification cycle resolves a fresh baseline from disk.
  delete file.original;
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
