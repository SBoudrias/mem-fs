import type { Store } from 'mem-fs';
import type { MemFsEditorFile } from './index.ts';

export type JSONReplacer =
  | ((this: unknown, key: string, value: unknown) => unknown)
  | (number | string)[]
  | null;

/**
 * Context handed to a custom `json.stringify` hook.
 */
export type JSONStringifyContext = {
  /** Path of the file being written. */
  filepath: string;
  /**
   * Current text of the target file (pending in-memory changes included),
   * `''` if the file exists and is empty, or `undefined` if missing or deleted.
   * Passed through verbatim, including any leading BOM.
   */
  originalText: string | undefined;
  /**
   * `originalText` parsed with the configured `parse` hook, or `undefined`
   * when there is no original text or parsing failed.
   */
  original: unknown;
  /** The `replacer` argument passed to `writeJSON()` or `extendJSON()`. */
  replacer: JSONReplacer | undefined;
  /** The `space` argument passed to `writeJSON()` or `extendJSON()`. */
  space: string | number | undefined;
};

/**
 * Custom JSON handling configured on `create(store, { json })`.
 */
export type JSONOptions = {
  /**
   * Parse a JSON (or JSON-like, e.g. JSONC) document into a value.
   * Must throw on invalid input. Defaults to `JSON.parse`.
   */
  parse?: (text: string) => unknown;
  /**
   * Serialize `value` to document text. Output is written verbatim.
   * When omitted, `JSON.stringify` with a trailing newline is used.
   */
  stringify?: (value: unknown, context: JSONStringifyContext) => string;
};

/**
 * Parse an existing document for `JSONStringifyContext`, returning `undefined`
 * on failure so the serializer can rewrite the file from scratch.
 */
export function tryParseOriginal(
  parse: (text: string) => unknown,
  originalText: string | undefined,
): unknown {
  if (originalText === undefined) {
    return undefined;
  }

  try {
    return parse(originalText);
  } catch {
    return undefined;
  }
}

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
