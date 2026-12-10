import path from 'node:path';

import { setFileState } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';
import { clearStaleOriginalOnStage } from './change.ts';
import type { MemFsEditorBase } from './template.ts';
import { globify } from './util.ts';
import type { GlobOptions } from './glob.ts';

export function deleteFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  paths: string | string[],
  options: GlobOptions = {},
): void {
  const fromBasePath = path.resolve(options.fromBasePath ?? process.cwd());
  const resolvedPaths = [paths].flat().flatMap((filePath) => {
    const negated = filePath.startsWith('!');
    const positive = negated ? filePath.slice(1) : filePath;
    const patterns = globify([path.resolve(fromBasePath, positive)]);
    return negated ? patterns.map((pattern) => `!${pattern}`) : patterns;
  });

  for (const file of editor.glob(resolvedPaths, {
    fromBasePath,
    ...(options.globOptions !== undefined && { globOptions: options.globOptions }),
  })) {
    const storeFile = editor.store.get(file);
    clearStaleOriginalOnStage(storeFile);
    setFileState(storeFile, 'deleted');
    storeFile.contents = null;
    editor.store.add(storeFile);
  }
}
