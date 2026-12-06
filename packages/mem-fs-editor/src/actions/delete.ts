import path from 'node:path';

import type { MemFsEditor } from '../index.ts';
import { setDeletedFileState } from '../state.ts';
import { captureOriginalIfInSync } from '../original-tracking.ts';
import { globify } from '../util.ts';
import type { GlobOptions } from '../glob.ts';

export default function deleteAction(
  this: MemFsEditor,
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
    // Capture the pre-modification original from memory only when the
    // in-memory contents match the disk; otherwise resolve lazily via
    // `getChange()`.
    captureOriginalIfInSync(storeFile);

    setDeletedFileState(storeFile);
    storeFile.contents = null;
    this.store.add(storeFile);
  }
}
