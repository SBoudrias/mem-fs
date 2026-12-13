import { describe, beforeEach, it, expect, expectTypeOf, vi } from 'vitest';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

describe('#extendJSON()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('returns the file text that was written', () => {
    const filepath = getFixture('does-not-exist.txt');

    const written = memFs.extendJSON(filepath, { foo: 'bar' });

    expectTypeOf(written).toEqualTypeOf<string>();

    expect(written).toBe(`${JSON.stringify({ foo: 'bar' }, null, 2)}\n`);
  });

  it('returns the updated text of an existing JSON file', () => {
    const filepath = getFixture('file.json');

    const written = memFs.extendJSON(filepath, { foo: 'baz' });

    expect(written).toBe(`${JSON.stringify({ foo: 'baz' }, null, 2)}\n`);
  });

  it('extends content of existing JSON file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { b: 2 };

    const writeSpy = vi.spyOn(memFs, 'write');
    vi.spyOn(memFs, 'readJSON').mockReturnValue({ a: 'a', b: 'b' });

    memFs.extendJSON(filepath, contents);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify({ a: 'a', b: 2 }, null, 2)}\n`,
      undefined,
    );
  });

  it('writes to unexisting JSON file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    const writeSpy = vi.spyOn(memFs, 'write');
    memFs.extendJSON(filepath, contents);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify({ foo: 'bar' }, null, 2)}\n`,
      undefined,
    );
  });

  it('stringify with optional arguments (for JSON.stringify)', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    const writeSpy = vi.spyOn(memFs, 'write');
    memFs.extendJSON(filepath, contents, ['\n'], 4);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify(contents, ['\n'], 4)}\n`,
      undefined,
    );
  });
});
