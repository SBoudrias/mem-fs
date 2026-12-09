import type { CopyOptions } from './copy.ts';
import type { CopyAsyncOptions } from './copy-async.ts';
import { findFormat, type RenderResult } from './formats.ts';
import type { MemFsEditorFile } from './index.ts';
import type { MemFsEditorBase } from './template.ts';

type TransformKeys = 'fileTransform' | 'transformData' | 'transformOptions';

type WithRenderOptions = {
  /** The options given to the render formats. */
  renderOptions?: unknown;
};

export type RenderOptions = Omit<CopyOptions, TransformKeys> & WithRenderOptions;

export type RenderAsyncOptions = Omit<CopyAsyncOptions, TransformKeys> &
  WithRenderOptions;

const toTransformResult = (
  destinationPath: string,
  result: RenderResult,
): { path: string; contents: string | Buffer } => ({
  path: result.path ?? destinationPath,
  contents: result.contents,
});

export function renderFiles<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  from: string | string[],
  to: string,
  data: unknown,
  { renderOptions, ...copyOptions }: RenderOptions = {},
): void {
  editor.copy(from, to, {
    ...copyOptions,
    fileTransform: (file) => {
      const format = findFormat(editor.renderFormats, file.sourcePath);
      if (format === undefined) {
        return { path: file.destinationPath, contents: file.contents };
      }

      if (format.render === undefined) {
        throw new Error(
          `The render format of ${file.sourcePath} has no \`render\`, use renderAsync()`,
        );
      }

      return toTransformResult(
        file.destinationPath,
        format.render({ ...file, to }, data, renderOptions),
      );
    },
  });
}

export async function renderFilesAsync<EditorFile extends MemFsEditorFile>(
  editor: MemFsEditorBase<EditorFile>,
  from: string | string[],
  to: string,
  data: unknown,
  { renderOptions, ...copyOptions }: RenderAsyncOptions = {},
): Promise<void> {
  await editor.copyAsync(from, to, {
    ...copyOptions,
    fileTransform: async (file) => {
      const format = findFormat(editor.renderFormats, file.sourcePath);
      const renderFile = format?.renderAsync ?? format?.render;
      if (renderFile === undefined) {
        return { path: file.destinationPath, contents: file.contents };
      }

      return toTransformResult(
        file.destinationPath,
        await renderFile({ ...file, to }, data, renderOptions),
      );
    },
  });
}
