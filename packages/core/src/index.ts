import type { Readable, PipelineTransform } from 'node:stream';

export type FileTransform<StoreFile> = PipelineTransform<
  AsyncIterable<StoreFile>,
  StoreFile
>;

export type StreamOptions<StoreFile extends { path: string } = { path: string }> = {
  filter?: (file: StoreFile) => boolean;
};

export type PipelineOptions<StoreFile extends { path: string } = { path: string }> = {
  filter?: (file: StoreFile) => boolean;
  resolveConflict?: (current: StoreFile, newFile: StoreFile) => StoreFile;
  refresh?: boolean;
  allowOverride?: boolean;
};

/**
 * The files of a store: what an editor, or any other tool working on a store
 * it did not create, needs from it. A `mem-fs` store is one.
 */
export interface Store<StoreFile extends { path: string } = { path: string }> {
  get: (filepath: string) => StoreFile;
  existsInMemory: (filepath: string) => boolean;
  add: (file: StoreFile) => this;
  each: (onEach: (file: StoreFile) => void) => this;
  all: () => StoreFile[];
  stream: (options?: StreamOptions<StoreFile>) => Readable;
  pipeline: (
    options?: PipelineOptions<StoreFile> | FileTransform<StoreFile>,
    ...transforms: FileTransform<StoreFile>[]
  ) => Promise<void>;
}

export function isFileTransform<StoreFile extends { path: string } = { path: string }>(
  transform: PipelineOptions<StoreFile> | FileTransform<StoreFile> | undefined,
): transform is FileTransform<StoreFile> {
  return (
    typeof transform === 'function' ||
    (typeof transform === 'object' &&
      ('readable' in transform || 'writable' in transform))
  );
}
