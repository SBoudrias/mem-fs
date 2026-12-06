import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { globSync, isDynamicPattern, type GlobOptions } from 'tinyglobby';
import multimatch, { type Options as MultimatchOptions } from 'multimatch';
import normalize from 'normalize-path';
import File from 'vinyl';
import { writeInternal } from './write.ts';

import type { MemFsEditor } from '../index.ts';
import {
  resolveFromPaths,
  getCommonPath,
  type ResolvedFrom,
  resolveGlobOptions,
  globify,
} from '../util.ts';

const debug = createDebug('mem-fs-editor:copy');

type CopySingleOptions<TransformData = unknown, TransformOptions = unknown> = {
  append?: boolean;
  /**
   * @experimental This API is experimental and may change without a major version bump.
   *
   * Transform both the file path and content during copy.
   * @param options The transform options
   * @param options.destinationPath The destination file path
   * @param options.sourcePath The source file path
   * @param options.contents The file content as Buffer
   * @param options.options The options passed to fileTransform
   * @param options.data The data passed to fileTransform
   * @returns An object containing the new file path and contents.
   */
  fileTransform?: (options: {
    destinationPath: string;
    sourcePath: string;
    contents: Buffer;
    data?: TransformData;
    options?: TransformOptions;
  }) => { path: string; contents: string | Buffer };
  transformData?: TransformData;
  transformOptions?: TransformOptions;
  metadata?: Record<string, unknown>;
};

type CopyOptions<TransformData = unknown, TransformOptions = unknown> = CopySingleOptions<
  TransformData,
  TransformOptions
> & {
  noGlob?: boolean;
  /**
   * Options for disk globbing.
   * Glob options that should be compatible with minimatch results.
   */
  globOptions?: Pick<
    GlobOptions,
    | 'caseSensitiveMatch'
    | 'cwd'
    | 'debug'
    | 'deep'
    | 'dot'
    | 'expandDirectories'
    | 'followSymbolicLinks'
  >;
  /**
   * Options for store files matching.
   */
  storeMatchOptions?: MultimatchOptions;
  ignoreNoMatch?: boolean;
  fromBasePath?: string;
};

const defaultFileTransform: NonNullable<CopySingleOptions['fileTransform']> = ({
  destinationPath,
  contents,
}) => ({
  path: destinationPath,
  contents,
});

export function copySingle<
  const TransformData = unknown,
  const TransformOptions = unknown,
>(
  editor: MemFsEditor,
  from: string,
  to: string,
  options: CopySingleOptions<TransformData, TransformOptions> = {},
): void {
  assert.ok(
    editor.exists(from),
    `Trying to copy from a source that does not exist: ${from}`,
  );

  debug('Copying %s to %s with %o', from, to, options);
  const file = editor.store.get(from);

  /* v8 ignore next -- @preserve should not happen */
  if (!file.contents) {
    throw new Error(`Cannot copy empty file ${from}`);
  }

  const {
    fileTransform = defaultFileTransform,
    transformOptions,
    transformData,
  } = options;
  const { path: destinationPath, contents } = fileTransform({
    destinationPath: path.resolve(to),
    sourcePath: from,
    contents: file.contents,
    ...(transformOptions !== undefined && { options: transformOptions }),
    ...(transformData !== undefined && { data: transformData }),
  });

  if ((options.append ?? false) && editor.store.existsInMemory(destinationPath)) {
    editor.append(destinationPath, contents, { create: true, ...options });
  } else if (File.isVinyl(file)) {
    const clonedFile = file.clone({ contents: false, deep: false });
    writeInternal(
      editor.store,
      Object.assign(clonedFile, {
        contents: Buffer.from(contents),
        path: destinationPath,
        editorMetadata: options.metadata ?? clonedFile.editorMetadata,
      }),
    );
  } else {
    writeInternal(
      editor.store,
      new File({
        contents: Buffer.from(contents),
        stat: fs.statSync(file.path, { throwIfNoEntry: false }),
        path: destinationPath,
        history: [file.path],
        editorMetadata: options.metadata,
      }),
    );
  }
}

