import type fs from 'node:fs';
import { setFileState } from 'mem-fs/state';
import type { Store } from 'mem-fs';

import type { MemFsEditorFile } from '../index.ts';

type CompareFile = { contents: null | Buffer; stat?: { mode?: number } | null };

export const isMemFsEditorFileEqual = (a: CompareFile, b: CompareFile): boolean => {
  // A write carrying a mode always applies it: over a file without a stat
  // (never loaded, built by the editor) the incoming mode must not be
  // dropped by an identical-contents comparison. A write without a stat
  // leaves the file's own mode alone and is not a content difference.
  if (
    b.stat?.mode != null &&
    (a.stat?.mode == null || (a.stat.mode & 0o777) !== (b.stat.mode & 0o777))
  ) {
    return false;
  }

  return (
    a.contents === b.contents ||
    (a.contents !== null && b.contents !== null && a.contents.equals(b.contents))
  );
};

export function writeInternal<EditorFile extends MemFsEditorFile>(
  store: Store<EditorFile>,
  file: EditorFile,
): void {
  if (store.existsInMemory(file.path)) {
    // Merge the write onto the existing file so custom properties added by earlier
    // writes are preserved.
    const existingFile = store.get(file.path);
    // A write marks the file modified, whatever the store holds: the copy in
    // memory is the disk as it was when loaded, and may be stale. `commit()`
    // compares the file with the disk itself, leaving an unchanged one untouched.
    // Identical contents written again to a file already modified change nothing,
    // so the store is not notified.
    if (
      existingFile.state !== 'modified' ||
      !isMemFsEditorFileEqual(existingFile, file)
    ) {
      const { contents, stat } = file;
      setFileState(existingFile, 'modified');
      Object.assign(existingFile, {
        contents,
        stat: stat ?? existingFile.stat,
        // Merge, so a write carrying some metadata keeps the metadata other writes attached to the file.
        editorMetadata: file.editorMetadata
          ? { ...existingFile.editorMetadata, ...file.editorMetadata }
          : existingFile.editorMetadata,
      });
      store.add(existingFile);
    } else if (file.editorMetadata != null) {
      existingFile.editorMetadata = {
        ...existingFile.editorMetadata,
        ...file.editorMetadata,
      };
      store.add(existingFile);
    }
  } else {
    setFileState(file, 'modified');
    store.add(file);
  }
}

export type WriteOptions = {
  stat?: fs.Stats;
  metadata?: Record<string, unknown>;
};

export function resolveWriteOptions(options?: fs.Stats | WriteOptions): WriteOptions {
  if (!options) {
    return {};
  }
  // fs.Stats instances have isFile(); WriteOptions does not.
  if ('isFile' in options) {
    return { stat: options };
  }
  return options;
}
