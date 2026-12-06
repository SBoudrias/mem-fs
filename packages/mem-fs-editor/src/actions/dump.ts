import path from 'node:path';
import { minimatch } from 'minimatch';

import { hasClearedState, hasState } from '../state.ts';
import type { MemFsEditor, MemFsEditorFile } from '../index.ts';
import { normalizePath } from '../util.ts';

const defaultDumpFilter = (file: MemFsEditorFile): boolean =>
  hasClearedState(file) || hasState(file);

export type MemFsEditorFileDump = {
  contents: string | null;
  state?: string;
  stateCleared?: string;
};

export default function dump<EditorFile extends MemFsEditorFile>(
  this: MemFsEditor<EditorFile>,
  cwd = process.cwd(),
  filter?: string | ((file: EditorFile, cwd: string) => boolean),
): Record<string, MemFsEditorFileDump> {
  const filterFile: (file: EditorFile, cwd: string) => boolean =
    typeof filter === 'string'
      ? (file: MemFsEditorFile) => defaultDumpFilter(file) && minimatch(file.path, filter)
      : (filter ?? defaultDumpFilter);

  return Object.fromEntries(
    this.store
      .all()
      .filter((file) => filterFile(file, cwd))
      .map((file) => {
        const filePath = normalizePath(path.relative(cwd, file.path));
        const fileDump: MemFsEditorFileDump = {
          contents: file.contents?.toString() ?? null,
        };
        if (file.state) {
          fileDump.state = file.state;
        }

        if (file.stateCleared) {
          fileDump.stateCleared = file.stateCleared;
        }

        return [filePath, fileDump];
      }),
  );
}
