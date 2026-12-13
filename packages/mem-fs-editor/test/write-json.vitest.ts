import { describe, beforeEach, it, expect, vi } from 'vitest';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

describe('#writeJSON()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('stringify with optional arguments (for JSON.stringify)', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    const writeSpy = vi.spyOn(memFs, 'write');
    memFs.writeJSON(filepath, contents, null, 2);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify(contents, null, 2)}\n`,
      undefined,
    );
  });

  it('defaults indentation to 2 if stringify argument is not provided', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    const writeSpy = vi.spyOn(memFs, 'write');
    memFs.writeJSON(filepath, contents);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify(contents, null, 2)}\n`,
      undefined,
    );
  });

  it('stringifies with a replacer function', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar', secret: true };
    const writeSpy = vi.spyOn(memFs, 'write');

    memFs.writeJSON(
      filepath,
      contents,
      (key: string, value: unknown): unknown => (key === 'secret' ? undefined : value),
      2,
    );

    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify(
        contents,
        (key: string, value: unknown): unknown => (key === 'secret' ? undefined : value),
        2,
      )}\n`,
      undefined,
    );
  });

  it('write json object to a new file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    memFs.writeJSON(filepath, contents);

    expect(memFs.read(filepath)).toBe(`${JSON.stringify(contents, null, 2)}\n`);
  });

  it('write json object to an existing file', () => {
    const filepath = getFixture('file.json');
    const contents = { bar: 'foo' };
    memFs.writeJSON(filepath, contents);

    expect(memFs.read(filepath)).toBe(`${JSON.stringify(contents, null, 2)}\n`);
  });

  it('calls write() with stringified JSON object', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = { foo: 'bar' };
    const writeSpy = vi.spyOn(memFs, 'write');
    memFs.writeJSON(filepath, contents);

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      filepath,
      `${JSON.stringify(contents, null, 2)}\n`,
      undefined,
    );
  });
});
