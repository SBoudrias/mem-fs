import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';

export default function readJSON(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  defaults?: undefined,
): object | undefined;
export default function readJSON<T>(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  defaults: T,
): object | T;
export default function readJSON(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  defaults?: unknown,
): unknown {
  if (this.exists(filepath)) {
    const content = this.read(filepath);
    try {
      return this.json.parse(content);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not parse JSON in file: ${filepath}. Detail: ${detail}`, {
        cause: error,
      });
    }
  } else {
    return defaults;
  }
}
