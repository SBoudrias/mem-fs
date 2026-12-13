import {
  describe,
  beforeEach,
  it,
  expect,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs, type Store } from 'mem-fs';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import commitFileAsync from '../src/actions/commit-file-async.ts';

// Permission mode are handled differently by windows.
// More information can be found at Node source https://github.com/nodejs/node/blob/8cf33850bea691d8c53b2d4175c959c8549aa76c/deps/uv/src/win/fs.c#L1743-L1761
// Windows only changes readonly flag and ignores user/group.
// Use only the modes that are available at Windows.
const READ_WRITE_MODE = 0o666;
const READ_ONLY_MODE = 0o444;

describe('#commitFileAsync()', () => {
  const outputRoot = path.join(os.tmpdir(), `mem-fs-editor-test${String(Math.random())}`);
  const outputDir = path.join(outputRoot, 'output');
  const filename = path.join(outputDir, 'file.txt');
  const filenameNew = path.join(outputDir, 'file-new.txt');
  let newFile: MemFsEditorFile;

  // An mtime well in the past: a rewrite moves it to now, so the threshold
  // absorbs the mtime precision differences between platforms.
  const writeOldFile = (contents: string, mode?: number): void => {
    fs.mkdirSync(path.dirname(filenameNew), { recursive: true });
    fs.writeFileSync(filenameNew, contents, { mode });
    const oldTime = new Date(Date.now() - 60_000);
    fs.utimesSync(filenameNew, oldTime, oldTime);
  };

  const wasRewritten = (): boolean =>
    fs.statSync(filenameNew).mtimeMs > Date.now() - 30_000;

  let memFs: MemFsEditor;
  let addSpy: MockInstance<Store<MemFsEditorFile>['add']>;

  beforeEach(() => {
    const store = createMemFs<MemFsEditorFile>();
    addSpy = vi.spyOn(store, 'add');

    memFs = create(store);
    memFs.write(filename, 'foo');

    newFile = {
      path: filenameNew,
      contents: Buffer.from('bar'),
      state: 'modified',
    };
  });

  afterEach(() => {
    fs.rmSync(outputRoot, { recursive: true, force: true });
  });

  it('writes a modified file to disk', async () => {
    await commitFileAsync(memFs.store.get(filename));

    expect(fs.readFileSync(filename).toString()).toBe('foo');
  });

  it('throws if file contents is null and does not mark file committed', async () => {
    const file = memFs.store.get(filename);
    file.contents = null;

    await expect(commitFileAsync(file)).rejects.toThrow('cannot write an empty file');

    expect(file.committed).toBeUndefined();
    expect(file.state).toBe('modified');
  });

  it('writes non existing file to disk', async () => {
    await commitFileAsync(newFile);

    expect(fs.existsSync(filenameNew)).toBe(true);
  });

  describe('with the file already on disk', () => {
    it('commits a file with the contents of the disk without rewriting it', async () => {
      writeOldFile('bar');

      await commitFileAsync(newFile);

      expect(wasRewritten()).toBe(false);
      expect(newFile.committed).toBe(true);
      expect(newFile.stateCleared).toBe('modified');
      expect(newFile.state).toBeUndefined();
    });

    it('commits a file with the contents and the mode of the disk without rewriting it', async () => {
      writeOldFile('bar', READ_ONLY_MODE);

      await commitFileAsync({ ...newFile, stat: { mode: READ_ONLY_MODE } });

      expect(wasRewritten()).toBe(false);
    });

    it('rewrites a file with other contents of the same size', async () => {
      writeOldFile('baz');

      await commitFileAsync(newFile);

      expect(fs.readFileSync(filenameNew, 'utf8')).toBe('bar');
      expect(wasRewritten()).toBe(true);
    });

    it('rewrites a file with contents of another size', async () => {
      writeOldFile('bar and more');

      await commitFileAsync(newFile);

      expect(fs.readFileSync(filenameNew, 'utf8')).toBe('bar');
    });

    it('rewrites a file with the contents of the disk and another mode', async () => {
      writeOldFile('bar', READ_WRITE_MODE);

      await commitFileAsync({ ...newFile, stat: { mode: READ_ONLY_MODE } });

      expect(fs.statSync(filenameNew).mode & 0o777).toEqual(READ_ONLY_MODE);
      expect(wasRewritten()).toBe(true);
    });
  });

  it("doesn't commit an unmodified file", async () => {
    const { state: _state, ...unmodifiedFile } = newFile;
    await commitFileAsync(unmodifiedFile);

    expect(fs.existsSync(filenameNew)).toBe(false);
  });

  it('throws if the file is a directory', async () => {
    fs.mkdirSync(filenameNew, { recursive: true });

    await expect(commitFileAsync(newFile)).rejects.toThrow();
  });

  it('throws if the directory is a file', async () => {
    fs.mkdirSync(outputRoot, { recursive: true });
    fs.writeFileSync(path.dirname(filenameNew), 'foo');

    await expect(commitFileAsync(newFile)).rejects.toThrow();
  });

  it('deletes a file', async () => {
    fs.mkdirSync(path.dirname(filenameNew), { recursive: true });
    fs.writeFileSync(filenameNew, 'foo');
    const deletedFile: MemFsEditorFile = {
      ...newFile,
      state: 'deleted',
    };
    await commitFileAsync(deletedFile);

    expect(fs.existsSync(filenameNew)).toBe(false);
    expect(deletedFile.committed).toBe(true);
    expect(deletedFile.stateCleared).toBe('deleted');
    expect(deletedFile.state).toBeUndefined();
  });

  it('clears state without committing when deleting a file that does not exist on disk', async () => {
    const deletedNewFile: MemFsEditorFile = {
      ...newFile,
      state: 'deleted',
    };
    await commitFileAsync(deletedNewFile);

    expect(deletedNewFile.committed).toBeUndefined();
    expect(deletedNewFile.stateCleared).toBe('deleted');
    expect(deletedNewFile.state).toBeUndefined();
  });

  it('sets file permission', async () => {
    await commitFileAsync({
      ...newFile,
      stat: { mode: READ_ONLY_MODE },
    });

    expect(fs.statSync(filenameNew).mode & 0o777).toEqual(READ_ONLY_MODE);
  });

  it('updates file permission', async () => {
    await commitFileAsync({
      ...newFile,
      stat: { mode: READ_WRITE_MODE },
    });

    await commitFileAsync({
      ...newFile,
      stat: { mode: READ_ONLY_MODE },
    });

    expect(fs.statSync(filenameNew).mode & 0o777).toEqual(READ_ONLY_MODE);
  });

  it("doesn't readd same file to store", async () => {
    await commitFileAsync(memFs.store.get(filename));

    expect(addSpy).toHaveBeenCalledOnce();
  });
});
