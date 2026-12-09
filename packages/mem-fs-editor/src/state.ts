import fs from 'node:fs';
import { setFileState, type StatefulFile } from '@mem-fs/core/state';

/**
 * @deprecated Import from `@mem-fs/core/state` instead.
 */
export {
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  clearFileState,
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  isFilePending,
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  resetFile,
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  setFileState,
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  type FileState,
  /** @deprecated Import from `@mem-fs/core/state` instead. */
  type StatefulFile,
} from '@mem-fs/core/state';

/** @deprecated Use `isFilePending` from `@mem-fs/core/state` or check `file.isNew` directly instead. */
export const isFileNew = (file: StatefulFile): boolean => {
  file.isNew ??= !fs.existsSync(file.path);
  return file.isNew;
};

/** @deprecated Read `file.state === 'modified'` directly instead. */
export const isFileStateModified = (file: StatefulFile): boolean =>
  file.state === 'modified';

/** @deprecated Use `setFileState(file, 'modified')` from `@mem-fs/core/state` instead. */
export const setModifiedFileState = (file: StatefulFile): void => {
  setFileState(file, 'modified');
};

/** @deprecated Read `file.state === 'deleted'` directly instead. */
export const isFileStateDeleted = (file: StatefulFile): boolean =>
  file.state === 'deleted';

/** @deprecated Use `setFileState(file, 'deleted')` from `@mem-fs/core/state` instead. */
export const setDeletedFileState = (file: StatefulFile): void => {
  setFileState(file, 'deleted');
};

/** @deprecated Use `markCommitted(file)` from `@mem-fs/core/state` or set `file.committed = true` directly instead. */
export const setCommittedFile = (file: StatefulFile): void => {
  file.committed = true;
};

/** @deprecated Read `Boolean(file.committed)` directly instead. */
export const isFileCommitted = (file: StatefulFile): boolean => Boolean(file.committed);

/** @deprecated Use `setFileState(file, undefined)` from `@mem-fs/core/state` instead. */
export const resetFileState = (file: StatefulFile): void => {
  setFileState(file, undefined);
};

/** @deprecated Use `resetFile(file)` from `@mem-fs/core/state` or delete `file.stateCleared` and `file.committed` directly instead. */
export const resetFileCommitStates = (file: StatefulFile): void => {
  delete file.stateCleared;
  delete file.committed;
};

/** @deprecated Read `Boolean(file.state)` directly instead. */
export const hasState = (file: StatefulFile): boolean => Boolean(file.state);

/** @deprecated Read `Boolean(file.stateCleared)` directly instead. */
export const hasClearedState = (file: StatefulFile): boolean =>
  Boolean(file.stateCleared);
