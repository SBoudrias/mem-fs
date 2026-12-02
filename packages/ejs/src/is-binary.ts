import fs from 'node:fs';
import path from 'node:path';
import { isBinaryFileSync } from 'isbinaryfile';
import textextensions from 'textextensions';
import binaryextensions from 'binaryextensions';

export function isBinary(filePath: string, newFileContents?: Buffer): boolean {
  const extension = path.extname(filePath).replace(/^\./v, '') || path.basename(filePath);
  if (binaryextensions.includes(extension)) {
    return true;
  }

  if (textextensions.includes(extension)) {
    return false;
  }

  return (
    (fs.existsSync(filePath) && isBinaryFileSync(filePath)) ||
    (newFileContents != null && isBinaryFileSync(newFileContents))
  );
}
