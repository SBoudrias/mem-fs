import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { isFilePending } from 'mem-fs/state';

import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';

type EffectiveStat<EditorFile extends MemFsEditorFile = MemFsEditorFile> =
  | fs.Stats
  | NonNullable<EditorFile['stat']>;

type PendingResolution<EditorFile extends MemFsEditorFile> =
  | { kind: 'resolved'; stat: NonNullable<EditorFile['stat']> | undefined }
  | { kind: 'fallback-file' }
  | { kind: 'disk' };

function resolvePendingStat<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  resolvedPath: string,
): PendingResolution<EditorFile> {
  if (editor.store.existsInMemory(resolvedPath)) {
    const file = editor.store.get(resolvedPath);
    if (isFilePending(file)) {
      if (file.state === 'deleted') {
        return { kind: 'resolved', stat: undefined };
      }

      if (file.stat != null) {
        return { kind: 'resolved', stat: file.stat };
      }

      // `commit()` preserves the existing disk file's mode when a modified
      // file carries no stat, so fall back to disk only when disk holds a
      // regular file (never when the pending file replaces a directory).
      return { kind: 'fallback-file' };
    }
  }

  return { kind: 'disk' };
}

function statDiskSync(resolvedPath: string): fs.Stats | undefined {
  try {
    return fs.statSync(resolvedPath);
  } catch {
    return undefined;
  }
}

async function statDiskAsync(resolvedPath: string): Promise<fs.Stats | undefined> {
  try {
    return await fsPromises.stat(resolvedPath);
  } catch {
    return undefined;
  }
}

/**
 * Resolve the effective stat of `filepath`: when a pending file exists in the
 * store, return `undefined` for pending deletes, `file.stat` when attached, or
 * the on-disk stat when modifying an existing regular disk file (`commit()`
 * preserves its mode). Otherwise return the on-disk `fs.Stats`, or `undefined`
 * when absent or inaccessible.
 */
export function statFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
): EffectiveStat<EditorFile> | undefined {
  const resolvedPath = editor.path(filepath);
  const pending = resolvePendingStat(editor, resolvedPath);
  if (pending.kind === 'resolved') {
    return pending.stat;
  }

  const diskStat = statDiskSync(resolvedPath);
  if (pending.kind === 'fallback-file') {
    return diskStat?.isFile() === true ? diskStat : undefined;
  }

  return diskStat;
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
  if (pending.kind === 'resolved') {
    return pending.stat;
  }

  const diskStat = await statDiskAsync(resolvedPath);
  if (pending.kind === 'fallback-file') {
    return diskStat?.isFile() === true ? diskStat : undefined;
  }

  return diskStat;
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
