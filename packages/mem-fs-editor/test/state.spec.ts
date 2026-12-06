import { describe, beforeEach, it, expect } from 'vitest';
import { type MemFsEditorFile } from '../src/index.ts';
import { getFixture } from './fixtures.ts';
import {
  clearFileState,
  hasClearedState,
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

describe('state', () => {
  let file: MemFsEditorFile;
  beforeEach(() => {
    file = { path: '', contents: null };
  });

  it('setFileState()', () => {
    setFileState(file, 'modified');
    expect(file.state).toBe('modified');

    setFileState(file, undefined);
    expect(file.state).toBeUndefined();
    expect('state' in file).toBe(false);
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

  it('setCommittedFile()/fileStateIsCommitted()', () => {
    expect(file.committed).toBeUndefined();
    expect(isFileCommitted(file)).toBe(false);

    setCommittedFile(file);

    expect(file.committed).toBe(true);
    expect(isFileCommitted(file)).toBe(true);
  });

  it('resetFileState()', () => {
    file.state = 'modified';
    file.isNew = true;

    resetFileState(file);

    expect(file.state).toBeUndefined();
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

  it('resetFile()', () => {
    file.state = 'modified';
    file.isNew = true;
    file.stateCleared = 'deleted';
    file.committed = true;
    file.originalContents = Buffer.from('orig');
    file.originalStat = { mode: 0o644 };
    file.originalPath = '/orig';

    resetFile(file);

    expect([
      file.state,
      file.isNew,
      file.stateCleared,
      file.committed,
      file.originalContents,
      file.originalStat,
      file.originalPath,
    ]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('clearFileState()', () => {
    file.state = 'modified';
    file.isNew = true;
    file.originalContents = Buffer.from('orig');
    file.originalStat = { mode: 0o644 };
    file.originalPath = '/orig';

    clearFileState(file);

    expect([file.state, file.stateCleared, file.isNew]).toEqual([
      undefined,
      'modified',
      undefined,
    ]);
    expect(hasClearedState(file)).toBe(true);
    expect([file.originalContents, file.originalStat, file.originalPath]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  describe('markCommitted()', () => {
    it('marks a modified file as committed and clears its pending state', () => {
      file.state = 'modified';
      file.isNew = true;
      file.originalContents = Buffer.from('orig');
      file.originalStat = { mode: 0o644 };
      file.originalPath = '/orig';

      markCommitted(file);

      expect([
        file.committed,
        file.stateCleared,
        file.state,
        file.isNew,
        file.originalContents,
        file.originalStat,
        file.originalPath,
      ]).toEqual([
        true,
        'modified',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    });

    it('marks a deleted file as committed, preserving the deleted state', () => {
      file.state = 'deleted';

      markCommitted(file);

      expect([file.committed, file.stateCleared, file.state]).toEqual([
        true,
        'deleted',
        undefined,
      ]);
    });

    it('marks a file with no pending state as committed, defaulting to modified', () => {
      expect(file.state).toBeUndefined();

      markCommitted(file);

      // No pending state to clear: the state is staged and cleared as
      // 'modified' so `dump()` and friends still report a committed change.
      expect([file.committed, file.stateCleared, file.state]).toEqual([
        true,
        'modified',
        undefined,
      ]);
    });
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
      file.path = getFixture('file-a.txt');

      expect(isFileNew(file)).toBe(false);
      expect(file.isNew).toBe(false);
    });
  });

  describe('isFilePending()', () => {
    it('unkown state', () => {
      expect(isFilePending(file)).toBe(false);
    });

    it('modified state', () => {
      setModifiedFileState(file);
      expect(isFilePending(file)).toBe(true);
    });

    it('delete state and new file', () => {
      file.path = 'foo';
      setDeletedFileState(file);
      expect(isFilePending(file)).toBe(false);
    });

    it('delete state and existing file', () => {
      file.path = getFixture('file-a.txt');
      setDeletedFileState(file);
      expect(isFilePending(file)).toBe(true);
    });
  });
});
