import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;

  /**
   * Baseline snapshot for the current modification cycle (`{ path, contents, stat }`
   * with an absolute `path`, built lazily from disk or set manually for a custom
   * baseline). Absent (`undefined`) before resolution or after state is reset
   * (`clearFileState()`, `resetFile()`, `markCommitted()`). An absent baseline
   * on disk is represented by `{ path, contents: null, stat: null }`.
   */
  original?: {
    path: string;
    contents: Buffer | null;
    stat?: fs.Stats | { mode?: number } | null;
  };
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

const isFileNew = (file: StatefulFile): boolean => {
  file.isNew ??= !fs.existsSync(file.path);
  return file.isNew;
};

export const setFileState = (file: StatefulFile, state: FileState | undefined): void => {
  if (state === undefined) {
    delete file.state;
    bumpStateCycle(file);
  } else {
    file.state = state;
  }
};

export const isFilePending = (file: StatefulFile): boolean =>
  file.state === 'modified' || (file.state === 'deleted' && !isFileNew(file));

export const clearFileState = (file: StatefulFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  setFileState(file, undefined);
  delete file.isNew;
  // Drop any resolved original along with the state so the next
  // modification cycle resolves a fresh baseline from disk.
  delete file.original;
};

/**
 * Mark a file as committed without writing to disk: sets `committed` and
 * `stateCleared` (defaulting to `'modified'` when the file has no pending
 * state), clears its pending state, and drops any resolved `original`.
 */
export const markCommitted = (file: StatefulFile): void => {
  if (file.state == null) {
    setFileState(file, 'modified');
  }

  file.committed = true;
  clearFileState(file);
};

/**
 * Delete all file state properties.
 */
export const resetFile = (file: StatefulFile): void => {
  setFileState(file, undefined);
  delete file.stateCleared;
  delete file.committed;
  delete file.isNew;
  delete file.original;
};
