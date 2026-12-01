import path from 'node:path';
import normalize from 'normalize-path';
import {
  glob as globDisk,
  globSync as globDiskSync,
  isDynamicPattern,
  type GlobOptions as TinyGlobOptions,
} from 'tinyglobby';
import type { PicomatchOptions } from 'picomatch';

import type { MemFsEditor } from '../index.ts';
import { matchPatterns } from '../util.ts';

export type GlobOptions = {
  /** Folder the relative patterns are resolved from, like in `copy`, defaults to `process.cwd()`. */
  fromBasePath?: string;
  /**
   * Options for disk globbing.
   * Glob options that should be compatible with picomatch results.
   */
  globOptions?: Pick<
    TinyGlobOptions,
    | 'caseSensitiveMatch'
    | 'cwd'
    | 'debug'
    | 'deep'
    | 'dot'
    | 'expandDirectories'
    | 'followSymbolicLinks'
  >;
  /** Options for store files matching. */
  storeMatchOptions?: PicomatchOptions;
};

type ResolvedGlob = {
  fromBasePath: string;
  patternList: string[];
  diskGlobOptions: TinyGlobOptions;
};

const resolveGlob = (patterns: string | string[], options: GlobOptions): ResolvedGlob => {
  const fromBasePath = path.resolve(options.fromBasePath ?? process.cwd());
  const patternList = [patterns].flat();
  const diskGlobOptions = {
    cwd: fromBasePath,
    ...options.globOptions,
    absolute: true,
    onlyFiles: true,
  };
  return { fromBasePath, patternList, diskGlobOptions };
};

function matchFiles(
  this: MemFsEditor,
  diskFiles: string[],
  { fromBasePath, patternList }: { fromBasePath: string; patternList: string[] },
  options: GlobOptions,
): string[] {
  const storePatterns = patternList.map((pattern) => {
    const negated = pattern.startsWith('!');
    const positive = negated ? pattern.slice(1) : pattern;
    const absolute = path.isAbsolute(positive)
      ? normalize(positive)
      : path.posix.join(normalize(fromBasePath), positive);
    return negated ? `!${absolute}` : absolute;
  });
  const storeFiles = matchPatterns(
    this.store
      .all()
      .filter((file) => file.contents !== null)
      .map((file) => normalize(file.path))
      // The store may have a glob path, which is not a real file
      .filter((filePath) => !isDynamicPattern(filePath)),
    storePatterns,
    options.storeMatchOptions,
  );

  return [
    ...new Set([
      // Files on disk deleted in the store are gone.
      ...diskFiles
        .map((filePath) => path.resolve(filePath))
        .filter(
          (filePath) => !this.store.existsInMemory(filePath) || this.exists(filePath),
        ),
      ...storeFiles.map((filePath) => path.resolve(filePath)),
    ]),
  ].toSorted();
}

/**
 * Find the files matching the patterns, on disk and in the store, as absolute paths.
 * Files deleted in the store are left out.
 */
export function glob(
  this: MemFsEditor,
  patterns: string | string[],
  options: GlobOptions = {},
): string[] {
  const resolved = resolveGlob(patterns, options);
  return matchFiles.call(
    this,
    globDiskSync(resolved.patternList, resolved.diskGlobOptions),
    resolved,
    options,
  );
}

/**
 * Find the files matching the patterns, on disk and in the store, as absolute paths.
 * Files deleted in the store are left out.
 */
export async function globAsync(
  this: MemFsEditor,
  patterns: string | string[],
  options: GlobOptions = {},
): Promise<string[]> {
  const resolved = resolveGlob(patterns, options);
  return matchFiles.call(
    this,
    await globDisk(resolved.patternList, resolved.diskGlobOptions),
    resolved,
    options,
  );
}
