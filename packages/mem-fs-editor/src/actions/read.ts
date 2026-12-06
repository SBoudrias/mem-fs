import type { MemFsEditor, VinylMemFsEditorFile } from '../index.ts';

function read(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  options?: never,
): string;
function read<const DefaultType extends string | null | undefined>(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  options: { raw?: false; defaults: DefaultType },
): string | DefaultType;
function read(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  options: { raw: true; defaults?: never },
): Buffer;
function read<const DefaultType extends Buffer | null | undefined>(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  options: { raw: true; defaults: DefaultType },
): Buffer | DefaultType;
function read(
  this: MemFsEditor<VinylMemFsEditorFile, never>,
  filepath: string,
  options?: { raw?: boolean; defaults?: string | Buffer | null | undefined },
): Buffer | string | null | undefined {
  const resolvedOptions = options ?? { raw: false };
  const file = this.store.get(filepath);

  if (file.contents === null) {
    if ('defaults' in resolvedOptions) {
      return resolvedOptions.defaults;
    }

    throw new Error(`${filepath} doesn't exist`);
  }

  const raw = resolvedOptions.raw ?? false;
  return raw ? file.contents : file.contents.toString();
}

export default read;
