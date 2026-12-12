import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadFile } from '../src/index.ts';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('loadFile()', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'mfe-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('should return contents=null for directories', () => {
    const file = loadFile(dir);

    expect(file).toBeTruthy();
    expect(file.stat?.isDirectory()).toBe(true);
    expect(file.contents).toBeNull();
  });

  it('should return file contents', () => {
    const filepath = path.join(dir, 'file.txt');
    writeFileSync(filepath, 'content');
    const file = loadFile(filepath);

    expect(file.contents).toStrictEqual(Buffer.from('content'));
  });

  it('should return contents=null for non-existent files', () => {
    const file = loadFile(path.join(dir, 'does-not-exist.txt'));

    expect(file.contents).toBeNull();
  });

  it('should stat a file once to load it', () => {
    const filepath = path.join(dir, 'file.txt');
    writeFileSync(filepath, 'content');
    const statSync = vi.spyOn(fs, 'statSync');
    const file = loadFile(filepath);

    expect(statSync).toHaveBeenCalledOnce();
    expect(file.stat?.isFile()).toBe(true);
    expect(file.path).toBe(filepath);
    expect(file.contents).toStrictEqual(Buffer.from('content'));
  });

  it('should not read a non-existent file', () => {
    const readFileSync = vi.spyOn(fs, 'readFileSync');
    const file = loadFile(path.join(dir, 'does-not-exist.txt'));

    expect(readFileSync).not.toHaveBeenCalled();
    expect(file.stat).toBeNull();
    expect(file.contents).toBeNull();
  });

  it('should return contents=null for a file it cannot read', () => {
    const filepath = path.join(dir, 'file.txt');
    writeFileSync(filepath, 'content');
    vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
      throw new Error('EACCES');
    });
    const file = loadFile(filepath);

    expect(file.stat).toBeNull();
    expect(file.contents).toBeNull();
  });

  it('should strip the UTF-8 byte order mark', () => {
    const filepath = path.join(dir, 'bom.txt');
    writeFileSync(filepath, '\uFEFFcontent');
    const file = loadFile(filepath);

    expect(file.contents).toStrictEqual(Buffer.from('content'));
  });
});
