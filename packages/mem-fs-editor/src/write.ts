import type fs from 'node:fs';
import { setFileState } from 'mem-fs/state';
import type { Store } from 'mem-fs';

import type { MemFsEditorFile } from './index.ts';

type CompareFile = { contents: null | Buffer; stat?: { mode?: number } | null };

export const isMemFsEditorFileEqual = (a: CompareFile, b: CompareFile): boolean => {
  // Compare the mode only when both files carry a stat: files loaded from disk
  // always have one, while files built by the editor may not. A missing stat
  // is not a content difference, so it must not fail the comparison.
  if (a.stat?.mode != null && b.stat?.mode != null && a.stat.mode !== b.stat.mode) {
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
  { force = false }: Pick<WriteOptions, 'force'> = {},
): void {
  if (store.existsInMemory(file.path)) {
    // Merge the write onto the existing file so custom properties added by earlier
    // writes are preserved.
    const existingFile = store.get(file.path);
    // Writing identical contents to a file already in the store keeps its current
    // state, so `commit()` leaves unchanged files untouched on disk. A deleted file
    // or a forced write is always written back, and differing contents or mode mark
    // the file as modified. editorMetadata never reaches the disk, so a write only
    // carrying it is merged without marking the file modified.
    if (
      force ||
      existingFile.state === 'deleted' ||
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
  /**
   * Mark the file as modified even when the contents are identical to the file
   * in the store, so `commit()` passes it through the pipeline and writes it.
   */
  force?: boolean;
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
