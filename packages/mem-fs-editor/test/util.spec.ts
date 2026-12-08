import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  commonDir,
  getCommonPath,
  globify,
  isBinary,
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
  it('find the common root of /a/b/c, where /a/b/c is an existing directory', () => {
    const filePath = getFixture();

    expect(getCommonPath(filePath)).toBe(filePath);
  });

  it('find the common root of /a/b/c, where /a/b/c is an existing file', () => {
    const filePath = getFixture();

    expect(getCommonPath(path.join(filePath, 'file-a.txt'))).toBe(filePath);
  });

  it('find the common root of /a/b/c, where /a/b/c is a non-existing file', () => {
    const filePath = getFixture();

    expect(getCommonPath(path.join(filePath, 'does-not-exists.txt'))).toBe(filePath);
  });

  it('find the common root of glob /a/b/**', () => {
    expect(getCommonPath('/a/b/**')).toBe('/a/b');
  });

  it('find the common root of glob /a/b*/c', () => {
    expect(getCommonPath('/a/b*/c')).toBe('/a');
  });

  it('find the common root of glob /a/b/*.ext', () => {
    expect(getCommonPath('/a/b/*.ext')).toBe('/a/b');
  });

  it('find the common root of multiple globs', () => {
    expect(getCommonPath(['/a/b/*.ext', '/a/b/c/*.ext', '!**/c/**'])).toBe('/a/b');
  });
});

describe('globify()', () => {
  it('returns path for file path', () => {
    const filePath = getFixture('file-a.txt');

    expect(globify(filePath)).toBe(normalizePath(filePath));
  });

  it('returns pattern matching both files and directory for nonexisting paths', () => {
    const filePath = '/nonexisting.file';

    expect(globify(filePath)).toEqual([
      normalizePath(filePath),
      normalizePath(path.join(filePath, '**')),
    ]);
  });

  it('returns glob for glob path', () => {
    const filePath = getFixture('*.txt');

    expect(globify(filePath)).toBe(normalizePath(filePath));

    const filePath2 = getFixture('file-{a,b}.txt');

    expect(globify(filePath2)).toBe(normalizePath(filePath2));
  });

  it('returns globified path for directory path', () => {
    const filePath = getFixture('nested');

    expect(globify(filePath)).toBe(normalizePath(path.join(filePath, '**')));
  });

  it('throws if target path is neither a file or a directory', () => {
    const stats = fs.statSync(getFixture('file-a.txt'));
    stats.isFile = () => false;
    stats.isDirectory = () => false;
    vi.spyOn(fs, 'statSync').mockReturnValue(stats);

    const filePath = getFixture('file-a.txt');

    expect(() => globify(filePath)).toThrow();
  });
});

describe('isBinary()', () => {
  it('returns false for Dockerfile file', () => {
    expect(isBinary('../Dockerfile')).toBe(false);
  });

  it('returns false for txt file', () => {
    expect(isBinary('../foo.txt')).toBe(false);
  });

  it('returns true for ico file', () => {
    expect(isBinary('../foo.ico')).toBe(true);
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
