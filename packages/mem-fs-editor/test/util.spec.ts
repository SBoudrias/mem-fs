import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { setFileState } from 'mem-fs/state';
import { create, type MemFsEditor, type MemFsEditorFile } from '../src/index.ts';
import {
  commonDir,
  getCommonPath,
  globify,
  matchPatterns,
  normalizePath,
} from '../src/util.ts';
import { getFixture } from './fixtures.ts';

describe('normalizePath()', () => {
  it('handles root and single-character paths', () => {
    expect(normalizePath('')).toBe('');
    expect(normalizePath('a')).toBe('a');
    expect(normalizePath('.')).toBe('.');
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('\\')).toBe('/');
  });

  it('converts backslashes, collapses repeats, and strips trailing slashes', () => {
    expect(normalizePath('/a/b/c/')).toBe('/a/b/c');
    expect(normalizePath('\\foo\\bar\\baz\\')).toBe('/foo/bar/baz');
    expect(normalizePath('./foo//bar///baz/')).toBe('./foo/bar/baz');
    expect(normalizePath('foo\\bar\\')).toBe('foo/bar');
    expect(normalizePath('///')).toBe('');
  });

  it('normalizes Windows drive-letter paths', () => {
    expect(normalizePath('C:\\foo\\bar\\')).toBe('C:/foo/bar');
    expect(normalizePath('C:\\')).toBe('C:');
    expect(normalizePath('C:/foo/bar/')).toBe('C:/foo/bar');
  });

  it('preserves double leading slash for win32 namespace prefixes', () => {
    expect(normalizePath(String.raw`\\?\C:\foo\bar\\`)).toBe('//?/C:/foo/bar');
    expect(normalizePath(String.raw`\\?\UNC\Server01\user\docs\Letter.txt`)).toBe(
      '//?/UNC/Server01/user/docs/Letter.txt',
    );
    expect(normalizePath(String.raw`\\.\CdRomX`)).toBe('//./CdRomX');
    expect(normalizePath(String.raw`\\.\COM1\\`)).toBe('//./COM1');
  });

  it('does not treat short or non-namespace UNC paths as win32 namespaces', () => {
    expect(normalizePath('\\\\?\\')).toBe('/?');
    expect(normalizePath('\\\\.\\')).toBe('/.');
    expect(normalizePath(String.raw`\\.foo\bar`)).toBe('/.foo/bar');
    expect(normalizePath(String.raw`\\server\share\file.txt`)).toBe(
      '/server/share/file.txt',
    );
    expect(normalizePath('//server/share/file.txt')).toBe('/server/share/file.txt');
  });
});

describe('commonDir()', () => {
  it('returns root for empty input', () => {
    expect(commonDir([])).toBe('/');
  });

  it('finds the common directory for POSIX paths', () => {
    expect(commonDir(['/a/b/c', '/a/b', '/a/b/c/d/e'])).toBe('/a/b');
    expect(commonDir(['/foo', '//foo/bar', '/foo//bar/baz'])).toBe('/foo');
    expect(commonDir(['/x/y/z/w', '/xy/z', '/x/y/z'])).toBe('/');
    expect(commonDir(['/a/b'])).toBe('/a/b');
    expect(commonDir(['/'])).toBe('/');
  });

  it('finds the common directory for Windows paths', () => {
    expect(
      commonDir([String.raw`X:\foo`, String.raw`X:\\foo\bar`, 'X://foo/bar/baz']),
    ).toBe('X:/foo');
    expect(
      commonDir([String.raw`X:\a\b\c`, String.raw`X:\a\b`, String.raw`X:\a\b\c\d\e`]),
    ).toBe('X:/a/b');
    expect(commonDir([String.raw`X:\a`, String.raw`X:\b`])).toBe('/');
    expect(commonDir([String.raw`X:\a`, String.raw`Y:\a`])).toBe('/');
    expect(
      commonDir([String.raw`X:\x\y\z\w`, String.raw`\\xy\z`, String.raw`\x\y\z`]),
    ).toBe('/');
  });

  it('throws on relative path without a basedir', () => {
    expect(() => commonDir(['/x/y/z/w', 'qrs', '/x/y/z'])).toThrow(
      'relative path without a basedir',
    );
  });
});

