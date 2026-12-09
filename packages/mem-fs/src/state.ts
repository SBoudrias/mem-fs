import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;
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

export const clearFileState = (file: StatefulFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  setFileState(file, undefined);
  delete file.isNew;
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
};
