import path from 'node:path';
import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';
import {
  requireTemplate,
  type DefaultTemplateOptions,
  type TemplateData,
} from '../template.ts';

export type AppendTplOptions<TemplateTransformOptions = DefaultTemplateOptions> =
  NonNullable<Parameters<MemFsEditor['append']>[2]> & {
    transformOptions?: TemplateTransformOptions;
  };

export default function appendTpl<TemplateTransformOptions = DefaultTemplateOptions>(
  this: MemFsEditor<VinylMemFsEditorFile, TemplateTransformOptions>,
  ...[to, contents, data, options]: [
    to: string,
    contents: string | Buffer,
    data?: TemplateData,
    options?: AppendTplOptions<TemplateTransformOptions>,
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
