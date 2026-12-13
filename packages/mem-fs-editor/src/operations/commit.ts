import { isFileTransform, type FileTransform, type PipelineOptions } from 'mem-fs';
import { isFilePending } from 'mem-fs/state';

import type { MemFsEditorFile } from '../index.ts';
import type { MemFsEditorBase } from '../template.ts';
import { createCommitTransform } from '../transform.ts';

export function commitFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  options?: PipelineOptions<EditorFile> | FileTransform<EditorFile>,
  ...transforms: FileTransform<EditorFile>[]
): Promise<void> {
  let pipelineOptions: PipelineOptions<EditorFile> | undefined;
  let pipelineTransforms = transforms;
  if (isFileTransform<EditorFile>(options)) {
    pipelineTransforms = [options, ...transforms];
  } else {
    pipelineOptions = options;
  }

  return editor.store.pipeline(
    { filter: isFilePending, ...pipelineOptions },
    ...pipelineTransforms,
    createCommitTransform(),
  );
}
