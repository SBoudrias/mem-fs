import { mkdtemp, rm } from 'node:fs/promises';
import { describe, beforeEach, afterEach, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';

describe('#dump()', () => {
  let testDir: string;
  let memFs: MemFsEditor;
  // The dumped paths, sorted: the store order is not what these tests check.
  const dumpKeys = (cwd: string, pattern: string): string[] =>
    Object.keys(memFs.dump(path.join(testDir, cwd), pattern)).toSorted();

  beforeEach(async () => {
    const subdir = 'foo';

    testDir = await mkdtemp(path.join(os.tmpdir(), 'mem-fs-editor-test-'));
    memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write(path.join(testDir, subdir, 'committed'), 'committed');
    memFs.write(path.join(testDir, subdir, 'committed-delete'), 'committed-delete');
    memFs.write(path.join(testDir, subdir, 'committed-changed'), 'orig');
    memFs.write(path.join(testDir, subdir, 'committed-delete-changed'), 'orig');
    await memFs.commit();

    memFs.delete(path.join(testDir, subdir, 'committed-delete'));
    await memFs.commit();

    memFs.write(path.join(testDir, subdir, 'committed-changed'), 'committed-changed');
    memFs.write(path.join(testDir, subdir, 'not-committed'), 'not-committed');
    memFs.write(
      path.join(testDir, subdir, 'not-committed-delete'),
      'not-committed-delete',
    );

    memFs.delete(path.join(testDir, subdir, 'committed-delete-changed'));
    memFs.delete(path.join(testDir, subdir, 'not-committed-delete'));
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it('should match snapshot', () => {
    expect(memFs.dump(testDir)).toMatchInlineSnapshot(`
      {
        "foo/committed": {
          "contents": "committed",
          "stateCleared": "modified",
        },
        "foo/committed-changed": {
          "contents": "committed-changed",
          "state": "modified",
          "stateCleared": "modified",
        },
        "foo/committed-delete": {
          "contents": null,
          "stateCleared": "deleted",
        },
        "foo/committed-delete-changed": {
          "contents": null,
          "state": "deleted",
          "stateCleared": "modified",
        },
        "foo/not-committed": {
          "contents": "not-committed",
          "state": "modified",
        },
        "foo/not-committed-delete": {
          "contents": null,
          "state": "deleted",
        },
      }
    `);
  });

  describe('with custom filter', () => {
    it('should match snapshot', () => {
      expect(memFs.dump(testDir, (file) => file.path.endsWith('not-committed')))
        .toMatchInlineSnapshot(`
        {
          "foo/not-committed": {
            "contents": "not-committed",
            "state": "modified",
          },
        }
      `);
    });
  });

  describe('with a relative pattern', () => {
    it('matches the paths relative to cwd, like the keys of the dump', () => {
      expect(dumpKeys('.', 'foo/*committed')).toEqual([
        'foo/committed',
        'foo/not-committed',
      ]);
      expect(dumpKeys('foo', '*committed')).toEqual(['committed', 'not-committed']);
    });

    it('does not match a path outside cwd with **', () => {
      expect(dumpKeys('bar', '**/*committed')).toEqual([]);
      expect(dumpKeys('bar', '../foo/*committed')).toEqual([
        '../foo/committed',
        '../foo/not-committed',
      ]);
    });

    it('matches negated relative patterns against cwd, including files outside cwd', () => {
      expect(dumpKeys('.', '!foo/not-*')).toEqual([
        'foo/committed',
        'foo/committed-changed',
        'foo/committed-delete',
        'foo/committed-delete-changed',
      ]);
      expect(dumpKeys('bar', '!foo/*')).toEqual([
        '../foo/committed',
        '../foo/committed-changed',
        '../foo/committed-delete',
        '../foo/committed-delete-changed',
        '../foo/not-committed',
        '../foo/not-committed-delete',
      ]);
    });
  });

  describe('with an absolute pattern', () => {
    it('matches the absolute paths', () => {
      const pattern = path.join(testDir, 'foo/not-*');

      expect(dumpKeys('foo', pattern)).toEqual(['not-committed', 'not-committed-delete']);
      expect(dumpKeys('foo', `!${pattern}`)).toEqual([
        'committed',
        'committed-changed',
        'committed-delete',
        'committed-delete-changed',
      ]);
    });
  });

  describe('with a glob pattern', () => {
    it('should return files that matches the pattern and have state or stateCleared', () => {
      expect(memFs.dump(testDir, '**/*committed')).toMatchInlineSnapshot(`
        {
          "foo/committed": {
            "contents": "committed",
            "stateCleared": "modified",
          },
          "foo/not-committed": {
            "contents": "not-committed",
            "state": "modified",
          },
        }
      `);
    });
  });
});
