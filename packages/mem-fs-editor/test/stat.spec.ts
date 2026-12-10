import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { create, type MemFsEditor, type MemFsEditorFile } from '../src/index.ts';
import { isStatDirectory, isStatFile, statFile, statFileAsync } from '../src/stat.ts';
import { getFixture } from './fixtures.ts';

describe.each(['sync', 'async'] as const)('effective stat (%s)', (mode) => {
  let memFs: MemFsEditor;

  const resolveStat = (
    editor: MemFsEditor,
    filepath: string,
  ): Promise<ReturnType<typeof statFile>> | ReturnType<typeof statFile> =>
    mode === 'sync' ? statFile(editor, filepath) : statFileAsync(editor, filepath);

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns disk stat for an existing file without loading it into the store', async () => {
    const filepath = getFixture('file-a.txt');
    const result = await resolveStat(memFs, filepath);

    expect(isStatFile(result)).toBe(true);
    expect(isStatDirectory(result)).toBe(false);
    expect(memFs.store.existsInMemory(filepath)).toBe(false);
  });

  it('returns disk stat for an existing directory', async () => {
    const dirpath = getFixture('nested');
    const result = await resolveStat(memFs, dirpath);

    expect(isStatDirectory(result)).toBe(true);
    expect(isStatFile(result)).toBe(false);
  });

  it('returns disk stat when the file is loaded in the store but not pending', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.read(filepath);
    const result = await resolveStat(memFs, filepath);

    expect(isStatFile(result)).toBe(true);
    expect(result?.mode).toBe(fs.statSync(filepath).mode);
  });

  it('returns the pending file stat over the disk stat for a mode-changed file', async () => {
    const filepath = getFixture('file-a.txt');
    const stagedStat = fs.statSync(filepath);
    stagedStat.mode = 0o10_0755;
    memFs.write(filepath, 'updated', { stat: stagedStat });

    const result = await resolveStat(memFs, filepath);

    expect(result).toBe(stagedStat);
    expect(result?.mode).toBe(0o10_0755);
  });

  it('returns the pending file stat when a pending file replaces a disk directory', async () => {
    const dirpath = getFixture('nested');
    const fileStat = fs.statSync(getFixture('file-a.txt'));
    memFs.write(dirpath, 'replacing directory', { stat: fileStat });

    const result = await resolveStat(memFs, dirpath);

    expect(result).toBe(fileStat);
    expect(isStatFile(result)).toBe(true);
    expect(isStatDirectory(result)).toBe(false);
  });

  it('returns undefined when a pending file without stat replaces a disk directory', async () => {
    const dirpath = getFixture('nested');
    memFs.write(dirpath, 'replacing directory without stat');

    const result = await resolveStat(memFs, dirpath);

    expect(result).toBeUndefined();
    expect(isStatDirectory(result)).toBe(false);
  });

  it('falls back to disk stat when a pending file without stat modifies an existing disk file', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'updated without stat');

    const result = await resolveStat(memFs, filepath);

    expect(isStatFile(result)).toBe(true);
    expect(result?.mode).toBe(fs.statSync(filepath).mode);
  });

  it('returns undefined for a new pending file without stat', async () => {
    const filepath = path.join(os.tmpdir(), 'mem-fs-stat-new-only', 'new.txt');
    memFs.write(filepath, 'brand new');

    const result = await resolveStat(memFs, filepath);

    expect(result).toBeUndefined();
  });

  it('returns undefined for a pending delete of an existing disk file', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.delete(filepath);

    const result = await resolveStat(memFs, filepath);

    expect(result).toBeUndefined();
  });

  it('returns undefined for a deleted in-memory-only file', async () => {
    const filepath = path.join(os.tmpdir(), 'mem-fs-stat-nonexistent', 'new.txt');
    const fileStat = fs.statSync(getFixture('file-a.txt'));
    memFs.write(filepath, 'content', { stat: fileStat });
    memFs.delete(filepath);

    const result = await resolveStat(memFs, filepath);

    expect(result).toBeUndefined();
  });

  it('returns undefined for an absent path (ENOENT) and a path under a file (ENOTDIR)', async () => {
    const missing = getFixture('does-not-exist-anywhere.txt');
    const underFile = path.join(getFixture('file-a.txt'), 'child.txt');
    const missingStat = await resolveStat(memFs, missing);
    const underFileStat = await resolveStat(memFs, underFile);

    expect(missingStat).toBeUndefined();
    expect(underFileStat).toBeUndefined();
  });

  it('resolves relative paths against the editor cwd', async () => {
    const scoped = create(createMemFs<MemFsEditorFile>(), { cwd: getFixture() });
    const fileStat = await resolveStat(scoped, 'file-a.txt');
    const dirStat = await resolveStat(scoped, 'nested');

    expect(isStatFile(fileStat)).toBe(true);
    expect(isStatDirectory(dirStat)).toBe(true);
  });

  it('returns undefined when disk stat fails with non-ENOENT errors such as EACCES or ENAMETOOLONG', async () => {
    const permissionError = Object.assign(new Error('permission denied'), {
      code: 'EACCES',
    });
    if (mode === 'sync') {
      vi.spyOn(fs, 'statSync').mockImplementationOnce(() => {
        throw permissionError;
      });
    } else {
      vi.spyOn(fsPromises, 'stat').mockRejectedValueOnce(permissionError);
    }

    const result = await resolveStat(memFs, getFixture('file-a.txt'));

    expect(result).toBeUndefined();
  });
});

describe('isStatFile() / isStatDirectory()', () => {
  it('returns false for undefined and mode-only stat objects', () => {
    expect(isStatFile()).toBe(false);
    expect(isStatDirectory()).toBe(false);
    expect(isStatFile({ mode: 0o755 })).toBe(false);
    expect(isStatDirectory({ mode: 0o755 })).toBe(false);
  });
});
