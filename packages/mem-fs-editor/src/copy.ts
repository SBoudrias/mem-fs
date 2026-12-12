import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { isDynamicPattern } from 'tinyglobby';
import { assertValidGlobOptions, type GlobOptions } from './glob.ts';
import File from 'vinyl';
import { editorMetadataStates, writeInternal } from './write.ts';

import type { MemFsEditorFile, VinylMemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import {
  resolveFromPaths,
  type ResolvedFrom,
  resolveGlobOptions,
  globify,
  normalizePath,
  resolveCopyBasePath,
} from './util.ts';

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

export type CopyOptions<
  TransformData = unknown,
  TransformOptions = unknown,
> = CopySingleOptions<TransformData, TransformOptions> & {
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

const defaultFileTransform: NonNullable<CopySingleOptions['fileTransform']> = ({
  destinationPath,
  contents,
}) => ({
  path: destinationPath,
  contents,
});

function copySingle<
  const TransformData = unknown,
  const TransformOptions = unknown,
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
>(
  editor: MemFsEditorBase<EditorFile>,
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
    destinationPath: editor.path(to),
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

export function copyFiles<
  const TransformData = unknown,
  const TransformOptions = unknown,
  EditorFile extends MemFsEditorFile = VinylMemFsEditorFile,
>(
  editor: MemFsEditorBase<EditorFile>,
  from: string | string[],
  to: string,
  options: CopyOptions<TransformData, TransformOptions> = {},
): void {
  assertValidGlobOptions(options);
  // The base the patterns resolve against: an explicit `fromBasePath`, the
  // editor base, or the patterns' common directory (see `resolveCopyBasePath`).
  const fromBasePath = resolveCopyBasePath(editor, from, options.fromBasePath);
  const { noGlob = false } = options;
  const hasGlobOptions = Boolean(options.globOptions);
  assert.ok(
    !noGlob || !hasGlobOptions,
    '`noGlob` and `globOptions` are mutually exclusive',
  );

  const resolvedFromPaths = resolveFromPaths({ from, fromBasePath });
  const hasDynamicPattern = resolvedFromPaths.some((f) =>
    isDynamicPattern(normalizePath(f.from)),
  );
  const { preferFiles } = resolveGlobOptions({
    noGlob,
    hasDynamicPattern,
  });

  const foundFiles: ResolvedFrom[] = [];
  const globResolved: ResolvedFrom[] = [];

  for (const resolvedFromPath of resolvedFromPaths) {
    const { from: filePath, resolvedFrom } = resolvedFromPath;
    if (preferFiles && editor.exists(resolvedFrom)) {
      foundFiles.push(resolvedFromPath);
    } else if (noGlob) {
      throw new Error(`Trying to copy from a source that does not exist: ${filePath}`);
    } else {
      globResolved.push(resolvedFromPath);
    }
  }

  if (globResolved.length > 0) {
    const patterns = globResolved.flatMap((file) => globify(file.from));
    const globbedFiles = editor.glob(patterns, {
      // oxlint-disable-next-line typescript/no-deprecated -- honoring the option until its removal
      fromBasePath,
      ...(options.globOptions !== undefined && { globOptions: options.globOptions }),
    });

    const foundResolvedFrom = new Set(foundFiles.map((file) => file.resolvedFrom));
    foundFiles.push(
      ...resolveFromPaths({
        from: globbedFiles
          .map((filePath) => normalizePath(filePath))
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
      !editor.exists(to) || fs.statSync(editor.path(to)).isDirectory(),
      'When copying multiple files, provide a directory as destination',
    );
  }

  for (const file of foundFiles) {
    const toFile = treatToAsDir ? path.join(to, file.relativeFrom) : to;

    copySingle(editor, file.resolvedFrom, toFile, options);
  }
}
