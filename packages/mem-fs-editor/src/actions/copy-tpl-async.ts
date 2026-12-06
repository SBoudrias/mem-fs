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
];

export default async function copyTplAsync(
  this: MemFsEditor,
  ...[from, to, data = {}, options]: CopyTplAsyncParameters
): Promise<void> {
  // The async renderer, else the sync one.
  const template = requireTemplate(
    this.template.renderAsync ?? this.template.render,
    'copyTplAsync',
  );

  await this.copyAsync(from, to, {
    ...options,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
