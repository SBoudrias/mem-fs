import extend from 'deep-extend';
import type { MemFsEditor } from '../index.ts';
import type { JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';
import { writeJSONInternal } from './write-json.ts';

export default function extendJSON(
  this: MemFsEditor,
  ...[filepath, contents, replacer, space, options]: [
    filepath: string,
    contents: Record<string, unknown>,
    replacer?: JSONReplacer,
    space?: string | number,
    options?: WriteOptions,
  ]
): void {
  const hasOriginal = this.exists(filepath);
  const originalContent = this.readJSON(filepath, {});
  const newContent = extend({}, originalContent, contents);

  writeJSONInternal(this, filepath, newContent, replacer, space, options, {
    value: hasOriginal ? originalContent : undefined,
  });
}
