import type fs from 'node:fs';
import { isFileStateModified, setModifiedFileState } from 'mem-fs/state';
import type { Store } from 'mem-fs';

import type { MemFsEditorFile } from './index.ts';

type CompareFile = { contents: null | Buffer; stat?: { mode?: number } | null };

export const isMemFsEditorFileEqual = (a: CompareFile, b: CompareFile): boolean => {
  if (a.stat?.mode !== b.stat?.mode) {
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
    // Backward compatibility, keep behavior for existing files, custom properties may have been added
    const existingFile = store.get(file.path);
    if (
      !isFileStateModified(existingFile) ||
      !isMemFsEditorFileEqual(existingFile, file)
    ) {
      const { contents, stat } = file;
      setModifiedFileState(existingFile);
      Object.assign(existingFile, {
        contents,
        stat: stat ?? existingFile.stat,
        // Merge, so a write carrying some metadata keeps the metadata other writes attached to the file.
        editorMetadata: file.editorMetadata
          ? { ...existingFile.editorMetadata, ...file.editorMetadata }
          : existingFile.editorMetadata,
      });
      store.add(existingFile);
    }
  } else {
    setModifiedFileState(file);
    store.add(file);
  }
}

export type WriteOptions = {
  stat?: fs.Stats;
  metadata?: Record<string, unknown>;
};

export type AppendOptions = {
  create?: boolean;
  trimEnd?: boolean;
  separator?: string;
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
