import os from 'node:os';
import path from 'node:path';
import { describe, beforeEach, it, expect } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import { ejs } from '@mem-fs/ejs';
import {
  type MemFsEditor,
  type MemFsEditorFile,
  type MergeFormat,
  type RenderFormat,
  create,
} from '../src/index.ts';

const dir = path.join(os.tmpdir(), 'mem-fs-editor-formats');
const file = (...segments: string[]): string => path.join(dir, ...segments);

const upper: RenderFormat<{ name: string }> = {
  render: ({ contents, destinationPath }, { name }) => ({
    path: destinationPath.replace(/\.up$/v, ''),
    contents: `${contents.toString().toUpperCase()}${name}`,
  }),
};

const lines: MergeFormat = {
  parse: (text): Record<string, string> =>
    Object.fromEntries(
      text.split('\n').map((line): [string, string] => {
        const [key = '', value = ''] = line.split('=');
        return [key, value];
      }),
    ),
  stringify: (value) =>
    Object.entries(typeof value === 'object' && value !== null ? value : {})
      .map(([key, entry]) => `${key}=${String(entry)}`)
      .join('\n'),
};

const named = (name: string): MergeFormat => ({ merge: () => name });

describe('formats', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>(), {
      renderFormats: { '*.up': upper },
      mergeFormats: { '*.properties': lines },
    });
  });

  describe('#render()', () => {
    it('renders a template with the render format of its file name', () => {
      memFs.write(file('templates/a.txt.up'), 'foo');
      memFs.render(file('templates/a.txt.up'), file('out/a.txt.up'), { name: '!' });

      expect(memFs.read(file('out/a.txt'))).toBe('FOO!');
    });

    it('copies a template without a render format as it is', () => {
      memFs.write(file('templates/a.txt'), 'foo');
      memFs.render(file('templates/a.txt'), file('out/a.txt'), { name: '!' });

      expect(memFs.read(file('out/a.txt'))).toBe('foo');
    });

    it('writes to the destination path when the format returns no path', () => {
      memFs.registerRenderFormat('*.same', { render: () => ({ contents: 'same' }) });
      memFs.write(file('templates/a.same'), 'foo');
      memFs.render(file('templates/a.same'), file('out/a.same'));

      expect(memFs.read(file('out/a.same'))).toBe('same');
    });

    it('gives the render options and the destination to the format', () => {
      memFs.registerRenderFormat('*.opt', {
        render: ({ to }, _data, options) => ({
          contents: `${path.basename(to)} ${String(options)}`,
        }),
      });
      memFs.write(file('templates/a.opt'), 'foo');
      memFs.render(file('templates/a.opt'), file('out/b.opt'), {}, { renderOptions: 1 });

      expect(memFs.read(file('out/b.opt'))).toBe('b.opt 1');
    });

    it('throws for a format without render', () => {
      memFs.registerRenderFormat('*.async', {
        renderAsync: () => ({ contents: 'async' }),
      });
      memFs.write(file('templates/a.async'), 'foo');

      expect(() => {
        memFs.render(file('templates/a.async'), file('out/a.async'));
      }).toThrow(/has no `render`, use renderAsync\(\)/v);
    });
  });

  describe('#renderAsync()', () => {
    it('renders with the render of the format', async () => {
      memFs.write(file('templates/a.txt.up'), 'foo');
      await memFs.renderAsync(file('templates/a.txt.up'), file('out/a.txt.up'), {
        name: '!',
      });

      expect(memFs.read(file('out/a.txt'))).toBe('FOO!');
    });

    it('prefers the renderAsync of the format', async () => {
      memFs.registerRenderFormat('*.async', {
        render: () => ({ contents: 'sync' }),
        renderAsync: async () => {
          await Promise.resolve();
          return { contents: 'async' };
        },
      });
      memFs.write(file('templates/a.async'), 'foo');
      await memFs.renderAsync(file('templates/a.async'), file('out/a.async'));

      expect(memFs.read(file('out/a.async'))).toBe('async');
    });

    it('copies a template without a render format as it is', async () => {
      memFs.write(file('templates/a.txt'), 'foo');
      await memFs.renderAsync(file('templates/a.txt'), file('out/a.txt'));

      expect(memFs.read(file('out/a.txt'))).toBe('foo');
    });
  });

  describe('file name patterns', () => {
    it('uses the most specific pattern, the first registered among equals', () => {
      memFs
        .registerMergeFormat('*.yml', named('yml'))
        .registerMergeFormat('app.*.yml', named('app'))
        .registerMergeFormat('*.app.yml', named('other'));

      memFs.merge(file('config.yml'), {});
      memFs.merge(file('app.dev.yml'), {});
      memFs.merge(file('app.app.yml'), {});

      expect(memFs.read(file('config.yml'))).toBe('yml');
      expect(memFs.read(file('app.dev.yml'))).toBe('app');
      expect(memFs.read(file('app.app.yml'))).toBe('app');
    });

    it('matches the name of the file, not its folder', () => {
      expect(() => memFs.mergeFormatFor(file('a.properties', 'file.txt'))).toThrow(
        /No merge format for/v,
      );
    });
  });

  describe('#merge()', () => {
    it('merges into a json file with the json option', () => {
      memFs.write(file('package.json'), '{"name":"app","scripts":{"build":"tsc"}}');
      memFs.merge(file('package.json'), { scripts: { test: 'vitest' } });

      expect(memFs.readJSON(file('package.json'))).toEqual({
        name: 'app',
        scripts: { build: 'tsc', test: 'vitest' },
      });
    });

    it('creates the file, with the space option', () => {
      memFs.merge(file('new.json'), { a: 1 }, { space: 4 });

      expect(memFs.read(file('new.json'))).toBe('{\n    "a": 1\n}\n');
    });

    it('merges with the parse and stringify of the format', () => {
      memFs.write(file('app.properties'), 'a=1\nb=2');
      memFs.merge(file('app.properties'), { b: '3', c: '4' });

      expect(memFs.read(file('app.properties'))).toBe('a=1\nb=3\nc=4');
    });

    it('replaces a value which is not an object', () => {
      memFs.write(file('value.json'), '1');
      memFs.merge(file('value.json'), { a: 1 });

      expect(memFs.readJSON(file('value.json'))).toEqual({ a: 1 });
    });

    it('merges with the merge of the format, on the current text', () => {
      memFs.registerMergeFormat('*.txt', {
        merge: (text, value) => `${text ?? 'new'}:${JSON.stringify(value)}`,
      });
      memFs.merge(file('a.txt'), { a: 1 });
      memFs.merge(file('a.txt'), { b: 2 });

      expect(memFs.read(file('a.txt'))).toBe('new:{"a":1}:{"b":2}');
    });

    it('throws for a format without merge nor stringify', () => {
      memFs.registerMergeFormat('*.ro', { parse: () => ({}) });

      expect(() => memFs.merge(file('a.ro'), {})).toThrow(
        /has no `merge` nor `stringify`/v,
      );
    });

    it('throws for a file without a merge format', () => {
      expect(() => memFs.merge(file('a.unknown'), {})).toThrow(/No merge format for/v);
    });
  });

  describe('#parse()', () => {
    it('parses a file with its merge format', () => {
      memFs.write(file('app.properties'), 'a=1');

      expect(memFs.parse(file('app.properties'))).toEqual({ a: '1' });
    });

    it('returns the defaults for a missing file', () => {
      expect(memFs.parse(file('missing.json'), { a: 1 })).toEqual({ a: 1 });
    });

    it('throws for a format without parse', () => {
      memFs.registerMergeFormat('*.wo', { merge: () => '' });

      expect(() => memFs.parse(file('a.wo'))).toThrow(/has no `parse`/v);
    });

    it('tells the file which could not be parsed', () => {
      memFs.write(file('invalid.json'), '{');

      expect(() => memFs.parse(file('invalid.json'))).toThrow(
        /Could not parse file: .*invalid\.json/v,
      );
    });

    it('tells the detail of a thrown value which is not an error', () => {
      memFs.registerMergeFormat('*.bad', {
        parse: () => {
          // Covering formats which throw anything.
          // oxlint-disable-next-line eslint/no-throw-literal typescript/only-throw-error
          throw 'bad';
        },
      });
      memFs.write(file('a.bad'), '');

      expect(() => memFs.parse(file('a.bad'))).toThrow(/Detail: bad/v);
    });
  });

  describe('#edit()', () => {
    it('edits the current contents with each callback and writes once', () => {
      memFs.write(file('a.txt'), 'a');
      memFs.edit(
        file('a.txt'),
        (contents) => `${contents}b`,
        (contents, filepath) => `${contents}${path.basename(filepath)}`,
      );

      expect(memFs.read(file('a.txt'))).toBe('aba.txt');
    });

    it('throws for a missing file', () => {
      expect(() => {
        memFs.edit(file('missing.txt'), (contents) => contents);
      }).toThrow(/doesn't exist/v);
    });

    it('edits an empty file with create', () => {
      memFs.edit(file('created.txt'), { create: true }, (contents) => `${contents}new`);

      expect(memFs.read(file('created.txt'))).toBe('new');
    });

    it('does nothing with ignoreNonExisting', () => {
      memFs.edit(file('missing.txt'), { ignoreNonExisting: true }, () => 'new');

      expect(memFs.exists(file('missing.txt'))).toBe(false);
    });
  });

  describe('@mem-fs/ejs render format', () => {
    it('renders .ejs templates with render() and renderAsync(), keeps non-matching and binary files as-is', async () => {
      const ejsFs = create(createMemFs<MemFsEditorFile>(), {
        renderFormats: { '*.ejs': ejs({ delimiter: '?' }) },
      });
      ejsFs.write(file('tpl/a.txt.ejs'), 'hello <?= name ?>');
      ejsFs.write(file('tpl/plain.txt'), '<?= ignored ?>');
      ejsFs.render(file('tpl/**'), file('out'), { name: 'world' });

      expect(ejsFs.read(file('out/a.txt'))).toBe('hello world');
      expect(ejsFs.read(file('out/plain.txt'))).toBe('<?= ignored ?>');

      ejsFs.write(file('tpl/override.txt.ejs'), 'hello <%= name %>');
      ejsFs.render(
        file('tpl/override.txt.ejs'),
        file('out/<%= name %>.txt'),
        { name: 'sync' },
        { renderOptions: { delimiter: '%' } },
      );

      expect(ejsFs.read(file('out/sync.txt'))).toBe('hello sync');

      ejsFs.write(file('tpl/async.txt.ejs'), '<%= await name %>');
      await ejsFs.renderAsync(
        file('tpl/async.txt.ejs'),
        file('out/kept.ejs'),
        { name: Promise.resolve('async') },
        { renderOptions: { delimiter: '%', async: true } },
      );

      expect(ejsFs.read(file('out/kept.ejs'))).toBe('async');

      const binary = Buffer.from([0, 1, 2, 255, 60, 37, 61, 32, 120, 32, 37, 62]);
      ejsFs.registerRenderFormat('*', ejs());
      ejsFs.write(file('tpl/blob.bin'), binary);
      ejsFs.render(file('tpl/blob.bin'), file('out/blob.bin'), { x: 'ignored' });

      expect(ejsFs.read(file('out/blob.bin'), { raw: true })).toEqual(binary);
    });
  });
});
