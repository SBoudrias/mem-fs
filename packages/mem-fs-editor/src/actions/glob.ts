import assert from 'node:assert';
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
   * Glob options. `braceExpansion`, `caseSensitiveMatch`, `dot`, `extglob` and `globstar` apply to the disk and the
   * store files, the others to the disk only.
   */
  globOptions?: Pick<
    TinyGlobOptions,
    | 'braceExpansion'
    | 'caseSensitiveMatch'
    | 'debug'
    | 'deep'
    | 'dot'
    | 'expandDirectories'
    | 'extglob'
    | 'followSymbolicLinks'
    | 'globstar'
  >;
};

/** The picomatch options for the store files, as tinyglobby derives them for the disk. */
const toStoreMatchOptions = ({
  braceExpansion,
  caseSensitiveMatch,
  dot,
  extglob,
  globstar,
}: NonNullable<GlobOptions['globOptions']> = {}): PicomatchOptions => ({
  dot,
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
    toStoreMatchOptions(options.globOptions),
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
