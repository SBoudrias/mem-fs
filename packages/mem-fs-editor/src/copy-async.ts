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
  globify,
  normalizePath,
  resolveCopyBasePath,
  resolveGlobOptions,
  type ResolvedFrom,
} from './util.ts';
import { editorMetadataStates, writeInternal } from './write.ts';

const debug = createDebug('mem-fs-editor:copy-async');

async function getOneFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
): Promise<string | undefined> {
  const resolved = editor.path(filepath);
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
  /**
   * Base the patterns resolve against, and the root the relative
   * destination structure is computed from. Defaults to the editor base (see
   * `resolveCopyBasePath`), so it is mostly useful to copy from a folder
   * outside it.
   */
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
  const resolvedFrom = editor.path(from);

  debug('Copying %s to %s with %o', resolvedFrom, to, options);

  const file = editor.store.get(resolvedFrom);
  assert.ok(file.contents, `Cannot copy empty file ${resolvedFrom}`);

  const {
    fileTransform = defaultFileTransform,
    transformOptions,
    transformData,
  } = options;
  const { path: destinationPath, contents } = await fileTransform({
    destinationPath: editor.path(to),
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
        // The pending states of the source file are carried to the copy, an explicit metadata overriding its metadata.
        ...((options.metadata ?? clonedFile.pendingStates) && {
          pendingStates: {
            ...clonedFile.pendingStates,
            ...(options.metadata && { editorMetadata: options.metadata }),
          },
        }),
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
      ...editorMetadataStates(options.metadata),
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
  const resolvedTo = editor.path(to);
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

  // The base the patterns resolve against: an explicit `fromBasePath`, the
  // editor base, or the patterns' common directory (see `resolveCopyBasePath`).
  const fromBasePath = resolveCopyBasePath(editor, from, options.fromBasePath);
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
        // oxlint-disable-next-line typescript/no-deprecated -- honoring the option until its removal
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
