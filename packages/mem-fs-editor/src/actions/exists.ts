import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';

export default function exist(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
): boolean {
  const file = this.store.get(filepath);

  return file.contents !== null;
}
