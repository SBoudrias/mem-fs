import path from 'node:path';
import { describe, beforeEach, it, expect } from 'vitest';
import { create } from '../src/index.ts';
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
  type StatefulFile,
} from '../src/state.ts';

const fixtureFile = path.join(import.meta.dirname, 'fixtures', 'file-a.txt');

/** Mirror of the private cycle marker in `mem-fs/state`. */
const STATE_CYCLE = Symbol.for('mem-fs.state.cycle');

const getStateCycle = (file: StatefulFile): unknown =>
  Object.getOwnPropertyDescriptor(file, STATE_CYCLE)?.value;

describe('state', () => {
  let file: StatefulFile;

  beforeEach(() => {
    file = { path: '' };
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

  it('resetFileState()', () => {
    file.state = 'modified';
    file.isNew = true;

    resetFileState(file);

    expect(file.state).toBeUndefined();
    expect(file.isNew).toBe(true);
  });

  it('resetFileState() bumps the state cycle each time', () => {
    expect(getStateCycle(file)).toBeUndefined();

    resetFileState(file);
    const first = getStateCycle(file);

    resetFileState(file);
    const second = getStateCycle(file);

    // Each reset starts a new cycle, so a load in flight from the previous
    // one is never reused by the next.
    expect([first, second]).toEqual([1, 2]);
  });

  it('setFileState(file, undefined) resets the state and bumps the cycle', () => {
    setFileState(file, 'modified');

    // Staging a state does not start a new cycle.
    expect(getStateCycle(file)).toBeUndefined();

    setFileState(file, undefined);

    expect([file.state, 'state' in file, getStateCycle(file)]).toEqual([
      undefined,
      false,
      1,
    ]);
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
    file.original = {
      path: '/orig',
      contents: Buffer.from('orig'),
      stat: { mode: 0o644 },
    };

    resetFile(file);

    expect([
      file.state,
      file.isNew,
      file.stateCleared,
      file.committed,
      file.original,
    ]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  describe('clearFileState()', () => {
    it('moves state to stateCleared and clears isNew and originals', () => {
      file.state = 'modified';
      file.isNew = true;
      file.original = {
        path: '/orig',
        contents: Buffer.from('orig'),
        stat: { mode: 0o644 },
      };

      clearFileState(file);

      expect([file.state, file.stateCleared, file.isNew]).toEqual([
        undefined,
        'modified',
        undefined,
      ]);
      expect(hasClearedState(file)).toBe(true);
      expect(file.original).toBeUndefined();
    });

    it('leaves stateCleared unset when state is undefined', () => {
      file.isNew = false;

      clearFileState(file);

      expect(file.state).toBeUndefined();
      expect(file.stateCleared).toBeUndefined();
      expect(file.isNew).toBeUndefined();
      expect(hasClearedState(file)).toBe(false);
    });
  });

  describe('markCommitted()', () => {
    it('marks a modified file as committed and clears its pending state', () => {
      file.state = 'modified';
      file.isNew = true;
      file.original = {
        path: '/orig',
        contents: Buffer.from('orig'),
        stat: { mode: 0o644 },
      };

      markCommitted(file);

      expect([
        file.committed,
        file.stateCleared,
        file.state,
        file.isNew,
        file.original,
      ]).toEqual([true, 'modified', undefined, undefined, undefined]);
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

  describe('isFilePending()', () => {
    it('unknown state', () => {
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
      file.path = fixtureFile;
      setDeletedFileState(file);

      expect(isFilePending(file)).toBe(true);
    });
  });

  it('works directly on a vinyl file from Store', () => {
    const store = create();
    const storeFile = store.get(fixtureFile);

    expect(isFilePending(storeFile)).toBe(false);

    setModifiedFileState(storeFile);

    expect(isFilePending(storeFile)).toBe(true);
    expect(isFileNew(storeFile)).toBe(false);

    clearFileState(storeFile);

    expect(hasClearedState(storeFile)).toBe(true);
    expect(isFilePending(storeFile)).toBe(false);
  });
});
