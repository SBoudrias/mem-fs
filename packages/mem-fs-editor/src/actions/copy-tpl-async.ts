import type { MemFsEditor } from '../index.ts';
import { requireTemplate, type TemplateData } from '../template.ts';

type CopyTplAsyncOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>,
  'fileTransform' | 'transformData'
> & {
  transformOptions?: object;
};

type CopyTplAsyncParameters = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplAsyncOptions,
  compatOptions?: Omit<
    NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>,
    'fileTransform' | 'transformData'
  >,
];

export default async function copyTplAsync(
  this: MemFsEditor,
  ...[from, to, data = {}, options, compatOptions]: CopyTplAsyncParameters
): Promise<void> {
  // The async renderer, else the sync one.
  const template = requireTemplate(this.templateAsync ?? this.template, 'copyTplAsync');
  let resolvedOptions = options;
  /* v8 ignore next -- @preserve */
  if (compatOptions) {
    // Backward compatibility: in compat mode `options` carries the template
    // options at runtime despite its declared type.
    resolvedOptions = {
      ...compatOptions,
      transformOptions: options,
    };
  }

  await this.copyAsync(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
