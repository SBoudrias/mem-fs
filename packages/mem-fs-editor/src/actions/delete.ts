import path from 'node:path';

import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import { setDeletedFileState } from 'mem-fs/state';
import { globify } from '../util.ts';
import type { GlobOptions } from '../glob.ts';

export default function deleteAction(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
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

  for (const file of this.glob(resolvedPaths, {
    fromBasePath,
    ...(options.globOptions !== undefined && { globOptions: options.globOptions }),
  })) {
    const storeFile = this.store.get(file);
    setDeletedFileState(storeFile);
    storeFile.contents = null;
    this.store.add(storeFile);
  }
}
