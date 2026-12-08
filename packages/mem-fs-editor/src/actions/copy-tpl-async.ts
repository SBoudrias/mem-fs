import type { MemFsEditor, MemFsEditorFile } from '../index.ts';
import {
  requireTemplate,
  toFileTransformResult,
  toTemplateFile,
  type DefaultTemplateOptions,
  type TemplateData,
} from '../template.ts';

export type CopyTplAsyncCompatOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>,
  'fileTransform' | 'transformData' | 'transformOptions'
>;

export type CopyTplAsyncOptions<TemplateTransformOptions = DefaultTemplateOptions> =
  CopyTplAsyncCompatOptions & {
    transformOptions?: TemplateTransformOptions;
  };

export default async function copyTplAsync<
  EditorFile extends MemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
>(
  editor: MemFsEditor<EditorFile>,
  from: string | string[],
  to: string,
  data: TemplateData = {},
  options?: CopyTplAsyncOptions<TemplateTransformOptions>,
  compatOptions?: CopyTplAsyncCompatOptions,
): Promise<void> {
  // The async renderer, else the sync one.
  const template = requireTemplate(
    editor.template.renderAsync ?? editor.template.render,
    'copyTplAsync',
  );
  let resolvedOptions = options;
  /* v8 ignore next -- @preserve */
  if (compatOptions) {
    // Backward compatibility: in compat mode `options` carries the template
    // options at runtime despite its declared type.
    resolvedOptions = {
      ...compatOptions,
      ...(options !== undefined && {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        transformOptions: options as unknown as TemplateTransformOptions,
      }),
    };
  }

  await editor.copyAsync<TemplateData, TemplateTransformOptions>(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: async (file) =>
      toFileTransformResult(
        file.destinationPath,
        await template(toTemplateFile(file, to), file.data, file.options),
      ),
  });
}
