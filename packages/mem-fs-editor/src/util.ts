import fs from 'node:fs';
import path from 'node:path';
import { isDynamicPattern } from 'tinyglobby';
import { isBinaryFileSync } from 'isbinaryfile';
import textextensions from 'textextensions';
import binaryextensions from 'binaryextensions';
import picomatch from 'picomatch';

const SLASH_SPLIT_RE = /[\/\\]+/v;
const ABSOLUTE_PATH_RE = /^(?:[A-Za-z]:)?[\/\\]/v;
const WIN32_NAMESPACE_RE = /^\\\\[?.]\\/v;

export function normalizePath(filePath: string): string {
  if (filePath === '\\' || filePath === '/') {
    return '/';
  }

  if (filePath.length <= 1) {
    return filePath;
  }

  // Preserve the leading `//` for Win32 namespace prefixes (`\\?\` and `\\.\`)
  // so Windows `path.parse()` still recognizes them after normalization.
  let prefix = '';
  let input = filePath;
  if (input.length > 4 && WIN32_NAMESPACE_RE.test(input)) {
    input = input.slice(2);
    prefix = '//';
  }

  const segments = input.split(SLASH_SPLIT_RE);
  if (segments.at(-1) === '') {
    segments.pop();
  }

  return prefix + segments.join('/');
}

export function commonDir(paths: string[]): string {
  const [first, ...rest] = paths;
  if (first === undefined) {
    return '/';
  }

  let prefix = first.split(SLASH_SPLIT_RE);
  for (const file of rest) {
    if (!ABSOLUTE_PATH_RE.test(file)) {
      throw new Error('relative path without a basedir');
    }

    const segments = file.split(SLASH_SPLIT_RE);
    const limit = Math.min(prefix.length, segments.length);
    let i = 0;
    while (i < limit && prefix[i] === segments[i]) {
      i += 1;
    }

    prefix = prefix.slice(0, i);
  }

  // Windows handles forward-slash paths natively.
  return prefix.length > 1 ? prefix.join('/') : '/';
}

function notNullOrExclusion(file?: string): boolean {
  return file != null && !file.startsWith('!');
}

export function getCommonPath(filePath: string | string[]): string {
  if (Array.isArray(filePath)) {
    const paths = filePath
      .filter((file) => notNullOrExclusion(file))
      .map((file) => getCommonPath(file));

    return commonDir(paths);
  }

  const globStartIndex = filePath.indexOf('*');
  if (globStartIndex !== -1) {
    return path.dirname(filePath.slice(0, globStartIndex + 1));
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    return filePath;
  }

  return path.dirname(filePath);
}

export function globify(inputFilePath: string): string | string[];
export function globify(inputFilePath: string[]): string[];
export function globify(inputFilePath: string | string[]): string | string[] {
  if (Array.isArray(inputFilePath)) {
    const globbed: string[] = [];
    for (const pattern of inputFilePath) {
      const result = globify(pattern);
      if (Array.isArray(result)) {
        globbed.push(...result);
      } else {
        globbed.push(result);
      }
    }

    return globbed;
  }

  const filePath = normalizePath(inputFilePath);

  if (isDynamicPattern(filePath)) {
    return filePath;
  }

  if (!fs.existsSync(filePath)) {
    // The target of a pattern who's not a glob and doesn't match an existing
    // Entity on the disk is ambiguous. As such, match both files and directories.
    return [filePath, normalizePath(path.join(filePath, '**'))];
  }

  const fsStats = fs.statSync(filePath);
  if (fsStats.isFile()) {
    return filePath;
  }

  if (fsStats.isDirectory()) {
    return normalizePath(path.join(filePath, '**'));
  }

  throw new Error('Only file path or directory path are supported.');
}

export function isBinary(filePath: string, newFileContents?: Buffer): boolean {
  const extension = path.extname(filePath).replace(/^\./v, '') || path.basename(filePath);
  if (binaryextensions.includes(extension)) {
    return true;
  }

  if (textextensions.includes(extension)) {
    return false;
  }

  return (
    (fs.existsSync(filePath) && isBinaryFileSync(filePath)) ||
    (newFileContents != null && isBinaryFileSync(newFileContents))
  );
}

export type ResolvedFrom = {
  from: string;
  resolvedFrom: string;
  relativeFrom: string;
};

export function resolveFromPaths({
  from,
  fromBasePath,
}: {
  from: string | string[];
  fromBasePath: string;
}): ResolvedFrom[] {
  return (Array.isArray(from) ? from : [from]).map((filePath) => {
    const filePathIsAbsolute = path.isAbsolute(filePath);
    const relativeFrom = filePathIsAbsolute
      ? path.relative(fromBasePath, filePath)
      : filePath;
    const resolvedFrom = filePathIsAbsolute
      ? filePath
      : path.resolve(fromBasePath, filePath);
    return { from: filePath, resolvedFrom, relativeFrom };
  });
}

export function resolveGlobOptions({
  noGlob,
  hasDynamicPattern,
}: {
  noGlob?: boolean;
  hasDynamicPattern?: boolean;
}): { preferFiles: boolean } {
  return { preferFiles: noGlob === true || hasDynamicPattern !== true };
}

/**
 * Filter the paths matching the patterns, like tinyglobby: a path is kept when it matches a pattern and none of the
 * negated (`!`) ones, whatever their order.
 */
export function matchPatterns(
  paths: string[],
  patterns: string | string[],
  options?: {
    dot?: boolean;
    nobrace?: boolean;
    nocase?: boolean;
    noextglob?: boolean;
    noglobstar?: boolean;
  },
): string[] {
  const patternList = [patterns].flat();
  const positive = patternList.filter((pattern) => !pattern.startsWith('!'));
  const negated = patternList
    .filter((pattern) => pattern.startsWith('!'))
    .map((pattern) => pattern.slice(1));
  if (positive.length === 0) {
    return [];
  }

  // Pass an options object so picomatch picks the platform separator.
  const isMatch = picomatch(positive, { ...options });
  const isExcluded =
    negated.length > 0 ? picomatch(negated, { ...options }) : () => false;
  return paths.filter((filePath) => isMatch(filePath) && !isExcluded(filePath));
}
