import { describe, it, expect, expectTypeOf, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create as createMemFs } from 'mem-fs';
import { ejs as ejsAdapter } from '@mem-fs/ejs';
import { MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import type {
  AsyncTemplate,
  DefaultTemplateOptions,
  Template,
  TemplateFile,
  TemplateOptions,
} from '../src/template.ts';
import { getFixture } from './fixtures.ts';

type CustomOptions = { noEscape?: boolean; strictMode?: boolean };

const customRender: Template<CustomOptions> = ({ contents }, _data, options) => ({
  contents:
    options?.strictMode === true
      ? contents.toString().toUpperCase()
      : contents.toString(),
});

const customRenderAsync: AsyncTemplate<CustomOptions> = async (file, data, options) => {
  await Promise.resolve();
  return customRender(file, data, options);
};

const upperCaseTemplate: Template = ({ contents }) => ({
  contents: contents.toString().toUpperCase(),
});

const bracketTemplate: Template = ({ destinationPath, contents }, data) => ({
  path: destinationPath.replace(/\.tpl$/v, ''),
  contents: contents.toString().replaceAll('{{name}}', String(data?.['name'] ?? '')),
});

describe('template renderers', () => {
  it('uses built-in EJS rendering by default without configuring template', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    const filepath = getFixture('file-tpl.txt');

    memFs.copyTpl(filepath, '/out/sync.txt', { name: 'sync' });

    expect(memFs.read('/out/sync.txt')).toBe(`sync${os.EOL}`);

    await memFs.copyTplAsync(filepath, '/out/async.txt', { name: 'async' });

    expect(memFs.read('/out/async.txt')).toBe(`async${os.EOL}`);

    memFs.appendTpl('/out/sync.txt', 'appended <%= name %>', { name: 'inline' });

    expect(memFs.read('/out/sync.txt')).toBe(`sync${os.EOL}appended inline`);
  });

  it('appendTpl() resolves EJS partials relative to the target file by default', () => {
    const memFs = create(createMemFs<MemFsEditorFile>());
    const filepath = getFixture('file-a.txt');
    const originalContent = memFs.read(filepath);
    memFs.appendTpl(filepath, "<%- include('file-tpl-partial.txt') %>", {});

    expect(memFs.read(filepath)).toBe(
      `${originalContent.trimEnd()}${os.EOL}partial${os.EOL}`,
    );
  });

  it('supports configuring @mem-fs/ejs factory with custom default options', () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: ejsAdapter({ delimiter: '?' }),
    });
    const filepath = getFixture('file-tpl-custom-delimiter.txt');
    memFs.copyTpl(filepath, '/out/custom.txt', { name: 'factory' });

    expect(memFs.read('/out/custom.txt')).toBe(`factory${os.EOL}`);
  });

  it('copyTpl() renders with a custom template renderer and defaults path to destinationPath', () => {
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
    expect(template).toHaveBeenCalledWith(
      {
        sourcePath: path.resolve(filepath),
        destinationPath: path.resolve(to),
        to,
        contents: fs.readFileSync(filepath),
      } satisfies TemplateFile,
      { name: 'bar' },
      { delimiter: '?' },
    );
  });

  it('copyTplAsync() renders with the custom async template renderer', async () => {
    const render = vi.fn<Template>(upperCaseTemplate);
    const renderAsync = vi.fn<AsyncTemplate>(async () => {
      await Promise.resolve();
      return { contents: 'async' };
    });
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template: { render, renderAsync },
    });
    const to = '/new/path/file.txt';
    await memFs.copyTplAsync(getFixture('file-a.txt'), to, { name: 'bar' });

    expect(memFs.read(to)).toBe('async');
    expect(renderAsync).toHaveBeenCalledWith(
      expect.objectContaining({ to }),
      { name: 'bar' },
      undefined,
    );
    expect(render).not.toHaveBeenCalled();
  });

  it('copyTplAsync() falls back to the custom sync renderer without renderAsync', async () => {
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
    }).toThrow(
      'mem-fs-editor: copyTpl() requires a synchronous template renderer; pass template.render to create(store, { template }) or use copyTplAsync()',
    );
    expect(() => {
      memFs.appendTpl(filepath, 'appended');
    }).toThrow(
      'mem-fs-editor: appendTpl() requires a synchronous template renderer; pass template.render to create(store, { template })',
    );
  });

  it('throws on all template methods with empty { template: {} }', async () => {
    const memFs = create(createMemFs<MemFsEditorFile>(), { template: {} });
    const filepath = getFixture('file-a.txt');

    expect(() => {
      memFs.copyTpl(filepath, '/new/path/file.txt');
    }).toThrow(
      'mem-fs-editor: copyTpl() requires a synchronous template renderer; pass template.render to create(store, { template }) or use copyTplAsync()',
    );
    await expect(memFs.copyTplAsync(filepath, '/new/path/file.txt')).rejects.toThrow(
      'mem-fs-editor: copyTplAsync() requires a template renderer; pass template.renderAsync or template.render to create(store, { template })',
    );
    expect(() => {
      memFs.appendTpl(filepath, 'appended');
    }).toThrow(
      'mem-fs-editor: appendTpl() requires a synchronous template renderer; pass template.render to create(store, { template })',
    );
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
    expect(template).toHaveBeenCalledWith(
      {
        destinationPath: filepath,
        to: filepath,
        contents: Buffer.from('appended'),
      } satisfies TemplateFile,
      { name: 'bar' },
      { strict: true },
    );
    expect(template.mock.calls[0]?.[0].sourcePath).toBeUndefined();
  });

  it('chooses the template engine by file type and renders inline appendTpl()', () => {
    const engines: Record<string, Template> = {
      '.tpl': bracketTemplate,
      '.upper': ({ destinationPath, contents }) => ({
        path: destinationPath.replace(/\.upper$/v, ''),
        contents: contents.toString().toUpperCase(),
      }),
    };
    const memFs = create(createMemFs<MemFsEditorFile>(), {
      template(file, data, options) {
        if (file.sourcePath === undefined) {
          return bracketTemplate(file, data, options);
        }

        const engine = engines[path.extname(file.sourcePath)];
        return engine ? engine(file, data, options) : { contents: file.contents };
      },
    });
    memFs.write('/templates/a.txt.tpl', '{{name}}');
    memFs.write('/templates/b.txt.upper', 'b');
    memFs.write('/templates/c.txt', '{{name}}');
    memFs.copyTpl('/templates/**', '/out', { name: 'bar' });

    expect(memFs.read('/out/a.txt')).toBe('bar');
    expect(memFs.read('/out/b.txt')).toBe('B');
    expect(memFs.read('/out/c.txt')).toBe('{{name}}');

    memFs.write('/out/README.md', '# Title');
    memFs.appendTpl('/out/README.md', 'Hello {{name}}', { name: 'bar' });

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

  it('infers transformOptions from the configured template engine', () => {
    const store = createMemFs<MemFsEditorFile>();

    // Default engine (no template option or json-only): keeps @mem-fs/ejs options type
    const defaultEditor = create(store);
    const jsonOnlyEditor = create(store, {
      json: {
        parse: (text) => JSON.parse(text) as unknown,
        stringify: (value) => JSON.stringify(value),
      },
    });
    const explicitEjsEditor = create(store, { template: ejsAdapter() });
    const legacyTyped: MemFsEditor = defaultEditor;

    expectTypeOf(defaultEditor.template).toEqualTypeOf<
      TemplateOptions<DefaultTemplateOptions>
    >();
    expectTypeOf<
      NonNullable<Parameters<typeof defaultEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof defaultEditor.copyTplAsync>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof defaultEditor.appendTpl>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof jsonOnlyEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof explicitEjsEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof legacyTyped.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<DefaultTemplateOptions | undefined>();

    // Custom engine (sync function, { render, renderAsync }, { renderAsync }, or constructor):
    // infers CustomOptions on template, copyTpl, copyTplAsync, and appendTpl
    const customSyncEditor = create(store, { template: customRender });
    const customBothEditor = create(store, {
      template: { render: customRender, renderAsync: customRenderAsync },
    });
    const customAsyncOnlyEditor = create(store, {
      template: { renderAsync: customRenderAsync },
    });
    const customClassEditor = new MemFsEditor(store, { template: customRender });

    expectTypeOf(customSyncEditor.template).toEqualTypeOf<
      TemplateOptions<CustomOptions>
    >();
    expectTypeOf(customClassEditor.template).toEqualTypeOf<
      TemplateOptions<CustomOptions>
    >();
    expectTypeOf<
      NonNullable<Parameters<typeof customSyncEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof customSyncEditor.copyTplAsync>[3]>['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof customSyncEditor.appendTpl>[3]>['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof customBothEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();
    expectTypeOf<
      NonNullable<
        Parameters<typeof customAsyncOnlyEditor.copyTplAsync>[3]
      >['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();
    expectTypeOf<
      NonNullable<Parameters<typeof customClassEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<CustomOptions | undefined>();

    // No engine ({ template: {} }) or untyped inline renderer: infers unknown (not EJS)
    const noEngineEditor = create(store, { template: {} });
    const untypedEditor = create(store, {
      template: ({ contents }) => ({ contents }),
    });

    expectTypeOf<
      NonNullable<Parameters<typeof noEngineEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<unknown>();
    expectTypeOf<
      NonNullable<Parameters<typeof untypedEditor.copyTpl>[3]>['transformOptions']
    >().toEqualTypeOf<unknown>();

    // Non-template methods remain callable on a custom-template editor
    const filepath = getFixture('file-a.txt');
    customSyncEditor.copyTpl(
      filepath,
      '/out/custom.txt',
      {},
      { transformOptions: { strictMode: true } },
    );

    expect(customSyncEditor.read('/out/custom.txt')).toBe(
      customSyncEditor.read(filepath).toUpperCase(),
    );
    expect(customSyncEditor.exists('/out/custom.txt')).toBe(true);
    expect(customSyncEditor.glob('/out/*.txt')).toContain(
      path.resolve('/out/custom.txt'),
    );
  });
});
