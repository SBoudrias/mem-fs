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
];

export function copyTpl(
  this: MemFsEditor,
  ...[from, to, data = {}, options]: CopyTplParameters
): void {
  const template = requireTemplate(this.template.render, 'copyTpl');

  this.copy(from, to, {
    ...options,
    transformData: data,
    fileTransform: (file) => template({ ...file, to }),
  });
}
