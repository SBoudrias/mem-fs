import type { MemFsEditorFile } from './index.ts';

const committedInCycle = new WeakSet<MemFsEditorFile>();
const uncommittedCleared = new WeakSet<MemFsEditorFile>();

/**
 * Capture the original contents, stat, and path of a file tracked in memory
 * only when the in-memory contents are known to match the disk (no pending
 * state and not cleared without a commit).
 *
 * Files already pending without a captured original, or whose previous pending
 * state was cleared without committing (e.g. skipped via `clearFileState()`),
 * resolve their original from the disk lazily via `getChange()`.
 */
export const captureOriginalIfInSync = (file: MemFsEditorFile): void => {
  if (
    !file.state &&
    !uncommittedCleared.has(file) &&
    (!file.stateCleared || Boolean(file.committed))
  ) {
    file.originalContents = file.contents;
    file.originalStat = file.stat ?? null;
    file.originalPath = file.path;
  }
};

export const clearOriginalFields = (file: MemFsEditorFile): void => {
  delete file.originalContents;
  delete file.originalStat;
  delete file.originalPath;
};

export const trackStateSet = (file: MemFsEditorFile): void => {
  committedInCycle.delete(file);
};

export const trackCommitted = (file: MemFsEditorFile): void => {
  committedInCycle.add(file);
  uncommittedCleared.delete(file);
};

export const trackCleared = (file: MemFsEditorFile): void => {
  if (committedInCycle.has(file)) {
    committedInCycle.delete(file);
    uncommittedCleared.delete(file);
  } else {
    uncommittedCleared.add(file);
  }
};

export const trackReset = (file: MemFsEditorFile): void => {
  committedInCycle.delete(file);
  uncommittedCleared.delete(file);
};
