import { Transform } from 'node:stream';
import { describe, it, expect } from 'vitest';
import { isFileTransform } from '../src/index.ts';

describe('isFileTransform()', () => {
  it('is true for a transform function', () => {
    expect(
      isFileTransform(async function* passthrough(
        source: AsyncIterable<{ path: string }>,
      ) {
        yield* source;
      }),
    ).toBe(true);
  });

  it('is true for a stream', () => {
    expect(isFileTransform(new Transform({ objectMode: true }))).toBe(true);
  });

  it('is false for pipeline options', () => {
    expect(isFileTransform({ refresh: false })).toBe(false);
  });
});
