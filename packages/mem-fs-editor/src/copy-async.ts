import assert from 'node:assert';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import createDebug from 'debug';

import { isDynamicPattern } from 'tinyglobby';
import File from 'vinyl';

import { assertValidGlobOptions, type GlobOptions } from './glob.ts';

import type { MemFsEditor, MemFsEditorFile, VinylMemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import {
  resolveFromPaths,
  getCommonPath,
  globify,
  normalizePath,
  resolveEditorPath,
  resolveGlobOptions,
  type ResolvedFrom,
} from './util.ts';
import { writeInternal } from './write.ts';

const debug = createDebug('mem-fs-editor:copy-async');

async function getOneFile(
  editor: { cwd: string | undefined },
  filepath: string,
): Promise<string | undefined> {
  const resolved = resolveEditorPath(editor, filepath);
  try {
    const stats = await fsPromises.stat(resolved);
    return stats.isFile() ? resolved : undefined;
  } catch {
    return undefined;
  }
}

type CopySingleAsyncOptions<
  TransformData = unknown,
  TransformOptions = unknown,
> = Parameters<MemFsEditor['append']>[2] & {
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
  }) =>
    | { path: string; contents: string | Buffer }
    | Promise<{ path: string; contents: string | Buffer }>;
  transformData?: TransformData;
  transformOptions?: TransformOptions;
};

export type CopyAsyncOptions<
  TransformData = unknown,
  TransformOptions = unknown,
> = CopySingleAsyncOptions<TransformData, TransformOptions> & {
  noGlob?: boolean;
  /**
   * Glob options, see `glob`.
   */
  globOptions?: NonNullable<GlobOptions['globOptions']>;
  ignoreNoMatch?: boolean;
  fromBasePath?: string;
};

const defaultFileTransform: NonNullable<CopyAsyncOptions['fileTransform']> = ({
  destinationPath,
  contents,
}) => ({
  path: destinationPath,
  contents,
});

async function copySingleAsync<
  const TransformData = unknown,
  const TransformOptions = unknown,
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
>(
  editor: MemFsEditorBase<EditorFile>,
  from: string,
  to: string,
  options: CopySingleAsyncOptions<TransformData, TransformOptions> = {},
): Promise<void> {
  const resolvedFrom = resolveEditorPath(editor, from);

  debug('Copying %s to %s with %o', resolvedFrom, to, options);

  const file = editor.store.get(resolvedFrom);
  assert.ok(file.contents, `Cannot copy empty file ${resolvedFrom}`);

  const {
    fileTransform = defaultFileTransform,
    transformOptions,
    transformData,
  } = options;
  const { path: destinationPath, contents } = await fileTransform({
    destinationPath: resolveEditorPath(editor, to),
    sourcePath: resolvedFrom,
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
    // The vinyl `File` cannot be proven to be an `EditorFile` subtype; the store was
    // previously typed through the default `MemFsEditor`, and TS2352 forces the
    // assertion through `unknown`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const newFile = new File({
      contents: Buffer.from(contents),
      stat: fs.statSync(file.path, { throwIfNoEntry: false }),
      path: destinationPath,
      history: [file.path],
      editorMetadata: options.metadata,
    }) as unknown as EditorFile;

    writeInternal(editor.store, newFile);
  }
}

export async function copyFilesAsync<
  const TransformData = unknown,
  const TransformOptions = unknown,
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
>(
  editor: MemFsEditorBase<EditorFile>,
  from: string | string[],
  to: string,
  options: CopyAsyncOptions<TransformData, TransformOptions> = {},
): Promise<void> {
  assertValidGlobOptions(options);
  const resolvedTo = resolveEditorPath(editor, to);
  const { noGlob = false } = options;
  const hasGlobOptions = Boolean(options.globOptions);
  assert.ok(
    !noGlob || !hasGlobOptions,
    '`noGlob` and `globOptions` are mutually exclusive',
  );

  if (typeof from === 'string') {
    const oneFile = await getOneFile(editor, from);
    if (oneFile != null) {
      return copySingleAsync(editor, oneFile, resolvedTo, options);
    }
  }

  // Without `fromBasePath`, patterns resolve against the editor cwd, then
  // against the patterns' common directory. The editor cwd is preferred
  // because, unlike the common directory, it resolves relative `to` paths
  // consistently with the other methods.
  const fromBasePath = options.fromBasePath ?? editor.cwd ?? getCommonPath(from);
  const resolvedFromPaths = resolveFromPaths({ from, fromBasePath });
  const hasDynamicPattern = resolvedFromPaths.some((f) =>
    isDynamicPattern(normalizePath(f.from)),
  );
  const { preferFiles } = resolveGlobOptions({
    noGlob,
    hasDynamicPattern,
  });

  const files: string[] = [];
  const globResolved: ResolvedFrom[] = [];

  for (const resolvedFromPath of resolvedFromPaths) {
    const { resolvedFrom } = resolvedFromPath;
    if (editor.exists(resolvedFrom)) {
      files.push(resolvedFrom);
    } else {
      globResolved.push(resolvedFromPath);
    }
  }

  if (globResolved.length > 0) {
    const patterns = globResolved.flatMap((file) => globify(file.from));
    files.push(
      ...(await editor.globAsync(patterns, {
        fromBasePath,
        ...(options.globOptions !== undefined && { globOptions: options.globOptions }),
      })),
    );
  }

  // Sanity checks: Makes sure we copy at least one file.
  assert.ok(
    (options.ignoreNoMatch ?? false) || files.length > 0,
    `Trying to copy from a source that does not exist: ${String(from)}`,
  );

  // If `from` is an array, or if it contains any dynamic patterns, or if it doesn't exist, `to` must be a directory.
  const treatToAsDir = Array.isArray(from) || !preferFiles || globResolved.length > 0;
  let generateDestination: (filepath: string) => string = () => resolvedTo;
  if (treatToAsDir) {
    assert.ok(
      !editor.exists(resolvedTo) || fs.statSync(resolvedTo).isDirectory(),
      'When copying multiple files, provide a directory as destination',
    );

    generateDestination = (filepath) =>
      path.join(resolvedTo, path.relative(fromBasePath, filepath));
  }

  await Promise.all(
    files.map((file) =>
      copySingleAsync(editor, file, generateDestination(file), options),
    ),
  );
}
