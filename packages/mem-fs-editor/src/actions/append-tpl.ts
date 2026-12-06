import path from 'node:path';
import type { MemFsEditor } from '../index.ts';
import { requireTemplate, type TemplateData } from '../template.ts';

type AppendTplOptions = NonNullable<Parameters<MemFsEditor['append']>[2]> & {
  transformOptions?: object;
};

export default function appendTpl(
  this: MemFsEditor,
  ...[to, contents, data, options]: [
    to: string,
    contents: string | Buffer,
    data?: TemplateData,
    options?: AppendTplOptions,
  ]
): void {
  const template = requireTemplate(this.template.render, 'appendTpl');
  const filepath = path.resolve(to);
  // Inline template: no source file, and the file appended to is `to`.
  const { contents: rendered } = template({
    destinationPath: filepath,
    to,
    contents: Buffer.from(contents),
    ...(data !== undefined && { data }),
    ...(options?.transformOptions !== undefined && {
      options: options.transformOptions,
    }),
  });

  this.append(to, rendered, options);
}
