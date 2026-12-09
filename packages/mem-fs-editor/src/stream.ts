import { hasState } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import { getChange, type FileChange } from './change.ts';

/**
 * Disposition returned by an `editor.stream()` handler for each pending file:
 * - `'committed'`: the change was persisted (or needed no write); mark it done.
 * - `'discarded'`: restore the baseline contents/stat and drop the pending change.
 * - `'pending'`: leave the file pending in the store for later.
 */
export type StreamStatus = 'committed' | 'discarded' | 'pending';

export type StreamHandler<EditorFile extends MemFsEditorFile = MemFsEditorFile> = (
  change: FileChange<EditorFile>,
) => StreamStatus | Promise<StreamStatus>;

export type StreamOptions<EditorFile extends MemFsEditorFile> = {
  /**
   * Restrict the stream to matching pending files. The filter narrows the
   * pending set; it never widens it to files without a staged change.
   */
  filter?: (file: EditorFile) => boolean;
};

/**
 * Process each pending change sequentially through `handler`, settling each
 * file from the returned status (`'committed'`, `'discarded'`, or `'pending'`).
 *
 * Returning anything else (or nothing) throws an error naming the file and
 * stops the stream; a thrown error stops the stream too, leaving remaining
 * files pending.
 *
 * For concurrent processing (e.g. `p-transform` in `commit()` or
 * `store.pipeline()`), call `getChange(file)` directly inside your transform.
 *
 * `stream()` never writes to the disk itself. It iterates a snapshot of the
 * pending files taken when the call starts: files written while streaming are
 * not passed to the handler.
 */
export async function streamFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  handler: StreamHandler<EditorFile>,
  options: StreamOptions<EditorFile> = {},
): Promise<void> {
  if (typeof handler !== 'function') {
    throw new TypeError('editor.stream() requires a handler function');
  }

  const { filter } = options;

  // Snapshot the candidate files up front: writes staged while streaming are
  // not passed to the handler, and the filter only narrows the pending set.
  const files = editor.store
    .all()
    .filter((file) => hasState(file) && (filter?.(file) ?? true));

  for (const file of files) {
    // Resolve each file lazily in sequence so a thrown error or invalid status
    // avoids reading remaining files from disk.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const change = await getChange(file);
    if (change) {
      // oxlint-disable-next-line eslint/no-await-in-loop
      const status: unknown = await handler(change);

      if (status === 'committed') {
        change.markCommitted();
      } else if (status === 'discarded') {
        change.discard();
      } else if (status !== 'pending') {
        throw new Error(
          `Invalid stream status for ${change.path}: expected 'committed', 'discarded', or 'pending', got ${String(status)}`,
        );
      }
    }
  }
}
