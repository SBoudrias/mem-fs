import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import { clearFileState } from 'mem-fs/state';
import {
  create,
  type FileChange,
  type FileChangeError,
  type MemFsEditor,
  type MemFsEditorFile,
} from '../src/index.ts';
import { getFixture } from './fixtures.ts';

function diffLines(a: string, b: string): string[] {
  const aLines = a.split('\n');
  const bLines = b.split('\n');
  const result: string[] = [];
  for (let i = 0; i < Math.max(aLines.length, bLines.length); i += 1) {
    if (aLines[i] !== bLines[i]) {
      if (aLines[i] !== undefined) {
        result.push(`- ${aLines[i]}`);
      }

      if (bLines[i] !== undefined) {
        result.push(`+ ${bLines[i]}`);
      }
    }
  }

  return result;
}

/** A change the handler may receive: a resolved change or a resolution error. */
type ProcessChange = FileChange | FileChangeError;

/** A successfully resolved change (no `'error'` member). */
type Change = FileChange;

function isResolvedChange(change: ProcessChange): change is Change {
  return change.state !== 'error';
}

/** Narrow a collected change to its resolution-error member. */
function asErrorChange(change: ProcessChange | undefined): FileChangeError {
  if (change?.state !== 'error') {
    throw new Error(`expected a resolution error, got ${String(change?.state)}`);
  }

  return change;
}

/**
 * Run `processChanges()` in inspection mode: collect every change (including
 * resolution errors) and leave all files pending (`'pending'`), so a test can
 * assert on what the handler received.
 */
async function collectAllChanges(
  memFs: MemFsEditor<MemFsEditorFile>,
  options?: { filter?: (file: MemFsEditorFile) => boolean },
): Promise<ProcessChange[]> {
  const changes: ProcessChange[] = [];
  await memFs.processChanges((change) => {
    changes.push(change);
    return 'pending';
  }, options);
  return changes.toSorted((a, b) => a.path.localeCompare(b.path));
}

/**
 * Collect the changes of files expected to resolve successfully, failing the
 * test if one of them reported a resolution error instead.
 */
async function collectChanges(
  memFs: MemFsEditor<MemFsEditorFile>,
  options?: { filter?: (file: MemFsEditorFile) => boolean },
): Promise<Change[]> {
  const changes = await collectAllChanges(memFs, options);
  const resolved = changes.filter((change) => isResolvedChange(change));

  expect(resolved).toHaveLength(changes.length);

  return resolved;
}

