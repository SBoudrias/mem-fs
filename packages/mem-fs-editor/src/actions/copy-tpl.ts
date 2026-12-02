import type { MemFsEditor } from '../index.ts';
import { requireTemplate, type TemplateData } from '../template.ts';

type CopyTplOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copy']>[2]>,
  'fileTransform' | 'transformData'
> & {
  transformOptions?: object;
};

type CopyTplParameters = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplOptions,
  compatOptions?: Omit<
    NonNullable<Parameters<MemFsEditor['copy']>[2]>,
    'fileTransform' | 'transformData'
  >,
];

export function copyTpl(
  this: MemFsEditor,
  ...[from, to, data = {}, options, compatOptions]: CopyTplParameters
): void {
  const template = requireTemplate(this.template, 'copyTpl');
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

  this.copy(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
