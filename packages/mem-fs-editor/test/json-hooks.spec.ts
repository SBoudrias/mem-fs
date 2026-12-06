import path from 'node:path';
import os from 'node:os';
import { describe, beforeEach, it, expect, vi } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import {
  MemFsEditor,
  type JSONOptions,
  type JSONStringifyContext,
  type MemFsEditorFile,
  create,
} from '../src/index.ts';

const filePath = path.join(os.tmpdir(), 'mem-fs-editor-json-hooks', 'config.json');

const fakeParse = (text: string): unknown => JSON.parse(text.replace(/^\uFEFF/u, ''));

const fakeStringify = (value: unknown, context: JSONStringifyContext): string => {
  const space = context.space ?? 2;
  const json =
    typeof context.replacer === 'function'
      ? JSON.stringify(value, context.replacer, space)
      : JSON.stringify(value, context.replacer, space);

  return `${json}\n`;
};

const createCustomEditor = (json: Partial<JSONOptions> = {}): MemFsEditor =>
  create(createMemFs<MemFsEditorFile>(), {
    json: { parse: fakeParse, stringify: fakeStringify, ...json },
  });

describe('custom json hooks', () => {
  let memFs: MemFsEditor;

  beforeEach(() => {
    memFs = createCustomEditor();
  });

  it('readJSON() delegates to the custom parse hook', () => {
    const parse = vi.fn<JSONOptions['parse']>(() => ({ fromHook: true }));
    const editor = createCustomEditor({ parse });
    editor.write(filePath, 'custom-format');

    expect(editor.readJSON(filePath)).toEqual({ fromHook: true });
    expect(parse).toHaveBeenCalledWith('custom-format');
  });

  it('readJSON() wraps Error throwables with file path and cause', () => {
    const cause = new Error('unexpected token');
    const editor = createCustomEditor({
      parse: () => {
        throw cause;
      },
    });
    editor.write(filePath, 'bad');

    expect(() => editor.readJSON(filePath)).toThrow(
      `Could not parse JSON in file: ${filePath}. Detail: unexpected token`,
    );
  });

  it('readJSON() reports non-Error throwables from the parse hook', () => {
    const editor = createCustomEditor({
      parse: () => {
        // Deliberately throw a non-Error value to verify formatting.
        // oxlint-disable-next-line eslint/no-throw-literal typescript/only-throw-error
        throw 'not an Error';
      },
    });
    editor.write(filePath, '{}');

    expect(() => editor.readJSON(filePath)).toThrow(
      `Could not parse JSON in file: ${filePath}. Detail: not an Error`,
    );
  });

  it('writeJSON() passes full context to stringify and writes its output verbatim', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(() => 'custom-output');
    const editor = createCustomEditor({ stringify });
    editor.write(filePath, '{"a": 1}\n');

    editor.writeJSON(filePath, { a: 2 }, ['a'], 4);

    expect(stringify).toHaveBeenCalledWith(
      { a: 2 },
      {
        filepath: filePath,
        originalText: '{"a": 1}\n',
        original: { a: 1 },
        replacer: ['a'],
        space: 4,
      },
    );
    expect(editor.read(filePath)).toBe('custom-output');
  });

  it('writeJSON() passes undefined originalText for new and pending-deleted files', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(fakeStringify);
    const editor = createCustomEditor({ stringify });

    editor.writeJSON(filePath, { fresh: true });
    expect(stringify).toHaveBeenLastCalledWith(
      { fresh: true },
      expect.objectContaining({ originalText: undefined, original: undefined }),
    );

    editor.delete(filePath);
    editor.writeJSON(filePath, { recreated: true });
    expect(stringify).toHaveBeenLastCalledWith(
      { recreated: true },
      expect.objectContaining({ originalText: undefined, original: undefined }),
    );
  });

  it('writeJSON() passes originalText "" for an existing empty file', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(fakeStringify);
    const editor = createCustomEditor({ stringify });
    editor.write(filePath, '');

    editor.writeJSON(filePath, { a: 1 });

    expect(stringify).toHaveBeenCalledWith(
      { a: 1 },
      expect.objectContaining({ originalText: '', original: undefined }),
    );
  });

  it('writeJSON() passes original: undefined when originalText fails to parse', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(fakeStringify);
    const editor = createCustomEditor({ stringify });
    editor.write(filePath, '{ invalid');

    editor.writeJSON(filePath, { a: 2 });

    expect(stringify).toHaveBeenCalledWith(
      { a: 2 },
      expect.objectContaining({ originalText: '{ invalid', original: undefined }),
    );
    expect(editor.read(filePath)).toBe(`${JSON.stringify({ a: 2 }, null, 2)}\n`);
  });

  it('passes originalText verbatim including a leading BOM', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(
      (value, context) => `\uFEFF${fakeStringify(value, context)}`,
    );
    const editor = createCustomEditor({ stringify });
    editor.write(filePath, '\uFEFF{"a": 1}\n');

    editor.extendJSON(filePath, { b: 2 });

    expect(stringify).toHaveBeenCalledWith(
      { a: 1, b: 2 },
      expect.objectContaining({ originalText: '\uFEFF{"a": 1}\n', original: { a: 1 } }),
    );
    expect(editor.read(filePath).startsWith('\uFEFF')).toBe(true);
  });

  it('extendJSON() delegates to writeJSON() and forwards originalText and original', () => {
    const stringify = vi.fn<JSONOptions['stringify']>(fakeStringify);
    const editor = createCustomEditor({ stringify });
    const writeJSONSpy = vi.spyOn(editor, 'writeJSON');
    editor.write(filePath, '{"a": 1}\n');

    editor.extendJSON(filePath, { b: 2 });

    expect(writeJSONSpy).toHaveBeenCalledOnce();
    expect(stringify).toHaveBeenCalledWith(
      { a: 1, b: 2 },
      expect.objectContaining({ originalText: '{"a": 1}\n', original: { a: 1 } }),
    );
  });

  it('extendJSON() passes undefined original and originalText for a missing file', () => {
    const parse = vi.fn<JSONOptions['parse']>(fakeParse);
    const stringify = vi.fn<JSONOptions['stringify']>(fakeStringify);
    const editor = create(createMemFs<MemFsEditorFile>(), {
      json: { parse, stringify },
    });

    editor.extendJSON(filePath, { fresh: true });

    expect(parse).not.toHaveBeenCalled();
    expect(stringify).toHaveBeenCalledWith(
      { fresh: true },
      expect.objectContaining({ originalText: undefined, original: undefined }),
    );
    expect(editor.read(filePath)).toBe(`${JSON.stringify({ fresh: true }, null, 2)}\n`);
  });

  it('create() throws a TypeError when json omits parse or stringify', () => {
    expect(() =>
      create(createMemFs<MemFsEditorFile>(), {
        // @ts-expect-error - testing runtime validation when stringify is omitted
        json: { parse: fakeParse },
      }),
    ).toThrow(
      new TypeError('mem-fs-editor: json.parse and json.stringify are both required'),
    );

    expect(() =>
      create(createMemFs<MemFsEditorFile>(), {
        // @ts-expect-error - testing runtime validation when parse is omitted
        json: { stringify: fakeStringify },
      }),
    ).toThrow(
      new TypeError('mem-fs-editor: json.parse and json.stringify are both required'),
    );
  });

  it('a read-only consumer can pass a stringify hook that throws', () => {
    const readOnly = create(createMemFs<MemFsEditorFile>(), {
      json: {
        parse: fakeParse,
        stringify() {
          throw new Error('JSON writes are disabled');
        },
      },
    });
    readOnly.write(filePath, '{"a": 1}\n');

    expect(readOnly.readJSON(filePath)).toEqual({ a: 1 });
    expect(() => readOnly.writeJSON(filePath, { a: 2 })).toThrow(
      'JSON writes are disabled',
    );
    expect(() => {
      readOnly.extendJSON(filePath, { b: 2 });
    }).toThrow('JSON writes are disabled');
  });

  it('new MemFsEditor(store, options) accepts the same json options', () => {
    const editor = new MemFsEditor(createMemFs<MemFsEditorFile>(), {
      json: { parse: fakeParse, stringify: fakeStringify },
    });
    editor.write(filePath, '{"a": 1}\n');
    editor.extendJSON(filePath, { b: 2 });

    expect(editor.readJSON(filePath)).toEqual({ a: 1, b: 2 });
    expect(memFs.exists(filePath)).toBe(false);
  });
});
