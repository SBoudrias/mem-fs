import assert from 'node:assert';
import path from 'node:path';
import {
  glob as globDisk,
  globSync as globDiskSync,
  isDynamicPattern,
  type GlobOptions as TinyGlobOptions,
} from 'tinyglobby';

import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import { matchPatterns, normalizePath } from './util.ts';

export type GlobOptions = {
  /** Folder the relative patterns are resolved from, like in `copy`, defaults to `process.cwd()`. */
  fromBasePath?: string;
  /**
   * Return the matched paths relative to `fromBasePath`, with `/` separators, instead of absolute
   * platform-separator paths. Defaults to `false`.
   */
  relativePaths?: boolean;
  /**
   * Glob options. `braceExpansion`, `caseSensitiveMatch`, `dot`, `extglob` and `globstar` apply to the disk and the
   * store files, the others to the disk only.
   */
  globOptions?: {
    /** Enables support for brace expansion syntax, like `{a,b}` or `{1..9}`. Defaults to `true`. */
    braceExpansion?: boolean;
    /** Whether to match in case-sensitive mode. Defaults to `true`. */
    caseSensitiveMatch?: boolean;
    /** Logs debug information from disk globbing. Defaults to `false`. */
    debug?: boolean;
    /** Maximum directory depth to crawl on disk. Defaults to `Infinity`. */
    deep?: number;
    /** Whether to match entries that start with a dot, like `.gitignore`. Defaults to `false`. */
    dot?: boolean;
    /** Whether to automatically expand directory patterns on disk. Defaults to `true`. */
    expandDirectories?: boolean;
    /** Enables support for extglobs, like `+(pattern)`. Defaults to `true`. */
    extglob?: boolean;
    /** Whether to traverse and include symbolic links on disk. Defaults to `true`. */
    followSymbolicLinks?: boolean;
    /** Enables support for matching nested directories with globstars (`**`). Defaults to `true`. */
    globstar?: boolean;
  };
};

/** The match options for the store files, as tinyglobby derives them for the disk. */
const toStoreMatchOptions = ({
  braceExpansion,
  caseSensitiveMatch,
  dot,
  extglob,
  globstar,
}: NonNullable<GlobOptions['globOptions']> = {}): NonNullable<
  Parameters<typeof matchPatterns>[2]
> => ({
  ...(dot !== undefined && { dot }),
  nobrace: braceExpansion === false,
  nocase: caseSensitiveMatch === false,
  noextglob: extglob === false,
  noglobstar: globstar === false,
});

/**
 * Throw on the removed `storeMatchOptions` and `globOptions.cwd`, which JavaScript callers could still pass and see
 * ignored.
 */
export const assertValidGlobOptions = (options: {
  globOptions?: GlobOptions['globOptions'];
}): void => {
  assert.ok(
    !('storeMatchOptions' in options),
    '`storeMatchOptions` was removed, pass the matching options in `globOptions`',
  );
  assert.ok(
    options.globOptions == null || !('cwd' in options.globOptions),
    '`globOptions.cwd` was removed, pass `fromBasePath` instead',
  );
};

type ResolvedGlob = {
  fromBasePath: string;
  patternList: string[];
  diskGlobOptions: TinyGlobOptions;
};

const resolveGlob = (patterns: string | string[], options: GlobOptions): ResolvedGlob => {
  assertValidGlobOptions(options);
  const fromBasePath = path.resolve(options.fromBasePath ?? process.cwd());
  const patternList = [patterns].flat();
  const diskGlobOptions = {
    ...options.globOptions,
    // `fromBasePath` resolves the patterns of the disk and of the store alike.
    cwd: fromBasePath,
    absolute: true,
    onlyFiles: true,
  };
  return { fromBasePath, patternList, diskGlobOptions };
};

function matchFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  diskFiles: string[],
  { fromBasePath, patternList }: { fromBasePath: string; patternList: string[] },
  options: GlobOptions,
): string[] {
  const storePatterns = patternList.map((pattern) => {
    const negated = pattern.startsWith('!');
    const positive = negated ? pattern.slice(1) : pattern;
    const absolute = path.isAbsolute(positive)
      ? normalizePath(positive)
      : path.posix.join(normalizePath(fromBasePath), positive);
    return negated ? `!${absolute}` : absolute;
  });
  const storeFiles = matchPatterns(
    editor.store
      .all()
      .filter((file) => file.contents !== null)
      .map((file) => normalizePath(file.path))
      // The store may have a glob path, which is not a real file
      .filter((filePath) => !isDynamicPattern(filePath)),
    storePatterns,
    toStoreMatchOptions(options.globOptions),
  );

  return [
    ...new Set([
      // Files on disk deleted in the store are gone.
      ...diskFiles
        .map((filePath) => path.resolve(filePath))
        .filter(
          (filePath) =>
            !editor.store.existsInMemory(filePath) ||
            editor.store.get(filePath).contents !== null,
        ),
      ...storeFiles.map((filePath) => path.resolve(filePath)),
    ]),
  ].toSorted();
}

/** Map the matched absolute paths to `fromBasePath`-relative POSIX paths when asked to. */
function toResultPaths(
  files: string[],
  { fromBasePath }: { fromBasePath: string },
  options: GlobOptions,
): string[] {
  if (options.relativePaths !== true) {
    return files;
  }

  return files.map((filePath) => normalizePath(path.relative(fromBasePath, filePath)));
}

export function globFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  patterns: string | string[],
  options: GlobOptions,
): string[] {
  const resolved = resolveGlob(patterns, options);
  return toResultPaths(
    matchFiles(
      editor,
      globDiskSync(resolved.patternList, resolved.diskGlobOptions),
      resolved,
      options,
    ),
    resolved,
    options,
  );
}

export async function globFilesAsync<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  patterns: string | string[],
  options: GlobOptions,
): Promise<string[]> {
  const resolved = resolveGlob(patterns, options);
  return toResultPaths(
    matchFiles(
      editor,
      await globDisk(resolved.patternList, resolved.diskGlobOptions),
      resolved,
      options,
    ),
    resolved,
    options,
  );
}
