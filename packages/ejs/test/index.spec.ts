import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { create as createStore } from 'mem-fs';
import { create as createEditor, type MemFsEditorFile } from 'mem-fs-editor';
import { ejs, render, renderAsync } from '../src/index.ts';

describe('@mem-fs/ejs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-ejs-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('renders file contents, destination paths, and strips .ejs suffix via copyTpl()', () => {
    const editor = createEditor(createStore<MemFsEditorFile>(), { template: ejs });
    const src = path.join(tmpDir, 'hello.txt.ejs');
    fs.writeFileSync(src, 'Hello <%= name %>');

    editor.copyTpl(src, path.join(tmpDir, 'out', '<%= dir %>', 'hello.txt.ejs'), {
      name: 'world',
      dir: 'nested',
    });
    expect(editor.read(path.join(tmpDir, 'out', 'nested', 'hello.txt.ejs'))).toBe(
      'Hello world',
    );

    editor.copyTpl(src, path.join(tmpDir, 'out', 'hello.txt'), { name: 'world' });
    expect(editor.read(path.join(tmpDir, 'out', 'hello.txt'))).toBe('Hello world');
  });

  it('strips trailing .ejs when copying a directory glob', () => {
    const editor = createEditor(createStore<MemFsEditorFile>(), { template: ejs });
    const tplDir = path.join(tmpDir, 'templates');
    fs.mkdirSync(tplDir);
    fs.writeFileSync(
      path.join(tplDir, 'index.js.ejs'),
      'export const name = "<%= name %>";',
    );

    editor.copyTpl(tplDir, path.join(tmpDir, 'out'), { name: 'app' });
    expect(editor.read(path.join(tmpDir, 'out', 'index.js'))).toBe(
      'export const name = "app";',
    );
  });

  it('resolves EJS partials relative to sourcePath and destinationPath', () => {
    const editor = createEditor(createStore<MemFsEditorFile>(), { template: ejs });
    fs.writeFileSync(path.join(tmpDir, 'partial.ejs'), 'from-partial');
    const src = path.join(tmpDir, 'main.ejs');
    fs.writeFileSync(src, "<%- include('partial.ejs') %>");

    const out = path.join(tmpDir, 'out.txt');
    editor.copyTpl(src, out, {});
    expect(editor.read(out)).toBe('from-partial');

    editor.appendTpl(out, " + <%- include('partial.ejs') %>", {});
    expect(editor.read(out)).toBe(`from-partial${os.EOL} + from-partial`);
  });

  it('skips binary files without corrupting their bytes', async () => {
    const editor = createEditor(createStore<MemFsEditorFile>(), { template: ejs });
    const binary = Buffer.concat([
      Buffer.from([0, 1, 2, 255]),
      Buffer.from('<%= name %>'),
    ]);
    const src = path.join(tmpDir, 'blob.bin');
    fs.writeFileSync(src, binary);

    const syncDest = path.join(tmpDir, 'sync.bin');
    editor.copyTpl(src, syncDest, { name: 'ignored' });
    expect(editor.read(syncDest, { raw: true })).toEqual(binary);

    const asyncDest = path.join(tmpDir, 'async.bin');
    await editor.copyTplAsync(src, asyncDest, { name: 'ignored' });
    expect(editor.read(asyncDest, { raw: true })).toEqual(binary);
  });

  it('rejects async EJS options in synchronous render()', () => {
    expect(() =>
      render({
        sourcePath: '/tpl.ejs',
        destinationPath: '/out.txt',
        to: '/out.txt',
        contents: Buffer.from('<%= name %>'),
        data: { name: 'x' },
        options: { async: true },
      }),
    ).toThrow('Async EJS rendering is not supported');
  });

  it('supports async EJS rendering in copyTplAsync()', async () => {
    const editor = createEditor(createStore<MemFsEditorFile>(), { template: ejs });
    const src = path.join(tmpDir, 'async.txt.ejs');
    fs.writeFileSync(src, '<%= await getValue() %>');

    const dest = path.join(tmpDir, 'async.txt');
    await editor.copyTplAsync(
      src,
      dest,
      { getValue: () => Promise.resolve('resolved') },
      { transformOptions: { async: true } },
    );
    expect(editor.read(dest)).toBe('resolved');
  });

  it('handles inline rendering (undefined sourcePath) in renderAsync()', async () => {
    const result = await renderAsync({
      destinationPath: '/out/README.md',
      to: '/out/README.md',
      contents: Buffer.from('Hello <%= name %>'),
      data: { name: 'async-inline' },
    });

    expect(result).toEqual({
      path: '/out/README.md',
      contents: 'Hello async-inline',
    });
  });
});
