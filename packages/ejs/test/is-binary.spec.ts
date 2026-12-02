import { describe, it, expect } from 'vitest';
import { isBinary } from '../src/index.ts';

describe('isBinary()', () => {
  it('returns false for Dockerfile file', () => {
    expect(isBinary('../Dockerfile')).toBe(false);
  });

  it('returns false for txt file', () => {
    expect(isBinary('../foo.txt')).toBe(false);
  });

  it('returns true for ico file', () => {
    expect(isBinary('../foo.ico')).toBe(true);
  });
});
