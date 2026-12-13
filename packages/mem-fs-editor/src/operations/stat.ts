import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { isFilePending } from 'mem-fs/state';

import type { MemFsEditorFile } from '../index.ts';
import type { MemFsEditorBase } from '../template.ts';

type StatOptions = { uncommitted?: boolean };

type PendingResolution =
  | { kind: 'resolved'; stat: fs.Stats | undefined }
  | { kind: 'fallback-file'; file: MemFsEditorFile }
  | { kind: 'disk' };

function createStats(mode: number, size: number): fs.Stats {
  const fullMode =
    (mode & fs.constants.S_IFMT) === 0 ? fs.constants.S_IFREG | mode : mode;
  // `new fs.Stats()` emits DEP0180 in Node 22+; creating from `fs.Stats.prototype`
  // yields a genuine `fs.Stats` instance without the deprecation warning.
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- Object.create returns any
  const stats: fs.Stats = Object.create(fs.Stats.prototype);
  stats.dev = 0;
  stats.mode = fullMode;
  stats.nlink = 1;
  stats.uid = 0;
  stats.gid = 0;
  stats.rdev = 0;
  stats.blksize = 4096;
  stats.ino = 0;
  stats.size = size;
  stats.blocks = Math.ceil(size / 512);
  stats.atimeMs = 0;
  stats.mtimeMs = 0;
  stats.ctimeMs = 0;
  stats.birthtimeMs = 0;
  return stats;
}

function resolvePendingStat<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  resolvedPath: string,
): PendingResolution {
  if (editor.store.existsInMemory(resolvedPath)) {
    const file: MemFsEditorFile = editor.store.get(resolvedPath);
    if (isFilePending(file)) {
      if (file.state === 'deleted') {
        return { kind: 'resolved', stat: undefined };
      }

      if (file.stat instanceof fs.Stats) {
        return { kind: 'resolved', stat: file.stat };
      }

      if (file.stat?.mode != null) {
        const stats = createStats(file.stat.mode, file.contents?.length ?? 0);
        file.stat = stats;
        return { kind: 'resolved', stat: stats };
      }

      // `commit()` preserves the existing disk file's mode when a modified
      // file carries no stat, so fall back to disk only when disk holds a
      // regular file (never when the pending file replaces a directory).
      return { kind: 'fallback-file', file };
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

function resolveDiskFallback(
  file: MemFsEditorFile,
  diskStat: fs.Stats | undefined,
): fs.Stats | undefined {
  if (diskStat?.isFile() === true) {
    file.stat = diskStat;
    return diskStat;
  }

  return undefined;
}

export function statFile<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
  options?: StatOptions,
): fs.Stats | undefined {
  const resolvedPath = editor.path(filepath);
  if (options?.uncommitted === false) {
    return statDiskSync(resolvedPath);
  }

  const pending = resolvePendingStat(editor, resolvedPath);
  if (pending.kind === 'resolved') {
    return pending.stat;
  }

  const diskStat = statDiskSync(resolvedPath);
  if (pending.kind === 'fallback-file') {
    return resolveDiskFallback(pending.file, diskStat);
  }

  return diskStat;
}

export async function statFileAsync<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  filepath: string,
  options?: StatOptions,
): Promise<fs.Stats | undefined> {
  const resolvedPath = editor.path(filepath);
  if (options?.uncommitted === false) {
    return statDiskAsync(resolvedPath);
  }

  const pending = resolvePendingStat(editor, resolvedPath);
  if (pending.kind === 'resolved') {
    return pending.stat;
  }

  const diskStat = await statDiskAsync(resolvedPath);
  if (pending.kind === 'fallback-file') {
    return resolveDiskFallback(pending.file, diskStat);
  }

  return diskStat;
}
