import type ejs from 'ejs';
import type { MemFsEditor } from '../index.ts';
import { requireTemplate, type TemplateData } from '../template.ts';

type CopyTplAsyncOptions = Omit<
  NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>,
  'fileTransform' | 'transformData'
> & {
  transformOptions?: ejs.Options | Record<string, unknown>;
};

type CopyTplAsyncParameters = [
  from: string | string[],
  to: string,
  data?: TemplateData,
  options?: CopyTplAsyncOptions,
  compatOptions?: Omit<
    NonNullable<Parameters<MemFsEditor['copyAsync']>[2]>,
    'fileTransform' | 'transformData' | 'transformOptions'
  >,
];

export default async function copyTplAsync(
  this: MemFsEditor,
  ...[from, to, data = {}, options, compatOptions]: CopyTplAsyncParameters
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
        transformOptions: options as NonNullable<CopyTplAsyncOptions['transformOptions']>,
      }),
    };
  }

  await this.copyAsync(from, to, {
    ...resolvedOptions,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
