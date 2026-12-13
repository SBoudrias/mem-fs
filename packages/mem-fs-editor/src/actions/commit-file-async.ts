import fs from 'node:fs/promises';
import path from 'node:path';
import { clearFileState, isFilePending, markCommitted } from 'mem-fs/state';
import type { MemFsEditorFile } from '../index.ts';

function hasErrorCode(error: unknown): error is { code: string } {
  return typeof error === 'object' && error != null && 'code' in error;
}

async function write(file: MemFsEditorFile): Promise<void> {
  if (!file.contents) {
    throw new Error(`${file.path} cannot write an empty file`);
  }

  const dir = path.dirname(file.path);
  try {
    const dirStat = await fs.stat(dir);
    if (!dirStat.isDirectory()) {
      throw new Error(`${dir} is not a directory`);
    }
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'ENOENT') {
      await fs.mkdir(dir, { recursive: true });
    } else {
      throw error;
    }
  }

  const newMode = file.stat?.mode;
  await fs.writeFile(file.path, file.contents, { mode: newMode });

  if (newMode != null) {
    const { mode: existingMode } = await fs.stat(file.path);
    if ((existingMode & 0o777) !== (newMode & 0o777)) {
      await fs.chmod(file.path, newMode);
    }
  }
}

/**
 * Whether the disk already holds the file as it would be written: a regular
 * file with the same contents, and the same permissions when the file carries
 * a mode.
 */
async function isUnchanged(file: MemFsEditorFile): Promise<boolean> {
  const { contents } = file;
  if (!contents) {
    return false;
  }

  try {
    const diskStat = await fs.stat(file.path);
    if (!diskStat.isFile() || diskStat.size !== contents.length) {
      return false;
    }

    const mode = file.stat?.mode;
    if (mode != null && (diskStat.mode & 0o777) !== (mode & 0o777)) {
      return false;
    }

    return contents.equals(await fs.readFile(file.path));
  } catch {
    // Missing or unreadable: the write reports what is wrong, if anything.
    return false;
  }
}

export default async function commitFileAsync(file: MemFsEditorFile): Promise<void> {
  if (file.state === 'modified') {
    // The disk is what tells whether a write is needed: a file written with
    // the contents it already has there is committed without being rewritten.
    if (!(await isUnchanged(file))) {
      await write(file);
    }

    markCommitted(file);
  } else if (file.state === 'deleted' && isFilePending(file)) {
    await fs.rm(file.path, { recursive: true });
    markCommitted(file);
  } else {
    clearFileState(file);
  }
}
