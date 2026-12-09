import { hasState } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import { getChange, type FileChange } from './change.ts';

export type StreamOptions<EditorFile extends MemFsEditorFile> = {
  /**
   * Restrict the stream to matching pending files. The filter narrows the
   * pending set; it never widens it to files without a staged change.
   */
  filter?: (file: EditorFile) => boolean;
};

/**
 * Stream each pending change staged in the editor, letting the consumer
 * decide what to persist and how - a sequential async-generator wrapper over
 * `getChange()`.
 *
 * For concurrent processing (e.g. `p-transform` in `commit()` or
 * `store.pipeline()`), call `getChange(file)` directly inside your transform.
 *
 * `stream()` never writes to the disk and does not reset the pending state
 * of the files it yields.
 *
 * Iterates a snapshot of the pending files, taken when the generator starts:
 * files written while iterating are not yielded.
 *
 * @experimental This API is experimental and may change without a major
 * version bump, like `copy()`'s `fileTransform`.
 */
export async function* streamFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  options: StreamOptions<EditorFile> = {},
): AsyncGenerator<FileChange<EditorFile>, void, undefined> {
  const { filter } = options;

  // Snapshot the candidate files up front: writes staged while iterating are
  // not yielded, and the filter only narrows the pending set (unlike
  // Store#stream(), which reads the live store).
  const files = editor.store
    .all()
    .filter((file) => hasState(file) && (filter?.(file) ?? true));

  for (const file of files) {
    // Lazy generator: resolve each file's original only when the consumer
    // pulls it, so breaking out early avoids reading remaining files.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const change = await getChange(file);
    if (change) {
      yield change;
    }
  }
}
