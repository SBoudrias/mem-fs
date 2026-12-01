import path from 'node:path';

import type { MemFsEditor } from '../index.ts';
import { setDeletedFileState } from '../state.ts';
import { globify } from '../util.ts';
import type { GlobOptions } from './glob.ts';

export default function deleteAction(
  this: MemFsEditor,
  paths: string | string[],
  options?: {
    /** Glob options, see `glob`. */
    globOptions?: GlobOptions['globOptions'];
  },
): void {
  const pathsArray = Array.isArray(paths) ? paths : [paths];
  const resolvedPaths = globify(pathsArray.map((filePath) => path.resolve(filePath)));

  for (const file of this.glob(resolvedPaths, { globOptions: options?.globOptions })) {
    const storeFile = this.store.get(file);
    setDeletedFileState(storeFile);
    storeFile.contents = null;
    this.store.add(storeFile);
  }
}
