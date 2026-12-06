import fs from 'node:fs';
import { type MemFsEditorFile } from './index.ts';
import {
  clearOriginalFields,
  trackCleared,
  trackCommitted,
  trackReset,
  trackStateSet,
} from './original-tracking.ts';

const states: Record<'MODIFIED' | 'DELETED', MemFsEditorFile['state']> = {
  MODIFIED: 'modified',
  DELETED: 'deleted',
};

export const setFileState = (
  file: MemFsEditorFile,
  state: MemFsEditorFile['state'],
): void => {
  if (state === undefined) {
    delete file.state;
  } else {
    file.state = state;
  }

  trackStateSet(file);
};

export const isFileNew = (file: MemFsEditorFile): boolean => {
  file.isNew ??= !fs.existsSync(file.path);
  return file.isNew;
};

export const isFileStateModified = (file: MemFsEditorFile): boolean =>
  file.state === states.MODIFIED;

export const setModifiedFileState = (file: MemFsEditorFile): void => {
  setFileState(file, states.MODIFIED);
};

export const isFileStateDeleted = (file: MemFsEditorFile): boolean =>
  file.state === states.DELETED;

export const setDeletedFileState = (file: MemFsEditorFile): void => {
  setFileState(file, states.DELETED);
};

export const isFilePending = (file: MemFsEditorFile): boolean =>
  isFileStateModified(file) || (isFileStateDeleted(file) && !isFileNew(file));

export const setCommittedFile = (file: MemFsEditorFile): void => {
  file.committed = true;
  trackCommitted(file);
};

export const isFileCommitted = (file: MemFsEditorFile): boolean =>
  Boolean(file.committed);

export const resetFileState = (file: MemFsEditorFile): void => {
  delete file.state;
};

/**
 * Delete commit related states.
 */
export const resetFileCommitStates = (file: MemFsEditorFile): void => {
  delete file.stateCleared;
  delete file.committed;
};

/**
 * Delete all mem-fs-editor`s related states.
 */
export const resetFile = (file: MemFsEditorFile): void => {
  resetFileState(file);
  resetFileCommitStates(file);
  delete file.isNew;
  clearOriginalFields(file);
  trackReset(file);
};

export const clearFileState = (file: MemFsEditorFile): void => {
  if (file.state != null) {
    file.stateCleared = file.state;
    trackCleared(file);
  }

  resetFileState(file);
  delete file.isNew;
  // The original contents were persisted (or cleared) along with the
  // state: a new modification cycle captures a fresh original.
  clearOriginalFields(file);
};

export const hasState = (file: MemFsEditorFile): boolean => Boolean(file.state);

export const hasClearedState = (file: MemFsEditorFile): boolean =>
  Boolean(file.stateCleared);

/**
 * Mark a file as committed without writing to the disk: sets `committed` and
 * `stateCleared` (defaulting to `'modified'` when the file has no pending
 * state), clears its pending state, and drops captured originals so the next
 * modification starts from a fresh baseline.
 *
 * Useful both after custom persistence (without resolving a `FileChange`
 * first) and to adopt a file created directly on disk outside the store.
 * Does not call `store.add()` and emits no `'change'` event.
 */
export const markCommitted = (file: MemFsEditorFile): void => {
  if (!hasState(file)) {
    setModifiedFileState(file);
  }

  setCommittedFile(file);
  clearFileState(file);
};
