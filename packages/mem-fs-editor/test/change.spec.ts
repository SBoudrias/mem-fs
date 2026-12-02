import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Duplex } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import { create, getChange, type MemFsEditorFile } from '../src/index.ts';
import {
  isFilePending,
  setDeletedFileState,
  setModifiedFileState,
} from '../src/state.ts';
import { getFixture } from './fixtures.ts';

describe('getChange()', () => {
  let output: string;

  beforeEach(() => {
    output = path.join(os.tmpdir(), `mem-fs-editor-change-${String(Math.random())}`);
    fs.mkdirSync(output, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(output, { recursive: true, force: true });
  });

  it('returns undefined for a file with no pending change', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = getFixture('file-a.txt');
    // Loading a file stages nothing.
    memFs.read(file);

    await expect(getChange(memFs.store.get(file))).resolves.toBeUndefined();
  });

  it('returns undefined for a deletion of a path missing from the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // Written, then deleted before committing.
    const written = path.join(output, 'written-then-deleted.txt');
    memFs.write(written, 'pending');
    memFs.delete(written);
    await expect(getChange(memFs.store.get(written))).resolves.toBeUndefined();

    // Loaded with a default (a contents-less store entry), then deleted.
    const defaulted = path.join(output, 'defaulted-then-deleted.txt');
    expect(memFs.read(defaulted, { defaults: 'default' })).toBe('default');
    memFs.delete(defaulted);
    await expect(getChange(memFs.store.get(defaulted))).resolves.toBeUndefined();
  });

  it('resolves an added file', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'added.txt');
    memFs.write(file, 'brand new');

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({
      path: file,
      state: 'added',
      originalContents: null,
      originalStat: null,
      changed: true,
    });
    // The write staged no stat (vinyl defaults it to null).
    expect([change?.contents?.toString(), change?.stat]).toEqual(['brand new', null]);
  });

  it('resolves a modified file', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'modified.txt');
    fs.writeFileSync(file, 'old contents');
    memFs.read(file);
    memFs.write(file, 'new contents');

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({ path: file, state: 'modified', changed: true });
    expect(change?.contents?.toString()).toBe('new contents');
    expect(change?.originalContents?.toString()).toBe('old contents');
    expect([change?.stat, change?.originalStat].map((stat) => typeof stat?.mode)).toEqual(
      ['number', 'number'],
    );
  });

  it('reports an unchanged write as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'unchanged.txt');
    fs.writeFileSync(file, 'same contents');
    // Written without being loaded: the original is resolved from the disk.
    memFs.write(file, 'same contents');

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({ state: 'modified', changed: false });
    expect(change?.originalContents?.toString()).toBe('same contents');
    expect(change?.originalStat).not.toBeNull();
  });

  it('reports a mode-only change as changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'script.sh');
    fs.writeFileSync(file, 'same contents');
    memFs.read(file);

    // Same contents, only the mode changes (making the script executable);
    // only `mode` is read, the rest of the stat is irrelevant here.
    // oxlint-disable-next-line typescript/no-misused-spread
    const executableStat = { ...fs.statSync(file), mode: 0o755 };
    memFs.write(file, 'same contents', { stat: executableStat });

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({ state: 'modified', changed: true });
    expect([change?.stat?.mode, change?.contents?.toString()]).toEqual([
      0o755,
      'same contents',
    ]);
  });

  it('reports a write over the on-disk mode as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'same-mode.txt');
    fs.writeFileSync(file, 'same contents');
    memFs.read(file);

    memFs.write(file, 'same contents', { stat: fs.statSync(file) });

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({ state: 'modified', changed: false });
  });

  it('reports a pending stat with no on-disk mode as changed', async () => {
    // A hand-built file: the caller supplies the captured original.
    const file: MemFsEditorFile = {
      path: path.join(output, 'hand-built.txt'),
      contents: Buffer.from('a'),
      originalContents: Buffer.from('a'),
      originalStat: null,
      stat: { mode: 0o755 },
      state: 'modified',
    };

    const change = await getChange(file);

    expect(change).toMatchObject({ state: 'modified', changed: true });
    expect(change?.originalStat).toBeNull();
  });

  it('resolves the deletion of a file existing on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'deleted.txt');
    fs.writeFileSync(file, 'to delete');
    // Deleted without being loaded first.
    memFs.delete(file);

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({
      path: file,
      state: 'deleted',
      contents: null,
      changed: true,
    });
    expect(change?.originalContents?.toString()).toBe('to delete');
    expect(change?.originalStat).not.toBeNull();
  });

  it('resolves the deletion of a directory existing on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const directory = path.join(output, 'nested');
    fs.mkdirSync(directory, { recursive: true });

    // Loading a directory path puts a contents-less entry in the store.
    const file = memFs.store.get(directory);
    setDeletedFileState(file);

    const change = await getChange(file);

    expect(change).toMatchObject({
      path: directory,
      state: 'deleted',
      // A directory has no contents, but a real stat.
      contents: null,
      originalContents: null,
      changed: true,
    });
    expect(change?.originalStat?.mode).toBeTypeOf('number');
  });

  it('throws for a modified file holding no contents', async () => {
    const file: MemFsEditorFile = {
      path: path.join(output, 'empty.txt'),
      contents: null,
      state: 'modified',
    };

    await expect(getChange(file)).rejects.toThrow(/cannot write an empty file/v);
  });

  it('throws for a modified file pointing to a directory on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = memFs.store.get(output);
    setModifiedFileState(file);

    await expect(getChange(file)).rejects.toThrow(/is not a file/v);
  });

  it('propagates disk errors that are not missing-path errors', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'unreadable.txt');
    memFs.write(file, 'pending');
    const storeFile = memFs.store.get(file);

    // A rejected resolution is never memoized: each call retries the disk.
    const stat = vi.spyOn(fs.promises, 'stat');
    stat.mockRejectedValueOnce('a string error');
    await expect(getChange(storeFile)).rejects.toBe('a string error');

    stat.mockRejectedValueOnce(null);
    await expect(getChange(storeFile)).rejects.toBeNull();

    stat.mockRejectedValueOnce({ message: 'no code' });
    await expect(getChange(storeFile)).rejects.toEqual({ message: 'no code' });

    stat.mockRejectedValueOnce(
      Object.assign(new Error('permission denied'), { code: 'EACCES' }),
    );
    await expect(getChange(storeFile)).rejects.toThrow(/permission denied/v);
  });

  it('memoizes the resolved original on the file, without a sync read', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'memoized.txt');
    fs.writeFileSync(file, 'on disk');
    // Written without being loaded: the original is resolved from the disk.
    memFs.write(file, 'in editor');
    const storeFile = memFs.store.get(file);

    let asyncReads = 0;
    let asyncStats = 0;
    let syncReads = 0;
    let syncStats = 0;
    const { readFile, stat } = fs.promises;
    const { readFileSync, statSync } = fs;
    vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
      asyncReads += 1;
      return readFile(...args);
    });
    vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
      asyncStats += 1;
      return stat(...args);
    });
    vi.spyOn(fs, 'readFileSync').mockImplementation((...args) => {
      syncReads += 1;
      return readFileSync(...args);
    });
    vi.spyOn(fs, 'statSync').mockImplementation((...args) => {
      syncStats += 1;
      return statSync(...args);
    });

    const first = await getChange(storeFile);
    const second = await getChange(storeFile);

    // The second call reads the memoized original, not the disk again.
    expect(second?.originalContents).toEqual(first?.originalContents);
    expect(storeFile.originalContents).toEqual(first?.originalContents);
    expect(storeFile.originalStat).not.toBeNull();
    expect([asyncReads, asyncStats, syncReads, syncStats]).toEqual([1, 1, 0, 0]);
  });

  it('discard() on a modified file brings it back in sync with the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'modified.txt');
    fs.writeFileSync(file, 'disk');
    // Written without being loaded: the original is resolved from disk in getChange().
    memFs.write(file, 'pending1');

    const change = await getChange(memFs.store.get(file));
    expect(change).toMatchObject({ state: 'modified', changed: true });
    change?.discard();

    // The store holds the disk contents again, with no pending state, no
    // commit mark and no captured original left.
    const storeFile = memFs.store.get(file);
    expect([
      storeFile.contents?.toString(),
      storeFile.state,
      storeFile.committed,
      storeFile.originalContents,
      storeFile.originalStat,
    ]).toEqual(['disk', undefined, undefined, undefined, undefined]);
    expect(memFs.read(file)).toBe('disk');
  });

  it('discards a file without persisting it on the next commit()', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'discarded.txt');
    fs.writeFileSync(file, 'disk');
    memFs.write(file, 'pending1');

    const change = await getChange(memFs.store.get(file));
    change?.discard();

    // Nothing is pending anymore, and commit() leaves the disk untouched.
    const pending = [];
    for await (const streamed of memFs.stream()) {
      pending.push(streamed);
    }
    expect(pending).toEqual([]);

    await memFs.commit();
    expect(fs.readFileSync(file, 'utf8')).toBe('disk');

    // A later write starts a fresh modification cycle, capturing the disk
    // contents as its original.
    memFs.write(file, 'pending2');
    const next = await getChange(memFs.store.get(file));

    expect(next).toMatchObject({
      state: 'modified',
      changed: true,
      originalContents: Buffer.from('disk'),
    });
    expect(next?.contents?.toString()).toBe('pending2');
  });

  it('discard() on an added file restores it to an untracked disk path', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'never-written.txt');
    memFs.write(file, 'pending');

    const change = await getChange(memFs.store.get(file));
    expect(change).toMatchObject({ state: 'added', changed: true });
    change?.discard();

    const storeFile = memFs.store.get(file);
    expect([storeFile.contents, storeFile.stat, storeFile.state]).toEqual([
      null,
      null,
      undefined,
    ]);
    expect(memFs.exists(file)).toBe(false);

    // commit() writes nothing.
    await memFs.commit();
    expect(fs.existsSync(file)).toBe(false);

    memFs.write(file, 'later');
    const next = await getChange(memFs.store.get(file));
    expect(next?.state).toBe('added');
  });

  it('discard() on a deleted file restores it from the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'deleted.txt');
    fs.writeFileSync(file, 'on disk');
    memFs.delete(file);

    const change = await getChange(memFs.store.get(file));
    expect(change).toMatchObject({ state: 'deleted', changed: true });
    change?.discard();

    const storeFile = memFs.store.get(file);
    expect([
      storeFile.contents?.toString(),
      storeFile.state,
      storeFile.stat != null,
    ]).toEqual(['on disk', undefined, true]);
    expect(memFs.exists(file)).toBe(true);
    expect(memFs.read(file)).toBe('on disk');

    // commit() does not delete the file.
    await memFs.commit();
    expect(fs.readFileSync(file, 'utf8')).toBe('on disk');
  });

  it('discards unchanged files inside a commit() transform, persisting the changed ones', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const unchanged = path.join(output, 'unchanged.txt');
    const changed = path.join(output, 'changed.txt');
    fs.writeFileSync(unchanged, 'same');
    fs.writeFileSync(changed, 'old');
    // Written without being loaded: both resolve their original from the disk.
    memFs.write(unchanged, 'same');
    memFs.write(changed, 'new');

    const writeFile = vi.spyOn(fs.promises, 'writeFile');

    await memFs.commit(
      Duplex.from(async function* skipUnchanged(source: AsyncIterable<MemFsEditorFile>) {
        for await (const file of source) {
          const change = await getChange(file);
          if (change && !change.changed) {
            // Back in sync with the disk: commit() skips the write.
            change.discard();
          }

          yield file;
        }
      }),
    );

    expect(writeFile).not.toHaveBeenCalledWith(
      unchanged,
      expect.anything(),
      expect.anything(),
    );
    expect(writeFile).toHaveBeenCalledWith(changed, expect.anything(), expect.anything());
    expect([
      fs.readFileSync(unchanged, 'utf8'),
      fs.readFileSync(changed, 'utf8'),
    ]).toEqual(['same', 'new']);
    // The discarded file was not committed, the persisted one was.
    expect([
      memFs.store.get(changed).committed,
      memFs.store.get(unchanged).committed,
    ]).toEqual([true, undefined]);
  });

  it('persists out of order inside a store.pipeline() transform', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const slow = path.join(output, 'slow.txt');
    const fast = path.join(output, 'fast.txt');
    fs.writeFileSync(slow, 'slow original');
    fs.writeFileSync(fast, 'fast original');
    // Written without being loaded: both resolve their original from the disk.
    memFs.write(slow, 'slow pending');
    memFs.write(fast, 'fast pending');

    // Hold the first file's disk read until the second one is persisted: a
    // serial consumer would deadlock here.
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const { readFile } = fs.promises;
    vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) =>
      args[0] === slow ? slowGate.then(() => readFile(...args)) : readFile(...args),
    );

    const persisted: string[] = [];
    const persist = async (file: MemFsEditorFile): Promise<void> => {
      const change = await getChange(file);
      if (change?.state === 'modified' && change.changed) {
        // Persist the change ourselves.
        fs.writeFileSync(change.path, change.contents);
        persisted.push(path.basename(change.path));
        change.markCommitted();
      } else {
        change?.discard();
      }

      if (file.path === fast) {
        releaseSlow();
      }
    };

    await memFs.store.pipeline(
      { filter: isFilePending },
      Duplex.from(async function* concurrentPersist(
        source: AsyncIterable<MemFsEditorFile>,
      ) {
        const files: MemFsEditorFile[] = [];
        for await (const file of source) {
          files.push(file);
        }

        // Both resolve concurrently: the fast file does not wait for the slow
        // one.
        await Promise.all(files.map((file) => persist(file)));

        for (const file of files) {
          yield file;
        }
      }),
    );

    expect(persisted).toEqual(['fast.txt', 'slow.txt']);
    expect([fs.readFileSync(fast, 'utf8'), fs.readFileSync(slow, 'utf8')]).toEqual([
      'fast pending',
      'slow pending',
    ]);

    const storeFast = memFs.store.get(fast);
    const storeSlow = memFs.store.get(slow);
    expect([storeFast.committed, storeSlow.committed]).toEqual([true, true]);
    // Both files were persisted: no pending state and no captured original
    // left behind.
    expect([storeFast.state, storeFast.originalContents]).toEqual([undefined, undefined]);
    expect([isFilePending(storeFast), isFilePending(storeSlow)]).toEqual([false, false]);
  });
});
