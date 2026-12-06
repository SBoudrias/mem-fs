import extend from 'deep-extend';
import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import type { JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';

export default function extendJSON(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  ...[filepath, contents, replacer, space, options]: [
    filepath: string,
    contents: Record<string, unknown>,
    replacer?: JSONReplacer,
    space?: string | number,
    options?: WriteOptions,
  ]
): void {
  const originalContent = this.readJSON(filepath, {});
  const newContent = extend({}, originalContent, contents);

  this.writeJSON(filepath, newContent, replacer, space, options);
}
