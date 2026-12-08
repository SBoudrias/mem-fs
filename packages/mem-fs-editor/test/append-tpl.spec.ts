import { describe, beforeEach, it, expect } from 'vitest';
import os from 'node:os';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';
import { create as createMemFs } from 'mem-fs';
import { getFixture } from './fixtures.ts';

describe('#appendTpl()', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = create(createMemFs<MemFsEditorFile>());
  });

  it("doesn't accept async EJS rendering", () => {
    expect(() => {
      memFs.appendTpl('', '', {}, { transformOptions: { async: true } });
    }).toThrow(
      '@mem-fs/ejs: render() does not support async EJS rendering; use renderAsync() (or copyTplAsync()) instead',
    );
  });

  it('appends to file and processes contents as underscore template', () => {
    const filepath = getFixture('file-a.txt');
    const originalContent = memFs.read(filepath);
    const contentPath = getFixture('file-tpl.txt');
    const contents = memFs.read(contentPath);
    memFs.appendTpl(filepath, contents, {
      name: 'bar',
    });

    expect(memFs.read(filepath)).toBe(`${originalContent}bar${os.EOL}`);
  });

  it('allows setting custom template delimiters', () => {
    const filepath = getFixture('file-a.txt');
    const originalContent = memFs.read(filepath);
    const contentPath = getFixture('file-tpl-custom-delimiter.txt');
    const contents = memFs.read(contentPath);
    memFs.appendTpl(
      filepath,
      contents,
      { name: 'bar' },
      { transformOptions: { delimiter: '?' } },
    );

    expect(memFs.read(filepath)).toBe(`${originalContent}bar${os.EOL}`);
  });

  it('throws an exception when no template data passed', () => {
    expect(() => {
      const filepath = getFixture('file-a.txt');
      const contentPath = getFixture('file-tpl.txt');
      const contents = memFs.read(contentPath);
      memFs.appendTpl(filepath, contents);
    }).toThrow(ReferenceError);
  });
});
