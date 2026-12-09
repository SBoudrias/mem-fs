import { hasState } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import { getChange, type FileChange } from './change.ts';

type StreamStatus = 'committed' | 'discarded' | 'pending';

type StreamHandler<
  EditorFile extends MemFsEditorFile = MemFsEditorFile,
  Status extends StreamStatus = StreamStatus,
> = (change: FileChange<EditorFile>) => Status | Promise<Status>;

type StreamOptions<EditorFile extends MemFsEditorFile> = {
  /**
   * Restrict the stream to matching pending files. The filter narrows the
   * pending set; it never widens it to files without a staged change.
   */
  filter?: (file: EditorFile) => boolean;
};

const STREAM_CONCURRENCY = 8;

async function processFile<EditorFile extends MemFsEditorFile>(
  file: EditorFile,
  handler: StreamHandler<EditorFile>,
): Promise<void> {
  const change = await getChange(file);
  if (!change) {
    return;
  }

  const status: unknown = await handler(change);
  if (status === 'committed') {
    change.markCommitted();
  } else if (status === 'discarded') {
    change.discard();
  } else if (status !== 'pending') {
    throw new Error(
      `mem-fs-editor: stream() handler for ${change.path} returned ${String(status)}; return 'committed', 'discarded', or 'pending' from the handler`,
    );
  }
}

/**
 * Process each pending change concurrently through `handler`, settling each
 * file as its handler resolves from the returned status (`'committed'`,
 * `'discarded'`, or `'pending'`).
 *
 * Returning an invalid status (or nothing) throws an error naming the file;
 * any error stops starting new files while in-flight handlers finish and
 * settle individually, then propagates the error.
 *
 * For custom `commit()` / `store.pipeline()` transforms, call `getChange(file)`
 * directly inside your transform.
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
    throw new TypeError(
      `mem-fs-editor: stream() requires a handler function; pass (file) => 'committed' | 'discarded' | 'pending'`,
    );
  }

  const { filter } = options;

  // Snapshot the candidate files up front: writes staged while streaming are
  // not passed to the handler, and the filter only narrows the pending set.
  const files = editor.store
    .all()
    .filter((file) => hasState(file) && (filter?.(file) ?? true));

  let nextIndex = 0;
  const errors: unknown[] = [];

  const worker = async (): Promise<void> => {
    while (errors.length === 0) {
      const file = files[nextIndex];
      if (file === undefined) {
        break;
      }

      nextIndex += 1;
      try {
        // Each worker processes one file at a time; a fixed pool runs in
        // parallel, stopping new files once any handler fails.
        // oxlint-disable-next-line eslint/no-await-in-loop
        await processFile(file, handler);
      } catch (error) {
        errors.push(error);
      }
    }
  };

  const workerCount = Math.min(STREAM_CONCURRENCY, files.length);
  await Promise.all(Array.from({ length: workerCount }, worker));

  if (errors.length > 0) {
    throw errors[0];
  }
}
