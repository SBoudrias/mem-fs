import type { MemFsEditor, MemFsEditorFile } from '../index.ts';
import {
  requireTemplate,
  toFileTransformResult,
  toTemplateFile,
  type DefaultTemplateOptions,
  type TemplateData,
} from '../template.ts';

export type CopyTplCompatOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copy']>[2]>,
  'fileTransform' | 'transformData' | 'transformOptions'
>;

export type CopyTplOptions<TemplateTransformOptions = DefaultTemplateOptions> =
  CopyTplCompatOptions & {
    transformOptions?: TemplateTransformOptions;
  };

export function copyTpl<
  EditorFile extends MemFsEditorFile,
  TemplateTransformOptions = DefaultTemplateOptions,
>(
  editor: MemFsEditor<EditorFile>,
  from: string | string[],
  to: string,
  data: TemplateData = {},
  options?: CopyTplOptions<TemplateTransformOptions>,
  compatOptions?: CopyTplCompatOptions,
): void {
  const template = requireTemplate(editor.template.render, 'copyTpl');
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

  editor.copy<TemplateData, TemplateTransformOptions>(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) =>
      toFileTransformResult(
        file.destinationPath,
        template(toTemplateFile(file, to), file.data, file.options),
      ),
  });
}
