import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { ejsTemplate } from './ejs-template.ts';
import {
  type AsyncTemplate,
  type MemFsEditorFile,
  type Template,
  type TemplateFile,
  create,
} from '../src/index.ts';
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
    const template = vi.fn<Template>(upperCaseTemplate);
    const templateAsync = vi.fn<AsyncTemplate>(async (file) => {
      await Promise.resolve();
      return { path: file.destinationPath, contents: 'async' };
    });
    const memFs = create(createMemFs<MemFsEditorFile>(), { template, templateAsync });
    const to = '/new/path/file.txt';
    await memFs.copyTplAsync(getFixture('file-a.txt'), to, { name: 'bar' });

    expect(memFs.read(to)).toBe('async');
    expect(templateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ to, data: { name: 'bar' } }),
    );
    expect(template).not.toHaveBeenCalled();
  });

  it('copyTplAsync() renders with the template renderer without an async one', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), { template: upperCaseTemplate });
    const filepath = getFixture('file-a.txt');
    const to = '/new/path/file.txt';
    await memFs.copyTplAsync(filepath, to);

    expect(memFs.read(to)).toBe(memFs.read(filepath).toUpperCase());
  });

  it('appendTpl() appends the contents the template renderer rendered', () => {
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
      sourcePath: filepath,
      destinationPath: filepath,
      to: filepath,
      contents: Buffer.from('appended'),
      data: { name: 'bar' },
      options: { strict: true },
    });
  });

  it('chooses the template engine by file type', () => {
    const engines: Record<string, Template> = {
      '.ejs': ejsTemplate,
      '.upper': ({ destinationPath, contents }) => ({
        path: destinationPath.replace(/\.upper$/v, ''),
        contents: contents.toString().toUpperCase(),
      }),
    };
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template(file) {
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
  });
});
