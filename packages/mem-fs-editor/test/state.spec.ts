/* oxlint-disable typescript/no-deprecated -- intentionally testing the deprecated mem-fs-editor/state re-export shim */
import { describe, it, expect } from 'vitest';
import {
  clearFileState as memFsClearFileState,
  hasClearedState as memFsHasClearedState,
  hasState as memFsHasState,
  isFileCommitted as memFsIsFileCommitted,
  isFileNew as memFsIsFileNew,
  isFilePending as memFsIsFilePending,
  isFileStateDeleted as memFsIsFileStateDeleted,
  isFileStateModified as memFsIsFileStateModified,
  markCommitted as memFsMarkCommitted,
  resetFile as memFsResetFile,
  resetFileCommitStates as memFsResetFileCommitStates,
  resetFileState as memFsResetFileState,
  setCommittedFile as memFsSetCommittedFile,
  setDeletedFileState as memFsSetDeletedFileState,
  setFileState as memFsSetFileState,
  setModifiedFileState as memFsSetModifiedFileState,
} from 'mem-fs/state';
import {
  clearFileState,
  hasClearedState,
  hasState,
  isFileCommitted,
  isFileNew,
  isFilePending,
  isFileStateDeleted,
  isFileStateModified,
  markCommitted,
  resetFile,
  resetFileCommitStates,
  resetFileState,
  setCommittedFile,
  setDeletedFileState,
  setFileState,
  setModifiedFileState,
} from '../src/state.ts';
import type { MemFsEditorFile } from '../src/index.ts';

describe('state re-export shim', () => {
  it('re-exports every state helper from mem-fs/state identically', () => {
    expect({
      clearFileState,
      hasClearedState,
      hasState,
      isFileCommitted,
      isFileNew,
      isFilePending,
      isFileStateDeleted,
      isFileStateModified,
      markCommitted,
      resetFile,
      resetFileCommitStates,
      resetFileState,
      setCommittedFile,
      setDeletedFileState,
      setFileState,
      setModifiedFileState,
    }).toStrictEqual({
      clearFileState: memFsClearFileState,
      hasClearedState: memFsHasClearedState,
      hasState: memFsHasState,
      isFileCommitted: memFsIsFileCommitted,
      isFileNew: memFsIsFileNew,
      isFilePending: memFsIsFilePending,
      isFileStateDeleted: memFsIsFileStateDeleted,
      isFileStateModified: memFsIsFileStateModified,
      markCommitted: memFsMarkCommitted,
      resetFile: memFsResetFile,
      resetFileCommitStates: memFsResetFileCommitStates,
      resetFileState: memFsResetFileState,
      setCommittedFile: memFsSetCommittedFile,
      setDeletedFileState: memFsSetDeletedFileState,
      setFileState: memFsSetFileState,
      setModifiedFileState: memFsSetModifiedFileState,
    });
  });

  it('works with MemFsEditorFile', () => {
    const file: MemFsEditorFile = { path: 'foo', contents: null };

    setModifiedFileState(file);

    expect(isFilePending(file)).toBe(true);

    clearFileState(file);

    expect(hasClearedState(file)).toBe(true);
    expect(isFilePending(file)).toBe(false);
  });
});
