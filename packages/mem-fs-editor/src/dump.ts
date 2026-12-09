import path from 'node:path';
import picomatch from 'picomatch';

import { hasClearedState, hasState } from 'mem-fs/state';
import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';
import { normalizePath } from './util.ts';

const defaultDumpFilter = (file: MemFsEditorFile): boolean =>
  hasClearedState(file) || hasState(file);

const createPatternDumpFilter = (
  pattern: string,
): ((file: MemFsEditorFile) => boolean) => {
  // Pass an options object so picomatch picks the platform separator.
  const isMatch = picomatch(pattern, {});
  return (file) => defaultDumpFilter(file) && isMatch(file.path);
};

export type MemFsEditorFileDump = {
  contents: string | null;
  state?: string;
  stateCleared?: string;
};

export function dumpFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  cwd = process.cwd(),
  filter?: string | ((file: EditorFile, cwd: string) => boolean),
): Record<string, MemFsEditorFileDump> {
  const filterFile: (file: EditorFile, cwd: string) => boolean =
    typeof filter === 'string'
      ? createPatternDumpFilter(filter)
      : (filter ?? defaultDumpFilter);

  return Object.fromEntries(
    editor.store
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
