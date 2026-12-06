import type { Store } from 'mem-fs';
import type { MemFsEditorFile } from './index.ts';

const DEFAULT_INDENTATION = 2;

export type JSONReplacer =
  | ((this: unknown, key: string, value: unknown) => unknown)
  | (number | string)[]
  | null;

/**
 * Context handed to a `json.stringify` hook.
 */
export type JSONStringifyContext = {
  /**
   * Current text of the target file (pending in-memory changes included),
   * `''` if the file exists and is empty, or `undefined` if missing or deleted.
   * Passed through verbatim, including any leading BOM.
   */
  originalText?: string | undefined;
  /** The `replacer` argument passed to `writeJSON()` or `extendJSON()`. */
  replacer?: JSONReplacer | undefined;
  /** The `space` argument passed to `writeJSON()` or `extendJSON()`. */
  space?: string | number | undefined;
};

/**
 * Custom JSON handling configured on `create(store, { json })`.
 * Both `parse` and `stringify` are required when `json` is provided.
 */
export type JSONOptions = {
  /**
   * Parse a JSON (or JSON-like, e.g. JSONC) document into a value.
   * Must throw on invalid input.
   */
  parse: (text: string) => unknown;
  /**
   * Serialize `value` to document text. Output is written verbatim.
   */
  stringify: (value: unknown, context: JSONStringifyContext) => string;
};

/**
 * Default JSON handling: `JSON.parse` and `JSON.stringify` with 2-space
 * indentation and a trailing newline.
 */
export const DEFAULT_JSON: JSONOptions = {
  parse: JSON.parse,
  stringify(value, { replacer, space }) {
    const indentation = space ?? DEFAULT_INDENTATION;
    const json =
      typeof replacer === 'function'
        ? JSON.stringify(value, replacer, indentation)
        : JSON.stringify(value, replacer, indentation);

    return `${json}\n`;
  },
};

/**
 * Current text of a file (pending in-memory changes included), or `undefined`
 * when the file does not exist or is deleted.
 */
export function getFileText<EditorFile extends MemFsEditorFile>(
  store: Store<EditorFile>,
  filepath: string,
): string | undefined {
  const file = store.get(filepath);

  return file.contents === null ? undefined : file.contents.toString();
}