export function copy<const TransformData = unknown, const TransformOptions = unknown>(
  this: MemFsEditor,
  from: string | string[],
  to: string,
  options: CopyOptions<TransformData, TransformOptions> = {},
): void {
  const { fromBasePath = getCommonPath(from), noGlob = false } = options;
  const hasGlobOptions = Boolean(options.globOptions);
  const hasMultimatchOptions = Boolean(options.storeMatchOptions);
  assert.ok(
    !noGlob || !hasGlobOptions,
    '`noGlob` and `globOptions` are mutually exclusive',
  );
  assert.ok(
    !noGlob || !hasMultimatchOptions,
    '`noGlob` and `storeMatchOptions` are mutually exclusive',
  );

  const resolvedFromPaths = resolveFromPaths({ from, fromBasePath });
  const hasDynamicPattern = resolvedFromPaths.some((f) =>
    isDynamicPattern(normalize(f.from)),
  );
  const { preferFiles } = resolveGlobOptions({
    noGlob,
    hasDynamicPattern,
  });

  const foundFiles: ResolvedFrom[] = [];
  const globResolved: ResolvedFrom[] = [];

  for (const resolvedFromPath of resolvedFromPaths) {
    const { from: filePath, resolvedFrom } = resolvedFromPath;
    if (preferFiles && this.exists(resolvedFrom)) {
      foundFiles.push(resolvedFromPath);
    } else if (noGlob) {
      throw new Error(`Trying to copy from a source that does not exist: ${filePath}`);
    } else {
      globResolved.push(resolvedFromPath);
    }
  }

  if (globResolved.length > 0) {
    const patterns = globResolved.flatMap((file) => globify(file.from));
    const globbedFiles = globSync(patterns, {
      cwd: fromBasePath,
      ...options.globOptions,
      absolute: true,
      onlyFiles: true,
    }).map((filePath) => path.resolve(filePath));

    const normalizedStoreFilePaths = this.store
      .all()
      .filter((file) => this.exists(file.path))
      .map((file) => file.path)
      .filter((filePath) => !globbedFiles.includes(filePath))
      .map((filePath) => normalize(filePath))
      // The store may have a glob path and when we try to copy it will fail because not real file
      .filter((filePath) => !isDynamicPattern(filePath));

    for (const filePath of multimatch(
      normalizedStoreFilePaths,
      patterns.map((p) =>
        path.isAbsolute(p) ? p : path.posix.join(normalize(fromBasePath), p),
      ),
      options.storeMatchOptions,
    )) {
      globbedFiles.push(path.resolve(filePath));
    }

    const foundResolvedFrom = new Set(foundFiles.map((file) => file.resolvedFrom));
    foundFiles.push(
      ...resolveFromPaths({
        from: globbedFiles
          .map((filePath) => normalize(filePath))
          .filter((filePath) => !foundResolvedFrom.has(filePath)),
        fromBasePath,
      }),
    );
  }

  // Sanity checks: Makes sure we copy at least one file.
  assert.ok(
    (options.ignoreNoMatch ?? false) || foundFiles.length > 0,
    `Trying to copy from a source that does not exist: ${from.toString()}`,
  );

  // If `from` is an array, or if it contains any dynamic patterns, or if it doesn't exist, `to` must be a directory.
  const treatToAsDir = Array.isArray(from) || !preferFiles || globResolved.length > 0;
  if (treatToAsDir) {
    assert.ok(
      !this.exists(to) || fs.statSync(to).isDirectory(),
      'When copying multiple files, provide a directory as destination',
    );
  }

  for (const file of foundFiles) {
    const toFile = treatToAsDir ? path.join(to, file.relativeFrom) : to;

    copySingle(this, file.resolvedFrom, toFile, options);
  }
}
