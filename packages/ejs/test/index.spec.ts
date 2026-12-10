import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ejsEngine from 'ejs';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ejs } from '../src/index.ts';

const upper = (value: unknown): string => String(value).toUpperCase();
const lower = (value: unknown): string => String(value).toLowerCase();

const renderFile = (
  name: string,
  contents: string,
  options?: ejsEngine.Options,
): ReturnType<ReturnType<typeof ejs>['render']> =>
  ejs().render(
    {
      sourcePath: `/templates/${name}`,
      destinationPath: `/out/${name}`,
      to: '/out',
      contents: Buffer.from(contents),
    },
    { name: 'data' },
    options,
  );

describe('@mem-fs/ejs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-ejs-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('compiled templates', () => {
    it('compiles a template once for renders with different contexts', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');

      const first = renderFile('context.txt', '<%= this.name %> <%= name %>', {
        context: { name: 'first' },
      });
      const second = renderFile('context.txt', '<%= this.name %> <%= name %>', {
        context: { name: 'second' },
      });

      expect(first.contents).toBe('first data');
      expect(second.contents).toBe('second data');
      expect(compile).toHaveBeenCalledOnce();
    });

    it('compiles a template again when its contents or options change', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');

      expect(renderFile('changed.txt', 'a <%= name %>').contents).toBe('a data');
      expect(renderFile('changed.txt', 'b <%= name %>').contents).toBe('b data');
      expect(
        renderFile('changed.txt', 'b <?= name ?>', { delimiter: '?' }).contents,
      ).toBe('b data');
      expect(renderFile('changed.txt', 'b <%= name %>').contents).toBe('b data');
      expect(compile).toHaveBeenCalledTimes(3);
    });

    it('compiles a template again for another function option', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');

      expect(renderFile('escape.txt', '<%= name %>', { escape: upper }).contents).toBe(
        'DATA',
      );
      expect(renderFile('escape.txt', '<%= name %>', { escape: upper }).contents).toBe(
        'DATA',
      );
      expect(renderFile('escape.txt', '<%= name %>', { escape: lower }).contents).toBe(
        'data',
      );
      expect(compile).toHaveBeenCalledTimes(2);
    });

    it('compiles a template once whatever the options EJS does not read', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');
      const circular: { self?: unknown } = {};
      circular.self = circular;
      const first: ejsEngine.Options & Record<string, unknown> = { circular };
      const second: ejsEngine.Options & Record<string, unknown> = { other: 'value' };

      expect(renderFile('unread.txt', '<%= name %>', first).contents).toBe('data');
      expect(renderFile('unread.txt', '<%= name %>', second).contents).toBe('data');
      expect(compile).toHaveBeenCalledOnce();
    });

    it('applies `scope`, the EJS 1 name of `context`', () => {
      const options: ejsEngine.Options & { scope?: unknown } = {
        scope: { name: 'scope' },
      };

      expect(renderFile('scope.txt', '<%= this.name %>', options).contents).toBe('scope');
    });

    it('drops the least recently used template past 2000', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');

      renderFile('evicted.txt', 'evicted');
      for (let index = 0; index < 2000; index += 1) {
        renderFile(`filler-${index}.txt`, `filler ${index}`);
      }

      renderFile('evicted.txt', 'evicted');

      expect(compile).toHaveBeenCalledTimes(2002);
    });

    it('does not render a destination path without EJS tags', () => {
      const compile = vi.spyOn(ejsEngine.Template.prototype, 'compile');
      const binary = Buffer.from([0, 1, 2, 255]);

      const result = ejs().render(
        {
          sourcePath: '/templates/blob.bin.ejs',
          destinationPath: '/out/blob (1) [2] {3}.bin.ejs',
          to: '/out',
          contents: binary,
        },
        {},
      );

      expect(result).toEqual({ path: '/out/blob (1) [2] {3}.bin', contents: binary });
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
      const trailingSpace = { ...file, destinationPath: '/out/blob.bin ' };

      expect(render(file, {}).path).toBe('/out/100%>.bin');
      await expect(renderAsync(file, {})).resolves.toMatchObject({
        path: '/out/100%>.bin',
      });
      expect(render(trailingSpace, {}, { rmWhitespace: true }).path).toBe(
        '/out/blob.bin',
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
