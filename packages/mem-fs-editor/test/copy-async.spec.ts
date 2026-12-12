import { describe, beforeEach, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { isFilePending } from 'mem-fs/state';
import { getFixture } from './fixtures.ts';

describe.each(['copy', 'copyAsync'] as const)('#%s()', (method) => {
  let memFs: MemFsEditor;
  let outputDir: string;

  beforeEach(async () => {
    memFs = create(createMemFs<MemFsEditorFile>());
    outputDir = path.join(
      os.tmpdir(),
      'mem-fs-editor',
      Math.random().toString().slice(2),
    );
    await fs.mkdir(outputDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(outputDir, { recursive: true, force: true });
  });

  it(`${method === 'copy' ? "doesn't return" : 'returns'} a promise`, () => {
    const filepath = getFixture('file-a.txt');
    const newPath = '/new/path/file.txt';
    const ret = memFs[method](filepath, newPath);

    expect(ret instanceof Promise).toBe(method !== 'copy');
  });

  it('copy file', async () => {
    const filepath = getFixture('file-a.txt');
    const initialContents = memFs.read(filepath);
    const newPath = '/new/path/file.txt';
    await memFs[method](filepath, newPath);

    expect(memFs.read(newPath)).toBe(initialContents);
    expect(memFs.store.get(newPath).state).toBe('modified');
  });

  it('copy single file to the exact destination when globOptions is provided', async () => {
    // #61: passing globOptions must not make a single-file copy treat the
    // destination as a directory and append the source basename.
    const filepath = getFixture('file-a.txt');
    const initialContents = memFs.read(filepath);
    const newPath = '/new/path/dest.txt';
    await memFs[method](filepath, newPath, { globOptions: {} });

    expect(memFs.read(newPath)).toBe(initialContents);
    expect(memFs.store.get(newPath).state).toBe('modified');
  });

  it('supports non-vinyl files', async () => {
    const filepath = getFixture('file-a.txt');
    const file = { contents: Buffer.from('content'), path: filepath };
    memFs.store.add(file);
    const newPath = '/new/path/file.txt';
    await memFs[method](filepath, newPath);

    expect(memFs.store.get(newPath).state).toBe('modified');
  });

  it('copy non-vinyl file with explicit metadata', async () => {
    const filepath = getFixture('file-a.txt');
    const file = { contents: Buffer.from('content'), path: filepath };
    memFs.store.add(file);
    const newPath = '/new/path/file.txt';
    const metadata = { cleanupMarks: true };
    await memFs[method](filepath, newPath, { metadata });

    expect(memFs.store.get(newPath).editorMetadata).toEqual(metadata);
  });

  it('copy carries metadata from source file forward', async () => {
    const filepath = getFixture('file-a.txt');
    const newPath = '/new/path/file.txt';
    const metadata = { cleanupMarks: true };
    memFs.write(filepath, 'content', { metadata });
    await memFs[method](filepath, newPath);

    expect(memFs.store.get(newPath).editorMetadata).toEqual(metadata);
  });

  it('copy with explicit metadata overrides source metadata', async () => {
    const filepath = getFixture('file-a.txt');
    const newPath = '/new/path/file.txt';
    memFs.write(filepath, 'content', { metadata: { foo: 1 } });
    await memFs[method](filepath, newPath, { metadata: { bar: 2 } });

    expect(memFs.store.get(newPath).editorMetadata).toEqual({ bar: 2 });
  });

  it('copy without metadata preserves source file metadata', async () => {
    const filepath = getFixture('file-a.txt');
    const newPath = '/new/path/file.txt';
    memFs.write(filepath, 'content', { metadata: { foo: 1 } });
    await memFs[method](filepath, newPath);

    expect(memFs.store.get(newPath).editorMetadata).toEqual({ foo: 1 });
  });

  it('does not carry the commit state of the source to the copy', async () => {
    const source = path.join(outputDir, 'source.txt');
    const destination = path.join(outputDir, 'destination.txt');
    memFs.write(source, 'source');
    await memFs.commit();

    await memFs[method](source, destination);
    const file = memFs.store.get(destination);

    expect(file.state).toBe('modified');
    expect(file.committed).toBeUndefined();
    expect(file.stateCleared).toBeUndefined();
  });

  it('deletes on commit a copy over a file on disk, from a source not on disk', async () => {
    const source = path.join(outputDir, 'new.txt');
    const destination = path.join(outputDir, 'existing.txt');
    await fs.writeFile(destination, 'existing');
    memFs.write(source, 'new');
    memFs.delete(source);

    // Caches `isNew` on the source, which is not on disk.
    expect(isFilePending(memFs.store.get(source))).toBe(false);

    memFs.write(source, 'new');
    await memFs[method](source, destination);
    memFs.delete(destination);
    await memFs.commit();

    await expect(fs.access(destination)).rejects.toThrow();
  });

  it('skips the globbed files deleted in the store', async () => {
    memFs.delete(getFixture('file-a.txt'));
    await memFs[method](getFixture('file-*.txt'), '/new/path/');

    expect(memFs.exists('/new/path/file-a.txt')).toBe(false);
    expect(memFs.exists('/new/path/file-tpl.txt')).toBe(true);
  });

  it('throws on the removed storeMatchOptions', async () => {
    // `storeMatchOptions` is no longer typed, as JavaScript callers could still pass it.
    const options = { fromBasePath: getFixture(), storeMatchOptions: { dot: true } };

    await expect(
      Promise.resolve().then(() =>
        memFs[method](getFixture('file-a.txt'), '/new/path/', options),
      ),
    ).rejects.toThrow(
      '`storeMatchOptions` was removed, pass the matching options in `globOptions`',
    );
  });

  it('throws on the removed globOptions.cwd', async () => {
    // `cwd` is no longer typed, as JavaScript callers could still pass it.
    const globOptions = { cwd: getFixture(), dot: false };

    await expect(
      Promise.resolve().then(() =>
        memFs[method](getFixture('file-a.txt'), '/new/path/', { globOptions }),
      ),
    ).rejects.toThrow('`globOptions.cwd` was removed, pass `fromBasePath` instead');
  });

  describe('using append option', () => {
    it('should append file to file already loaded', async () => {
      const filepath = getFixture('file-a.txt');
      const initialContents = memFs.read(filepath);
      const newPath = '/new/path/file.txt';

      await memFs[method](filepath, newPath, { append: true });

      expect(memFs.read(newPath)).toBe(initialContents);
      expect(memFs.store.get(newPath).state).toBe('modified');

      await memFs[method](filepath, newPath, { append: true });

      expect(memFs.read(newPath)).toBe(initialContents + initialContents);
    });
  });

  it('can copy directory not committed to disk', async () => {
    const sourceDir = getFixture('../../test/foo');
    const destDir = getFixture('../../test/bar');
    memFs.write(path.join(sourceDir, 'file-a.txt'), 'a');
    memFs.write(path.join(sourceDir, 'file-b.txt'), 'b');

    await memFs[method](path.join(sourceDir, '**'), destDir);

    expect(memFs.read(path.join(destDir, 'file-a.txt'))).toBe('a');
    expect(memFs.read(path.join(destDir, 'file-b.txt'))).toBe('b');
  });

  it('skips deleted in-memory files when copying a directory', async () => {
    const sourceDir = getFixture('../../test/foo');
    const destDir = getFixture('../../test/bar');
    memFs.write(path.join(sourceDir, 'file-a.txt'), 'a');
    memFs.delete(path.join(sourceDir, 'file-a.txt'));
    memFs.write(path.join(sourceDir, 'file-b.txt'), 'b');

    await memFs[method]('**', destDir, { fromBasePath: sourceDir });

    expect(() => memFs.read(path.join(destDir, 'file-a.txt'))).toThrow();
    expect(memFs.read(path.join(destDir, 'file-b.txt'))).toBe('b');
  });

  it('can copy relative directory not committed', async () => {
    const sourceDir = getFixture('../../test/foo');
    const destDir = getFixture('../../test/bar');
    memFs.write(path.join(sourceDir, 'file-a.txt'), 'a');
    memFs.write(path.join(sourceDir, 'file-b.txt'), 'b');

    await memFs[method]('**', destDir, { fromBasePath: sourceDir });

    expect(memFs.read(path.join(destDir, 'file-a.txt'))).toBe('a');
    expect(memFs.read(path.join(destDir, 'file-b.txt'))).toBe('b');
  });

  it('throws when trying to copy from a non-existing file', async () => {
    const filepath = getFixture('does-not-exits');
    const newPath = getFixture('../../test/new/path/file.txt');
    if (method === 'copy') {
      expect(() => {
        memFs[method](filepath, newPath);
      }).toThrow();
    } else {
      await expect(memFs[method](filepath, newPath)).rejects.toThrow();
    }
  });

  it('throws when trying to copy from a non-existing file with noGlob option', async () => {
    const filepath = getFixture('does-not-exits');
    const newPath = getFixture('../../test/new/path/file.txt');
    if (method === 'copy') {
      expect(() => {
        memFs[method](filepath, newPath, { noGlob: true });
      }).toThrow('Trying to copy from a source that does not exist: ');
    } else {
      await expect(memFs[method](filepath, newPath, { noGlob: true })).rejects.toThrow(
        'Trying to copy from a source that does not exist: ',
      );
    }
  });

  it('transforms file path and contents using fileTransform', async () => {
    const filepath = getFixture('file-a.txt');
    const transformedPath = getFixture('../../test/transformed/path/file.txt');
    const transformedContent = 'transformed content';

    await memFs[method](filepath, 'any', {
      fileTransform() {
        return { path: transformedPath, contents: Buffer.from(transformedContent) };
      },
    });

    expect(memFs.read(transformedPath)).toBe(transformedContent);
  });

  it('uses default fileTransform when not provided', async () => {
    const filepath = getFixture('file-a.txt');
    const initialContents = memFs.read(filepath);
    const destPath = 'new/path/file.txt';

    await memFs[method](filepath, destPath);

    expect(memFs.read(destPath)).toBe(initialContents);
  });

  it('copy by directory', async () => {
    await memFs[method](getFixture(), outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('copy by globbing', async () => {
    await memFs[method](getFixture('**'), outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('copy by mixed file and glob sources', async () => {
    await memFs[method]([getFixture('file-a.txt'), getFixture('file-tpl*')], outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, 'file-tpl.txt'))).toBe(`<%= name %>${os.EOL}`);
  });

  it('copy mixed file and directory sources', async () => {
    await memFs[method]([getFixture('file-a.txt'), getFixture('nested')], outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('copy by globbing multiple patterns', async () => {
    await memFs[method]([getFixture('**'), '!**/*tpl*'], outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
    expect(() => {
      memFs.read(path.join(outputDir, 'file-tpl.txt'));
    }).toThrow();
  });

  it('transforms files when globbing', async () => {
    // 10 total files under 'fixtures', not counting folders
    if (method === 'copy') {
      const syncTransform = vi
        .fn<
          NonNullable<NonNullable<Parameters<MemFsEditor['copy']>[2]>['fileTransform']>
        >()
        .mockImplementation(({ destinationPath, contents }) => ({
          path: destinationPath,
          contents,
        }));
      memFs.copy(getFixture('**'), outputDir, { fileTransform: syncTransform });

      expect(syncTransform).toHaveBeenCalledTimes(13);
    } else {
      const asyncTransform = vi
        .fn<
          NonNullable<
            NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>['fileTransform']
          >
        >()
        .mockImplementation(({ destinationPath, contents }) =>
          Promise.resolve({ path: destinationPath, contents }),
        );
      await memFs.copyAsync(getFixture('**'), outputDir, {
        fileTransform: asyncTransform,
      });

      expect(asyncTransform).toHaveBeenCalledTimes(13);
    }

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('accepts directory name with "."', async () => {
    await memFs[method](getFixture('**'), outputDir);

    expect(memFs.read(path.join(outputDir, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('requires destination directory when globbing', async () => {
    if (method === 'copy') {
      expect(() => {
        memFs[method](getFixture('**'), getFixture('file-a.txt'));
      }).toThrow();
    } else {
      await expect(
        memFs[method](getFixture('**'), getFixture('file-a.txt')),
      ).rejects.toThrow();
    }
  });

  it('preserve permissions', async () => {
    const filename = path.join(outputDir, 'perm.txt');
    const copyname = path.join(outputDir, 'copy-perm.txt');
    await fs.writeFile(filename, 'foo', { mode: 0o755, encoding: 'utf8' });

    await memFs[method](filename, copyname);

    await memFs.commit();
    const oldStat = await fs.stat(filename);
    const newStat = await fs.stat(copyname);

    expect(newStat.mode).toBe(oldStat.mode);
  });

  it('copy with globbing disabled', async () => {
    const newPath = path.join(outputDir, 'file.txt');
    await memFs[method](getFixture('file-(specia!-char$).txt'), newPath, {
      noGlob: true,
    });

    expect(memFs.read(newPath)).toBe(`special${os.EOL}`);
  });

  it('copy glob like file when noGlob', async () => {
    const newPath = path.join(outputDir, 'file.txt');
    await memFs[method](getFixture('[file].txt'), newPath, {
      noGlob: true,
    });

    expect(memFs.read(newPath)).toBe(`foo${os.EOL}`);
  });

  it('accepts fromBasePath', async () => {
    await memFs[method](['file-a.txt', 'nested/file.txt'], outputDir, {
      fromBasePath: path.join(import.meta.dirname, 'fixtures'),
      noGlob: true,
    });

    expect(memFs.read(path.join(outputDir, '/file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('detects fromBasePath from common prefix', async () => {
    await memFs[method](
      [getFixture('file-a.txt'), getFixture('nested/file.txt')],
      outputDir,
      {
        noGlob: true,
      },
    );

    expect(memFs.read(path.join(outputDir, '/file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(outputDir, '/nested/file.txt'))).toBe(`nested${os.EOL}`);
  });

  it('provides correct parameters to fileTransform', async () => {
    expect.hasAssertions();

    const filepath = getFixture('file-tpl.txt');
    const newPath = '/new/path/file.txt';
    const transformData = { name: 'bar' };
    const transformOptions = { async: true };

    const assertParameters = ({
      destinationPath,
      sourcePath,
      contents,
      options,
      data,
    }: {
      destinationPath: string;
      sourcePath: string;
      contents: Buffer;
      data?: unknown;
      options?: unknown;
    }): void => {
      // Verify that sourcePath is the original template file
      expect(sourcePath).toBe(filepath);
      // Verify that destPath is the target path
      expect(destinationPath).toBe(path.resolve(newPath));
      // Verify that content is the original file content
      expect(contents.toString().trim()).toBe('<%= name %>');
      // Verify that options is the same as transformOptions
      expect(options).toMatchObject(transformOptions);
      // Verify that data is the same as transformData
      expect(data).toMatchObject(transformData);
    };

    if (method === 'copy') {
      memFs.copy(filepath, newPath, {
        fileTransform({ destinationPath, sourcePath, contents, options, data }) {
          assertParameters({ destinationPath, sourcePath, contents, options, data });
          // Return unmodified path and content
          return { path: destinationPath, contents };
        },
        transformData,
        transformOptions,
      });
    } else {
      await memFs.copyAsync(filepath, newPath, {
        fileTransform({ destinationPath, sourcePath, contents, options, data }) {
          assertParameters({ destinationPath, sourcePath, contents, options, data });
          // Return unmodified path and content
          return Promise.resolve({ path: destinationPath, contents });
        },
        transformData,
        transformOptions,
      });
    }
  });

  it('rejects copying multiple files to a disk directory replaced by a pending file', async () => {
    memFs.write(outputDir, 'now a file');

    await expect(
      Promise.resolve().then(() => memFs[method](getFixture('file-*.txt'), outputDir)),
    ).rejects.toThrow('When copying multiple files, provide a directory as destination');
  });

  it('rejects copying multiple files to an in-memory-only pending file', async () => {
    const pendingFile = path.join(outputDir, 'only-in-store.txt');
    memFs.write(pendingFile, 'in memory');

    await expect(
      Promise.resolve().then(() => memFs[method](getFixture('file-*.txt'), pendingFile)),
    ).rejects.toThrow('When copying multiple files, provide a directory as destination');
  });

  it('allows copying multiple files to a disk file with a pending delete', async () => {
    const dest = path.join(outputDir, 'was-file');
    await fs.writeFile(dest, 'old file');
    memFs.delete(dest);

    await memFs[method]([getFixture('file-a.txt'), getFixture('file-tpl.txt')], dest);

    expect(memFs.read(path.join(dest, 'file-a.txt'))).toBe(`foo${os.EOL}`);
    expect(memFs.read(path.join(dest, 'file-tpl.txt'))).toBe(`<%= name %>${os.EOL}`);
  });

  it('preserves pending stat mode when copying a modified non-vinyl file', async () => {
    const filepath = getFixture('file-a.txt');
    memFs.store.add({
      contents: Buffer.from('content'),
      path: filepath,
      state: 'modified',
      stat: { mode: 0o755 },
    });
    const newPath = path.join(outputDir, 'copied-non-vinyl.txt');

    await memFs[method](filepath, newPath);

    const copiedStat = memFs.store.get(newPath).stat;

    expect(copiedStat).toBeDefined();
    expect((copiedStat?.mode ?? 0) & 0o777).toBe(0o755);
  });

  it('preserves disk file mode when copying a modified non-vinyl file without stat', async () => {
    const filename = path.join(outputDir, 'exec-non-vinyl.sh');
    await fs.writeFile(filename, '#!/bin/sh\n', { mode: 0o755, encoding: 'utf8' });
    const diskStat = await fs.stat(filename);
    memFs.store.add({
      contents: Buffer.from('#!/bin/sh\necho hi\n'),
      path: filename,
      state: 'modified',
    });
    const newPath = path.join(outputDir, 'copied-exec-non-vinyl.sh');

    await memFs[method](filename, newPath);

    expect(memFs.store.get(newPath).stat?.mode).toBe(diskStat.mode);
  });

  it('preserves disk file mode when copying a modified vinyl file without stat', async () => {
    const filename = path.join(outputDir, 'exec-vinyl.sh');
    await fs.writeFile(filename, '#!/bin/sh\n', { mode: 0o755, encoding: 'utf8' });
    const diskStat = await fs.stat(filename);
    memFs.write(filename, '#!/bin/sh\necho hi\n');
    const newPath = path.join(outputDir, 'copied-exec-vinyl.sh');

    await memFs[method](filename, newPath);

    expect(memFs.store.get(newPath).stat?.mode).toBe(diskStat.mode);
  });

  it('leaves stat null when copying a modified non-vinyl file without stat and no disk file', async () => {
    const filepath = path.join(outputDir, 'in-memory-non-vinyl.txt');
    memFs.store.add({
      contents: Buffer.from('content'),
      path: filepath,
      state: 'modified',
    });
    const newPath = path.join(outputDir, 'copied-in-memory-non-vinyl.txt');

    await memFs[method](filepath, newPath);

    expect(memFs.store.get(newPath).stat).toBeNull();
  });

  it('ignores ENAMETOOLONG from long braces-only patterns in sync copy', async () => {
    if (method !== 'copy') {
      return;
    }

    const sourceDir = path.join(outputDir, 'braces-src');
    const destDir = path.join(outputDir, 'braces-dest');
    await fs.mkdir(sourceDir, { recursive: true });
    await fs.writeFile(path.join(sourceDir, 'name0.txt'), 'matched');

    const longBraces = `{${Array.from({ length: 80 }, (_, index) => `name${String(index)}`).join(',')}}.txt`;
    memFs.copy(path.join(sourceDir, longBraces), destDir);

    expect(memFs.read(path.join(destDir, 'name0.txt'))).toBe('matched');
  });

  it('respects pending deletes when copying a single disk file', async () => {
    const filepath = getFixture('file-a.txt');
    const dest = path.join(outputDir, 'deleted-copy.txt');
    memFs.delete(filepath);

    await expect(
      Promise.resolve().then(() => memFs[method](filepath, dest)),
    ).rejects.toThrow('Trying to copy from a source that does not exist');

    await memFs[method](filepath, dest, { ignoreNoMatch: true });

    expect(memFs.exists(dest)).toBe(false);
  });
});
