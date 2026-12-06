import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import {
  requireTemplate,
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

type CopyTplAsyncParameters<TemplateTransformOptions = DefaultTemplateOptions> = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplAsyncOptions<TemplateTransformOptions>,
  compatOptions?: CopyTplAsyncCompatOptions,
];

export default async function copyTplAsync<
  TemplateTransformOptions = DefaultTemplateOptions,
>(
  this: MemFsEditor<VinylMemFsEditorFile, TemplateTransformOptions>,
  ...[
    from,
    to,
    data = {},
    options,
    compatOptions,
  ]: CopyTplAsyncParameters<TemplateTransformOptions>
): Promise<void> {
  // The async renderer, else the sync one.
  const template = requireTemplate(
    this.template.renderAsync ?? this.template.render,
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

  await this.copyAsync<TemplateData, TemplateTransformOptions>(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
