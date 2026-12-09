import path from 'node:path';
import { describe, beforeEach, it, expect } from 'vitest';
import { create } from '../src/index.ts';
import {
  clearFileState,
  isFilePending,
  markCommitted,
  resetFile,
  setFileState,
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

    setFileState(file, 'deleted');

    expect(file.state).toBe('deleted');

    setFileState(file, undefined);

    expect(file.state).toBeUndefined();
    expect('state' in file).toBe(false);
  });

  it('setFileState(file, undefined) resets the state and bumps the cycle each time', () => {
    setFileState(file, 'modified');

    // Staging a state does not start a new cycle.
    expect(getStateCycle(file)).toBeUndefined();

    setFileState(file, undefined);
    const first = getStateCycle(file);

    setFileState(file, undefined);
    const second = getStateCycle(file);

    expect([file.state, 'state' in file, first, second]).toEqual([
      undefined,
      false,
      1,
      2,
    ]);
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
      'state' in file,
      file.isNew,
      file.stateCleared,
      file.committed,
      file.original,
    ]).toEqual([undefined, false, undefined, undefined, undefined, undefined]);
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

      expect([
        file.state,
        'state' in file,
        file.stateCleared,
        file.isNew,
        file.original,
      ]).toEqual([undefined, false, 'modified', undefined, undefined]);
    });

    it('leaves stateCleared unset when state is undefined', () => {
      file.isNew = false;

      clearFileState(file);

      expect(file.state).toBeUndefined();
      expect(file.stateCleared).toBeUndefined();
      expect(file.isNew).toBeUndefined();
    });
  });

  describe('markCommitted()', () => {
    it('marks a modified file committed and clears pending state and original', () => {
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
        file.state,
        'state' in file,
        file.stateCleared,
        file.isNew,
        file.original,
      ]).toEqual([true, undefined, false, 'modified', undefined, undefined]);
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
