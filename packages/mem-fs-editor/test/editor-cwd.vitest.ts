import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { describe, beforeEach, afterEach, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';

describe('#create(store, { cwd })', () => {
  let base: string;
  let memFs: MemFsEditor;

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'mem-fs-editor-cwd-'));
    memFs = create(createMemFs<MemFsEditorFile>(), { cwd: base });
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('resolves the cwd option to an absolute path', () => {
    const editor = create(createMemFs<MemFsEditorFile>(), {
      cwd: path.join(base, 'nested'),
    });

    expect(editor.cwd).toBe(path.resolve(base, 'nested'));
  });

  it('leaves the cwd undefined by default', () => {
    const editor = create(createMemFs<MemFsEditorFile>());

    expect(editor.cwd).toBeUndefined();
  });

  it('path() returns the editor base', () => {
    expect(memFs.path()).toBe(base);
  });

  it('path() joins segments against the editor base', () => {
    expect(memFs.path('src', 'a.js')).toBe(path.join(base, 'src', 'a.js'));
  });

  it('path() lets an absolute segment reset the resolution', () => {
    expect(memFs.path('src', path.resolve('elsewhere'))).toBe(path.resolve('elsewhere'));
  });

  it('path() skips undefined segments', () => {
    const notGiven: string | undefined = undefined;

    expect(memFs.path(notGiven)).toBe(base);

    expect(memFs.path(notGiven, 'a.js', notGiven)).toBe(path.join(base, 'a.js'));
  });

  it('path() keeps the construction-time cwd after process.chdir()', () => {
    const originalCwd = process.cwd();
    process.chdir(base);
    try {
      const editor = create(createMemFs<MemFsEditorFile>());
      const frozenCwd = process.cwd();

      process.chdir(path.join(os.tmpdir()));

      expect(editor.path('a.js')).toBe(path.join(frozenCwd, 'a.js'));

      editor.write('chdir-proof.txt', 'x');

      expect(editor.store.existsInMemory(path.join(frozenCwd, 'chdir-proof.txt'))).toBe(
        true,
      );
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('path() resolves against process.cwd() without an editor cwd', () => {
    const editor = create(createMemFs<MemFsEditorFile>());

    expect(editor.path('a.js')).toBe(path.resolve('a.js'));
  });

  it('resolves write(), exists() and read() against the cwd', () => {
    memFs.write('file.txt', 'contents');

    expect(memFs.exists('file.txt')).toBe(true);
    expect(memFs.read('file.txt')).toBe('contents');
    expect(memFs.store.existsInMemory(path.join(base, 'file.txt'))).toBe(true);
  });

  it('leaves absolute paths untouched', () => {
    const outside = path.join(base, 'outside');
    memFs.write(outside, 'absolute');

    expect(memFs.read(outside)).toBe('absolute');
  });

  it('resolves append() against the cwd', () => {
    memFs.write('append.txt', 'one');
    memFs.append('append.txt', 'two');

    expect(memFs.read('append.txt')).toBe(`one${os.EOL}two`);
  });

  it('renders appendTpl() with the destination path resolved against the cwd', () => {
    const editor = create(createMemFs<MemFsEditorFile>(), {
      cwd: base,
      template: {
        render: (file) => ({
          contents: `${file.destinationPath}:${file.contents.toString()}`,
        }),
      },
    });

    editor.write('tpl.txt', 'base');
    editor.appendTpl('tpl.txt', 'added');

    expect(editor.read('tpl.txt')).toBe(
      `base${os.EOL}${path.join(base, 'tpl.txt')}:added`,
    );
  });

  it('resolves writeJSON(), readJSON() and extendJSON() against the cwd', () => {
    memFs.writeJSON('package.json', { name: 'foo' });
    memFs.extendJSON('package.json', { version: '1.0.0' });

    expect(memFs.readJSON('package.json')).toEqual({
      name: 'foo',
      version: '1.0.0',
    });
    expect(memFs.store.existsInMemory(path.join(base, 'package.json'))).toBe(true);
  });

  it('resolves glob() and globAsync() patterns against the cwd', async () => {
    await mkdir(path.join(base, 'src'));
    await writeFile(path.join(base, 'src', 'disk.js'), '');
    memFs.write('src/store.js', '');

    const expected = [
      path.join(base, 'src', 'disk.js'),
      path.join(base, 'src', 'store.js'),
    ];

    expect(memFs.glob('src/*.js')).toEqual(expected);
    await expect(memFs.globAsync('src/*.js')).resolves.toEqual(expected);
  });

  it('lets fromBasePath take precedence over the cwd in glob()', () => {
    memFs.write(path.join(base, 'nested', 'file.txt'), '');
    memFs.write('file.txt', '');

    expect(
      // oxlint-disable-next-line typescript/no-deprecated -- fromBasePath stays honored while deprecated
      memFs.glob('*.txt', { fromBasePath: path.join(base, 'nested') }),
    ).toEqual([path.join(base, 'nested', 'file.txt')]);
  });

  it('resolves delete() patterns against the cwd', () => {
    memFs.write('del/a.txt', 'a');
    memFs.write('del/keep/b.txt', 'b');
    memFs.delete(['del/**', '!del/keep/**']);

    expect(memFs.exists('del/a.txt')).toBe(false);
    expect(memFs.exists('del/keep/b.txt')).toBe(true);
  });

  it('lets fromBasePath take precedence over the cwd in delete()', () => {
    memFs.write(path.join(base, 'nested', 'a.txt'), 'a');
    // oxlint-disable-next-line typescript/no-deprecated -- fromBasePath stays honored while deprecated
    memFs.delete('*.txt', { fromBasePath: path.join(base, 'nested') });

    expect(memFs.exists(path.join(base, 'nested', 'a.txt'))).toBe(false);
  });

  it('copies a single file relative to the cwd', () => {
    memFs.write('src/a.js', 'A');
    memFs.copy('src/a.js', 'out.js');

    expect(memFs.read('out.js')).toBe('A');
    expect(memFs.store.existsInMemory(path.join(base, 'out.js'))).toBe(true);
  });

  it('copies globbed files into a directory relative to the cwd', () => {
    memFs.write('src/a.js', 'A');
    memFs.write('src/b.js', 'B');
    memFs.copy('src/*.js', 'dist');

    expect(memFs.read('dist/src/a.js')).toBe('A');
    expect(memFs.read('dist/src/b.js')).toBe('B');
  });

  it('lets fromBasePath take precedence over the cwd in copy()', () => {
    memFs.write(path.join(base, 'nested', 'a.txt'), 'a');
    memFs.copy('*.txt', 'copied', { fromBasePath: path.join(base, 'nested') });

    expect(memFs.read(path.join(base, 'copied', 'a.txt'))).toBe('a');
  });

  it('copies a single file relative to the cwd with copyAsync()', async () => {
    memFs.write('src/a.js', 'A');
    await memFs.copyAsync('src/a.js', 'out-async.js');

    expect(memFs.read('out-async.js')).toBe('A');
  });

  it('copies multiple files relative to the cwd with copyAsync()', async () => {
    memFs.write('src/a.js', 'A');
    memFs.write('src/b.js', 'B');
    await memFs.copyAsync(['src/a.js', 'src/b.js'], 'dist-async');

    expect(memFs.read('dist-async/src/a.js')).toBe('A');
    expect(memFs.read('dist-async/src/b.js')).toBe('B');
  });

  it('renders copyTpl() relative to the cwd', () => {
    memFs.write('template.ejs', 'Hello <%= name %>!');
    memFs.copyTpl('template.ejs', 'hello.txt', { name: 'World' });

    expect(memFs.read('hello.txt')).toBe('Hello World!');
  });

  it('moves a file relative to the cwd', () => {
    memFs.write('from.txt', 'A');
    memFs.move('from.txt', 'to.txt');

    expect(memFs.exists('from.txt')).toBe(false);
    expect(memFs.read('to.txt')).toBe('A');
  });

  it('dumps paths relative to the cwd by default', () => {
    memFs.write('nested/file.txt', 'x');

    expect(memFs.dump()).toEqual({
      'nested/file.txt': { contents: 'x', state: 'modified' },
    });
  });

  it('lets an explicit cwd take precedence over the editor cwd in dump()', () => {
    memFs.write('nested/file.txt', 'x');

    expect(memFs.dump(path.join(base, 'nested'))).toEqual({
      'file.txt': { contents: 'x', state: 'modified' },
    });
  });
});

describe('#create(store) without a cwd', () => {
  it('keeps resolving relative paths against process.cwd()', () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    memFs.write('mem-fs-editor-default-cwd.txt', 'default');

    expect(memFs.read('mem-fs-editor-default-cwd.txt')).toBe('default');
    expect(
      memFs.store.existsInMemory(path.resolve('mem-fs-editor-default-cwd.txt')),
    ).toBe(true);
    expect(Object.keys(memFs.dump())).toEqual(['mem-fs-editor-default-cwd.txt']);
  });
});
