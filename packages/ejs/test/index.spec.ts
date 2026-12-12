import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ejsEngine from 'ejs';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ejs } from '../src/index.ts';

describe('@mem-fs/ejs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-ejs-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('destination path', () => {
    it('does not render a destination path without EJS tags', async () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');
      const { render, renderAsync } = ejs();
      const binary = Buffer.from([0, 1, 2, 255]);
      const file = {
        sourcePath: '/templates/blob.bin.ejs',
        destinationPath: '/out/blob (1) [2] {3}.bin.ejs',
        to: '/out',
        contents: binary,
      };
      const expected = { path: '/out/blob (1) [2] {3}.bin', contents: binary };

      expect(render(file, {})).toEqual(expected);
      await expect(renderAsync(file, {})).resolves.toEqual(expected);
      expect(compile).not.toHaveBeenCalled();
    });

    it('renders a destination path with an EJS delimiter or with rmWhitespace', async () => {
      const { render, renderAsync } = ejs();
      const file = {
        sourcePath: '/templates/blob.bin',
        destinationPath: '/out/100%%>.bin',
        to: '/out',
        contents: Buffer.from([0, 1, 2, 255]),
      };
      // EJS drops a closing tag without an opening one.
      const strayClosingTag = { ...file, destinationPath: '/out/a%>b.bin' };
      const trailingSpace = { ...file, destinationPath: '/out/blob.bin ' };

      expect(render(file, {}).path).toBe('/out/100%>.bin');
      await expect(renderAsync(file, {})).resolves.toMatchObject({
        path: '/out/100%>.bin',
      });
      expect(render(strayClosingTag, {}).path).toBe('/out/ab.bin');
      await expect(renderAsync(strayClosingTag, {})).resolves.toMatchObject({
        path: '/out/ab.bin',
      });
      expect(render(trailingSpace, {}, { rmWhitespace: true }).path).toBe(
        '/out/blob.bin',
      );
    });

    it('respects a custom delimiter on destination paths', async () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');
      const { render, renderAsync } = ejs({ delimiter: '?' });
      const binary = Buffer.from([0, 1, 2, 255]);
      const plain = {
        sourcePath: '/templates/blob.bin.ejs',
        destinationPath: '/out/100%/blob.bin.ejs',
        to: '/out',
        contents: binary,
      };
      const expectedPlain = { path: '/out/100%/blob.bin', contents: binary };

      expect(render(plain, { name: 'custom' })).toEqual(expectedPlain);
      await expect(renderAsync(plain, { name: 'custom' })).resolves.toEqual(
        expectedPlain,
      );
      expect(compile).not.toHaveBeenCalled();

      const tagged = {
        ...plain,
        destinationPath: '/out/<?= name ?>/blob.bin.ejs',
      };
      const expectedTagged = { path: '/out/custom/blob.bin', contents: binary };

      expect(render(tagged, { name: 'custom' })).toEqual(expectedTagged);
      await expect(renderAsync(tagged, { name: 'custom' })).resolves.toEqual(
        expectedTagged,
      );
    });
  });

  it('exposes ejs.Options on render() and renderAsync()', () => {
    const adapter = ejs();

    expectTypeOf<Parameters<typeof adapter.render>[2]>().toEqualTypeOf<
      ejsEngine.Options | undefined
    >();
    expectTypeOf<Parameters<typeof adapter.renderAsync>[2]>().toEqualTypeOf<
      ejsEngine.Options | undefined
    >();
  });

  it('renders contents, destination paths, and strips .ejs suffix unless `to` ends with .ejs', () => {
    const { render } = ejs();
    const kept = render(
      {
        sourcePath: '/templates/hello.txt.ejs',
        destinationPath: '/out/<%= dir %>/hello.txt.ejs',
        to: '/out/<%= dir %>/hello.txt.ejs',
        contents: Buffer.from('Hello <%= name %>'),
      },
      { name: 'world', dir: 'nested' },
    );

    expect(kept).toEqual({
      path: '/out/nested/hello.txt.ejs',
      contents: 'Hello world',
    });

    const stripped = render(
      {
        sourcePath: '/templates/index.js.ejs',
        destinationPath: '/out/index.js.ejs',
        to: '/out',
        contents: Buffer.from('export const name = "<%= name %>";'),
      },
      { name: 'app' },
    );

    expect(stripped).toEqual({
      path: '/out/index.js',
      contents: 'export const name = "app";',
    });
  });

  it('applies default options from ejs(options) and lets per-call options override them', () => {
    const { render } = ejs({ delimiter: '?' });

    expect(
      render(
        {
          sourcePath: '/templates/a.txt',
          destinationPath: '/out/a.txt',
          to: '/out/a.txt',
          contents: Buffer.from('<?= name ?>'),
        },
        { name: 'custom' },
      ),
    ).toEqual({ path: '/out/a.txt', contents: 'custom' });

    expect(
      render(
        {
          sourcePath: '/templates/b.txt',
          destinationPath: '/out/b.txt',
          to: '/out/b.txt',
          contents: Buffer.from('<$= name $>'),
        },
        { name: 'override' },
        { delimiter: '$' },
      ),
    ).toEqual({ path: '/out/b.txt', contents: 'override' });
  });

  it('resolves EJS partials relative to sourcePath and destinationPath', () => {
    const { render } = ejs();
    fs.writeFileSync(path.join(tmpDir, 'partial.ejs'), 'from-partial');
    const src = path.join(tmpDir, 'main.ejs');
    const out = path.join(tmpDir, 'out.txt');

    const fromSource = render(
      {
        sourcePath: src,
        destinationPath: out,
        to: out,
        contents: Buffer.from("<%- include('partial.ejs') %>"),
      },
      {},
    );

    expect(fromSource).toEqual({ path: out, contents: 'from-partial' });

    const inline = render(
      {
        destinationPath: out,
        to: out,
        contents: Buffer.from("inline + <%- include('partial.ejs') %>"),
      },
      {},
    );

    expect(inline).toEqual({ path: out, contents: 'inline + from-partial' });
  });

  it('skips binary buffers when sourcePath is provided', async () => {
    const { render, renderAsync } = ejs();
    const binary = Buffer.concat([
      Buffer.from([0, 1, 2, 255]),
      Buffer.from('<%= name %>'),
    ]);

    const file = {
      sourcePath: '/templates/blob.bin',
      destinationPath: '/out/blob.bin',
      to: '/out/blob.bin',
      contents: binary,
    };

    expect(render(file, { name: 'ignored' })).toEqual({
      path: '/out/blob.bin',
      contents: binary,
    });
    await expect(renderAsync(file, { name: 'ignored' })).resolves.toEqual({
      path: '/out/blob.bin',
      contents: binary,
    });
  });

  it('rejects async EJS options in synchronous render()', () => {
    const { render } = ejs();

    expect(() =>
      render(
        {
          sourcePath: '/tpl.ejs',
          destinationPath: '/out.txt',
          to: '/out.txt',
          contents: Buffer.from('<%= name %>'),
        },
        { name: 'x' },
        { async: true },
      ),
    ).toThrow(
      '@mem-fs/ejs: render() does not support async EJS rendering; use renderAsync() (or copyTplAsync()) instead',
    );
  });

  it('supports async EJS rendering and path rendering in renderAsync()', async () => {
    const { renderAsync } = ejs();
    const result = await renderAsync(
      {
        sourcePath: '/templates/async.txt.ejs',
        destinationPath: '/out/<%= dir %>/async.txt.ejs',
        to: '/out',
        contents: Buffer.from('<%= await getValue() %>'),
      },
      { dir: 'sub', getValue: () => Promise.resolve('resolved') },
      { async: true },
    );

    expect(result).toEqual({
      path: '/out/sub/async.txt',
      contents: 'resolved',
    });
  });

  it('handles inline rendering (undefined sourcePath) in renderAsync()', async () => {
    const { renderAsync } = ejs();
    const result = await renderAsync(
      {
        destinationPath: '/out/README.md',
        to: '/out/README.md',
        contents: Buffer.from('Hello <%= name %>'),
      },
      { name: 'async-inline' },
    );

    expect(result).toEqual({
      path: '/out/README.md',
      contents: 'Hello async-inline',
    });
  });
});
