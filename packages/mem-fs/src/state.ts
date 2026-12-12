import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

/**
 * The states of a file until its next commit, cleared with its pending state: tools sharing the store keep there
 * what is valid only until the file is committed, under a key of their own.
 */
export type PendingStates = Record<string, unknown>;

/**
 * The states of a file at one of its clears: its pending states, its state, and whether the clear was a commit.
 */
export type ClearedStates = PendingStates & { state?: FileState; committed: boolean };

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;
  /**
   * The states of the file until its next commit, moved to `stateHistory` by `clearFileState`. Read them with
   * `getPendingStates`, which drops them when a committer that doesn't know them cleared the file.
   */
  pendingStates?: PendingStates;
  /** The states of the file at its earlier clears, the oldest first. */
  stateHistory?: ClearedStates[];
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
 * What the file was when its pending states were set, kept on the pending states under a global symbol, so the
 * copies of this module of every package sharing the store read it, and out of their enumerable keys.
 */
const PENDING_SINCE = Symbol.for('mem-fs.state.pending-since');

type PendingSince = { state?: FileState; committed: boolean };

const isPendingSince = (value: unknown): value is PendingSince =>
  typeof value === 'object' && value !== null && 'committed' in value;

const pendingSince = (pendingStates: PendingStates): PendingSince | undefined => {
  const value: unknown = Object.getOwnPropertyDescriptor(
    pendingStates,
    PENDING_SINCE,
  )?.value;
  return isPendingSince(value) ? value : undefined;
};

/**
 * The pending states of a file, or `undefined` when a committer that doesn't know them, like an older
 * `mem-fs-editor`, cleared the file since they were set: the file had a state and has none, or was committed.
 * Stale pending states are deleted.
 */
export const getPendingStates = (file: StatefulFile): PendingStates | undefined => {
  const { pendingStates } = file;
  if (pendingStates == null) {
    return undefined;
  }

  const since = pendingSince(pendingStates);
  if (
    since != null &&
    ((since.state != null && file.state == null) ||
      (!since.committed && Boolean(file.committed)))
  ) {
    delete file.pendingStates;
    return undefined;
  }

  return pendingStates;
};

/**
 * Merge states into the pending states of a file, cleared at its next commit.
 */
export const setPendingStates = (file: StatefulFile, states: PendingStates): void => {
  const pendingStates = { ...getPendingStates(file), ...states };
  Object.defineProperty(pendingStates, PENDING_SINCE, {
    value: {
      ...(file.state != null && { state: file.state }),
      committed: Boolean(file.committed),
    } satisfies PendingSince,
    configurable: true,
  });
  file.pendingStates = pendingStates;
};

const clearStates = (file: StatefulFile, committed: boolean): void => {
  const { state } = file;
  const pendingStates = getPendingStates(file);
  if (state != null || pendingStates != null) {
    (file.stateHistory ??= []).push({
      ...pendingStates,
      ...(state != null && { state }),
      committed,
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
 * Clear the pending state of a file without a commit, like a conflict resolver skipping it: moves `state` to
 * `stateCleared`, and its pending states with its state to the end of `stateHistory`.
 */
export const clearFileState = (file: StatefulFile): void => {
  clearStates(file, false);
};

/**
 * Mark a file as committed without writing to disk: sets `committed` and
 * `stateCleared` (defaulting to `'modified'` when the file has no pending
 * state) and clears its pending state, recording a commit in `stateHistory`.
 */
export const markCommitted = (file: StatefulFile): void => {
  if (file.state == null) {
    setFileState(file, 'modified');
  }

  // Cleared before setting `committed`, which would make the pending states look cleared by another committer.
  clearStates(file, true);
  file.committed = true;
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
