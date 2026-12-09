import extend from 'deep-extend';
import type { MemFsEditorFile } from './index.ts';
import type { JSONReplacer } from './json.ts';
import type { MemFsEditorBase } from './template.ts';
import type { WriteOptions } from './write.ts';

export type MergeOptions = WriteOptions & {
  /** The `replacer` given to the `stringify` of the format. */
  replacer?: JSONReplacer;
  /** The `space` given to the `stringify` of the format. */
  space?: string | number;
};

export function parseFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
  defaults?: unknown,
): unknown {
  const format = editor.mergeFormatFor(filepath);
  if (format.parse === undefined) {
    throw new Error(`The merge format of ${filepath} has no \`parse\``);
  }

  const text = editor.read(filepath, { defaults: undefined });
  if (text === undefined) {
    return defaults;
  }

  try {
    return format.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not parse file: ${filepath}. Detail: ${detail}`, {
      cause: error,
    });
  }
}

export function mergeFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
  value: Record<string, unknown>,
  { replacer, space, ...writeOptions }: MergeOptions = {},
): string {
  const format = editor.mergeFormatFor(filepath);
  const originalText = editor.read(filepath, { defaults: undefined });
  if (format.merge !== undefined) {
    return editor.write(filepath, format.merge(originalText, value), writeOptions);
  }

  if (format.stringify === undefined) {
    throw new Error(`The merge format of ${filepath} has no \`merge\` nor \`stringify\``);
  }

  const original = parseFile(editor, filepath, {});
  // A value which is not an object, as a number, is replaced.
  const merged =
    typeof original === 'object' && original !== null
      ? extend({}, original, value)
      : value;
  return editor.write(
    filepath,
    format.stringify(merged, { originalText, replacer, space }),
    writeOptions,
  );
}
