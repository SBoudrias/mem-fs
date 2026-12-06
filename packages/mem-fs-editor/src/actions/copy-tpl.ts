import type ejs from 'ejs';
import type { MemFsEditor } from '../index.ts';
import { requireTemplate, type TemplateData } from '../template.ts';

type CopyTplOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copy']>[2]>,
  'fileTransform' | 'transformData'
> & {
  transformOptions?: ejs.Options | Record<string, unknown>;
};

type CopyTplParameters = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplOptions,
  compatOptions?: Omit<
    NonNullable<Parameters<MemFsEditor['copy']>[2]>,
    'fileTransform' | 'transformData' | 'transformOptions'
  >,
];

export function copyTpl(
  this: MemFsEditor,
  ...[from, to, data = {}, options, compatOptions]: CopyTplParameters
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
        transformOptions: options as NonNullable<CopyTplOptions['transformOptions']>,
      }),
    };
  }

  this.copy(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
