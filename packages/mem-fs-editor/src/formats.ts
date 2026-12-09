import path from 'node:path';
import picomatch from 'picomatch';
import type { JSONStringifyContext } from './json.ts';

/**
 * The template a render format renders.
 */
export type RenderFile = {
  /** The template file. */
  sourcePath: string;
  /** The path the file is written to, before rendering. */
  destinationPath: string;
  /** The destination given to `render()`. */
  to: string;
  /** The contents of the template. */
  contents: Buffer;
};

/**
 * The rendered file. `path` defaults to the destination path.
 */
export type RenderResult = { path?: string; contents: string | Buffer };

/**
 * A render format: how the templates matching a file name pattern are rendered.
 */
export type RenderFormat<Data = unknown, Options = unknown> = {
  /** Render a template for `render()`, and for `renderAsync()` without `renderAsync`. */
  render?: (file: RenderFile, data: Data, options?: Options) => RenderResult;
  /** Render a template for `renderAsync()`. */
  renderAsync?: (
    file: RenderFile,
    data: Data,
    options?: Options,
  ) => RenderResult | Promise<RenderResult>;
};

/**
 * A merge format: how the files matching a file name pattern are parsed and merged.
 * The `json` option of the editor is the merge format of `*.json`.
 */
export type MergeFormat = {
  /** Parse the text of a file into a value. Must throw on invalid input. Enables `parse()`. */
  parse?: (text: string) => unknown;
  /**
   * Serialize a value to the text of a file. `context.originalText` is the current text of the
   * file, so a format can patch it and keep what parsing loses, like comments.
   */
  stringify?: (value: unknown, context: JSONStringifyContext) => string;
  /**
   * Merge a value into the current text of a file, `undefined` when it doesn't exist, and return
   * the new text. Without it, `merge()` deeply extends the parsed value and serializes it.
   */
  merge?: (originalText: string | undefined, value: unknown) => string;
};

export type FormatMatcher<Format> = {
  isMatch: (name: string) => boolean;
  specificity: number;
  format: Format;
}[];

/**
 * A file name pattern is a glob matched against the name of the file, without its folder, as
 * `*.json` or `tsconfig.*.json`. Its specificity is the count of its characters other than `*`.
 */
export function createFormatMatcher<Format>(
  formats: Record<string, Format>,
): FormatMatcher<Format> {
  return Object.entries(formats).map(([pattern, format]) => ({
    isMatch: picomatch(pattern, { dot: true }),
    specificity: pattern.replaceAll('*', '').length,
    format,
  }));
}

/**
 * The format of the most specific pattern matching the file name, the first registered among
 * the most specific.
 */
export function findFormat<Format>(
  matcher: FormatMatcher<Format>,
  filepath: string,
): Format | undefined {
  const name = path.basename(filepath);
  let found: FormatMatcher<Format>[number] | undefined;
  for (const entry of matcher) {
    if (
      entry.isMatch(name) &&
      (found === undefined || entry.specificity > found.specificity)
    ) {
      found = entry;
    }
  }

  return found?.format;
}
