import { describe, beforeEach, it, expect } from 'vitest';
import path from 'node:path';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

describe('#delete()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('deletes existing files', () => {
    const filepath = getFixture('file-a.txt');
    memFs.delete(filepath);

    expect(() => {
      memFs.read(filepath);
    }).toThrow();

    const file = memFs.store.get(filepath);

    expect(file.contents).toBeNull();
    expect(file.state).toBe('deleted');
  });

  it('deletes multiple existing files', () => {
    const fileA = getFixture('file-a.txt');
    const fileTpl = getFixture('file-tpl.txt');
    memFs.delete([fileA, fileTpl]);

    expect(memFs.store.get(fileA).state).toBe('deleted');
    expect(memFs.store.get(fileTpl).state).toBe('deleted');
  });

  it('deletes a directory with existing files', () => {
    const dirpath = getFixture('nested');
    const nestedFile = path.join(dirpath, 'file.txt');
    memFs.delete(dirpath);

    const file = memFs.store.get(nestedFile);

    expect(file.contents).toBeNull();
    expect(file.state).toBe('deleted');
  });

  it('deletes new files', () => {
    memFs.write('foo', 'foo');
    memFs.delete('foo');

    const file = memFs.store.get('foo');

    expect(file.contents).toBeNull();
    expect(file.state).toBe('deleted');
  });

  it('deletes new directories', () => {
    memFs.write('/test/bar/foo.txt', 'foo');
    memFs.delete('/test/bar/');

    const file = memFs.store.get('/test/bar/foo.txt');

    expect(file.contents).toBeNull();
    expect(file.state).toBe('deleted');
  });

  it('delete new files if specifying a full path', () => {
    memFs.write('bar', 'bar');
    memFs.delete(path.resolve('bar'));

    const file = memFs.store.get('bar');

    expect(file.contents).toBeNull();
    expect(file.state).toBe('deleted');
  });

  it('excludes files matching negated relative patterns', () => {
    memFs.write('foo/a.txt', 'a');
    memFs.write('foo/keep/b.txt', 'b');
    memFs.delete(['foo/**', '!foo/keep/**']);

    expect(memFs.exists('foo/a.txt')).toBe(false);
    expect(memFs.exists('foo/keep/b.txt')).toBe(true);
  });

  it('excludes files and directories on disk matching negated patterns', () => {
    const fileA = getFixture('file-a.txt');
    const fileTpl = getFixture('file-tpl.txt');
    const nestedFile = getFixture('nested/file.txt');
    memFs.delete([getFixture('**'), `!${fileA}`, `!${getFixture('nested')}`]);

    expect(memFs.exists(fileA)).toBe(true);
    expect(memFs.exists(nestedFile)).toBe(true);
    expect(memFs.exists(fileTpl)).toBe(false);
  });

  it('resolves patterns relative to fromBasePath', () => {
    const fromBasePath = getFixture();
    memFs.write(path.join(fromBasePath, 'file-tpl-new.txt'), 'new');
    // oxlint-disable-next-line typescript/no-deprecated -- fromBasePath stays honored while deprecated
    memFs.delete(['file-tpl*.txt', '!file-tpl.txt'], { fromBasePath });

    expect(memFs.exists(getFixture('file-tpl.txt'))).toBe(true);
    expect(memFs.exists(getFixture('file-tpl-include.txt'))).toBe(false);
    expect(memFs.exists(getFixture('file-tpl-new.txt'))).toBe(false);
  });

  it('throws on the removed globOptions.cwd', () => {
    // `cwd` is no longer typed, as JavaScript callers could still pass it.
    const globOptions = { cwd: getFixture(), dot: false };

    expect(() => {
      memFs.delete('*.txt', { globOptions });
    }).toThrow('`globOptions.cwd` was removed, pass `fromBasePath` instead');
  });

  it('accepts the relative option without changing the deletion', () => {
    const fromBasePath = getFixture();
    memFs.write(path.join(fromBasePath, 'file-tpl-new.txt'), 'new');
    // oxlint-disable-next-line typescript/no-deprecated -- fromBasePath stays honored while deprecated
    memFs.delete(['file-tpl*.txt', '!file-tpl.txt'], { fromBasePath, relative: true });

    expect(memFs.exists(getFixture('file-tpl.txt'))).toBe(true);
    expect(memFs.exists(getFixture('file-tpl-include.txt'))).toBe(false);
    expect(memFs.exists(getFixture('file-tpl-new.txt'))).toBe(false);
  });
});
