import path from 'node:path';
import { isDynamicPattern } from 'tinyglobby';
import picomatch from 'picomatch';

import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';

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

/**
 * Path of `filePath` relative to `basePath`, with `/` separators on every
 * platform: both paths are normalized first, so a windows-style base yields
 * forward slashes too, whatever the platform runs the editor.
 */
export function relativizePath(basePath: string, filePath: string): string {
  return path.posix.relative(normalizePath(basePath), normalizePath(filePath));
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

export function getCommonPath<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filePath: string | string[],
): string {
  if (Array.isArray(filePath)) {
    const paths = filePath
      .filter((file) => notNullOrExclusion(file))
      .map((file) => getCommonPath(editor, file));

    return commonDir(paths);
  }

  const globStartIndex = filePath.indexOf('*');
  if (globStartIndex !== -1) {
    return path.dirname(filePath.slice(0, globStartIndex + 1));
  }

  if (editor.stat(filePath)?.isDirectory() === true) {
    return filePath;
  }

  return path.dirname(filePath);
}

/**
 * Base path `copy()`/`copyAsync()` resolve their patterns against, when no
 * `fromBasePath` is passed. The editor base is preferred over the patterns'
 * common directory so relative `from` and `to` resolve consistently with the
 * other methods; the common directory stays the fallback for absolute
 * patterns, whose relative destination structure it anchors.
 */
export function resolveCopyBasePath<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  from: string | string[],
  fromBasePath: string | undefined,
): string {
  return editor.path(fromBasePath ?? editor.cwd ?? getCommonPath(editor, from));
}

export function globify<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  inputFilePath: string,
  basePath?: string,
): string | string[];
export function globify<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  inputFilePath: string[],
  basePath?: string,
): string[];
export function globify<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  inputFilePath: string | string[],
  basePath?: string,
): string | string[] {
  if (Array.isArray(inputFilePath)) {
    const globbed: string[] = [];
    for (const pattern of inputFilePath) {
      const result = globify(editor, pattern, basePath);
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

  const statTarget =
    basePath === undefined ? inputFilePath : path.resolve(basePath, inputFilePath);
  const stats = editor.stat(statTarget);
  if (stats === undefined) {
    // The target of a pattern that is not a glob and has no effective stat is
    // ambiguous. As such, match both files and directories.
    return [filePath, normalizePath(path.join(filePath, '**'))];
  }

  if (stats.isFile()) {
    return filePath;
  }

  if (stats.isDirectory()) {
    return normalizePath(path.join(filePath, '**'));
  }

  throw new Error('Only file path or directory path are supported.');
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
