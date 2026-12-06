import type { MemFsEditor } from '../index.ts';
import { getFileText, tryParseOriginal, type JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';

const DEFAULT_INDENTATION = 2;

export function writeJSONInternal(
  editor: MemFsEditor,
  filepath: string,
  contents: unknown,
  replacer?: JSONReplacer,
  space?: string | number,
  options?: WriteOptions,
  parsedOriginal?: { value: unknown },
): string {
  const { parse = JSON.parse, stringify } = editor.json;

  if (stringify !== undefined) {
    // A custom serializer owns the full document text (including trailing newline).
    const originalText = getFileText(editor.store, filepath);
    const original =
      parsedOriginal === undefined
        ? tryParseOriginal(parse, originalText)
        : parsedOriginal.value;

    return editor.write(
      filepath,
      stringify(contents, {
        filepath,
        originalText,
        original,
        replacer,
        space,
      }),
      options,
    );
  }

  const indentation = space ?? DEFAULT_INDENTATION;
  const json =
    typeof replacer === 'function'
      ? JSON.stringify(contents, replacer, indentation)
      : JSON.stringify(contents, replacer, indentation);

  return editor.write(filepath, `${json}\n`, options);
}

export default function writeJSON(
  this: MemFsEditor,
  ...args: [
    filepath: string,
    contents: unknown,
    replacer?: JSONReplacer,
    space?: string | number,
    options?: WriteOptions,
  ]
): string {
  return writeJSONInternal(this, ...args);
}
