import path from 'node:path';
import picomatch from 'picomatch';

import type { MemFsEditorFile } from '../index.ts';
import type { MemFsEditorBase } from '../template.ts';
import { normalizePath } from '../util.ts';

const defaultDumpFilter = (file: MemFsEditorFile): boolean =>
  Boolean(file.stateCleared) || Boolean(file.state);

const createPatternDumpFilter = (
  pattern: string,
): ((file: MemFsEditorFile, cwd: string) => boolean) => {
  // Pass an options object so picomatch picks the platform separator.
  const isMatch = picomatch(pattern, {});
  // A relative pattern matches the path relative to the dump `cwd`, the key of
  // the file in the dump; an absolute one matches the absolute path.
  const isRelative = !path.isAbsolute(pattern.replace(/^!+/v, ''));
  return (file, cwd) =>
    defaultDumpFilter(file) &&
    isMatch(isRelative ? normalizePath(path.relative(cwd, file.path)) : file.path);
};

export type MemFsEditorFileDump = {
  contents: string | null;
  state?: string;
  stateCleared?: string;
};

export function dumpFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  cwd?: string,
  filter?: string | ((file: EditorFile, cwd: string) => boolean),
): Record<string, MemFsEditorFileDump> {
  // The editor base resolves a relative `cwd`; an omitted one dumps relative
  // to the base itself.
  const resolvedCwd = editor.path(cwd);
  const filterFile: (file: EditorFile, cwd: string) => boolean =
    typeof filter === 'string'
      ? createPatternDumpFilter(filter)
      : (filter ?? defaultDumpFilter);

  return Object.fromEntries(
    editor.store
      .all()
      .filter((file) => filterFile(file, resolvedCwd))
      .map((file) => {
        const filePath = normalizePath(path.relative(resolvedCwd, file.path));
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
