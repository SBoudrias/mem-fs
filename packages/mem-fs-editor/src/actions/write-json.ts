import type { MemFsEditor } from '../index.ts';
import { getFileText, tryParseOriginal, type JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';

export default function writeJSON(
  this: MemFsEditor,
  ...[filepath, contents, replacer, space, options]: [
    filepath: string,
    contents: unknown,
    replacer?: JSONReplacer,
    space?: string | number,
    options?: WriteOptions,
  ]
): string {
  const originalText = getFileText(this.store, filepath);

  return this.write(
    filepath,
    this.json.stringify(contents, {
      filepath,
      originalText,
      original: tryParseOriginal(this.json.parse, originalText),
      replacer,
      space,
    }),
    options,
  );
}
