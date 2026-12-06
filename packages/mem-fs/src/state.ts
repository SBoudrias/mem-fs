import fs from 'node:fs';

export type FileState = 'modified' | 'deleted';

export interface StatefulFile {
  path: string;
  committed?: boolean;
  isNew?: boolean;
  state?: FileState;
  stateCleared?: FileState;
}

const states: Record<'MODIFIED' | 'DELETED', FileState> = {
  MODIFIED: 'modified',
  DELETED: 'deleted',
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
};

export const clearFileState = (file: StatefulFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  resetFileState(file);
  delete file.isNew;
};

export const hasState = (file: StatefulFile): boolean => Boolean(file.state);

export const hasClearedState = (file: StatefulFile): boolean =>
  Boolean(file.stateCleared);
