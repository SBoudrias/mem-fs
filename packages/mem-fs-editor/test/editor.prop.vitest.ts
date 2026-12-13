import fs from 'node:fs';
import assert from 'node:assert';
import os, { EOL } from 'node:os';
import path from 'node:path';
import { fc, test } from '@fast-check/vitest';
import { create as createStore } from 'mem-fs';
import { type MemFsEditor, type MemFsEditorFile, create } from '../src/index.ts';

/**
 * Model-based property tests: random command sequences drive a plain model
 * of the editor side by side with the real one, over a shared store and a
 * real temporary folder, asserting two invariants:
 *
 * - after every command, the store matches the model (contents, `state`,
 *   `stateCleared`, `committed`) for every file of the run;
 * - after every commit, the disk matches the model.
 *
 * The model encodes the semantics the editor is expected to keep, including
 * the two historically broken shapes: rewriting identical contents after a
 * commit must still reach a disk that changed externally (#162/#181), and a
 * copy must never carry the commit state of its source (#171). Commands the
 * editor would reject (copying or appending to a missing file) are skipped
 * by the model before the editor runs them.
 */

const FILE_COUNT = 5;

type JsonScalar = null | boolean | number | string;
type JsonValue =
  | JsonScalar
  | JsonScalar[]
  | Record<string, JsonScalar>
  | Record<string, Record<string, JsonScalar>>;

type Op =
  | { kind: 'write'; file: number; contents: string }
  | { kind: 'writeJSON'; file: number; value: JsonValue }
  | { kind: 'append'; file: number; contents: string }
  | { kind: 'delete'; file: number }
  | { kind: 'copy'; from: number; to: number }
  | { kind: 'move'; from: number; to: number }
  | { kind: 'commit' }
  | { kind: 'externalWrite'; file: number; contents: string };

type ModelFile = {
  /** Store contents, `null` for deleted files. */
  contents: string | null;
  state: 'modified' | 'deleted' | undefined;
  /** State value the last commit cleared, `undefined` while none. */
  stateCleared: 'modified' | 'deleted' | undefined;
  committed: boolean;
  /** `isNew` cache, only consulted while `state` is `deleted`. */
  isNew: boolean | undefined;
};

/** Assert deep equality, carrying the command trace in the failure message. */
function assertEqual(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    assert.fail(
      `${label}
expected: ${JSON.stringify(expected)}
actual:   ${JSON.stringify(actual)}`,
    );
  }
}

/**
 * Plain model of one editor over one store: the files cached in the store
 * (`#files`, mirroring how `store.get()` caches every path it reads) and the
 * disk contents (`#disk`).
 */
class EditorModel {
  readonly paths: string[];
  readonly #files = new Map<string, ModelFile>();
  readonly #disk = new Map<string, string>();

  constructor(dir: string) {
    this.paths = Array.from({ length: FILE_COUNT }, (_unused, index) =>
      path.join(dir, `file-${index}.txt`),
    );
  }

  /** Path of a run file; the generators only emit valid indices. */
  path(index: number): string {
    return this.paths[index] ?? assert.fail(`no path for file #${index}`);
  }

  /** Mirror `store.get()`: a path enters the store map on first read only. */
  #observe(filePath: string): ModelFile {
    const cached = this.#files.get(filePath);
    if (cached !== undefined) {
      return cached;
    }

