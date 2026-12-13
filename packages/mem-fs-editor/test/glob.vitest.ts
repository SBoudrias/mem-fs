/* oxlint-disable typescript/no-deprecated -- intentionally testing the deprecated fromBasePath option */
import { describe, beforeEach, it, expect } from 'vitest';
import path from 'node:path';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

describe.each(['glob', 'globAsync'] as const)('#%s()', (method) => {
  let memFs: MemFsEditor;
  const fromBasePath = getFixture();

  // `glob` returns the paths, `globAsync` a promise of them.
  const run = (...args: Parameters<MemFsEditor['glob']>): Promise<string[]> =>
    Promise.resolve().then(() => memFs[method](...args));

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it('finds the files on disk, relative to fromBasePath', async () => {
    await expect(run('file-tpl*.txt', { fromBasePath })).resolves.toEqual([
      getFixture('file-tpl-custom-delimiter.txt'),
      getFixture('file-tpl-include.txt'),
      getFixture('file-tpl-partial.txt'),
      getFixture('file-tpl.txt'),
    ]);
  });

  it('finds absolute patterns', async () => {
    await expect(run(getFixture('file-a.*').replaceAll('\\', '/'))).resolves.toEqual([
      getFixture('file-a.txt'),
    ]);
  });

  it('finds the files only in the store', async () => {
    memFs.write(getFixture('file-tpl-new.txt'), 'new');

    await expect(run('file-tpl*.txt', { fromBasePath })).resolves.toContain(
      getFixture('file-tpl-new.txt'),
    );
  });

  it('finds the files only in the store with the glob options', async () => {
    const storeOnly = path.resolve('/store-only');
    memFs.write(path.join(storeOnly, '.dot.txt'), 'dot');
    memFs.write(path.join(storeOnly, 'file.txt'), 'file');

    await expect(run('*.txt', { fromBasePath: storeOnly })).resolves.toEqual([
      path.join(storeOnly, 'file.txt'),
    ]);
    await expect(
      run('*.txt', { fromBasePath: storeOnly, globOptions: { dot: true } }),
    ).resolves.toEqual([
      path.join(storeOnly, '.dot.txt'),
      path.join(storeOnly, 'file.txt'),
    ]);
  });

  it('matches the files only in the store ignoring case', async () => {
    const storeOnly = path.resolve('/store-only');
    memFs.write(path.join(storeOnly, 'FILE.TXT'), 'file');

    await expect(run('*.txt', { fromBasePath: storeOnly })).resolves.toEqual([]);
    await expect(
      run('*.txt', {
        fromBasePath: storeOnly,
        globOptions: { caseSensitiveMatch: false },
      }),
    ).resolves.toEqual([path.join(storeOnly, 'FILE.TXT')]);
  });

  it('leaves out the files deleted in the store', async () => {
    memFs.delete(getFixture('file-tpl.txt'));

    await expect(run('file-tpl*.txt', { fromBasePath })).resolves.not.toContain(
      getFixture('file-tpl.txt'),
    );
  });

  it('excludes negated patterns', async () => {
    memFs.write(getFixture('file-tpl-new.txt'), 'new');

    await expect(
      run(['file-tpl*.txt', '!file-tpl-*.txt'], { fromBasePath }),
    ).resolves.toEqual([getFixture('file-tpl.txt')]);
  });

  it('applies the negated patterns to the disk and the store alike, whatever their order', async () => {
    memFs.write(getFixture('file-tpl-new.txt'), 'new');

    await expect(
      run(['file-tpl*.txt', '!file-tpl*.txt', 'file-tpl-*.txt'], { fromBasePath }),
    ).resolves.toEqual([]);
  });

  it('throws on the removed globOptions.cwd', async () => {
    // `cwd` is no longer typed, as JavaScript callers could still pass it.
    const globOptions = { cwd: fromBasePath, dot: false };

    await expect(run('*.txt', { fromBasePath, globOptions })).rejects.toThrow(
      '`globOptions.cwd` was removed, pass `fromBasePath` instead',
    );
  });

  it('throws on the removed storeMatchOptions', async () => {
    // `storeMatchOptions` is no longer typed, as JavaScript callers could still pass it.
    const options = { fromBasePath, storeMatchOptions: { dot: true } };

    await expect(run('*.txt', options)).rejects.toThrow(
      '`storeMatchOptions` was removed, pass the matching options in `globOptions`',
    );
  });

  it('returns each file once', async () => {
    memFs.write(getFixture('file-a.txt'), 'changed');

    await expect(run('file-a.txt', { fromBasePath })).resolves.toEqual([
      getFixture('file-a.txt'),
    ]);
  });

  it('returns the paths relative to the base with forward slashes', async () => {
    memFs.write(getFixture('file-tpl-new.txt'), 'new');

    await expect(run('file-tpl*.txt', { fromBasePath, relative: true })).resolves.toEqual(
      [
        'file-tpl-custom-delimiter.txt',
        'file-tpl-include.txt',
        'file-tpl-new.txt',
        'file-tpl-partial.txt',
        'file-tpl.txt',
      ],
    );
  });

  it('sorts the relative paths as they are returned', async () => {
    // Sorted as absolute paths, `nested/-.txt` would come after `file-a.txt`
    // (`/base/f…` before `/base/nested/-…`); relative to `nested`, `-.txt`
    // sorts before `../file-a.txt`.
    const base = getFixture('nested');
    memFs.write(path.join(base, '-.txt'), 'dash');

    const results = await run(['-.txt', '../file-a.txt'], {
      fromBasePath: base,
      relative: true,
    });

    expect(results).toEqual(['-.txt', '../file-a.txt']);
  });

  it('roots the relative paths at fromBasePath when it is given', async () => {
    memFs.write(getFixture('nested/new.txt'), 'new');

    await expect(
      run(['nested/**', '!nested/keep/**'], { fromBasePath, relative: true }),
    ).resolves.toEqual(['nested/file.txt', 'nested/new.txt']);
  });

  it('returns forward slashes relative to a windows-style base', async () => {
    // On posix, the drive prefix is only a directory name: both paths resolve
    // against it alike, so the conversion runs identically on every platform.
    const winBase = String.raw`C:\base`;
    memFs.write(path.join(winBase, 'nested', 'file.txt'), 'win');
    memFs.write(path.join(winBase, 'nested', 'deeper', 'file.txt'), 'win');

    await expect(
      run('nested/**/*.txt', { fromBasePath: winBase, relative: true }),
    ).resolves.toEqual(['nested/deeper/file.txt', 'nested/file.txt']);
  });

  it('roots the relative results at the cwd constructor option', async () => {
    const editor = create(createMemFs<MemFsEditorFile>(), { cwd: fromBasePath });
    editor.write(path.join(fromBasePath, 'file-tpl-new.txt'), 'new');

    const results = await Promise.resolve(
      editor[method]('file-tpl*.txt', { relative: true }),
    );

    expect(results).toEqual([
      'file-tpl-custom-delimiter.txt',
      'file-tpl-include.txt',
      'file-tpl-new.txt',
      'file-tpl-partial.txt',
      'file-tpl.txt',
    ]);
  });
});
