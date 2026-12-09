/* oxlint-disable typescript/no-deprecated -- intentionally testing the deprecated mem-fs-editor/state compatibility shim */
import { beforeEach, describe, it, expect } from 'vitest';
import {
  clearFileState as memFsClearFileState,
  isFilePending as memFsIsFilePending,
  resetFile as memFsResetFile,
  setFileState as memFsSetFileState,
  type StatefulFile,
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
  resetFile,
  resetFileCommitStates,
  resetFileState,
  setCommittedFile,
  setDeletedFileState,
  setFileState,
  setModifiedFileState,
} from '../src/state.ts';
import type { MemFsEditorFile } from '../src/index.ts';
import { getFixture } from './fixtures.ts';

const fixtureFile = getFixture('file-a.txt');

describe('state compatibility shim', () => {
  let file: StatefulFile;

  beforeEach(() => {
    file = { path: '' };
  });

  it('re-exports core lifecycle helpers from mem-fs/state identically', () => {
    expect({
      clearFileState,
      isFilePending,
      resetFile,
      setFileState,
    }).toStrictEqual({
      clearFileState: memFsClearFileState,
      isFilePending: memFsIsFilePending,
      resetFile: memFsResetFile,
      setFileState: memFsSetFileState,
    });
  });

  it('setModifiedFileState()/isFileStateModified()', () => {
    expect(file.state).toBeUndefined();
    expect(isFileStateModified(file)).toBe(false);

    setModifiedFileState(file);

    expect(file.state).toBe('modified');
    expect(isFileStateModified(file)).toBe(true);
  });

  it('setDeletedFileState()/isFileStateDeleted()', () => {
    expect(file.state).toBeUndefined();
    expect(isFileStateDeleted(file)).toBe(false);

    setDeletedFileState(file);

    expect(file.state).toBe('deleted');
    expect(isFileStateDeleted(file)).toBe(true);
  });

  it('setCommittedFile()/isFileCommitted()', () => {
    expect(file.committed).toBeUndefined();
    expect(isFileCommitted(file)).toBe(false);

    setCommittedFile(file);

    expect(file.committed).toBe(true);
    expect(isFileCommitted(file)).toBe(true);
  });

  it('hasState()', () => {
    expect(hasState(file)).toBe(false);

    setModifiedFileState(file);

    expect(hasState(file)).toBe(true);

    setDeletedFileState(file);

    expect(hasState(file)).toBe(true);
  });

  it('hasClearedState()', () => {
    expect(hasClearedState(file)).toBe(false);

    file.stateCleared = 'modified';

    expect(hasClearedState(file)).toBe(true);
  });

  it('resetFileState()', () => {
    file.state = 'modified';
    file.isNew = true;

    resetFileState(file);

    expect(file.state).toBeUndefined();
    expect('state' in file).toBe(false);
    expect(file.isNew).toBe(true);
  });

  it('resetFileCommitStates()', () => {
    file.state = 'modified';
    file.isNew = true;
    file.stateCleared = 'deleted';
    file.committed = true;

    resetFileCommitStates(file);

    expect(file.state).toBe('modified');
    expect(file.isNew).toBe(true);
    expect(file.stateCleared).toBeUndefined();
    expect(file.committed).toBeUndefined();
  });

  describe('isFileNew()', () => {
    it('with new file', () => {
      expect(file.isNew).toBeUndefined();

      file.path = 'foo';

      expect(isFileNew(file)).toBe(true);
      expect(file.isNew).toBe(true);
    });

    it('with existing file', () => {
      expect(file.isNew).toBeUndefined();

      file.path = fixtureFile;

      expect(isFileNew(file)).toBe(false);
      expect(file.isNew).toBe(false);
    });

    it('reuses cached isNew value without re-checking disk', () => {
      file.path = fixtureFile;
      file.isNew = true;

      expect(isFileNew(file)).toBe(true);
    });
  });

  it('works with MemFsEditorFile', () => {
    const editorFile: MemFsEditorFile = { path: 'foo', contents: null };

    setModifiedFileState(editorFile);

    expect(isFilePending(editorFile)).toBe(true);

    clearFileState(editorFile);

    expect(hasClearedState(editorFile)).toBe(true);
    expect(isFilePending(editorFile)).toBe(false);
  });
});
