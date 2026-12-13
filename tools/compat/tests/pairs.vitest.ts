/**
 * Cross-version pairs suite.
 *
 * Runs in scaffolded compat projects for matrix entries pinning two published
 * mem-fs-editor versions under the npm aliases `writer` and `committer`, over
 * one shared mem-fs store (the head tarball) — the mixed-store shape of
 * https://github.com/SBoudrias/mem-fs/issues/180, where a yeoman environment
 * commits with its own editor version while each generator writes with its.
 *
 * Ports the eleven scenarios from the issue: whatever the writer and the
 * committer versions, the pair must leave the same disk. The store is shared
 * by reference — both editors read and write the same vinyl files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { create as createStore, type Store } from 'mem-fs';
import { create as createCommitter } from 'committer';
import { create as createWriter, type MemFsEditor, type MemFsEditorFile } from 'writer';

const require = createRequire(import.meta.url);

describe('fixture integrity (pairs)', () => {
  it('resolves the head mem-fs tarball from both editors', () => {
    const rootMemFs = fs.realpathSync(require.resolve('mem-fs/package.json'));
    for (const alias of ['writer', 'committer']) {
      const aliasRequire = createRequire(require.resolve(alias));

      expect(fs.realpathSync(aliasRequire.resolve('mem-fs/package.json'))).toBe(
        rootMemFs,
      );
    }
  });
});

describe('mem-fs-editor pairs: one writer, one committer, one shared store', () => {
  let workdir: string;
  let store: Store<MemFsEditorFile>;
  let writer: MemFsEditor<MemFsEditorFile>;
  let committer: MemFsEditor<MemFsEditorFile>;

  beforeEach(() => {
    workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-pairs-'));
    store = createStore<MemFsEditorFile>();
    writer = createWriter(store);
    committer = createCommitter(store);
  });

  afterEach(() => {
    fs.rmSync(workdir, { recursive: true, force: true });
  });

  it('writes a new file and commits it', async () => {
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a');
    await committer.commit();

    expect(fs.readFileSync(file, 'utf8')).toBe('a');
  });

  it('deletes a file that exists on disk', async () => {
    const file = path.join(workdir, 'a.txt');
    fs.writeFileSync(file, 'on disk');
    writer.delete(file);
    await committer.commit();

    expect(fs.existsSync(file)).toBe(false);
  });

  it('writes contents that are already on disk', async () => {
    const file = path.join(workdir, 'a.txt');
    fs.writeFileSync(file, 'a');

    // Cache the disk file in the store first, so the write compares against
    // it instead of creating a fresh store entry.

    expect(writer.read(file)).toBe('a');

    writer.write(file, 'a');
    await committer.commit();

    expect(fs.readFileSync(file, 'utf8')).toBe('a');
  });

  it('drops a new file deleted before commit', async () => {
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a');
    writer.delete(file);
    await committer.commit();

    expect(fs.existsSync(file)).toBe(false);
  });

  it('copies a file the other editor wrote', async () => {
    const from = path.join(workdir, 'from.txt');
    const to = path.join(workdir, 'to.txt');
    writer.write(from, 'a');
    committer.copy(from, to);
    await committer.commit();

    expect(fs.readFileSync(from, 'utf8')).toBe('a');
    expect(fs.readFileSync(to, 'utf8')).toBe('a');

    // And the other way around: the committer writes, the writer copies.
    const fromWritten = path.join(workdir, 'from2.txt');
    const toCopied = path.join(workdir, 'to2.txt');
    committer.write(fromWritten, 'b');
    writer.copy(fromWritten, toCopied);
    await committer.commit();

    expect(fs.readFileSync(toCopied, 'utf8')).toBe('b');
  });

  it('extends JSON written by the other editor', async () => {
    const file = path.join(workdir, 'a.json');
    committer.writeJSON(file, { a: 1 });
    writer.extendJSON(file, { b: 2 });
    await committer.commit();

    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ a: 1, b: 2 });
  });

  it('dumps the same committed state from both editors', async () => {
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a');
    await committer.commit();

    const writerDump = writer.dump(workdir);
    const committerDump = committer.dump(workdir);

    expect(writerDump).toEqual(committerDump);
    expect(writerDump['a.txt']).toEqual({
      contents: 'a',
      stateCleared: 'modified',
    });
  });

  it('copies the mode of an executable', async () => {
    const from = path.join(workdir, 'a.sh');
    const to = path.join(workdir, 'b.sh');
    fs.writeFileSync(from, '#!/bin/sh\n');
    fs.chmodSync(from, 0o755);
    writer.copy(from, to);
    await committer.commit();

    expect(fs.statSync(to).mode & 0o777).toBe(0o755);
  });

  it('keeps editorMetadata on the file after commit', async () => {
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a', { metadata: { a: 1 } });
    await committer.commit();

    expect(store.get(file).editorMetadata).toEqual({ a: 1 });
  });

  it('keeps the disk in sync across metadata writes', async () => {
    // 12.0.x replaces the metadata on each write while 12.1.0+ merges it —
    // a store-level divergence the issue documents; the disk must not depend
    // on it, and both keep the latest entry.
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a', { metadata: { a: 1 } });
    writer.write(file, 'b', { metadata: { b: 2 } });
    await committer.commit();

    expect(fs.readFileSync(file, 'utf8')).toBe('b');
    expect(store.get(file).editorMetadata?.['b']).toBe(2);
  });

  it('reaches the disk when rewriting identical contents after an external change', async () => {
    // The #162/#181 shape: once a commit clears the state, the memory copy
    // can be stale relative to the disk, so a write of identical contents
    // must still be committed — whatever the writer version.
    const file = path.join(workdir, 'a.txt');
    writer.write(file, 'a');
    await committer.commit();
    fs.writeFileSync(file, 'changed on disk');
    writer.write(file, 'a');
    await committer.commit();

    expect(fs.readFileSync(file, 'utf8')).toBe('a');
  });
});
