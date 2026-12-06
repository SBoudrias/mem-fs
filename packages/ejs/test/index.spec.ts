import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type ejsEngine from 'ejs';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import { ejs, render, renderAsync } from '../src/index.ts';

describe('@mem-fs/ejs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-ejs-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('exposes ejs.Options on render() and renderAsync()', () => {
    expectTypeOf<Parameters<typeof render>[0]['options']>().toEqualTypeOf<
      ejsEngine.Options | undefined
    >();
    expectTypeOf<Parameters<typeof renderAsync>[0]['options']>().toEqualTypeOf<
      ejsEngine.Options | undefined
    >();
    expect(ejs).toEqual({ render, renderAsync });
  });

  it('renders contents, destination paths, and strips .ejs suffix unless `to` ends with .ejs', () => {
    const kept = render({
      sourcePath: '/templates/hello.txt.ejs',
      destinationPath: '/out/<%= dir %>/hello.txt.ejs',
      to: '/out/<%= dir %>/hello.txt.ejs',
      contents: Buffer.from('Hello <%= name %>'),
      data: { name: 'world', dir: 'nested' },
    });
    expect(kept).toEqual({
      path: '/out/nested/hello.txt.ejs',
      contents: 'Hello world',
    });

    const stripped = render({
      sourcePath: '/templates/index.js.ejs',
      destinationPath: '/out/index.js.ejs',
      to: '/out',
      contents: Buffer.from('export const name = "<%= name %>";'),
      data: { name: 'app' },
    });
    expect(stripped).toEqual({
      path: '/out/index.js',
      contents: 'export const name = "app";',
    });
  });

  it('resolves EJS partials relative to sourcePath and destinationPath', () => {
    fs.writeFileSync(path.join(tmpDir, 'partial.ejs'), 'from-partial');
    const src = path.join(tmpDir, 'main.ejs');
    const out = path.join(tmpDir, 'out.txt');

    const fromSource = render({
      sourcePath: src,
      destinationPath: out,
      to: out,
      contents: Buffer.from("<%- include('partial.ejs') %>"),
      data: {},
    });
    expect(fromSource).toEqual({ path: out, contents: 'from-partial' });

    const inline = render({
      destinationPath: out,
      to: out,
      contents: Buffer.from("inline + <%- include('partial.ejs') %>"),
      data: {},
    });
    expect(inline).toEqual({ path: out, contents: 'inline + from-partial' });
  });

  it('skips binary buffers when sourcePath is provided', async () => {
    const binary = Buffer.concat([
      Buffer.from([0, 1, 2, 255]),
      Buffer.from('<%= name %>'),
    ]);

    const syncResult = render({
      sourcePath: '/templates/blob.bin',
      destinationPath: '/out/blob.bin',
      to: '/out/blob.bin',
      contents: binary,
      data: { name: 'ignored' },
    });
    expect(syncResult).toEqual({ path: '/out/blob.bin', contents: binary });

    const asyncResult = await renderAsync({
      sourcePath: '/templates/blob.bin',
      destinationPath: '/out/blob.bin',
      to: '/out/blob.bin',
      contents: binary,
      data: { name: 'ignored' },
    });
    expect(asyncResult).toEqual({ path: '/out/blob.bin', contents: binary });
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

  it('supports async EJS rendering and path rendering in renderAsync()', async () => {
    const result = await renderAsync({
      sourcePath: '/templates/async.txt.ejs',
      destinationPath: '/out/<%= dir %>/async.txt.ejs',
      to: '/out',
      contents: Buffer.from('<%= await getValue() %>'),
      data: { dir: 'sub', getValue: () => Promise.resolve('resolved') },
      options: { async: true },
    });
    expect(result).toEqual({
      path: '/out/sub/async.txt',
      contents: 'resolved',
    });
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