describe('#processChanges()', () => {
  let output: string;

  beforeEach(() => {
    output = path.join(
      os.tmpdir(),
      `mem-fs-editor-process-changes-${String(Math.random())}`,
    );
    fs.mkdirSync(output, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(output, { recursive: true, force: true });
  });

  it('passes pending writes with state added/modified and pending contents', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    fs.writeFileSync(path.join(output, 'existing.txt'), 'original on disk');
    memFs.write(path.join(output, 'existing.txt'), 'updated');
    memFs.write(path.join(output, 'new-file.txt'), 'brand new');

    const changes = await collectChanges(memFs);

    expect(changes.map((change) => [path.basename(change.path), change.state])).toEqual([
      ['existing.txt', 'modified'],
      ['new-file.txt', 'added'],
    ]);
    expect(changes[0]?.contents?.toString()).toBe('updated');
    expect(changes[1]?.contents?.toString()).toBe('brand new');
  });

  it('resolves the original contents of a loaded file lazily and memoizes them', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'file.txt');
    fs.writeFileSync(file, 'original contents');
    // Loading then writing resolves nothing: the original is read from the
    // disk lazily, when the change is first inspected.
    memFs.read(file);
    memFs.write(file, 'modified contents');
    const storeFile = memFs.store.get(file);

    expect(storeFile.original).toBeUndefined();

    const changes = await collectChanges(memFs);

    expect(changes[0]?.original?.contents?.toString()).toBe('original contents');
    expect(changes[0]?.contents?.toString()).toBe('modified contents');
    // ... and it is memoized on the file afterwards.
    expect(storeFile.original?.contents?.toString()).toBe('original contents');
    expect(storeFile.original?.path).toBe(file);
  });

  it('keeps the original of the first modification across subsequent writes', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'file.txt');
    fs.writeFileSync(file, 'original contents');
    memFs.read(file);
    memFs.write(file, 'modified once');
    memFs.write(file, 'modified twice');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.original?.contents?.toString()).toBe('original contents');
    expect(changes[0]?.contents?.toString()).toBe('modified twice');
    expect(changes[0]?.changed).toBe(true);
  });

  it('resolves a fresh original on a new modification cycle after commit()', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'cycle.txt');
    fs.writeFileSync(file, 'first original');
    memFs.read(file);
    memFs.write(file, 'first update');
    await memFs.commit();
    // The disk now holds `first update`.

    memFs.write(file, 'second update');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.original?.contents?.toString()).toBe('first update');
    expect(changes[0]?.contents?.toString()).toBe('second update');
  });

  it('resolves the original contents of a write-first file once', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'file.txt');
    fs.writeFileSync(file, 'on disk');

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

    memFs.write(file, 'in editor');

    // Writing a file never loaded in the store does not read the disk, neither
    // synchronously nor asynchronously: commit()-only users pay nothing.
    expect([asyncReads, syncReads]).toEqual([0, 0]);

    fs.writeFileSync(file, 'changed behind our back');

    const first = await collectChanges(memFs);

    expect(first[0]?.original?.contents?.toString()).toBe('changed behind our back');
    // The original is resolved from the disk once, asynchronously.
    expect([asyncReads, syncReads]).toEqual([1, 0]);

    const second = await collectChanges(memFs);

    // ... and never re-read afterwards.
    expect(second[0]?.original?.contents?.toString()).toBe('changed behind our back');
    expect([asyncReads, syncReads]).toEqual([1, 0]);
  });

  it('resolves the original when the file was removed from the disk after being written', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'vanished.txt');
    fs.writeFileSync(file, 'on disk');
    memFs.write(file, 'in editor');
    // The original is resolved from the disk when processed, so a file gone
    // by then resolves to a new file.
    fs.rmSync(file);

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('added');
    // The change reports no baseline, while the store file memoizes the
    // absent-on-disk baseline so a later call does not re-stat the disk.
    expect(changes[0]?.original).toBeUndefined();
    expect(memFs.store.get(file).original).toMatchObject({
      path: file,
      contents: null,
      stat: null,
    });
  });

  it('reports an unchanged write as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'unchanged.txt');
    fs.writeFileSync(file, 'same contents');
    memFs.read(file);
    // A file modified and then reverted back to the disk contents stays staged
    // as modified, with changed: false.
    memFs.write(file, 'temporary');
    memFs.write(file, 'same contents');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('modified');
    expect(changes[0]?.changed).toBe(false);
  });

  it('reports a modified write as changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'changed.txt');
    fs.writeFileSync(file, 'old contents');
    memFs.read(file);
    memFs.write(file, 'new contents');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.changed).toBe(true);
  });

  it('exposes the pending stat and original stat, and reports mode-only changes', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'script.sh');
    fs.writeFileSync(file, 'same contents');
    const originalStat = fs.statSync(file);
    memFs.read(file);

    // Same contents, only the mode changes (making the script executable).
    const executableStat = fs.statSync(file);
    executableStat.mode = 0o755;
    memFs.write(file, 'same contents', { stat: executableStat });

    const changes = await collectChanges(memFs);

    expect(changes[0]?.contents?.toString()).toBe('same contents');
    expect(changes[0]?.stat?.mode).toBe(0o755);
    expect(changes[0]?.original?.stat?.mode).toBe(originalStat.mode);
    expect(changes[0]?.changed).toBe(true);
  });

  it('reports a write staging the on-disk mode as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'same-mode.txt');
    fs.writeFileSync(file, 'same contents');

    const onDiskStat = fs.statSync(file);
    memFs.write(file, 'same contents', { stat: onDiskStat });

    const changes = await collectChanges(memFs);

    expect(changes[0]?.changed).toBe(false);
  });

  it('reports added files as changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write(path.join(output, 'added.txt'), 'new');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('added');
    expect(changes[0]?.original).toBeUndefined();
    expect(changes[0]?.changed).toBe(true);
  });

  it('passes deletions of files existing on the disk', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'deleted.txt');
    fs.writeFileSync(file, 'to delete');
    memFs.delete(file);

    const changes: Change[] = [];
    await memFs.processChanges((change) => {
      // This file must resolve: a resolution error would fail the assertion
      // on the collected change below.
      if (change.state === 'error') {
        throw change.error;
      }

      changes.push(change);
      // The consumer removes the file itself.
      fs.rmSync(change.path);
      return 'committed';
    });

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      path: file,
      state: 'deleted',
      contents: null,
      changed: true,
    });
    expect(changes[0]?.original?.contents?.toString()).toBe('to delete');

    const storeFile = memFs.store.get(file);

    expect([storeFile.committed, storeFile.state]).toEqual([true, undefined]);
  });

  it('ignores deleting a path that was never loaded and does not exist', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // New files deleted before committing are not pending.
    memFs.delete(path.join(output, 'never-existed.txt'));

    await expect(collectChanges(memFs)).resolves.toEqual([]);
  });

  it('ignores files deleted before being written', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write('to-delete', 'foo');
    memFs.delete('to-delete');

    await expect(collectChanges(memFs)).resolves.toEqual([]);
  });

  it('ignores non-pending files', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // Only reads the file; no pending change.
    memFs.read(getFixture('file-a.txt'));

    await expect(collectChanges(memFs)).resolves.toEqual([]);
  });

  it('accepts a custom filter', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write(path.join(output, 'a.txt'), 'a');
    memFs.write(path.join(output, 'b.txt'), 'b');

    const changes = await collectChanges(memFs, {
      filter: (file) => file.path.endsWith('b.txt'),
    });

    expect(changes.map((change) => path.basename(change.path))).toEqual(['b.txt']);
  });

  it('narrows, never widens: a filter matching non-pending files does not pass them', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // A file only read is in the store but not pending; a naive filter
    // matching everything must not pass it as an added file.
    fs.writeFileSync(path.join(output, 'read-only.txt'), 'untouched');
    memFs.read(path.join(output, 'read-only.txt'));
    memFs.write(path.join(output, 'pending.txt'), 'pending');

    const changes = await collectChanges(memFs, { filter: () => true });

    expect(changes.map((change) => path.basename(change.path))).toEqual(['pending.txt']);
  });

  it('ignores store entries without contents, like directories', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // Loading a directory path puts a contents-less entry in the store.
    memFs.store.get(output);
    memFs.write(path.join(output, 'a.txt'), 'a');

    const changes = await collectChanges(memFs, { filter: () => true });

    expect(changes.map((change) => path.basename(change.path))).toEqual(['a.txt']);
  });

  it("leaves a 'pending' file pending; commit() still persists afterwards", async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'pending-after-process.txt');
    fs.writeFileSync(file, 'original');
    memFs.write(file, 'updated');

    const changes = await collectChanges(memFs);

    expect(changes).toHaveLength(1);
    expect(memFs.store.get(file).state).toBe('modified');

    await memFs.commit();

    expect(fs.readFileSync(file, 'utf8')).toBe('updated');
  });

  it('iterates a snapshot: files written during the handler are not passed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write(path.join(output, 'first.txt'), 'first');

    const seen: string[] = [];
    await memFs.processChanges((change) => {
      seen.push(path.basename(change.path));
      memFs.write(path.join(output, `written-during-${String(seen.length)}.txt`), 'late');
      return 'pending';
    });

    expect(seen).toEqual(['first.txt']);

    // The late writes are pending for the next run, alongside the first file
    // (a 'pending' status leaves the file untouched).
    const next = await collectChanges(memFs);

    expect(next.map((change) => path.basename(change.path))).toEqual([
      'first.txt',
      'written-during-1.txt',
    ]);
  });

  it('passes a copy from a pending source with its own original', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const source = path.join(output, 'source.txt');
    const destination = path.join(output, 'destination.txt');
    fs.writeFileSync(source, 'source original');
    memFs.write(source, 'pending contents');

    // Copying a pending source stages a pending destination; the copy must
    // not inherit the source's resolved original.
    memFs.copy(source, destination);

    const changes = await collectChanges(memFs);
    const destinationChange = changes.find((change) => change.path === destination);

    expect(destinationChange?.state).toBe('added');
    expect(destinationChange?.original).toBeUndefined();
    expect(destinationChange?.contents?.toString()).toBe('pending contents');
  });

  it('passes a move as a deletion and an addition', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const from = path.join(output, 'from.txt');
    const to = path.join(output, 'to.txt');
    fs.writeFileSync(from, 'moved contents');
    memFs.move(from, to);

    const changes = await collectChanges(memFs);

    expect(
      Object.fromEntries(changes.map((change) => [change.path, change.state])),
    ).toEqual({
      [from]: 'deleted',
      [to]: 'added',
    });
  });

  it('passes an append with the pre-append original', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'appended.txt');
    fs.writeFileSync(file, 'base');
    memFs.read(file);
    memFs.append(file, 'appended', { separator: '' });

    const changes = await collectChanges(memFs);

    expect(changes[0]?.contents?.toString()).toBe('baseappended');
    expect(changes[0]?.original?.contents?.toString()).toBe('base');
    expect(changes[0]?.changed).toBe(true);
  });

  it('passes binary contents as a Buffer', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const contents = Buffer.from([0, 1, 2, 255]);
    memFs.write(path.join(output, 'file.bin'), contents);

    const changes = await collectChanges(memFs);

    expect(changes[0]?.contents).toEqual(contents);
    expect(changes[0]?.state).toBe('added');
  });

  it('passes a write over an empty file', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'empty.txt');
    fs.writeFileSync(file, '');
    memFs.write(file, 'filled');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.original?.contents).toEqual(Buffer.from(''));
    expect(changes[0]?.contents?.toString()).toBe('filled');
    expect(changes[0]?.changed).toBe(true);
  });

  it('reports an unchanged write-first file as not changed', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'same-contents.txt');
    fs.writeFileSync(file, 'same contents');
    // A write stages no baseline: the original is resolved from the disk when
    // processed, staging no stat.
    memFs.write(file, 'same contents');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('modified');
    // The write staged no stat (vinyl defaults it to null).
    expect(changes[0]?.stat).toBeNull();
    expect(changes[0]?.original?.stat).not.toBeNull();
    expect(changes[0]?.changed).toBe(false);
  });

  it('resolves a path under a non-directory as a new file', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    // `file.txt` is a file, so `file.txt/nested` cannot exist: resolving
    // the original reports a new file instead of failing.
    fs.writeFileSync(path.join(output, 'file.txt'), 'a file');
    memFs.write(path.join(output, 'file.txt', 'nested'), 'contents');

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('added');
    expect(changes[0]?.original).toBeUndefined();
    expect(changes[0]?.changed).toBe(true);
  });

  it('hands an EISDIR conflict to the handler, which discards it while siblings commit', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const sibling = path.join(output, 'sibling.txt');
    fs.writeFileSync(sibling, 'old sibling');
    memFs.write(sibling, 'new sibling');

    // Persisting over the temp directory itself cannot succeed on any channel,
    // so resolving the change fails with EISDIR.
    memFs.write(output, 'contents');

    const seen: [string, string][] = [];
    await memFs.processChanges((change) => {
      seen.push([change.path, change.state]);

      if (change.state === 'error') {
        // The conflict is reported, not thrown: the handler can skip it.
        expect(change.error.code).toBe('EISDIR');
        expect(change.error.message).toBe(`${output} is a directory`);

        return 'discarded';
      }

      // The consumer persists the valid sibling itself, then settles it.
      if (change.state === 'modified') {
        fs.writeFileSync(change.path, change.contents);
      }

      return 'committed';
    });

    // Both files reached the handler, the directory as an error.
    expect(seen.toSorted((a, b) => a[0].localeCompare(b[0]))).toEqual([
      [output, 'error'],
      [sibling, 'modified'],
    ]);
    expect(fs.readFileSync(sibling, 'utf8')).toBe('new sibling');

    // Both files are settled, so the discarded directory no longer makes
    // commit() fail.
    await expect(memFs.commit()).resolves.toBeUndefined();
    expect([memFs.store.get(output).state, memFs.store.get(sibling).state]).toEqual([
      undefined,
      undefined,
    ]);
    expect(fs.readFileSync(sibling, 'utf8')).toBe('new sibling');
  });

  it('reports a directory conflict with its original baseline for the handler', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    memFs.write(output, 'contents');

    const [change] = await collectAllChanges(memFs);

    expect([change?.state, change?.original?.path]).toEqual(['error', output]);
    expect(change?.original?.contents).toBeNull();
  });

  it('hands an EINVAL conflict to the handler, which can leave it pending', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'fifo');
    memFs.write(file, 'contents');
    const storeFile = memFs.store.get(file);

    // A baseline whose stat is not a directory stands for a non-regular file
    // (a FIFO, a socket, ...): writing over it fails with EINVAL, not EISDIR.
    // Hand-setting it also keeps the case off the disk.
    storeFile.original = { path: file, contents: null, stat: { mode: 0o644 } };

    const errors: NodeJS.ErrnoException[] = [];
    await memFs.processChanges((change) => {
      if (change.state === 'error') {
        errors.push(change.error);
      }

      return 'pending';
    });

    expect(errors.map((error) => [error.code, error.message, error.path])).toEqual([
      ['EINVAL', `${file} is not a regular file`, file],
    ]);
    // 'pending' leaves the conflict staged for a later decision.
    expect(storeFile.state).toBe('modified');
    expect(storeFile.committed).toBeUndefined();
  });

  it('discards a non-regular file conflict to clear it from the store', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'fifo');
    memFs.write(file, 'contents');
    const storeFile = memFs.store.get(file);
    storeFile.original = { path: file, contents: null, stat: { mode: 0o644 } };

    await memFs.processChanges((change) =>
      change.state === 'error' ? 'discarded' : 'pending',
    );

    // Discarding restores from the baseline: null contents, no pending state.
    expect([storeFile.contents, storeFile.state, storeFile.original]).toEqual([
      null,
      undefined,
      undefined,
    ]);
  });

  it('hands a read error to the handler, which can discard a file with no baseline', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'unreadable.txt');
    fs.writeFileSync(file, 'contents');
    memFs.write(file, 'updated');
    const storeFile = memFs.store.get(file);

    // Resolving the original through a permission error.
    const { readFile } = fs.promises;
    vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
      if (args[0] === file) {
        return Promise.reject(
          Object.assign(new Error('permission denied'), { code: 'EACCES' }),
        );
      }

      return readFile(...args);
    });

    const collected = await collectAllChanges(memFs);
    const change = asErrorChange(collected[0]);

    expect([change.state, change.error.code]).toEqual(['error', 'EACCES']);
    // The failed resolution left no baseline on the file.
    expect([change.original, storeFile.original]).toEqual([undefined, undefined]);

    const settled: boolean[] = [];
    await memFs.processChanges((errored) => {
      settled.push(errored.discard());
      return 'discarded';
    });

    // discard() clears the pending state without overwriting contents/stat with
    // null when the baseline could not be read from disk.
    expect(settled).toEqual([true]);
    expect([storeFile.contents?.toString(), storeFile.stat, storeFile.state]).toEqual([
      'updated',
      null,
      undefined,
    ]);
  });

  it('hands a stat error to the handler, which can rethrow it to abort', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'stat-error.txt');
    memFs.write(file, 'updated');

    const { stat } = fs.promises;
    vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
      if (args[0] === file) {
        return Promise.reject(
          Object.assign(new Error('permission denied'), { code: 'EACCES' }),
        );
      }

      return stat(...args);
    });

    // Rethrowing change.error aborts the batch and propagates that error.
    await expect(
      memFs.processChanges((change) => {
        if (change.state === 'error') {
          throw change.error;
        }

        return 'pending';
      }),
    ).rejects.toThrow(/permission denied/v);
  });

  it('normalizes a non-Error rejection before handing it to the handler', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'string-rejection.txt');
    memFs.write(file, 'updated');

    const { stat } = fs.promises;
    vi.spyOn(fs.promises, 'stat').mockImplementation((...args) =>
      args[0] === file
        ? // A non-Error rejection, which processChanges() normalizes for the handler.
          // oxlint-disable-next-line eslint/prefer-promise-reject-errors typescript/prefer-promise-reject-errors
          Promise.reject('boom')
        : stat(...args),
    );

    const collected = await collectAllChanges(memFs);
    const change = asErrorChange(collected[0]);

    expect(change.error).toBeInstanceOf(Error);
    expect(change.error.message).toBe('boom');
  });

  it('skips the handler when the pending state is cleared before the failure', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'cleared-before-failure.txt');
    fs.writeFileSync(file, 'contents');
    memFs.write(file, 'updated');
    const storeFile = memFs.store.get(file);

    // The state is cleared while the disk read is in flight, then the read
    // fails: there is no change left to report, so the handler never runs.
    const { readFile } = fs.promises;
    vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
      if (args[0] === file) {
        clearFileState(storeFile);
        return Promise.reject(new Error('permission denied'));
      }

      return readFile(...args);
    });

    const calls: string[] = [];
    await memFs.processChanges((change) => {
      calls.push(change.path);
      return 'pending';
    });

    expect(calls).toEqual([]);
  });

  it('resolves the original of a path stat reports as ENOTDIR', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());

    const file = path.join(output, 'enotdir.txt');
    memFs.write(file, 'updated');

    const { stat } = fs.promises;
    vi.spyOn(fs.promises, 'stat').mockImplementation((...args) => {
      if (args[0] === file) {
        return Promise.reject(
          Object.assign(new Error('not a directory'), { code: 'ENOTDIR' }),
        );
      }

      return stat(...args);
    });

    const changes = await collectChanges(memFs);

    expect(changes[0]?.state).toBe('added');
    expect(changes[0]?.original).toBeUndefined();
  });

  describe("status 'committed'", () => {
    it('settles the file like commit() does, without touching the disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'manual.txt');
      fs.writeFileSync(file, 'original');
      memFs.write(file, 'updated');

      let seen = 0;
      await memFs.processChanges((change) => {
        seen += 1;

        if (change.state !== 'modified') {
          throw new Error(`expected a modified change, got ${change.state}`);
        }

        expect(change.contents.toString()).toBe('updated');

        // The consumer persists the file itself.
        fs.writeFileSync(change.path, change.contents);
        return 'committed';
      });

      const storeFile = memFs.store.get(file);

      expect(seen).toBe(1);
      expect([storeFile.state, storeFile.committed, storeFile.original]).toEqual([
        undefined,
        true,
        undefined,
      ]);
      expect(fs.readFileSync(file, 'utf8')).toBe('updated');
    });

    it('leaves nothing pending for a later commit()', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'settled.txt');
      fs.writeFileSync(file, 'original');
      memFs.write(file, 'updated');

      await memFs.processChanges(() => 'committed');

      // The file is not pending anymore, so the next run sees nothing.
      await expect(collectChanges(memFs)).resolves.toEqual([]);
    });
  });

  describe("status 'discarded'", () => {
    it('skips a changed file and keeps the store in sync with the disk', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'discarded.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');

      await memFs.processChanges((change) => {
        expect(change.state).toBe('modified');

        if (change.state !== 'error') {
          expect(change.changed).toBe(true);
        }

        return 'discarded';
      });

      // The store file is back in sync with the disk: not committed, not
      // pending, holding the disk contents and no resolved original.
      const storeFile = memFs.store.get(file);

      expect([
        storeFile.committed,
        storeFile.state,
        storeFile.contents?.toString(),
        storeFile.original,
      ]).toEqual([undefined, undefined, 'on disk', undefined]);
      expect(memFs.read(file)).toBe('on disk');

      // commit() leaves the file untouched on disk.
      await memFs.commit();

      expect(fs.readFileSync(file, 'utf8')).toBe('on disk');
    });

    it('restores the disk baseline so a later write resolves it again', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'discarded-then-written.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');

      await memFs.processChanges(() => 'discarded');
      memFs.write(file, 'pending again');

      const changes = await collectChanges(memFs);

      expect(changes[0]?.state).toBe('modified');
      expect(changes[0]?.original?.contents?.toString()).toBe('on disk');
      expect(changes[0]?.contents?.toString()).toBe('pending again');
      expect(changes[0]?.changed).toBe(true);
    });
  });

  describe('handler validation', () => {
    it('requires a handler function', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      await expect(
        // @ts-expect-error - testing the runtime validation of the argument
        memFs.processChanges('not a function'),
      ).rejects.toThrow(/requires a handler function/v);
    });

    it('throws on an invalid status, leaving the offending file pending', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const first = path.join(output, 'a.txt');
      const second = path.join(output, 'b.txt');
      fs.writeFileSync(first, 'disk a');
      fs.writeFileSync(second, 'disk b');
      memFs.write(first, 'new a');
      memFs.write(second, 'new b');

      await expect(
        memFs.processChanges(
          // @ts-expect-error - testing the runtime validation of an invalid status
          (change) => (change.path === second ? 'bogus' : 'committed'),
        ),
      ).rejects.toThrow(
        /mem-fs-editor: processChanges\(\) handler for .*b\.txt returned bogus; return 'committed', 'discarded', or 'pending' from the handler/v,
      );

      const settled = memFs.store.get(first);
      const offending = memFs.store.get(second);

      expect([settled.committed, settled.state]).toEqual([true, undefined]);
      expect([offending.state, offending.committed]).toEqual(['modified', undefined]);
    });

    it('names the method, path, received status, and fix in the error', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'bad-status.txt');
      memFs.write(file, 'content');

      await expect(
        // @ts-expect-error - testing the runtime validation of an invalid status
        memFs.processChanges(() => 'nope'),
      ).rejects.toThrow(
        `mem-fs-editor: processChanges() handler for ${file} returned nope; return 'committed', 'discarded', or 'pending' from the handler`,
      );
    });

    it('propagates a thrown sync handler, leaving the offending file pending', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const first = path.join(output, 'a.txt');
      const second = path.join(output, 'b.txt');
      fs.writeFileSync(first, 'disk a');
      fs.writeFileSync(second, 'disk b');
      memFs.write(first, 'new a');
      memFs.write(second, 'new b');

      await expect(
        memFs.processChanges((change) => {
          if (change.path === second) {
            throw new Error('handler exploded');
          }

          return 'committed';
        }),
      ).rejects.toThrow(/handler exploded/v);

      const settled = memFs.store.get(first);
      const offending = memFs.store.get(second);

      expect([settled.committed, settled.state]).toEqual([true, undefined]);
      expect([offending.state, offending.committed]).toEqual(['modified', undefined]);
    });

    it('propagates a rejected async handler, leaving the file pending', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'async-reject.txt');
      memFs.write(file, 'content');

      await expect(
        memFs.processChanges(() => Promise.reject(new Error('async failure'))),
      ).rejects.toThrow(/async failure/v);
      expect(memFs.store.get(file).state).toBe('modified');
    });

    it('awaits an async handler before settling', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'async-ok.txt');
      fs.writeFileSync(file, 'on disk');
      memFs.write(file, 'pending');

      await memFs.processChanges(async (change) => {
        expect(change.original?.contents?.toString()).toBe('on disk');

        // A real async side effect: the consumer persists the change itself.
        if (change.state !== 'modified') {
          throw new Error(`expected a modified change, got ${change.state}`);
        }

        await fs.promises.writeFile(change.path, change.contents);
        return 'committed';
      });

      // The handler completed before the file was settled.
      expect([memFs.store.get(file).state, fs.readFileSync(file, 'utf8')]).toEqual([
        undefined,
        'pending',
      ]);
    });

    it('does not call the handler when nothing is pending', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const calls: string[] = [];
      await memFs.processChanges((change) => {
        calls.push(change.path);
        return 'pending';
      });

      expect(calls).toEqual([]);
    });
  });

  describe('concurrency', () => {
    it('runs handlers concurrently and settles each file as its handler resolves', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const first = path.join(output, 'a.txt');
      const second = path.join(output, 'b.txt');
      const third = path.join(output, 'c.txt');
      memFs.write(first, 'a');
      memFs.write(second, 'b');
      memFs.write(third, 'c');

      const gates = new Map<string, () => void>();
      const started = new Map<string, () => void>();
      const startedPromises = new Map<string, Promise<void>>();
      for (const file of [first, second, third]) {
        startedPromises.set(
          file,
          new Promise<void>((resolve) => {
            started.set(file, resolve);
          }),
        );
      }

      let inFlight = 0;
      let maxInFlight = 0;

      const run = memFs.processChanges(async (change) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        started.get(change.path)?.();

        await new Promise<void>((resolve) => {
          gates.set(change.path, resolve);
        });

        inFlight -= 1;
        return change.path === second ? 'discarded' : 'committed';
      });

      // All three handlers overlap in flight at once.
      await Promise.all([
        startedPromises.get(first),
        startedPromises.get(second),
        startedPromises.get(third),
      ]);

      expect(maxInFlight).toBe(3);

      // Resolving second settles it immediately while first and third remain in flight.
      gates.get(second)?.();
      await Promise.resolve();
      await Promise.resolve();

      expect([
        memFs.store.get(second).state,
        memFs.store.get(second).committed,
        memFs.store.get(first).state,
        memFs.store.get(third).state,
      ]).toEqual([undefined, undefined, 'modified', 'modified']);

      gates.get(first)?.();
      gates.get(third)?.();
      await run;

      expect([
        memFs.store.get(first).committed,
        memFs.store.get(second).committed,
        memFs.store.get(third).committed,
      ]).toEqual([true, undefined, true]);
    });

    it('bounds concurrency with a fixed pool and starts queued files as slots free', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const files = Array.from({ length: 10 }, (_, index) =>
        path.join(output, `file-${String(index)}.txt`),
      );
      for (const file of files) {
        memFs.write(file, 'content');
      }

      let inFlight = 0;
      let maxInFlight = 0;
      let startedCount = 0;
      const releases: (() => void)[] = [];

      await memFs.processChanges(async () => {
        inFlight += 1;
        startedCount += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        if (startedCount < 8) {
          await new Promise<void>((resolve) => {
            releases.push(resolve);
          });
        } else {
          for (const release of releases.splice(0)) {
            release();
          }
        }

        inFlight -= 1;
        return 'committed';
      });

      expect(maxInFlight).toBe(8);
      expect(files.every((file) => memFs.store.get(file).committed === true)).toBe(true);
    });

    it('stops starting queued files on error while settling in-flight files individually', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const files = Array.from({ length: 10 }, (_, index) =>
        path.join(output, `file-${String(index)}.txt`),
      );
      for (const file of files) {
        fs.writeFileSync(file, `disk:${path.basename(file)}`);
        memFs.write(file, `new:${path.basename(file)}`);
      }

      const [failing, ...rest] = files;
      const inFlightPeers = rest.slice(0, 7);
      const queued = rest.slice(7);

      const reads = new Set<string>();
      const { readFile } = fs.promises;
      vi.spyOn(fs.promises, 'readFile').mockImplementation((...args) => {
        for (const file of files) {
          if (args[0] === file) {
            reads.add(file);
          }
        }

        return readFile(...args);
      });

      const peerReleases: (() => void)[] = [];
      let activePeers = 0;
      let allStarted!: () => void;
      const allStartedPromise = new Promise<void>((resolve) => {
        allStarted = resolve;
      });
      let failFirst!: () => void;
      const failFirstGate = new Promise<void>((resolve) => {
        failFirst = resolve;
      });
      let firstThrew!: () => void;
      const firstThrewPromise = new Promise<void>((resolve) => {
        firstThrew = resolve;
      });

      const run = memFs.processChanges(async (change) => {
        if (change.path === failing) {
          activePeers += 1;
          if (activePeers === 8) {
            allStarted();
          }

          await failFirstGate;
          try {
            throw new Error('first failed');
          } finally {
            firstThrew();
          }
        }

        if (inFlightPeers.includes(change.path)) {
          activePeers += 1;
          if (activePeers === 8) {
            allStarted();
          }

          await new Promise<void>((resolve) => {
            peerReleases.push(resolve);
          });
        }

        return 'committed';
      });

      // Fill all 8 slots, abort via the first file, then let the other 7 finish.
      await allStartedPromise;
      failFirst();
      await firstThrewPromise;
      await Promise.resolve();
      await Promise.resolve();
      for (const release of peerReleases) {
        release();
      }

      await expect(run).rejects.toThrow(/first failed/v);

      // Queued files were never read from disk and stay pending.
      expect(queued.some((file) => reads.has(file))).toBe(false);
      expect(queued.map((file) => memFs.store.get(file).state)).toEqual([
        'modified',
        'modified',
      ]);

      // Failed file stays pending; every other in-flight file settled individually.
      expect([
        failing === undefined ? undefined : memFs.store.get(failing).state,
        inFlightPeers.every((file) => memFs.store.get(file).committed === true),
      ]).toEqual(['modified', true]);
    });

    it('throws an AggregateError containing all errors when multiple in-flight handlers fail', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const first = path.join(output, 'a.txt');
      const second = path.join(output, 'b.txt');
      memFs.write(first, 'a');
      memFs.write(second, 'b');

      let releaseSecond!: () => void;
      let secondStarted!: () => void;
      const secondStartedPromise = new Promise<void>((resolve) => {
        secondStarted = resolve;
      });
      let firstThrew!: () => void;
      const firstThrewPromise = new Promise<void>((resolve) => {
        firstThrew = resolve;
      });

      const run = memFs.processChanges(async (change) => {
        if (change.path === first) {
          await secondStartedPromise;
          try {
            throw new Error('first boom');
          } finally {
            firstThrew();
          }
        }

        secondStarted();
        await new Promise<void>((resolve) => {
          releaseSecond = resolve;
        });
        throw new Error('second boom');
      });

      await firstThrewPromise;
      await Promise.resolve();
      await Promise.resolve();
      releaseSecond();

      const caught: unknown = await run.catch((error: unknown) => error);

      expect(caught).toBeInstanceOf(AggregateError);
      expect(caught instanceof AggregateError ? caught.message : undefined).toBe(
        'mem-fs-editor: processChanges() failed for 2 files',
      );
      expect(
        caught instanceof AggregateError
          ? caught.errors.map((error: unknown) =>
              error instanceof Error ? error.message : String(error),
            )
          : undefined,
      ).toEqual(['first boom', 'second boom']);
      expect([memFs.store.get(first).state, memFs.store.get(second).state]).toEqual([
        'modified',
        'modified',
      ]);
    });

    it('throws naming the file on invalid status while settling in-flight files', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const files = Array.from({ length: 10 }, (_, index) =>
        path.join(output, `status-${String(index)}.txt`),
      );
      for (const file of files) {
        memFs.write(file, 'content');
      }

      const [offending, ...rest] = files;
      const inFlightPeers = rest.slice(0, 7);
      const queued = rest.slice(7);

      const peerReleases: (() => void)[] = [];
      let active = 0;
      let allStarted!: () => void;
      const allStartedPromise = new Promise<void>((resolve) => {
        allStarted = resolve;
      });
      let failGate!: () => void;
      const failGatePromise = new Promise<void>((resolve) => {
        failGate = resolve;
      });
      let offendingReturned!: () => void;
      const offendingReturnedPromise = new Promise<void>((resolve) => {
        offendingReturned = resolve;
      });

      const run = memFs.processChanges(
        // @ts-expect-error - testing runtime invalid status under concurrency
        async (change) => {
          if (change.path === offending) {
            active += 1;
            if (active === 8) {
              allStarted();
            }

            await failGatePromise;
            offendingReturned();
            return 'bogus';
          }

          if (inFlightPeers.includes(change.path)) {
            active += 1;
            if (active === 8) {
              allStarted();
            }

            await new Promise<void>((resolve) => {
              peerReleases.push(resolve);
            });
          }

          return 'committed';
        },
      );

      await allStartedPromise;
      failGate();
      await offendingReturnedPromise;
      await Promise.resolve();
      await Promise.resolve();
      for (const release of peerReleases) {
        release();
      }

      await expect(run).rejects.toThrow(
        `mem-fs-editor: processChanges() handler for ${String(offending)} returned bogus; return 'committed', 'discarded', or 'pending' from the handler`,
      );
      expect([
        offending === undefined ? undefined : memFs.store.get(offending).state,
        inFlightPeers.every((file) => memFs.store.get(file).committed === true),
        queued.every((file) => memFs.store.get(file).state === 'modified'),
      ]).toEqual(['modified', true, true]);
    });
  });

  describe('diff-against-original usage', () => {
    it('passes the original vinyl to diff against', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const file = path.join(output, 'diff.txt');
      fs.writeFileSync(file, 'line 1\nline 2\n');
      memFs.read(file);
      memFs.write(file, 'line 1\nline 2 edited\n');

      await memFs.processChanges((change) => {
        // Narrowing on `state` refines the baseline contents to a Buffer.
        if (change.state !== 'modified') {
          throw new Error(`expected a modified change, got ${change.state}`);
        }

        const patch = diffLines(
          change.original.contents.toString(),
          change.contents.toString(),
        );

        expect(patch).toEqual(['- line 2', '+ line 2 edited']);

        return 'pending';
      });
    });
  });

  describe('skip-unchanged-files usage', () => {
    it('lets the consumer only persist files that actually changed', async () => {
      const memFs = create(createMemFs<MemFsEditorFile>());

      const unchanged = path.join(output, 'unchanged.txt');
      const changed = path.join(output, 'changed.txt');
      fs.writeFileSync(unchanged, 'same');
      fs.writeFileSync(changed, 'old');
      memFs.read(unchanged);
      memFs.read(changed);
      memFs.write(unchanged, 'same');
      memFs.write(changed, 'new');

      const written = new Set<string>();
      await memFs.processChanges((change) => {
        // Narrowing out `'error'` and `'deleted'` leaves the members whose
        // contents are a Buffer to persist.
        if (isResolvedChange(change) && change.state !== 'deleted' && change.changed) {
          fs.writeFileSync(change.path, change.contents);
          written.add(change.path);
        }

        return 'committed';
      });

      expect(written).toEqual(new Set([changed]));
      expect(fs.readFileSync(unchanged, 'utf8')).toBe('same');
      expect(fs.readFileSync(changed, 'utf8')).toBe('new');
    });
  });
});
