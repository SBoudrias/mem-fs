import {
  applyEdits,
  modify,
  parse as parseJSONC,
  printParseErrorCode,
  type FormattingOptions,
  type JSONPath,
  type ParseError,
} from 'jsonc-parser';
import type { Store } from 'mem-fs';
import {
  create,
  type JSONOptions,
  type JSONStringifyContext,
  type MemFsEditor,
  type MemFsEditorFile,
} from 'mem-fs-editor';

const DEFAULT_INDENTATION = 2;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function collectEdits(
  basePath: JSONPath,
  newValue: unknown,
  originalValue: unknown,
): [JSONPath, unknown][] {
  if (isPlainObject(newValue) && isPlainObject(originalValue)) {
    const edits: [JSONPath, unknown][] = [];

    for (const [key, value] of Object.entries(newValue)) {
      edits.push(...collectEdits([...basePath, key], value, originalValue[key]));
    }

    for (const key of Object.keys(originalValue)) {
      if (!(key in newValue)) {
        edits.push([[...basePath, key], undefined]);
      }
    }

    return edits;
  }

  return JSON.stringify(newValue) === JSON.stringify(originalValue)
    ? []
    : [[basePath, newValue]];
}

function getFormattingOptions(
  originalText: string,
  space: string | number | undefined,
): FormattingOptions {
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';

  if (typeof space === 'string') {
    return space.startsWith('\t')
      ? { eol, insertSpaces: false, tabSize: DEFAULT_INDENTATION }
      : { eol, insertSpaces: true, tabSize: space.length };
  }

  return { eol, insertSpaces: true, tabSize: space ?? DEFAULT_INDENTATION };
}

function serialize(
  value: unknown,
  replacer: JSONStringifyContext['replacer'],
  space: string | number | undefined,
): string {
  const indentation = space ?? DEFAULT_INDENTATION;
  const json =
    typeof replacer === 'function'
      ? JSON.stringify(value, replacer, indentation)
      : JSON.stringify(value, replacer, indentation);

  return `${json}\n`;
}

/**
 * Parse a JSONC document (comments and trailing commas allowed).
 * Throws if `jsonc-parser` reports any syntax errors.
 */
export function parse(text: string): unknown {
  const errors: ParseError[] = [];
  // Strip a leading BOM because jsonc-parser reports it as a parse error.
  const value: unknown = parseJSONC(text.replace(/^\uFEFF/u, ''), errors, {
    allowTrailingComma: true,
  });

  if (errors.length > 0) {
    const details = errors.map((error) => printParseErrorCode(error.error)).join(', ');
    throw new Error(`Invalid JSONC document (${details})`);
  }

  return value;
}

/**
 * Patch-aware JSONC serializer for `mem-fs-editor`.
 * When `context.originalText` and `context.original` are available, patches
 * only changed keys in place so comments, key order, formatting, and any
 * leading BOM are preserved. Falls back to `JSON.stringify` for new, empty,
 * or unparseable files.
 */
export function stringify(value: unknown, context: JSONStringifyContext): string {
  const { originalText, original, replacer, space } = context;

  if (
    originalText === undefined ||
    originalText.trim() === '' ||
    original === undefined
  ) {
    return serialize(value, replacer, space);
  }

  const formattingOptions = getFormattingOptions(originalText, space);
  let text = originalText;

  for (const [jsonPath, editValue] of collectEdits([], value, original)) {
    text = applyEdits(text, modify(text, jsonPath, editValue, { formattingOptions }));
  }

  return text;
}

/**
 * Ready-to-use `json` option for `create(store, { json: jsonc })`.
 */
export const jsonc: JSONOptions = {
  parse,
  stringify,
};

/**
 * Convenience wrapper around `mem-fs-editor` `create(store, { json: jsonc })`.
 */
export function createJsoncEditor<T extends MemFsEditorFile>(
  store: Store<T>,
): MemFsEditor<T> {
  return create(store, { json: jsonc });
}
