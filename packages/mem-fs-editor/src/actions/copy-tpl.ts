import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import {
  requireTemplate,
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

type CopyTplParameters<TemplateTransformOptions = DefaultTemplateOptions> = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplOptions<TemplateTransformOptions>,
  compatOptions?: CopyTplCompatOptions,
];

export function copyTpl<TemplateTransformOptions = DefaultTemplateOptions>(
  this: MemFsEditor<VinylMemFsEditorFile, TemplateTransformOptions>,
  ...[
    from,
    to,
    data = {},
    options,
    compatOptions,
  ]: CopyTplParameters<TemplateTransformOptions>
): void {
  const template = requireTemplate(this.template.render, 'copyTpl');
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

  this.copy<TemplateData, TemplateTransformOptions>(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