    const file: ModelFile = {
      contents: this.#diskAt(filePath),
      state: undefined,
      stateCleared: undefined,
      committed: false,
      isNew: undefined,
    };
    this.#files.set(filePath, file);
    return file;
  }

  #diskAt(filePath: string): string | null {
    return this.#disk.get(filePath) ?? null;
  }

  /** Contents `read()` would return: the store copy, or the disk's. */
  #readable(filePath: string): string | null {
    const cached = this.#files.get(filePath);
    if (cached !== undefined) {
      return cached.contents;
    }

    return this.#diskAt(filePath);
  }

  snapshot(filePath: string): Omit<ModelFile, 'isNew'> | undefined {
    const file = this.#files.get(filePath);
    if (file === undefined) {
      return undefined;
    }

    const { contents, state, stateCleared, committed } = file;
    return { contents, state, stateCleared, committed };
  }

  diskState(filePath: string): string | null {
    return this.#diskAt(filePath);
  }

  /**
   * `write()`: a path not yet cached in the store always enters modified; a
   * cached file keeps its state when the contents are identical and the
   * memory copy is a faithful baseline — a cleared state (`stateCleared`)
   * means the disk may have moved on, so the comparison never skips the
   * write (#181).
   */
  #write(filePath: string, contents: string): void {
    const inStore = this.#files.has(filePath);
    const file = this.#observe(filePath);
    if (
      !inStore ||
      file.state === 'deleted' ||
      file.stateCleared != null ||
      file.contents !== contents
    ) {
      file.state = 'modified';
      file.contents = contents;
    }
  }

  /**
   * `delete()`: the glob only matches files with contents, so a file
   * shadowed by a null store copy is a no-op. globify's stat call evaluates
   * `isFilePending` on an already-deleted file, caching `isNew` from the
   * disk.
   */
  #delete(filePath: string): void {
    const onDisk = this.#disk.has(filePath);
    const cached = this.#files.get(filePath);
    if (cached === undefined) {
      if (onDisk) {
        // The glob match caches the disk file in the store before deleting it.
        const file = this.#observe(filePath);
        file.state = 'deleted';
        file.contents = null;
      }

      // Nothing anywhere: the glob matches nothing, the store is untouched.
      return;
    }

    if (cached.contents === null) {
      if (cached.state === 'deleted') {
        cached.isNew ??= !onDisk;
      }

      return;
    }

    cached.state = 'deleted';
    cached.contents = null;
  }

  /**
   * `commit()`: pending files are written or removed and their state moves
   * to `stateCleared`; a deleted file that was never on disk is not pending
   * and stays deleted in the store.
   */
  #commit(): void {
    for (const [filePath, file] of this.#files) {
      if (file.state === 'modified') {
        this.#disk.set(filePath, file.contents ?? '');
        file.state = undefined;
        file.stateCleared = 'modified';
        file.committed = true;
        file.isNew = undefined;
      } else if (file.state === 'deleted') {
        // isFilePending: a deleted file only commits when it was on disk.
        file.isNew ??= !this.#disk.has(filePath);
        if (!file.isNew) {
          this.#disk.delete(filePath);
          file.state = undefined;
          file.stateCleared = 'deleted';
          file.committed = true;
          file.isNew = undefined;
        }
      }
    }
  }

  /** Apply an operation; `false` when the editor would reject it. */
  apply(op: Op): boolean {
    switch (op.kind) {
      case 'write': {
        this.#write(this.path(op.file), op.contents);
        return true;
      }
      case 'writeJSON': {
        // writeJSON reads the current text first, caching the path.
        this.#observe(this.path(op.file));
        this.#write(this.path(op.file), `${JSON.stringify(op.value, null, 2)}\n`);
        return true;
      }
      case 'append': {
        const filePath = this.path(op.file);
        if (this.#readable(filePath) === null) {
          return false; // append() throws on a missing file
        }

        const file = this.#observe(filePath); // exists() caches the path
        const current = file.contents ?? '';
        const contents = current
          ? `${current.trimEnd()}${EOL}${op.contents}`
          : op.contents;
        this.#write(filePath, contents);
        return true;
      }
      case 'delete': {
        this.#delete(this.path(op.file));
        return true;
      }
      case 'copy': {
        const contents = this.#readable(this.path(op.from));
        if (contents === null) {
          return false; // copy() asserts the source exists
        }

        this.#observe(this.path(op.from)); // exists() caches the source
        this.#write(this.path(op.to), contents);
        return true;
      }
      case 'move': {
        const contents = this.#readable(this.path(op.from));
        if (contents === null) {
          return false;
        }

        this.#observe(this.path(op.from));
        this.#write(this.path(op.to), contents);
        this.#delete(this.path(op.from));
        return true;
      }
      case 'commit': {
        this.#commit();
        return true;
      }
      case 'externalWrite': {
        this.#disk.set(this.path(op.file), op.contents);
        return true;
      }
      default: {
        return assert.fail(`unknown operation: ${JSON.stringify(op)}`);
      }
    }
  }
}

const fileIndexArb = fc.integer({ min: 0, max: FILE_COUNT - 1 });
// A small alphabet keeps collisions — and so identical-content rewrites — common.
const contentsArb = fc.constantFrom('', 'a', 'b', 'ab', 'ba', 'a\n', 'a\n\n');
const jsonKeyArb = fc.stringMatching(/[k-p]/u);
const jsonScalarArb = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -50, max: 50 }),
  fc.stringMatching(/[abu]{0,3}/u),
);
const jsonValueArb = fc.oneof(
  jsonScalarArb,
  fc.array(jsonScalarArb, { maxLength: 3 }),
  fc.dictionary(jsonKeyArb, jsonScalarArb),
  fc.dictionary(jsonKeyArb, fc.dictionary(jsonKeyArb, jsonScalarArb)),
);

