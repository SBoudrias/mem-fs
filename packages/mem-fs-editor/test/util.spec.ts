import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getCommonPath, globify, isBinary, matchPatterns } from '../src/util.ts';
import normalize from 'normalize-path';
import { getFixture } from './fixtures.ts';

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
    expect(globify(filePath)).toBe(normalize(filePath));
  });

  it('returns pattern matching both files and directory for nonexisting paths', () => {
    const filePath = '/nonexisting.file';
    expect(globify(filePath)).toEqual([
      normalize(filePath),
      normalize(path.join(filePath, '**')),
    ]);
  });

  it('returns glob for glob path', () => {
    const filePath = getFixture('*.txt');
    expect(globify(filePath)).toBe(normalize(filePath));

    const filePath2 = getFixture('file-{a,b}.txt');
    expect(globify(filePath2)).toBe(normalize(filePath2));
  });

  it('returns globified path for directory path', () => {
    const filePath = getFixture('nested');
    expect(globify(filePath)).toBe(normalize(path.join(filePath, '**')));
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

  it('keeps the paths matching a pattern after a negated one', () => {
    expect(matchPatterns(paths, ['/a/*', '!/a/*.txt', '/a/c.txt'])).toEqual([
      '/a/c.txt',
      '/a/d.js',
    ]);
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
