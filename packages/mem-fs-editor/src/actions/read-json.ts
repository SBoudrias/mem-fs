import type { MemFsEditor } from '../index.ts';

export default function readJSON(
  this: MemFsEditor,
  filepath: string,
  defaults?: undefined,
): object | undefined;
export default function readJSON<T>(
  this: MemFsEditor,
  filepath: string,
  defaults: T,
): object | T;
export default function readJSON(
  this: MemFsEditor,
  filepath: string,
  defaults?: unknown,
): unknown {
  if (this.exists(filepath)) {
    const content = this.read(filepath);
    const parse: (text: string) => unknown = this.json?.parse ?? JSON.parse;
    try {
      return parse(content);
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