// commit and external writes get double weight: they are what turn a
// sequence of edits into the interesting states (cleared state, disk drift).
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('write'),
    file: fileIndexArb,
    contents: contentsArb,
  }),
  fc.record({
    kind: fc.constant('writeJSON'),
    file: fileIndexArb,
    value: jsonValueArb,
  }),
  fc.record({
    kind: fc.constant('append'),
    file: fileIndexArb,
    contents: contentsArb,
  }),
  fc.record({ kind: fc.constant('delete'), file: fileIndexArb }),
  fc.record({
    kind: fc.constant('copy'),
    from: fileIndexArb,
    to: fileIndexArb,
  }),
  fc.record({
    kind: fc.constant('move'),
    from: fileIndexArb,
    to: fileIndexArb,
  }),
  fc.constant({ kind: 'commit' as const }),
  fc.constant({ kind: 'commit' as const }),
  fc.record({
    kind: fc.constant('externalWrite'),
    file: fileIndexArb,
    contents: contentsArb,
  }),
  fc.record({
    kind: fc.constant('externalWrite'),
    file: fileIndexArb,
    contents: contentsArb,
  }),
);

function formatOp(model: EditorModel, op: Op): string {
  const name = (index: number): string => path.basename(model.path(index));
  switch (op.kind) {
    case 'commit': {
      return 'commit';
    }
    case 'write': {
      return `write ${name(op.file)} ${JSON.stringify(op.contents)}`;
    }
    case 'writeJSON': {
      return `writeJSON ${name(op.file)}`;
    }
    case 'append': {
      return `append ${name(op.file)} ${JSON.stringify(op.contents)}`;
    }
    case 'delete': {
      return `delete ${name(op.file)}`;
    }
    case 'copy': {
      return `copy ${name(op.from)} -> ${name(op.to)}`;
    }
    case 'move': {
      return `move ${name(op.from)} -> ${name(op.to)}`;
    }
    case 'externalWrite': {
      return `disk write ${name(op.file)} ${JSON.stringify(op.contents)}`;
    }
    default: {
      return assert.fail(`unknown operation: ${JSON.stringify(op)}`);
    }
  }
}

/** The store matches the model after every command. */
function assertStoreMatches(
  model: EditorModel,
  editor: MemFsEditor,
  trace: string,
): void {
  for (const filePath of model.paths) {
    const expected = model.snapshot(filePath);
    const label = `${trace} (store ${path.basename(filePath)})`;
    if (expected === undefined) {
      assertEqual(editor.store.existsInMemory(filePath), false, label);
    } else {
      assertEqual(editor.store.existsInMemory(filePath), true, label);
      const file = editor.store.get(filePath);
      assertEqual(
        {
          contents: file.contents === null ? null : file.contents.toString('utf8'),
          state: file.state,
          stateCleared: file.stateCleared,
          committed: Boolean(file.committed),
        },
        expected,
        label,
      );
    }
  }
}

/** The disk matches the model after every commit. */
function assertDiskMatches(model: EditorModel, trace: string): void {
  for (const filePath of model.paths) {
    const actual = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
    assertEqual(
      actual,
      model.diskState(filePath),
      `${trace} (disk ${path.basename(filePath)})`,
    );
  }
}

async function runSequence(ops: Op[]): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-fs-prop-'));
  const model = new EditorModel(dir);
  const editor = create(createStore<MemFsEditorFile>());
  const applied: string[] = [];
  const trace = (): string => applied.join(' | ');

  try {
    for (const op of ops) {
      const label = formatOp(model, op);
      if (model.apply(op)) {
        applied.push(label);
        switch (op.kind) {
          case 'write': {
            editor.write(model.path(op.file), op.contents);
            break;
          }
          case 'writeJSON': {
            editor.writeJSON(model.path(op.file), op.value);
            break;
          }
          case 'append': {
            editor.append(model.path(op.file), op.contents);
            break;
          }
          case 'delete': {
            editor.delete(model.path(op.file));
            break;
          }
          case 'copy': {
            editor.copy(model.path(op.from), model.path(op.to));
            break;
          }
          case 'move': {
            editor.move(model.path(op.from), model.path(op.to));
            break;
          }
          case 'commit': {
            // The commands are sequential by design: each one must observe
            // the state left by the previous one, so they cannot be
            // parallelized.
            // oxlint-disable-next-line eslint/no-await-in-loop -- model-based testing applies commands in order
            await editor.commit();
            break;
          }
          case 'externalWrite': {
            fs.writeFileSync(model.path(op.file), op.contents);
            break;
          }
          default: {
            assert.fail(`unknown operation: ${JSON.stringify(op)}`);
          }
        }

        assertStoreMatches(model, editor, trace());
        if (op.kind === 'commit') {
          assertDiskMatches(model, trace());
        }
      } else {
        applied.push(`${label} (skipped)`);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test.prop([fc.array(opArb, { maxLength: 30 })], { numRuns: 200 })(
  'random command sequences keep the editor and the disk equal to the model',
  runSequence,
);
