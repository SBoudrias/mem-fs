import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Duplex } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import File from 'vinyl';
import { create, getChange, type MemFsEditorFile } from '../src/index.ts';
import { clearFileState, isFilePending, markCommitted, setFileState } from 'mem-fs/state';
import { getFixture } from './fixtures.ts';

function isDirectoryStat(stat: MemFsEditorFile['stat'] | fs.Stats): boolean {
  return stat != null && 'isDirectory' in stat && stat.isDirectory();
}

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
      original: undefined,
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
    // The original is a plain baseline object (never a vinyl File), shared with the store file.
    expect(File.isVinyl(change?.original)).toBe(false);
    expect(change?.original).toBe(memFs.store.get(file).original);
    expect([
      change?.contents?.toString(),
      change?.original?.contents?.toString(),
      change?.original?.path,
      typeof change?.stat?.mode,
      typeof change?.original?.stat?.mode,
    ]).toEqual(['new contents', 'old contents', file, 'number', 'number']);
  });

  it('reports an unchanged write as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'unchanged.txt');
    fs.writeFileSync(file, 'same contents');
    // A write stages no baseline: the original is resolved lazily from disk.
    memFs.write(file, 'same contents');

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({ state: 'modified', changed: false });
    expect(change?.original?.contents?.toString()).toBe('same contents');
    expect(change?.original?.stat).not.toBeNull();
  });

  it('reports a mode-only change as changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'script.sh');
    fs.writeFileSync(file, 'same contents');
    memFs.read(file);

    // Same contents, only the mode changes (making the script executable).
    const executableStat = fs.statSync(file);
    executableStat.mode = 0o755;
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
    // A hand-built file: the caller supplies the on-disk original directly.
    // A bare vinyl File defaults `stat` to null.
    const file: MemFsEditorFile = {
      path: path.join(output, 'hand-built.txt'),
      contents: Buffer.from('a'),
      original: new File({
        path: path.join(output, 'hand-built.txt'),
        contents: Buffer.from('a'),
      }),
      stat: { mode: 0o755 },
      state: 'modified',
    };

    const change = await getChange(file);

    expect(change).toMatchObject({ state: 'modified', changed: true });
    expect(change?.original?.stat).toBeNull();
  });

  it('resolves the deletion of a file existing on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'deleted.txt');
    fs.writeFileSync(file, 'to delete');
    // The original is resolved lazily from disk, when the change is inspected.
    memFs.delete(file);

    const change = await getChange(memFs.store.get(file));

    expect(change).toMatchObject({
      path: file,
      state: 'deleted',
      contents: null,
      changed: true,
    });
    expect(change?.original?.contents?.toString()).toBe('to delete');
    expect(change?.original?.stat).not.toBeNull();
    expect(change?.original).toBe(memFs.store.get(file).original);
  });

  it('resolves the deletion of a directory existing on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const directory = path.join(output, 'nested');
    fs.mkdirSync(directory, { recursive: true });

    // Loading a directory path puts a contents-less entry in the store.
    const file = memFs.store.get(directory);
    setFileState(file, 'deleted');

    const change = await getChange(file);

    expect(change).toMatchObject({
      path: directory,
      state: 'deleted',
      // A directory has no contents, but a real stat.
      contents: null,
      changed: true,
    });
    expect(change?.original?.contents).toBeNull();
    expect(change?.original?.stat?.mode).toBeTypeOf('number');
    expect(isDirectoryStat(change?.original?.stat)).toBe(true);
  });

  it('throws for a modified file holding null contents', async () => {
    const file: MemFsEditorFile = {
      path: path.join(output, 'null-contents.txt'),
      contents: null,
      state: 'modified',
    };

    await expect(getChange(file)).rejects.toThrow(
      `mem-fs-editor: cannot write ${file.path} with null contents`,
    );
  });

  it('throws an EISDIR error for a modified file pointing to a directory', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const storeFile = memFs.store.get(output);
    setFileState(storeFile, 'modified');

    const error: unknown = await getChange(storeFile).catch((error_: unknown) => error_);

    expect(error).toMatchObject({
      message: `${output} is a directory`,
      code: 'EISDIR',
      path: output,
    });
    // The resolved original is kept on the file, so callers can inspect what
    // was on the disk: here a contents-less directory stat.
    expect(isDirectoryStat(storeFile.original?.stat)).toBe(true);
    expect(storeFile.original?.contents).toBeNull();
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
    // The original is resolved lazily from disk, when the change is inspected.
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
    expect(second?.original).toBe(first?.original);
    expect(storeFile.original).toBe(first?.original);
    expect(storeFile.original?.stat).not.toBeNull();
    expect([asyncReads, asyncStats, syncReads, syncStats]).toEqual([1, 1, 0, 0]);
  });

  it('discard() on a modified file brings it back in sync with the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'modified.txt');
    fs.writeFileSync(file, 'disk');
    // The original is resolved lazily from disk, when the change is inspected.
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
      storeFile.original,
    ]).toEqual(['disk', undefined, undefined, undefined]);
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
    const pending: string[] = [];
    await memFs.processChanges((entry) => {
      pending.push(entry.path);
      return 'pending';
    });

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
    });
    expect(next?.original?.contents?.toString()).toBe('disk');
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
    // Both resolve their original lazily from disk, when inspected.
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
    // Both resolve their original lazily from disk, when inspected.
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
    // Both files were persisted: no pending state and no resolved original
    // left behind.
    expect([storeFast.state, storeFast.original]).toEqual([undefined, undefined]);
    expect([isFilePending(storeFast), isFilePending(storeSlow)]).toEqual([false, false]);
  });

  describe('snapshot guard', () => {
    it('change.markCommitted() applies once and reports the second call as a no-op', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'guard-commit.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      const change = await getChange(storeFile);
      const first = change?.markCommitted();
      // The second call finds a file with no pending state left.
      const second = change?.markCommitted();

      expect([first, second]).toEqual([true, false]);
      expect([storeFile.committed, storeFile.stateCleared]).toEqual([true, 'modified']);
    });

    it('change.discard() applies once and reports the second call as a no-op', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'guard-discard.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      const change = await getChange(storeFile);
      const first = change?.discard();
      const second = change?.discard();

      expect([first, second]).toEqual([true, false]);
      expect([storeFile.committed, storeFile.contents?.toString()]).toEqual([
        undefined,
        'on disk',
      ]);
    });

    it('change.markCommitted() refuses a file written again after getChange()', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'stale-commit.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'first');
      const storeFile = memFs.store.get(file);

      const change = await getChange(storeFile);
      memFs.write(file, 'second');

      const applied = change?.markCommitted();

      // The newer write stays pending and intact in memory.
      expect([applied, storeFile.state, storeFile.contents?.toString()]).toEqual([
        false,
        'modified',
        'second',
      ]);
      expect([storeFile.committed, storeFile.stateCleared]).toEqual([
        undefined,
        undefined,
      ]);
    });

    it('change.discard() refuses a file written again after getChange()', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'stale-discard.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'first');
      const storeFile = memFs.store.get(file);

      const change = await getChange(storeFile);
      memFs.write(file, 'second');

      const applied = change?.discard();

      expect([applied, storeFile.state, storeFile.contents?.toString()]).toEqual([
        false,
        'modified',
        'second',
      ]);
    });

    it('change.discard() refuses a file whose contents were replaced directly', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'edited-directly.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'first');
      const storeFile = memFs.store.get(file);

      const change = await getChange(storeFile);
      // A transform replacing file.contents directly (e.g. a conflicter edit).
      storeFile.contents = Buffer.from('edited directly');

      const applied = change?.discard();

      expect([applied, storeFile.contents.toString()]).toEqual([
        false,
        'edited directly',
      ]);
    });

    it('markCommitted() sets stateCleared, discard() does not, and neither emits a store change', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const committedPath = path.join(output, 'event-commit.txt');
      const discardedPath = path.join(output, 'event-discard.txt');
      fs.writeFileSync(committedPath, 'on disk');
      fs.writeFileSync(discardedPath, 'on disk');
      memFs.write(committedPath, 'pending');
      memFs.write(discardedPath, 'pending');

      const events: string[] = [];
      memFs.store.on('change', (changedPath: string) => {
        events.push(changedPath);
      });

      const committed = await getChange(memFs.store.get(committedPath));
      const discarded = await getChange(memFs.store.get(discardedPath));
      const committedApplied = committed?.markCommitted();
      const discardedApplied = discarded?.discard();

      const committedFile = memFs.store.get(committedPath);
      const discardedFile = memFs.store.get(discardedPath);

      expect([
        committedApplied,
        committedFile.committed,
        committedFile.stateCleared,
      ]).toEqual([true, true, 'modified']);
      expect([
        discardedApplied,
        discardedFile.committed,
        discardedFile.stateCleared,
        discardedFile.contents?.toString(),
      ]).toEqual([true, undefined, undefined, 'on disk']);
      expect(events).toEqual([]);
    });

    it('returns undefined when the pending state is cleared while the disk read is in flight', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'cleared-mid-flight.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      // Another consumer clears the pending state while the disk read is in
      // flight: the snapshot would be stale, so nothing is returned.
      const { readFile } = fs.promises;
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        if (args[0] === file) {
          clearFileState(storeFile);
        }

        return readFile(...args);
      });

      await expect(getChange(storeFile)).resolves.toBeUndefined();
      // A cleared file is not left with a stale original attached.
      expect(storeFile.original).toBeUndefined();
    });

    it('deduplicates concurrent getChange() calls for the same file', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'concurrent.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'in editor');
      const storeFile = memFs.store.get(file);

      let asyncStats = 0;
      let asyncReads = 0;
      const { readFile, stat } = fs.promises;
      vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
        asyncStats += 1;
        return stat(...args);
      });
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        asyncReads += 1;
        return readFile(...args);
      });

      const [first, second] = await Promise.all([
        getChange(storeFile),
        getChange(storeFile),
      ]);

      // Both calls share the one in-flight load.
      expect([asyncStats, asyncReads]).toEqual([1, 1]);
      expect(second?.original).toBe(first?.original);
      expect([second?.original?.contents?.toString(), second?.changed]).toEqual([
        'on disk',
        true,
      ]);
    });
  });

  describe('clearFileState() without a commit', () => {
    it('re-resolves the original from the disk on the next write', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'skipped.txt');
      fs.writeFileSync(file, 'disk');
      memFs.write(file, 'generated');
      const storeFile = memFs.store.get(file);

      // A consumer skips the staged change without persisting it.
      clearFileState(storeFile);
      memFs.write(file, 'generated2');

      // The unwritten in-memory contents are not used as the original.
      const change = await getChange(storeFile);

      expect(change).toMatchObject({ state: 'modified', changed: true });
      expect(change?.original?.contents?.toString()).toBe('disk');

      // Writing the disk contents back is a no-op.
      memFs.write(file, 'disk');
      const next = await getChange(storeFile);

      expect(next).toMatchObject({ state: 'modified', changed: false });
    });

    it('re-resolves from the committed baseline on the next cycle', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'cycle.txt');
      fs.writeFileSync(file, 'base');
      memFs.write(file, 'v1');
      await memFs.commit();
      // The disk now holds `v1`.
      memFs.write(file, 'v2');
      const storeFile = memFs.store.get(file);

      clearFileState(storeFile);
      memFs.write(file, 'v3');

      const change = await getChange(storeFile);

      expect(change).toMatchObject({ state: 'modified', changed: true });
      expect(change?.original?.contents?.toString()).toBe('v1');
    });

    it('re-resolves from the disk when another copy cleared the state', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'external-clear.txt');
      fs.writeFileSync(file, 'disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      // The write is cleared without our tracking seeing it, as another
      // mem-fs-editor copy (or a raw consumer) would.
      storeFile.stateCleared = 'modified';
      delete storeFile.state;
      memFs.write(file, 'later');

      const change = await getChange(storeFile);

      expect(change).toMatchObject({ state: 'modified', changed: true });
      expect(change?.original?.contents?.toString()).toBe('disk');
    });
  });

  describe('original staleness on rename', () => {
    it('re-resolves the original when a transform renamed the file', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      // A fragment path that does not exist on the disk.
      const fragment = path.join(output, 'fragment');
      memFs.write(fragment, 'contents');
      const storeFile = memFs.store.get(fragment);

      const first = await getChange(storeFile);

      expect(first).toMatchObject({ state: 'added', original: undefined });
      // The absent baseline is memoized on the file as a contents-less vinyl.
      expect(storeFile.original).toMatchObject({
        path: fragment,
        contents: null,
        stat: null,
      });

      // A transform renames the file onto an existing path: the original
      // recorded for the fragment is stale.
      const existing = path.join(output, 'existing.txt');
      fs.writeFileSync(existing, 'existing disk');
      storeFile.path = existing;

      const second = await getChange(storeFile);

      expect(second).toMatchObject({ state: 'modified', changed: true });
      expect(second?.original?.contents?.toString()).toBe('existing disk');
      expect([second?.original?.path, storeFile.original?.path]).toEqual([
        existing,
        existing,
      ]);
    });

    it('clears a stale original when the renamed file moves to a missing path', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'was-on-disk.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      // Resolve the original so the file carries one on disk.
      const first = await getChange(storeFile);

      expect(first).toMatchObject({ state: 'modified', changed: true });
      expect(storeFile.original?.path).toBe(file);

      // A transform renames the file onto a path with nothing on disk: the
      // resolved original is stale and must be dropped, not kept around.
      const missing = path.join(output, 'nowhere.txt');
      storeFile.path = missing;

      const second = await getChange(storeFile);

      expect(second).toMatchObject({
        state: 'added',
        original: undefined,
        changed: true,
      });
      // The stale original is replaced by the absent baseline of the new path.
      expect(storeFile.original).toMatchObject({
        path: missing,
        contents: null,
        stat: null,
      });
    });

    it('re-resolves when the file is renamed while the disk read is in flight', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const oldPath = path.join(output, 'old-name.txt');
      const newPath = path.join(output, 'new-name.txt');
      fs.writeFileSync(oldPath, 'old disk');
      fs.writeFileSync(newPath, 'new disk');
      memFs.write(oldPath, 'pending');
      const storeFile = memFs.store.get(oldPath);

      // Hold the old path's read open until the rename has happened.
      let releaseOldRead!: () => void;
      const oldReadGate = new Promise<void>((resolve) => {
        releaseOldRead = resolve;
      });
      let oldReadStarted!: () => void;
      const oldReadStartedPromise = new Promise<void>((resolve) => {
        oldReadStarted = resolve;
      });
      const { readFile } = fs.promises;
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        if (args[0] === oldPath) {
          oldReadStarted();
          return oldReadGate.then(() => readFile(...args));
        }

        return readFile(...args);
      });

      const firstPending = getChange(storeFile);
      // The old path's read is now in flight.
      await oldReadStartedPromise;
      storeFile.path = newPath;
      const secondPending = getChange(storeFile);
      releaseOldRead();

      const [first, second] = await Promise.all([firstPending, secondPending]);

      // Both calls resolve for the new path: the old path's data is never
      // memoized onto the renamed file.
      expect([
        first?.original?.contents?.toString(),
        second?.original?.contents?.toString(),
      ]).toEqual(['new disk', 'new disk']);
      expect(storeFile.original?.path).toBe(newPath);
    });
  });

  describe('standalone markCommitted()', () => {
    it('adopts a file created directly on disk outside the store', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'adopted.txt');
      // Created directly on disk: nothing was ever staged for it.
      fs.writeFileSync(file, 'external');
      const storeFile = memFs.store.get(file);

      markCommitted(storeFile);

      expect([storeFile.committed, storeFile.stateCleared, storeFile.state]).toEqual([
        true,
        'modified',
        undefined,
      ]);
      await expect(getChange(storeFile)).resolves.toBeUndefined();
      expect(memFs.dump(output)).toMatchObject({
        'adopted.txt': { contents: 'external', stateCleared: 'modified' },
      });
    });

    it('resolves the adopted disk contents lazily on the next write', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'adopted-write.txt');
      fs.writeFileSync(file, 'external');
      const storeFile = memFs.store.get(file);
      markCommitted(storeFile);

      let asyncReads = 0;
      const { readFile } = fs.promises;
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        asyncReads += 1;
        return readFile(...args);
      });

      memFs.write(file, 'updated');

      // Writing never reads the disk nor resolves an original.
      expect([asyncReads, storeFile.original]).toEqual([0, undefined]);

      const first = await getChange(storeFile);

      expect(first).toMatchObject({ state: 'modified', changed: true });
      expect(first?.original?.contents?.toString()).toBe('external');

      // The resolved original is memoized: the second call does not re-read.
      const second = await getChange(storeFile);

      expect([second?.original === first?.original, asyncReads]).toEqual([true, 1]);
    });
  });

  describe('lazy-only resolution', () => {
    it('diffs a loaded file against the disk as it is at getChange() time', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'loaded-then-rewritten.txt');
      fs.writeFileSync(file, 'original on disk');
      memFs.read(file);
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      // write() resolves nothing, even for a file loaded in memory: no buffer
      // is retained from the load.
      expect(storeFile.original).toBeUndefined();

      // The disk changes behind the editor before the change is inspected.
      fs.writeFileSync(file, 'changed on disk');

      let asyncReads = 0;
      let syncReads = 0;
      const { readFile } = fs.promises;
      const { readFileSync } = fs;
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        asyncReads += 1;
        return readFile(...args);
      });
      vi.spyOn(fs, 'readFileSync').mockImplementation((...args) => {
        syncReads += 1;
        return readFileSync(...args);
      });

      // The baseline is the disk as it is now, not the load-time contents.
      const first = await getChange(storeFile);

      expect(first).toMatchObject({ state: 'modified', changed: true });
      expect(first?.original?.contents?.toString()).toBe('changed on disk');

      // ... memoized on the file, so the second call does not re-read.
      const second = await getChange(storeFile);

      expect([second?.original === first?.original, asyncReads, syncReads]).toEqual([
        true,
        1,
        0,
      ]);
    });

    it('resolves a copy destination from disk, ignoring the source original', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const source = path.join(output, 'copy-source.txt');
      const destination = path.join(output, 'copy-destination.txt');
      fs.writeFileSync(source, 'source disk');
      memFs.write(source, 'pending');

      // Resolve the source first, so the file carries an original.
      const sourceChange = await getChange(memFs.store.get(source));

      expect(sourceChange).toMatchObject({ state: 'modified', changed: true });
      expect(sourceChange?.original?.path).toBe(source);

      memFs.copy(source, destination);

      // The copy carries the source's resolved original (vinyl clones custom
      // properties), but the destination re-resolves its own from disk.
      const destinationFile = memFs.store.get(destination);
      const destinationChange = await getChange(destinationFile);

      expect(destinationChange).toMatchObject({
        state: 'added',
        original: undefined,
      });
      expect(destinationChange?.path).toBe(destination);
      // The destination resolves its own absent baseline for its own path.
      expect(destinationFile.original).toMatchObject({
        path: destination,
        contents: null,
        stat: null,
      });
    });
  });

  describe('pipeline edge cases', () => {
    it('sees the contents a transform mutated before calling getChange()', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'mutated-in-transform.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'original pending');

      let observed: string | undefined;
      await memFs.commit(
        Duplex.from(async function* mutate(source: AsyncIterable<MemFsEditorFile>) {
          for await (const streamed of source) {
            if (streamed.path === file) {
              streamed.contents = Buffer.from('mutated in transform');
              const change = await getChange(streamed);
              observed = `${change?.contents?.toString() ?? ''}:${String(change?.changed)}`;
            }

            yield streamed;
          }
        }),
      );

      expect(observed).toBe('mutated in transform:true');
      // The mutated contents are what commit() persisted.
      expect(fs.readFileSync(file, 'utf8')).toBe('mutated in transform');
    });

    it('returns undefined for a loaded file deleted after it disappeared from the disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'deleted-after-load.txt');
      fs.writeFileSync(file, 'in memory original');
      memFs.read(file);
      // Gone from the disk before the delete is staged.
      fs.rmSync(file);
      memFs.delete(file);

      // Nothing exists on disk to delete, matching what commit() does: the
      // in-memory contents are not used as a baseline.
      await expect(getChange(memFs.store.get(file))).resolves.toBeUndefined();
    });

    it('resolves undefined for a glob deletion of an in-memory-only directory', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      // A directory that never existed on the disk.
      const directory = path.join(output, 'virtual');
      const first = path.join(directory, 'a.txt');
      const second = path.join(directory, 'b.txt');
      memFs.write(first, 'a');
      memFs.write(second, 'b');
      memFs.delete(directory);

      // Both files are gone from the disk: nothing to delete.
      await expect(getChange(memFs.store.get(first))).resolves.toBeUndefined();
      await expect(getChange(memFs.store.get(second))).resolves.toBeUndefined();
      expect([
        memFs.store.get(first).state,
        memFs.store.get(second).state,
        memFs.store.get(first).contents,
      ]).toEqual(['deleted', 'deleted', null]);
    });
  });

  describe('baseline resolution', () => {
    it('accepts a hand-set plain-object baseline without reading the disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'custom-baseline.txt');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      let asyncStats = 0;
      let asyncReads = 0;
      const { readFile, stat } = fs.promises;
      vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
        asyncStats += 1;
        return stat(...args);
      });
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        asyncReads += 1;
        return readFile(...args);
      });

      // A custom existing baseline: a plain object, not a vinyl File. It is
      // tested with `Buffer.isBuffer`, so no `isBuffer()` call is required.
      storeFile.original = { path: file, contents: Buffer.from('custom baseline') };

      const change = await getChange(storeFile);

      expect(change).toMatchObject({ state: 'modified', changed: true });
      expect(change?.original?.contents?.toString()).toBe('custom baseline');
      // The hand-set baseline skips disk reads entirely.
      expect([asyncStats, asyncReads]).toEqual([0, 0]);
    });

    it('treats a hand-set empty baseline as a new file without reading the disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'custom-absent.txt');
      // The path exists on disk, but the hand-set baseline says otherwise.
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');
      const storeFile = memFs.store.get(file);

      let asyncStats = 0;
      const { stat } = fs.promises;
      vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
        asyncStats += 1;
        return stat(...args);
      });

      storeFile.original = { path: file, contents: null, stat: null };

      const change = await getChange(storeFile);

      // The change reports no baseline, the file keeps the hand-set one, and
      // the disk was never touched.
      expect(change).toMatchObject({ state: 'added', original: undefined });
      expect([storeFile.original.contents, asyncStats]).toEqual([null, 0]);
    });

    it('memoizes an absent baseline and stats the disk once across calls', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'added-once.txt');
      memFs.write(file, 'new');
      const storeFile = memFs.store.get(file);

      let asyncStats = 0;
      let asyncReads = 0;
      const { readFile, stat } = fs.promises;
      vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
        asyncStats += 1;
        return stat(...args);
      });
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        asyncReads += 1;
        return readFile(...args);
      });

      const first = await getChange(storeFile);
      const second = await getChange(storeFile);

      // Both report a new file, and the absent baseline is memoized on the
      // store file as a plain { path, contents: null, stat: null } object, so
      // the disk is stat'ed once.
      expect([first?.state, second?.state]).toEqual(['added', 'added']);
      expect([first?.original, second?.original]).toEqual([undefined, undefined]);
      expect(storeFile.original).toEqual({ path: file, contents: null, stat: null });
      expect([asyncStats, asyncReads]).toEqual([1, 0]);
    });

    it('throws an EINVAL error when writing over another non-regular file', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'fifo');
      memFs.write(file, 'contents');
      const storeFile = memFs.store.get(file);

      // A baseline whose stat never reports a directory stands for a
      // non-regular file (a FIFO, a socket, ...): writing over it fails with
      // EINVAL rather than EISDIR. Hand-setting it also skips the disk.
      storeFile.original = { path: file, contents: null, stat: { mode: 0o644 } };

      const error: unknown = await getChange(storeFile).catch(
        (error_: unknown) => error_,
      );

      expect(error).toMatchObject({
        message: `${file} is not a regular file`,
        code: 'EINVAL',
        path: file,
      });
      // The non-regular baseline stays inspectable on the store file.
      expect(storeFile.original.contents).toBeNull();
    });

    it('throws EINVAL (not EISDIR) when a non-directory non-file (e.g. FIFO) exists on disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'named-pipe');
      memFs.write(file, 'contents');
      const storeFile = memFs.store.get(file);

      const fifoStat = Object.assign(fs.statSync(output), {
        isFile: () => false,
        isDirectory: () => false,
      });
      vi.spyOn(fs.promises, 'stat').mockResolvedValue(fifoStat);

      const error: unknown = await getChange(storeFile).catch(
        (error_: unknown) => error_,
      );

      expect(error).toMatchObject({
        message: `${file} is not a regular file`,
        code: 'EINVAL',
        path: file,
      });
      expect(storeFile.original?.contents).toBeNull();
      expect(storeFile.original?.stat).toBe(fifoStat);
    });
  });

  describe('state cycle guard', () => {
    it('does not attach a load started before a new modification cycle', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'cycle-guard.txt');
      fs.writeFileSync(file, 'disk v0');
      memFs.write(file, 'pending v0');
      const storeFile = memFs.store.get(file);

      // Snapshot the old contents and hold the first load open, so it is
      // still in flight when the cycle changes.
      let releaseStale!: () => void;
      const staleGate = new Promise<void>((resolve) => {
        releaseStale = resolve;
      });
      let staleStarted!: () => void;
      const staleStartedPromise = new Promise<void>((resolve) => {
        staleStarted = resolve;
      });
      let reads = 0;
      vi.spyOn(fs.promises, 'readFile').mockImplementation(async () => {
        reads += 1;
        // The stale load resolves the disk contents as they are right now;
        // the file is rewritten and the disk changed while it is held open.
        const snapshot = fs.readFileSync(file);

        if (reads === 1) {
          staleStarted();
          await staleGate;
        }

        return snapshot;
      });

      const stale = getChange(storeFile);
      await staleStartedPromise;

      // A new cycle starts: the pending state is cleared (bumping the cycle),
      // the file is rewritten, and the disk changed meanwhile.
      clearFileState(storeFile);
      memFs.write(file, 'pending v1');
      fs.writeFileSync(file, 'disk v1');

      const fresh = getChange(storeFile);
      releaseStale();

      const [staleChange, freshChange] = await Promise.all([stale, fresh]);

      // The stale load is not joined by the new cycle: it re-resolves, so
      // neither the fresh change nor the store file ever sees 'disk v0'.
      expect(freshChange?.original?.contents?.toString()).toBe('disk v1');
      expect(storeFile.original?.contents?.toString()).toBe('disk v1');
      expect(staleChange?.original?.contents?.toString()).toBe('disk v1');
      expect(reads).toBeGreaterThanOrEqual(2);
    });
  });

  describe('stale original across older copies', () => {
    it('drops a stale resolved original when write() starts a new cycle after an older copy committed', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'revert-after-old-commit.txt');
      fs.writeFileSync(file, 'A');
      memFs.write(file, 'B');
      const storeFile = memFs.store.get(file);

      const first = await getChange(storeFile);

      expect([first?.changed, first?.original?.contents?.toString()]).toEqual([
        true,
        'A',
      ]);

      // Simulate an older mem-fs / mem-fs-editor commit: persists 'B' and clears
      // state without dropping file.original or bumping the cycle.
      fs.writeFileSync(file, 'B');
      storeFile.committed = true;
      storeFile.stateCleared = 'modified';
      delete storeFile.state;
      delete storeFile.isNew;

      // Reverting back to 'A' must diff against 'B' on disk, not stale 'A'.
      memFs.write(file, 'A');
      const second = await getChange(storeFile);

      expect([second?.changed, second?.original?.contents?.toString()]).toEqual([
        true,
        'B',
      ]);

      // Repeat a second old-copy commit cycle (committed is already true):
      // write() still drops the stale disk-resolved original.
      fs.writeFileSync(file, 'A');
      storeFile.stateCleared = 'modified';
      delete storeFile.state;
      delete storeFile.isNew;

      memFs.write(file, 'B');
      const third = await getChange(storeFile);

      expect([third?.changed, third?.original?.contents?.toString()]).toEqual([
        true,
        'A',
      ]);
    });

    it('drops a stale resolved original when delete() starts a new cycle after an older copy committed', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'delete-after-old-commit.txt');
      fs.writeFileSync(file, 'A');
      memFs.write(file, 'B');
      const storeFile = memFs.store.get(file);

      await getChange(storeFile);

      // Older copy commits 'B' without clearing file.original.
      fs.writeFileSync(file, 'B');
      storeFile.committed = true;
      storeFile.stateCleared = 'modified';
      delete storeFile.state;
      delete storeFile.isNew;

      memFs.delete(file);
      const deleted = await getChange(storeFile);

      expect([deleted?.state, deleted?.original?.contents?.toString()]).toEqual([
        'deleted',
        'B',
      ]);
    });

    it('re-resolves in getChange() when committed flipped to true via an older copy', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'old-commit-and-old-write.txt');
      fs.writeFileSync(file, 'A');
      memFs.write(file, 'B');
      const storeFile = memFs.store.get(file);

      await getChange(storeFile);

      // Older copy commits 'B' and another older editor writes 'A' directly
      // without going through this editor's write().
      fs.writeFileSync(file, 'B');
      storeFile.committed = true;
      storeFile.stateCleared = 'modified';
      delete storeFile.state;
      delete storeFile.isNew;
      storeFile.contents = Buffer.from('A');
      storeFile.state = 'modified';

      const second = await getChange(storeFile);

      expect([second?.changed, second?.original?.contents?.toString()]).toEqual([
        true,
        'B',
      ]);
    });

    it('preserves a hand-set custom baseline placed before write()', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'custom-before-write.txt');
      fs.writeFileSync(file, 'on disk');
      const storeFile = memFs.store.get(file);
      storeFile.original = {
        path: file,
        contents: Buffer.from('custom baseline'),
        stat: null,
      };

      const readSpy = vi.spyOn(fs.promises, 'readFile');
      memFs.write(file, 'pending');
      const change = await getChange(storeFile);

      expect([
        change?.changed,
        change?.original?.contents?.toString(),
        readSpy.mock.calls.length,
      ]).toEqual([true, 'custom baseline', 0]);
    });
  });
});
