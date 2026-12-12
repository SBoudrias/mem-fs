import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

/**
 * The states of a file until its next commit, cleared with its pending state: tools sharing the store keep there
 * what is valid only until the file is committed, under a key of their own.
 */
export type PendingStates = Record<string, unknown>;

/**
 * The states of a file at one of its commits: its pending states and its state.
 */
export type PastStates = PendingStates & { state?: FileState };

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;
  /** The states of the file until its next commit, moved to `stateHistory` by `clearFileState`. */
  pendingStates?: PendingStates;
  /** The states of the file at its earlier commits, the oldest first. */
  stateHistory?: PastStates[];
}

const isFileNew = (file: StatefulFile): boolean => {
  file.isNew ??= !fs.existsSync(file.path);
  return file.isNew;
};

export const setFileState = (file: StatefulFile, state: FileState | undefined): void => {
  if (state === undefined) {
    delete file.state;
  } else {
    file.state = state;
  }
};

export const isFilePending = (file: StatefulFile): boolean =>
  file.state === 'modified' || (file.state === 'deleted' && !isFileNew(file));

/**
 * Clear the pending state of a file: moves `state` to `stateCleared`, and its pending states with its state to
 * the end of `stateHistory`.
 */
export const clearFileState = (file: StatefulFile): void => {
  const { state, pendingStates } = file;
  if (state != null || pendingStates != null) {
    (file.stateHistory ??= []).push({
      ...pendingStates,
      ...(state != null && { state }),
    });
  }

  if (state != null) {
    file.stateCleared = state;
  }

  setFileState(file, undefined);
  delete file.pendingStates;
  delete file.isNew;
};

/**
 * Merge states into the pending states of a file, cleared at its next commit.
 */
export const setPendingStates = (file: StatefulFile, states: PendingStates): void => {
  file.pendingStates = { ...file.pendingStates, ...states };
};

/**
 * Mark a file as committed without writing to disk: sets `committed` and
 * `stateCleared` (defaulting to `'modified'` when the file has no pending
 * state) and clears its pending state.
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
  delete file.pendingStates;
  delete file.stateHistory;
};
