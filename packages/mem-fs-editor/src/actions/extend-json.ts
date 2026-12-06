import createDebug from 'debug';
import extend from 'deep-extend';
import type { MemFsEditor } from '../index.ts';
import type { JSONReplacer } from '../json.ts';
import type { WriteOptions } from './write.ts';
import { writeJSONInternal } from './write-json.ts';

const debug = createDebug('mem-fs-editor:extend-json');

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
  const parse = this.json.parse ?? JSON.parse;
  if (this.json.stringify === undefined && parse !== JSON.parse) {
    debug(
      'A custom parse hook is configured without a stringify hook: %s will be re-serialized with JSON.stringify, dropping comments and formatting',
      filepath,
    );
  }

  const hasOriginal = this.exists(filepath);
  const originalContent = this.readJSON(filepath, {});
  const newContent = extend({}, originalContent, contents);

  writeJSONInternal(this, filepath, newContent, replacer, space, options, {
    value: hasOriginal ? originalContent : undefined,
  });
}