describe('getCommonPath()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('find the common root of /a/b/c, where /a/b/c is an existing directory', () => {
    const filePath = getFixture();

    expect(getCommonPath(memFs, filePath)).toBe(filePath);
  });

  it('find the common root of /a/b/c, where /a/b/c is an existing file', () => {
    const filePath = getFixture();

    expect(getCommonPath(memFs, path.join(filePath, 'file-a.txt'))).toBe(filePath);
  });

  it('find the common root of /a/b/c, where /a/b/c is a non-existing file', () => {
    const filePath = getFixture();

    expect(getCommonPath(memFs, path.join(filePath, 'does-not-exists.txt'))).toBe(
      filePath,
    );
  });

  it('find the common root of glob /a/b/**', () => {
    expect(getCommonPath(memFs, '/a/b/**')).toBe('/a/b');
  });

  it('find the common root of glob /a/b*/c', () => {
    expect(getCommonPath(memFs, '/a/b*/c')).toBe('/a');
  });

  it('find the common root of glob /a/b/*.ext', () => {
    expect(getCommonPath(memFs, '/a/b/*.ext')).toBe('/a/b');
  });

  it('find the common root of multiple globs', () => {
    expect(getCommonPath(memFs, ['/a/b/*.ext', '/a/b/c/*.ext', '!**/c/**'])).toBe('/a/b');
  });

  it('returns the parent directory when a pending file replaces a disk directory', () => {
    const dirPath = getFixture('nested');
    memFs.write(dirPath, 'now a file');

    expect(getCommonPath(memFs, dirPath)).toBe(path.dirname(dirPath));
  });

  it('returns the parent directory when a disk directory has a pending delete', () => {
    const dirPath = getFixture('nested');
    const dirFile = memFs.store.get(dirPath);
    setFileState(dirFile, 'deleted');
    memFs.store.add(dirFile);

    expect(getCommonPath(memFs, dirPath)).toBe(path.dirname(dirPath));
  });
});

describe('globify()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns path for file path', () => {
    const filePath = getFixture('file-a.txt');

    expect(globify(memFs, filePath)).toBe(normalizePath(filePath));
  });

  it('returns pattern matching both files and directory for nonexisting paths', () => {
    const filePath = '/nonexisting.file';

    expect(globify(memFs, filePath)).toEqual([
      normalizePath(filePath),
      normalizePath(path.join(filePath, '**')),
    ]);
  });

  it('returns glob for glob path', () => {
    const filePath = getFixture('*.txt');

    expect(globify(memFs, filePath)).toBe(normalizePath(filePath));

    const filePath2 = getFixture('file-{a,b}.txt');

    expect(globify(memFs, filePath2)).toBe(normalizePath(filePath2));
  });

  it('returns globified path for directory path', () => {
    const filePath = getFixture('nested');

    expect(globify(memFs, filePath)).toBe(normalizePath(path.join(filePath, '**')));
  });

  it('returns path for a disk directory replaced by a pending file with a file stat', () => {
    const dirPath = getFixture('nested');
    const fileStat = fs.statSync(getFixture('file-a.txt'));
    memFs.write(dirPath, 'replacing directory', { stat: fileStat });

    expect(globify(memFs, dirPath)).toBe(normalizePath(dirPath));
  });

  it('returns ambiguous patterns for a pending file with a mode-only stat', () => {
    const filePath = getFixture('file-a.txt');
    memFs.store.add({
      path: filePath,
      contents: Buffer.from('content'),
      state: 'modified',
      stat: { mode: 0o755 },
    });

    expect(globify(memFs, filePath)).toEqual([
      normalizePath(filePath),
      normalizePath(path.join(filePath, '**')),
    ]);
  });

  it('returns ambiguous patterns when a disk file has a pending delete', () => {
    const filePath = getFixture('file-a.txt');
    memFs.delete(filePath);

    expect(globify(memFs, filePath)).toEqual([
      normalizePath(filePath),
      normalizePath(path.join(filePath, '**')),
    ]);
  });

  it('throws if target path is neither a file or a directory', () => {
    const stats = fs.statSync(getFixture('file-a.txt'));
    stats.isFile = () => false;
    stats.isDirectory = () => false;
    vi.spyOn(fs, 'statSync').mockReturnValue(stats);

    const filePath = getFixture('file-a.txt');

    expect(() => globify(memFs, filePath)).toThrow();
  });
});

describe('matchPatterns()', () => {
  const paths = ['/a/b.txt', '/a/c.txt', '/a/d.js', '/a/.e.txt'];

  it('keeps the paths matching a pattern', () => {
    expect(matchPatterns(paths, '/a/*.txt')).toEqual(['/a/b.txt', '/a/c.txt']);
  });

  it('keeps the paths matching any of the patterns', () => {
    expect(matchPatterns(paths, ['/a/b.*', '/a/*.js'])).toEqual(['/a/b.txt', '/a/d.js']);
  });

  it('removes the paths matching a later negated pattern', () => {
    expect(matchPatterns(paths, ['/a/*', '!/a/c.txt'])).toEqual(['/a/b.txt', '/a/d.js']);
  });

  it('removes the paths matching a negated pattern, whatever its order', () => {
    expect(matchPatterns(paths, ['/a/*', '!/a/*.txt', '/a/c.txt'])).toEqual(['/a/d.js']);
  });

  it('keeps nothing with only negated patterns', () => {
    expect(matchPatterns(paths, ['!/a/c.txt'])).toEqual([]);
  });

  it('passes the options to picomatch', () => {
    expect(matchPatterns(paths, '/a/*.txt', { dot: true })).toEqual([
      '/a/b.txt',
      '/a/c.txt',
      '/a/.e.txt',
    ]);
  });
});
