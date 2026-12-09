import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { create } from '../src/index.ts';
import { isFilePending, markCommitted, setFileState } from '../src/state.ts';

const fixtureFile = path.join(import.meta.dirname, 'fixtures', 'file-a.txt');

describe('mem-fs/state', () => {
  it('gives the file-state contract of @mem-fs/core, working on a vinyl file from Store', () => {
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
