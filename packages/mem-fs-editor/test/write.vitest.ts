import { describe, beforeEach, it, expect, vi, type MockInstance } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs, type Store } from 'mem-fs';
import { clearFileState } from 'mem-fs/state';
import { getFixture } from './fixtures.ts';

describe('#write()', () => {
  let memFs: MemFsEditor;
  let addSpy: MockInstance<Store<MemFsEditorFile>['add']>;

  beforeEach(() => {
    const store = createMemFs<MemFsEditorFile>();
    addSpy = vi.spyOn(store, 'add');

    memFs = create(store);
  });

  it('write string to a new file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = 'some text';
    memFs.write(filepath, contents);

    expect(memFs.read(filepath)).toBe(contents);
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('write buffer to a new file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const contents = Buffer.from('omg!', 'base64');
    memFs.write(filepath, contents);

    expect(memFs.read(filepath)).toBe(contents.toString());
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('write an existing file', () => {
    const filepath = getFixture('file-a.txt');
    const contents = 'some text';
    memFs.write(filepath, contents);

    expect(memFs.read(filepath)).toBe(contents);
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it("doesn't re-add an identical file that already exist in memory", () => {
    const filepath = getFixture('file-a.txt');
    const contents = 'some text';
    memFs.write(filepath, contents);

    expect(addSpy).toHaveBeenCalledOnce();
    expect(memFs.read(filepath)).toBe(contents);
    expect(memFs.store.get(filepath).state).toBe('modified');

    memFs.write(filepath, contents);

    expect(addSpy).toHaveBeenCalledOnce();
  });

  it('marks a file loaded from disk as modified when writing identical contents', () => {
    const filepath = getFixture('file-a.txt');
    const contents = memFs.read(filepath);

    memFs.write(filepath, contents);

    expect(addSpy).toHaveBeenCalledOnce();
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('gives a write the same state whether the file was loaded before or not', () => {
    const filepath = getFixture('file-a.txt');
    const contents = fs.readFileSync(filepath, 'utf8');
    const otherStore = createMemFs<MemFsEditorFile>();
    const otherMemFs = create(otherStore);

    // Loading the file must not change what a later write does.
    memFs.exists(filepath);
    memFs.write(filepath, contents);
    otherMemFs.write(filepath, contents);

    expect(memFs.store.get(filepath).state).toBe('modified');
    expect(otherStore.get(filepath).state).toBe('modified');
  });

  it('marks a file loaded from disk as modified when writing identical contents with its own stat', () => {
    const filepath = getFixture('file-a.txt');
    memFs.read(filepath);

    memFs.write(filepath, memFs.read(filepath, { raw: true }), {
      stat: fs.statSync(filepath),
    });

    expect(addSpy).toHaveBeenCalledOnce();
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('marks a file loaded from disk as modified when writing different contents', () => {
    const filepath = getFixture('file-a.txt');
    memFs.read(filepath);

    memFs.write(filepath, 'different');

    expect(memFs.read(filepath)).toBe('different');
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('marks a file loaded from disk as modified when the write carries a different mode', () => {
    const filepath = getFixture('file-a.txt');
    const contents = memFs.read(filepath);

    const other = path.join(os.tmpdir(), `mem-fs-editor-mode-${String(Math.random())}`);
    fs.writeFileSync(other, contents);
    fs.chmodSync(other, 0o755);
    try {
      memFs.write(filepath, contents, { stat: fs.statSync(other) });
    } finally {
      fs.rmSync(other, { force: true });
    }

    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('takes the mode of an identical write to a file already modified', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'some text', { stat: fs.statSync(filepath) });

    const other = path.join(os.tmpdir(), `mem-fs-editor-mode-${String(Math.random())}`);
    fs.writeFileSync(other, 'some text');
    fs.chmodSync(other, 0o755);
    try {
      memFs.write(filepath, 'some text', { stat: fs.statSync(other) });
    } finally {
      fs.rmSync(other, { force: true });
    }

    expect(addSpy).toHaveBeenCalledTimes(2);
    expect((memFs.store.get(filepath).stat?.mode ?? 0) & 0o777).toBe(0o755);
  });

  it('takes the mode of an identical write to a file modified without a stat', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'some text');

    const other = path.join(os.tmpdir(), `mem-fs-editor-mode-${String(Math.random())}`);
    fs.writeFileSync(other, 'some text');
    fs.chmodSync(other, 0o755);
    try {
      memFs.write(filepath, 'some text', { stat: fs.statSync(other) });
    } finally {
      fs.rmSync(other, { force: true });
    }

    expect(addSpy).toHaveBeenCalledTimes(2);
    expect((memFs.store.get(filepath).stat?.mode ?? 0) & 0o777).toBe(0o755);
  });

  it('merges metadata of an identical write to a file loaded from disk, marking it modified', () => {
    const filepath = getFixture('file-a.txt');
    const contents = memFs.read(filepath);

    memFs.write(filepath, contents, { metadata: { cleanupMarks: true } });

    expect(memFs.store.get(filepath).state).toBe('modified');
    expect(memFs.store.get(filepath).editorMetadata).toEqual({ cleanupMarks: true });
  });

  it('merges metadata of an identical write to a file already modified', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'some text', { metadata: { first: true } });

    memFs.write(filepath, 'some text', { metadata: { cleanupMarks: true } });

    expect(addSpy).toHaveBeenCalledTimes(2);
    expect(memFs.store.get(filepath).state).toBe('modified');
    expect(memFs.store.get(filepath).editorMetadata).toEqual({
      first: true,
      cleanupMarks: true,
    });
  });

  it('writes a file back after deleting it, even with identical contents', () => {
    const filepath = getFixture('file-a.txt');
    const contents = memFs.read(filepath);
    memFs.delete(filepath);

    memFs.write(filepath, contents);

    expect(memFs.read(filepath)).toBe(contents);
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('marks a file modified when writing identical contents after its state was cleared', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'some text');
    // A commit, or a conflict resolver skipping a write, clears the pending
    // state: the memory copy is then no longer a faithful baseline of the disk.
    clearFileState(memFs.store.get(filepath));

    memFs.write(filepath, 'some text');

    expect(memFs.read(filepath)).toBe('some text');
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('write attaches metadata to the file', () => {
    const filepath = getFixture('does-not-exist.txt');
    const metadata = { cleanupMarks: true };
    memFs.write(filepath, 'some text', { metadata });

    expect(memFs.store.get(filepath).editorMetadata).toEqual(metadata);
    expect(memFs.store.get(filepath).state).toBe('modified');
  });

  it('write without metadata has undefined editorMetadata', () => {
    const filepath = getFixture('does-not-exist.txt');
    memFs.write(filepath, 'some text');

    expect(memFs.store.get(filepath).editorMetadata).toBeUndefined();
  });

  it('write metadata on existing file merges it over the existing metadata', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'first', { metadata: { foo: 1, bar: 1 } });

    expect(memFs.store.get(filepath).editorMetadata).toEqual({ foo: 1, bar: 1 });

    memFs.write(filepath, 'second', { metadata: { bar: 2 } });

    expect(memFs.store.get(filepath).editorMetadata).toEqual({ foo: 1, bar: 2 });
  });

  it('write metadata with an undefined key clears it from the existing metadata', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'first', { metadata: { foo: 1, bar: 1 } });
    memFs.write(filepath, 'second', { metadata: { foo: undefined } });

    expect(memFs.store.get(filepath).editorMetadata).toEqual({ foo: undefined, bar: 1 });
  });

  it('write without metadata preserves existing file metadata', () => {
    const filepath = getFixture('file-a.txt');
    memFs.write(filepath, 'first', { metadata: { foo: 1 } });
    memFs.write(filepath, 'second');

    expect(memFs.store.get(filepath).editorMetadata).toEqual({ foo: 1 });
  });

  it('backward compat: write with fs.Stats as 3rd arg still works', () => {
    const filepath = getFixture('does-not-exist.txt');
    const stat = fs.statSync(getFixture('file-a.txt'));
    // Deliberately exercises the deprecated bare fs.Stats overload.
    // oxlint-disable-next-line typescript/no-deprecated
    memFs.write(filepath, 'some text', stat);

    expect(memFs.read(filepath)).toBe('some text');
    expect(memFs.store.get(filepath).stat).toBe(stat);
    expect(memFs.store.get(filepath).editorMetadata).toBeUndefined();
  });
});
