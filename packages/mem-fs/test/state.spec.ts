import path from 'node:path';
import { describe, beforeEach, it, expect } from 'vitest';
import { create } from '../src/index.ts';
import {
  clearFileState,
  getPendingStates,
  isFilePending,
  markCommitted,
  resetFile,
  setFileState,
  setPendingStates,
  type StatefulFile,
} from '../src/state.ts';

const fixtureFile = path.join(import.meta.dirname, 'fixtures', 'file-a.txt');

/** What the commit of mem-fs-editor 12.x does to a file: it knows neither pendingStates nor stateHistory. */
const commitLike12 = (file: StatefulFile): void => {
  file.committed = true;
  if (file.state != null) {
    file.stateCleared = file.state;
  }

  delete file.state;
  delete file.isNew;
};

describe('state', () => {
  let file: StatefulFile;

  beforeEach(() => {
    file = { path: '' };
  });

  it('setFileState()', () => {
    setFileState(file, 'modified');

    expect(file.state).toBe('modified');

    setFileState(file, 'deleted');

    expect(file.state).toBe('deleted');

    setFileState(file, undefined);

    expect(file.state).toBeUndefined();
    expect('state' in file).toBe(false);
  });

  it('resetFile()', () => {
    file.state = 'modified';
    file.isNew = true;
    file.stateCleared = 'deleted';
    file.committed = true;
    file.pendingStates = { tool: 'pending' };
    file.stateHistory = [{ state: 'modified', committed: true }];

    resetFile(file);

    expect(Object.keys(file)).toEqual(['path']);
  });

  it('setPendingStates()', () => {
    setPendingStates(file, { a: 1, b: 1 });
    setPendingStates(file, { b: 2 });

    expect(file.pendingStates).toEqual({ a: 1, b: 2 });
    expect(Object.keys(file.pendingStates ?? {})).toEqual(['a', 'b']);
  });

  describe('getPendingStates()', () => {
    it('gives the pending states of a file', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { tool: 'pending' });

      expect(getPendingStates(file)).toEqual({ tool: 'pending' });
    });

    it('gives the pending states set directly, which no clear makes stale', () => {
      file.pendingStates = { tool: 'pending' };
      commitLike12(file);

      expect(getPendingStates(file)).toEqual({ tool: 'pending' });
    });

    it('gives nothing for a file without pending states', () => {
      expect(getPendingStates(file)).toBeUndefined();
    });

    it('drops the pending states of a file whose state a committer that does not know them cleared', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { tool: 'pending' });
      file.committed = true;
      commitLike12(file);

      expect(getPendingStates(file)).toBeUndefined();
      expect(file.pendingStates).toBeUndefined();
    });

    it('drops the pending states of a file first committed by a committer that does not know them', () => {
      setPendingStates(file, { tool: 'pending' });
      setFileState(file, 'modified');
      commitLike12(file);

      expect(getPendingStates(file)).toBeUndefined();
    });

    it('keeps the pending states of a file committed before they were set', () => {
      setFileState(file, 'modified');
      markCommitted(file);
      setPendingStates(file, { tool: 'pending' });

      expect(getPendingStates(file)).toEqual({ tool: 'pending' });
    });

    it('merges new states only into the pending states still valid', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { stale: true });
      commitLike12(file);
      setPendingStates(file, { fresh: true });

      expect(getPendingStates(file)).toEqual({ fresh: true });
    });
  });

  describe('clearFileState()', () => {
    it('moves state to stateCleared and clears isNew', () => {
      file.state = 'modified';
      file.isNew = true;

      clearFileState(file);

      expect(file.state).toBeUndefined();
      expect('state' in file).toBe(false);
      expect(file.stateCleared).toBe('modified');
      expect(file.isNew).toBeUndefined();
    });

    it('leaves stateCleared unset when state is undefined', () => {
      file.isNew = false;

      clearFileState(file);

      expect(file.state).toBeUndefined();
      expect(file.stateCleared).toBeUndefined();
      expect(file.isNew).toBeUndefined();
    });

    it('moves the pending states with the state to the end of stateHistory', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { tool: 'first' });
      clearFileState(file);

      setFileState(file, 'deleted');
      clearFileState(file);

      expect(file.pendingStates).toBeUndefined();
      expect('pendingStates' in file).toBe(false);
      expect(file.stateHistory).toEqual([
        { tool: 'first', state: 'modified', committed: false },
        { state: 'deleted', committed: false },
      ]);
    });

    it('moves the pending states of a file without state', () => {
      setPendingStates(file, { tool: 'pending' });
      clearFileState(file);

      expect(file.stateHistory).toEqual([{ tool: 'pending', committed: false }]);
      expect(file.stateCleared).toBeUndefined();
    });

    it('records nothing for a file without state nor pending states', () => {
      clearFileState(file);

      expect(file.stateHistory).toBeUndefined();
    });

    it('records no stale pending states', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { stale: true });
      commitLike12(file);
      setFileState(file, 'deleted');
      clearFileState(file);

      expect(file.stateHistory).toEqual([{ state: 'deleted', committed: false }]);
    });
  });

  describe('markCommitted()', () => {
    it('records a commit in stateHistory', () => {
      setFileState(file, 'modified');
      setPendingStates(file, { tool: 'pending' });
      markCommitted(file);

      expect(file.stateHistory).toEqual([
        { tool: 'pending', state: 'modified', committed: true },
      ]);
    });

    it('marks a modified file committed and clears pending state', () => {
      file.state = 'modified';
      file.isNew = true;

      markCommitted(file);

      expect(file.committed).toBe(true);
      expect(file.state).toBeUndefined();
      expect('state' in file).toBe(false);
      expect(file.stateCleared).toBe('modified');
      expect(file.isNew).toBeUndefined();
    });

    it('preserves deleted state in stateCleared', () => {
      file.state = 'deleted';
      file.isNew = false;

      markCommitted(file);

      expect(file.committed).toBe(true);
      expect(file.state).toBeUndefined();
      expect(file.stateCleared).toBe('deleted');
      expect(file.isNew).toBeUndefined();
    });

    it('defaults stateCleared to modified when no pending state exists', () => {
      file.isNew = true;

      markCommitted(file);

      expect(file.committed).toBe(true);
      expect(file.state).toBeUndefined();
      expect(file.stateCleared).toBe('modified');
      expect(file.isNew).toBeUndefined();
    });
  });

  describe('isFilePending()', () => {
    it('unknown state', () => {
      expect(isFilePending(file)).toBe(false);
    });

    it('modified state', () => {
      setFileState(file, 'modified');

      expect(isFilePending(file)).toBe(true);
    });

    it('delete state and new file', () => {
      file.path = 'foo';
      setFileState(file, 'deleted');

      expect(isFilePending(file)).toBe(false);
      expect(file.isNew).toBe(true);
    });

    it('delete state and existing file', () => {
      file.path = fixtureFile;
      setFileState(file, 'deleted');

      expect(isFilePending(file)).toBe(true);
      expect(file.isNew).toBe(false);
    });

    it('reuses cached isNew value without re-checking disk', () => {
      file.path = fixtureFile;
      file.isNew = true;
      setFileState(file, 'deleted');

      expect(isFilePending(file)).toBe(false);
    });
  });

  it('works directly on a vinyl file from Store', () => {
    const store = create();
    const storeFile = store.get(fixtureFile);

    expect(isFilePending(storeFile)).toBe(false);

    setFileState(storeFile, 'modified');

    expect(isFilePending(storeFile)).toBe(true);

    markCommitted(storeFile);

    expect(storeFile['committed']).toBe(true);
    expect(storeFile['stateCleared']).toBe('modified');
    expect(isFilePending(storeFile)).toBe(false);
  });
});
