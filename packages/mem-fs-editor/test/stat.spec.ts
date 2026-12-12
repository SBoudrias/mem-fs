import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { create, type MemFsEditor, type MemFsEditorFile } from '../src/index.ts';
import { getFixture } from './fixtures.ts';

describe.each(['stat', 'statAsync'] as const)('#%s()', (method) => {
  let memFs: MemFsEditor;

  const resolveStat = (
    editor: MemFsEditor,
    filepath: string,
    options?: { uncommitted?: boolean },
  ): Promise<fs.Stats | undefined> | fs.Stats | undefined =>
    editor[method](filepath, options);

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns disk fs.Stats for an existing file without loading it into the store', async () => {
    const filepath = getFixture('file-a.txt');
    const result = await resolveStat(memFs, filepath);

    expect(result).toBeInstanceOf(fs.Stats);
    expect(result?.isFile()).toBe(true);
    expect(result?.isDirectory()).toBe(false);
    expect(memFs.store.existsInMemory(filepath)).toBe(false);
  });

  it('returns disk fs.Stats for an existing directory', async () => {
    const dirpath = getFixture('nested');
    const result = await resolveStat(memFs, dirpath);

    expect(result).toBeInstanceOf(fs.Stats);
    expect(result?.isDirectory()).toBe(true);
    expect(result?.isFile()).toBe(false);
  });

  it('returns disk fs.Stats when the file is loaded in the store but not pending', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.read(filepath);
    const result = await resolveStat(memFs, filepath);

    expect(result).toBeInstanceOf(fs.Stats);
    expect(result?.isFile()).toBe(true);
    expect(result?.mode).toBe(fs.statSync(filepath).mode);
  });

  it('returns the pending file fs.Stats over the disk stat for a mode-changed file', async () => {
    const filepath = getFixture('file-a.txt');
    const stagedStat = fs.statSync(filepath);
    stagedStat.mode = 0o10_0755;
    memFs.write(filepath, 'updated', { stat: stagedStat });

    const statSpy =
      method === 'stat' ? vi.spyOn(fs, 'statSync') : vi.spyOn(fsPromises, 'stat');
    const result = await resolveStat(memFs, filepath);

    expect(result).toBe(stagedStat);
    expect(result?.mode).toBe(0o10_0755);
    expect(statSpy).not.toHaveBeenCalled();
  });

  it('upgrades a mode-only pending stat to a standard fs.Stats and caches it on file.stat', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.store.add({
      path: filepath,
      contents: Buffer.from('hello'),
      state: 'modified',
      stat: { mode: 0o755 },
    });

    const first = await resolveStat(memFs, filepath);
    const second = await resolveStat(memFs, filepath);

    expect(first).toBeInstanceOf(fs.Stats);
    expect(first?.isFile()).toBe(true);
    expect(first).toMatchObject({ mode: fs.constants.S_IFREG | 0o755, size: 5 });
    expect(second).toBe(first);
    expect(memFs.store.get(filepath).stat).toBe(first);
  });

  it('preserves file-type bits and handles null contents when upgrading a mode-only pending stat', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.store.add({
      path: filepath,
      contents: null,
      state: 'modified',
      stat: { mode: fs.constants.S_IFREG | 0o600 },
    });

    const result = await resolveStat(memFs, filepath);

    expect(result).toBeInstanceOf(fs.Stats);
    expect(result?.isFile()).toBe(true);
    expect(result?.mode).toBe(fs.constants.S_IFREG | 0o600);
    expect(result?.size).toBe(0);
  });

  it('returns the pending file stat when a pending file replaces a disk directory', async () => {
    const dirpath = getFixture('nested');
    const fileStat = fs.statSync(getFixture('file-a.txt'));
    memFs.write(dirpath, 'replacing directory', { stat: fileStat });

    const result = await resolveStat(memFs, dirpath);

    expect(result).toBe(fileStat);
    expect(result?.isFile()).toBe(true);
    expect(result?.isDirectory()).toBe(false);
  });

  it('returns undefined when a pending file without stat replaces a disk directory', async () => {
    const dirpath = getFixture('nested');
    memFs.write(dirpath, 'replacing directory without stat');

    const result = await resolveStat(memFs, dirpath);

    expect(result).toBeUndefined();
    expect(memFs.store.get(dirpath).stat).toBeNull();
  });

  it('falls back to disk fs.Stats and caches it on file.stat when modifying an existing disk file without stat', async () => {
    const filepath = getFixture('file-a.txt');
    const expectedMode = fs.statSync(filepath).mode;
    memFs.write(filepath, 'updated without stat');

    const statSpy =
      method === 'stat' ? vi.spyOn(fs, 'statSync') : vi.spyOn(fsPromises, 'stat');

    const first = await resolveStat(memFs, filepath);
    const second = await resolveStat(memFs, filepath);

    expect(first).toBeInstanceOf(fs.Stats);
    expect(first?.mode).toBe(expectedMode);
    expect(second).toBe(first);
    expect(memFs.store.get(filepath).stat).toBe(first);
    expect(statSpy).toHaveBeenCalledOnce();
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

  it('reads on-disk fs.Stats directly when uncommitted is false without touching file.stat', async () => {
    const filepath = getFixture('file-a.txt');
    const dirpath = getFixture('nested');
    const diskFileMode = fs.statSync(filepath).mode;

    memFs.delete(filepath);
    memFs.write(dirpath, 'replacing directory');

    const deletedOnDisk = await resolveStat(memFs, filepath, { uncommitted: false });
    const dirOnDisk = await resolveStat(memFs, dirpath, { uncommitted: false });
    const missingOnDisk = await resolveStat(memFs, getFixture('does-not-exist.txt'), {
      uncommitted: false,
    });

    expect(deletedOnDisk?.mode).toBe(diskFileMode);
    expect(dirOnDisk?.isDirectory()).toBe(true);
    expect(memFs.store.get(dirpath).stat).toBeNull();
    expect(missingOnDisk).toBeUndefined();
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

    expect(fileStat?.isFile()).toBe(true);
    expect(dirStat?.isDirectory()).toBe(true);
  });

  it('returns undefined when disk stat fails with non-ENOENT errors such as EACCES or ENAMETOOLONG', async () => {
    const permissionError = Object.assign(new Error('permission denied'), {
      code: 'EACCES',
    });
    if (method === 'stat') {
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
