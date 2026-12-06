import type { MemFsEditor } from '../index.ts';
import { getFileText, type JSONReplacer } from '../json.ts';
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
  return this.write(
    filepath,
    this.json.stringify(contents, {
      originalText: getFileText(this.store, filepath),
      replacer,
      space,
    }),
    options,
  );
}
