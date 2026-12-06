import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import type { JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';

export default function writeJSON(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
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
      originalText: this.read(filepath, { defaults: undefined }),
      replacer,
      space,
    }),
    options,
  );
}
