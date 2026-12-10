import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { isFilePending } from 'mem-fs/state';

import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';

type EffectiveStat<EditorFile extends MemFsEditorFile = MemFsEditorFile> =
  | fs.Stats
  | NonNullable<EditorFile['stat']>;

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

function resolvePendingStat<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  resolvedPath: string,
):
  | { pending: true; stat: NonNullable<EditorFile['stat']> | undefined }
  | { pending: false } {
  if (editor.store.existsInMemory(resolvedPath)) {
    const file = editor.store.get(resolvedPath);
    if (isFilePending(file)) {
      return {
        pending: true,
        stat: file.state === 'deleted' ? undefined : (file.stat ?? undefined),
      };
    }
  }

  return { pending: false };
}

/**
 * Resolve the effective stat of `filepath`: when a pending file exists in the
 * store, return its stat (`undefined` for pending deletes or when no stat is
 * attached); otherwise return the on-disk `fs.Stats`, or `undefined` if absent.
 */
export function statFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
): EffectiveStat<EditorFile> | undefined {
  const resolvedPath = editor.path(filepath);
  const pending = resolvePendingStat(editor, resolvedPath);
  if (pending.pending) {
    return pending.stat;
  }

  try {
    return fs.statSync(resolvedPath);
  } catch (error) {
    if (isMissingPathError(error)) {
      return undefined;
    }

    throw error;
  }
}

/**
 * Async sibling of `statFile()`, using `node:fs/promises` for the disk lookup.
 */
export async function statFileAsync<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
): Promise<EffectiveStat<EditorFile> | undefined> {
  const resolvedPath = editor.path(filepath);
  const pending = resolvePendingStat(editor, resolvedPath);
  if (pending.pending) {
    return pending.stat;
  }

  try {
    return await fsPromises.stat(resolvedPath);
  } catch (error) {
    if (isMissingPathError(error)) {
      return undefined;
    }

    throw error;
  }
}

export function isStatFile(stat?: { mode?: number; isFile?: () => boolean }): boolean {
  return typeof stat?.isFile === 'function' && stat.isFile();
}

export function isStatDirectory(stat?: {
  mode?: number;
  isDirectory?: () => boolean;
}): boolean {
  return typeof stat?.isDirectory === 'function' && stat.isDirectory();
}
