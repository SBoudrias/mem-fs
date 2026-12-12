import {
  applyEdits,
  modify,
  parse as parseJSONC,
  printParseErrorCode,
  type FormattingOptions,
  type JSONPath,
  type ParseError,
} from 'jsonc-parser';

type JSONReplacer =
  | ((this: unknown, key: string, value: unknown) => unknown)
  | (number | string)[]
  | null;

type JSONStringifyContext = {
  originalText?: string | undefined;
  replacer?: JSONReplacer | undefined;
  space?: string | number | undefined;
};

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

function toJSON(
  value: unknown,
  replacer: JSONStringifyContext['replacer'],
  space?: string | number,
): string | undefined {
  return typeof replacer === 'function'
    ? JSON.stringify(value, replacer, space)
    : JSON.stringify(value, replacer, space);
}

function serialize(
  value: unknown,
  replacer: JSONStringifyContext['replacer'],
  space: string | number | undefined,
): string {
  return `${toJSON(value, replacer, space ?? DEFAULT_INDENTATION)}\n`;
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
 * When `context.originalText` is parseable JSONC, patches only changed keys
 * in place so comments, key order, formatting, and any leading BOM are
 * preserved. Falls back to `JSON.stringify` for new, empty, or unparseable
 * files.
 */
export function stringify(value: unknown, context: JSONStringifyContext): string {
  const { originalText, replacer, space } = context;

  if (originalText === undefined || originalText.trim() === '') {
    return serialize(value, replacer, space);
  }

  let original: unknown;
  try {
    original = parse(originalText);
  } catch {
    return serialize(value, replacer, space);
  }

  // Patch with the value a new file gets: the replacer and the toJSON()
  // methods applied.
  const json = toJSON(value, replacer);
  const newValue: unknown = json === undefined ? undefined : JSON.parse(json);
  const formattingOptions = getFormattingOptions(originalText, space);
  let text = originalText;

  for (const [jsonPath, editValue] of collectEdits([], newValue, original)) {
    text = applyEdits(text, modify(text, jsonPath, editValue, { formattingOptions }));
  }

  return text;
}

/**
 * Ready-to-use `json` option for `create(store, { json: jsonc })`.
 */
export const jsonc = {
  parse,
  stringify,
};
