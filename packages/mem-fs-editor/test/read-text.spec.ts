import { describe, beforeEach, it, expect, expectTypeOf } from 'vitest';
import os from 'node:os';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

const fileA = getFixture('file-a.txt');

describe('#readText()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('read the content of a file', () => {
    const content = memFs.readText(fileA);

    expectTypeOf(content).toEqualTypeOf<string | undefined>();

    expect(content).toBe(`foo${os.EOL}`);
  });

  it('read the content of an in-memory file', () => {
    memFs.write('new.file', 'bar');

    expect(memFs.readText('new.file')).toBe('bar');
  });

  it('returns undefined if file does not exist', () => {
    const content = memFs.readText('file-who-does-not-exist.txt');

    expectTypeOf(content).toEqualTypeOf<string | undefined>();

    expect(content).toBeUndefined();
  });

  it('returns undefined if file is deleted', () => {
    memFs.delete(fileA);

    expect(memFs.readText(fileA)).toBeUndefined();
  });
});
