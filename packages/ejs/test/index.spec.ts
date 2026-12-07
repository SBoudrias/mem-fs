import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, beforeEach, it, expect } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import { create, type MemFsEditor, type MemFsEditorFile } from 'mem-fs-editor';
import { ejs } from '../src/index.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures');
const fixture = (name: string): string => path.join(fixtures, name);
const out = path.join(os.tmpdir(), 'mem-fs-ejs');
const output = (name: string): string => path.join(out, name);

describe('@mem-fs/ejs', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>(), { renderFormats: { '*.ejs': ejs() } });
  });

  it('renders the templates of a folder, and copies the other files', () => {
    memFs.render(fixture('folder'), out, { name: 'new content' });

    expect(memFs.read(output('file-tpl.txt'))).toBe('new content\n');
    expect(memFs.read(output('file-tpl-include'))).toBe('partial\n\n');
    expect(memFs.read(output('file-a.txt'))).toBe(
      fs.readFileSync(fixture('folder/file-a.txt'), 'utf8'),
    );
  });

  it('copies a binary file as it is', () => {
    memFs.registerRenderFormat('*', ejs());
    memFs.render(fixture('file-binary.bin'), output('file-binary.bin'));

    expect(memFs.read(output('file-binary.bin'), { raw: true })).toEqual(
      fs.readFileSync(fixture('file-binary.bin')),
    );
  });

  it('copies a file with a binary extension as it is', () => {
    memFs.registerRenderFormat('*', ejs());
    memFs.render(fixture('file-binary.jpg'), output('file-binary.jpg'));

    expect(memFs.read(output('file-binary.jpg'), { raw: true })).toEqual(
      fs.readFileSync(fixture('file-binary.jpg')),
    );
  });

  it('renders a template without an extension', () => {
    memFs.registerRenderFormat('template', ejs());
    memFs.render(fixture('template'), output('no-extension'), { name: 'foo' });

    expect(memFs.read(output('no-extension'))).toBe('foo\n');
  });

  it('renders a template which is only in the store', () => {
    memFs.write(output('templates/in-store.ejs'), '<%= name %>');
    memFs.render(output('templates/in-store.ejs'), output('in-store'), { name: 'foo' });

    expect(memFs.read(output('in-store'))).toBe('foo');
  });

  it('renders the destination path', () => {
    memFs.render(fixture('file-tpl.txt.ejs'), output('<%= name %>.txt'), { name: 'foo' });

    expect(memFs.read(output('foo.txt'))).toBe('foo\n');
  });

  it('keeps the .ejs extension of a destination ending with .ejs', () => {
    memFs.render(fixture('file-tpl.txt.ejs'), output('kept.ejs'), { name: 'foo' });

    expect(memFs.read(output('kept.ejs'))).toBe('foo\n');
  });

  it('renders with the options of the format, under the render options', () => {
    memFs.registerRenderFormat('file-delimiter.ejs', ejs({ delimiter: '?' }));
    memFs.render(fixture('file-delimiter.ejs'), output('delimiter.txt'), { name: 'foo' });
    memFs.render(
      fixture('file-tpl.txt.ejs'),
      output('override.txt'),
      { name: 'bar' },
      { renderOptions: { delimiter: '%' } },
    );

    expect(memFs.read(output('delimiter.txt'))).toBe('foo\n');
    expect(memFs.read(output('override.txt'))).toBe('bar\n');
  });

  it('refuses the async mode in render()', () => {
    expect(() => {
      memFs.render(
        fixture('file-tpl.txt.ejs'),
        output('async.txt'),
        { name: 'foo' },
        { renderOptions: { async: true } },
      );
    }).toThrow(/Async EJS rendering is not supported/v);
  });

  describe('renderAsync()', () => {
    it('renders the templates', async () => {
      await memFs.renderAsync(fixture('file-tpl.txt.ejs'), output('file-tpl.txt'), {
        name: 'new content',
      });

      expect(memFs.read(output('file-tpl.txt'))).toBe('new content\n');
    });

    it('renders with the async mode', async () => {
      await memFs.renderAsync(
        fixture('file-async.ejs'),
        output('async.txt'),
        { name: Promise.resolve('foo') },
        { renderOptions: { async: true } },
      );

      expect(memFs.read(output('async.txt'))).toBe('foo\n');
    });

    it('copies a binary file as it is', async () => {
      memFs.registerRenderFormat('*', ejs());
      await memFs.renderAsync(fixture('file-binary.bin'), output('file-binary.bin'));

      expect(memFs.read(output('file-binary.bin'), { raw: true })).toEqual(
        fs.readFileSync(fixture('file-binary.bin')),
      );
    });
  });
});
