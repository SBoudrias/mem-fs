import path from 'node:path';
import os from 'node:os';
import { describe, beforeEach, it, expect } from 'vitest';
import { create as createMemFs } from 'mem-fs';
import {
  create as createEditor,
  type MemFsEditor,
  type MemFsEditorFile,
} from 'mem-fs-editor';
import { jsonc, parse, stringify } from '../src/index.ts';

const tsconfigPath = path.join(os.tmpdir(), 'mem-fs-jsonc', 'tsconfig.json');

const tsconfigJSONC = `{
  // compiler options
  "compilerOptions": {
    /* base options */
    "target": "ES2022",
    "module": "commonjs"
  }
}
`;

const drop = (key: string, value: unknown): unknown =>
  key === 'drop' ? undefined : value;

describe('@mem-fs/jsonc', () => {
  let fs: MemFsEditor;

  beforeEach(() => {
    fs = createEditor(createMemFs<MemFsEditorFile>(), { json: jsonc });
  });

  it('reads commented JSONC and trailing commas', () => {
    fs.write(
      tsconfigPath,
      `{
  // comment
  "compilerOptions": {
    "target": "ES2022",
  },
}
`,
    );

    expect(fs.readJSON(tsconfigPath)).toEqual({
      compilerOptions: { target: 'ES2022' },
    });
  });

  it('throws on malformed JSONC and empty files', () => {
    fs.write(tsconfigPath, '{ "target": "ES2022", ');

    expect(() => fs.readJSON(tsconfigPath)).toThrow(/Invalid JSONC document/u);

    fs.write(tsconfigPath, '');

    expect(() => fs.readJSON(tsconfigPath)).toThrow(/Invalid JSONC document/u);
  });

  it('extendJSON() patches in place while preserving comments and key order', () => {
    fs.write(tsconfigPath, tsconfigJSONC);
    fs.extendJSON(tsconfigPath, { compilerOptions: { strict: true } });

    expect(fs.read(tsconfigPath)).toBe(`{
  // compiler options
  "compilerOptions": {
    /* base options */
    "target": "ES2022",
    "module": "commonjs",
    "strict": true
  }
}
`);
    expect(fs.readJSON(tsconfigPath)).toEqual({
      compilerOptions: {
        target: 'ES2022',
        module: 'commonjs',
        strict: true,
      },
    });
  });

  it('extendJSON() updates existing values in place', () => {
    fs.write(tsconfigPath, tsconfigJSONC);
    fs.extendJSON(tsconfigPath, { compilerOptions: { target: 'ES2024' } });

    expect(fs.read(tsconfigPath)).toBe(`{
  // compiler options
  "compilerOptions": {
    /* base options */
    "target": "ES2024",
    "module": "commonjs"
  }
}
`);
  });

  it('writeJSON() removes keys absent from the new value while keeping comments', () => {
    fs.write(tsconfigPath, tsconfigJSONC);
    fs.writeJSON(tsconfigPath, { compilerOptions: { target: 'ES2024' } });

    expect(fs.read(tsconfigPath)).toBe(`{
  // compiler options
  "compilerOptions": {
    /* base options */
    "target": "ES2024"
  }
}
`);
  });

  it('writeJSON() replaces arrays wholesale without dropping comments', () => {
    fs.write(
      tsconfigPath,
      `{
  // keep me
  "list": [1, 2],
  "kept": true
}
`,
    );
    fs.writeJSON(tsconfigPath, { kept: true, list: [3] });

    expect(fs.read(tsconfigPath)).toBe(`{
  // keep me
  "list": [
    3
  ],
  "kept": true
}
`);
  });

  it('serializes new, empty, pending-deleted, and unparseable files from scratch', () => {
    // New file
    fs.writeJSON(tsconfigPath, { fresh: true });

    expect(fs.read(tsconfigPath)).toBe(`${JSON.stringify({ fresh: true }, null, 2)}\n`);

    // Empty file
    fs.write(tsconfigPath, '');
    fs.writeJSON(tsconfigPath, { empty: true });

    expect(fs.read(tsconfigPath)).toBe(`${JSON.stringify({ empty: true }, null, 2)}\n`);

    // Pending-deleted file
    fs.write(tsconfigPath, tsconfigJSONC);
    fs.delete(tsconfigPath);
    fs.writeJSON(tsconfigPath, { recreated: true });

    expect(fs.read(tsconfigPath)).toBe(
      `${JSON.stringify({ recreated: true }, null, 2)}\n`,
    );

    // Unparseable existing file
    fs.write(tsconfigPath, '{ broken');
    fs.writeJSON(tsconfigPath, { repaired: true });

    expect(fs.read(tsconfigPath)).toBe(
      `${JSON.stringify({ repaired: true }, null, 2)}\n`,
    );
  });

  it('honors function replacer, array replacer, and space options', () => {
    // Function replacer on a new file
    fs.writeJSON(
      tsconfigPath,
      { keep: 1, drop: 2 },
      (key, value) => (key === 'drop' ? undefined : value),
      4,
    );

    expect(fs.read(tsconfigPath)).toBe(`${JSON.stringify({ keep: 1 }, null, 4)}\n`);

    // Array replacer on a new file
    fs.delete(tsconfigPath);
    fs.writeJSON(tsconfigPath, { keep: 1, drop: 2 }, ['keep'], 2);

    expect(fs.read(tsconfigPath)).toBe(`${JSON.stringify({ keep: 1 }, null, 2)}\n`);

    // String space (tabs and spaces) when patching
    fs.write(tsconfigPath, '{\n\t// tab indented\n\t"a": 1\n}\n');
    fs.extendJSON(tsconfigPath, { b: 2 }, undefined, '\t');

    expect(fs.read(tsconfigPath)).toBe('{\n\t// tab indented\n\t"a": 1,\n\t"b": 2\n}\n');

    fs.write(tsconfigPath, '{\n    // 4-space indented\n    "a": 1\n}\n');
    fs.extendJSON(tsconfigPath, { b: 2 }, undefined, '    ');

    expect(fs.read(tsconfigPath)).toBe(
      '{\n    // 4-space indented\n    "a": 1,\n    "b": 2\n}\n',
    );
  });

  it('applies the replacer and toJSON() when patching, as for a new file', () => {
    fs.write(tsconfigPath, '{\n  // keep\n  "keep": 0,\n  "nested": { "a": 1 }\n}\n');
    fs.writeJSON(tsconfigPath, { keep: 1, drop: 2, nested: { a: 1 } }, drop);

    expect(fs.read(tsconfigPath)).toBe(
      '{\n  // keep\n  "keep": 1,\n  "nested": { "a": 1 }\n}\n',
    );

    fs.writeJSON(tsconfigPath, { keep: 2, drop: 2, nested: { a: 1 } }, [
      'keep',
      'nested',
      'a',
    ]);

    expect(fs.read(tsconfigPath)).toBe(
      '{\n  // keep\n  "keep": 2,\n  "nested": { "a": 1 }\n}\n',
    );

    fs.extendJSON(tsconfigPath, { drop: 3 }, drop);

    expect(fs.read(tsconfigPath)).toBe(
      '{\n  // keep\n  "keep": 2,\n  "nested": { "a": 1 }\n}\n',
    );

    fs.writeJSON(tsconfigPath, { keep: 2, nested: { toJSON: () => ({ a: 3 }) } });

    expect(fs.read(tsconfigPath)).toBe(
      '{\n  // keep\n  "keep": 2,\n  "nested": { "a": 3 }\n}\n',
    );
  });

  it('preserves a leading BOM and CRLF line endings', () => {
    const crlf = `\uFEFF{\r\n  // keep\r\n  "a": 1\r\n}\r\n`;
    fs.write(tsconfigPath, crlf);
    fs.extendJSON(tsconfigPath, { b: 2 });

    const result = fs.read(tsconfigPath);

    expect(result.startsWith('\uFEFF')).toBe(true);
    expect(result).toContain('// keep');
    expect(result).toContain('"b": 2');
    expect(result).toBe('\uFEFF{\r\n  // keep\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n');
  });

  it('exports parse and stringify directly', () => {
    expect(parse('{ /* ok */ "a": 1, }')).toEqual({ a: 1 });
    expect(stringify({ a: 2 }, { originalText: '{ /* ok */ "a": 1 }' })).toBe(
      '{ /* ok */ "a": 2 }',
    );
  });

  it('throws when patching with a value that has no JSON', () => {
    expect(() =>
      stringify(
        { a: 2 },
        {
          originalText: '{ "a": 1 }',
          replacer: (key, value) => (key === '' ? undefined : value),
        },
      ),
    ).toThrow('Can not delete in empty document');
  });
});
