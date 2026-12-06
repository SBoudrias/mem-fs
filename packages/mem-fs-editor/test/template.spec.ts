import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { ejsTemplate } from './ejs-template.ts';
import { type MemFsEditorFile, create } from '../src/index.ts';
import type { AsyncTemplate, Template, TemplateFile } from '../src/template.ts';
import { getFixture } from './fixtures.ts';

const upperCaseTemplate: Template = ({ destinationPath, contents }) => ({
  path: destinationPath,
  contents: contents.toString().toUpperCase(),
});

describe('template renderers', () => {
  it('copyTpl() throws without a template renderer', () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    expect(() => {
      memFs.copyTpl(getFixture('file-a.txt'), '/new/path/file.txt');
    }).toThrow('copyTpl() needs a template renderer');
  });

  it('copyTplAsync() rejects without a template renderer', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    await expect(
      memFs.copyTplAsync(getFixture('file-a.txt'), '/new/path/file.txt'),
    ).rejects.toThrow('copyTplAsync() needs a template renderer');
  });

  it('appendTpl() throws without a template renderer', () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    expect(() => {
      memFs.appendTpl(getFixture('file-a.txt'), 'appended');
    }).toThrow('appendTpl() needs a template renderer');
  });

  it('copyTpl() renders with the template renderer', () => {
    const template = vi.fn<Template>(upperCaseTemplate);
    const memFs = create(createMemFs<MemFsEditorFile>(), { template });
    const filepath = getFixture('file-a.txt');
    const to = '/new/path/file.txt';
    memFs.copyTpl(
      filepath,
      to,
      { name: 'bar' },
      { transformOptions: { delimiter: '?' } },
    );

    expect(memFs.read(to)).toBe(memFs.read(filepath).toUpperCase());
    expect(template).toHaveBeenCalledWith<[TemplateFile]>({
      sourcePath: path.resolve(filepath),
      destinationPath: path.resolve(to),
      to,
      contents: fs.readFileSync(filepath),
      data: { name: 'bar' },
      options: { delimiter: '?' },
    });
  });

  it('copyTplAsync() renders with the async template renderer', async () => {
    const render = vi.fn<Template>(upperCaseTemplate);
    const renderAsync = vi.fn<AsyncTemplate>(async (file) => {
      await Promise.resolve();
      return { path: file.destinationPath, contents: 'async' };
    });
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: { render, renderAsync },
    });
    const to = '/new/path/file.txt';
    await memFs.copyTplAsync(getFixture('file-a.txt'), to, { name: 'bar' });

    expect(memFs.read(to)).toBe('async');
    expect(renderAsync).toHaveBeenCalledWith(
      expect.objectContaining({ to, data: { name: 'bar' } }),
    );
    expect(render).not.toHaveBeenCalled();
  });

  it('copyTplAsync() renders with the sync renderer without renderAsync', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: upperCaseTemplate,
    });
    const filepath = getFixture('file-a.txt');
    const to = '/new/path/file.txt';
    await memFs.copyTplAsync(filepath, to);

    expect(memFs.read(to)).toBe(memFs.read(filepath).toUpperCase());
  });

  it('supports object form { template: { render } } without renderAsync', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: { render: upperCaseTemplate },
    });
    const filepath = getFixture('file-a.txt');
    const to = '/new/path/file.txt';
    memFs.copyTpl(filepath, to);
    expect(memFs.read(to)).toBe(memFs.read(filepath).toUpperCase());

    const toAsync = '/new/path/file-async.txt';
    await memFs.copyTplAsync(filepath, toAsync);
    expect(memFs.read(toAsync)).toBe(memFs.read(filepath).toUpperCase());
  });

  it('supports async-only { template: { renderAsync } }', async () => {
    const renderAsync = vi.fn<AsyncTemplate>(async (file) => {
      await Promise.resolve();
      return { path: file.destinationPath, contents: 'async-only' };
    });
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: { renderAsync },
    });
    const filepath = getFixture('file-a.txt');
    const to = '/new/path/file.txt';

    await memFs.copyTplAsync(filepath, to);
    expect(memFs.read(to)).toBe('async-only');

    expect(() => {
      memFs.copyTpl(filepath, to);
    }).toThrow('copyTpl() needs a template renderer');
    expect(() => {
      memFs.appendTpl(filepath, 'appended');
    }).toThrow('appendTpl() needs a template renderer');
  });

  it('throws on all template methods with empty { template: {} }', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), { template: {} });
    const filepath = getFixture('file-a.txt');

    expect(() => {
      memFs.copyTpl(filepath, '/new/path/file.txt');
    }).toThrow('copyTpl() needs a template renderer');
    await expect(memFs.copyTplAsync(filepath, '/new/path/file.txt')).rejects.toThrow(
      'copyTplAsync() needs a template renderer',
    );
    expect(() => {
      memFs.appendTpl(filepath, 'appended');
    }).toThrow('appendTpl() needs a template renderer');
  });

  it('appendTpl() passes undefined sourcePath for inline templates', () => {
    const template = vi.fn<Template>(upperCaseTemplate);
    const memFs = create(createMemFs<MemFsEditorFile>(), { template });
    const filepath = getFixture('file-a.txt');
    const originalContent = memFs.read(filepath);
    memFs.appendTpl(
      filepath,
      'appended',
      { name: 'bar' },
      { transformOptions: { strict: true } },
    );

    expect(memFs.read(filepath)).toBe(`${originalContent.trimEnd()}${os.EOL}APPENDED`);
    expect(template).toHaveBeenCalledWith<[TemplateFile]>({
      destinationPath: filepath,
      to: filepath,
      contents: Buffer.from('appended'),
      data: { name: 'bar' },
      options: { strict: true },
    });
    expect(template.mock.calls[0]?.[0].sourcePath).toBeUndefined();
  });

  it('appendTpl() resolves EJS partials relative to the target file', () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), { template: ejsTemplate });
    const filepath = getFixture('file-a.txt');
    const originalContent = memFs.read(filepath);
    memFs.appendTpl(filepath, "<%- include('file-tpl-partial.txt') %>", {});

    expect(memFs.read(filepath)).toBe(
      `${originalContent.trimEnd()}${os.EOL}partial${os.EOL}`,
    );
  });

  it('chooses the template engine by file type and renders inline appendTpl()', () => {
    const engines: Record<string, Template> = {
      '.ejs': ejsTemplate,
      '.upper': ({ destinationPath, contents }) => ({
        path: destinationPath.replace(/\.upper$/v, ''),
        contents: contents.toString().toUpperCase(),
      }),
    };
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template(file) {
        if (file.sourcePath === undefined) {
          return ejsTemplate(file);
        }

        const engine = engines[path.extname(file.sourcePath)];
        return engine
          ? engine(file)
          : { path: file.destinationPath, contents: file.contents };
      },
    });
    memFs.write('/templates/a.txt.ejs', '<%= name %>');
    memFs.write('/templates/b.txt.upper', 'b');
    memFs.write('/templates/c.txt', '<%= name %>');
    memFs.copyTpl('/templates/**', '/out', { name: 'bar' });

    expect(memFs.read('/out/a.txt')).toBe('bar');
    expect(memFs.read('/out/b.txt')).toBe('B');
    expect(memFs.read('/out/c.txt')).toBe('<%= name %>');

    memFs.write('/out/README.md', '# Title');
    memFs.appendTpl('/out/README.md', 'Hello <%= name %>', { name: 'bar' });
    expect(memFs.read('/out/README.md')).toBe(`# Title${os.EOL}Hello bar`);
  });

  it('supports combining json and template options on create()', () => {
    const parse = vi.fn<(text: string) => unknown>((text) => JSON.parse(text) as unknown);
    const stringify = vi.fn<(value: unknown) => string>((value) => JSON.stringify(value));
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      json: { parse, stringify },
      template: upperCaseTemplate,
    });

    memFs.writeJSON('/out/data.json', { ok: true });
    expect(memFs.readJSON('/out/data.json')).toEqual({ ok: true });
    expect(parse).toHaveBeenCalledOnce();
    expect(stringify).toHaveBeenCalledOnce();

    const filepath = getFixture('file-a.txt');
    memFs.copyTpl(filepath, '/out/file.txt');
    expect(memFs.read('/out/file.txt')).toBe(memFs.read(filepath).toUpperCase());
  });
});
