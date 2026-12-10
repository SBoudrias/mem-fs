/**
 * Fixture integrity guards.
 *
 * These tests make sure the isolated project actually runs the head mem-fs
 * tarball for the store, and that for older editors declaring mem-fs as a
 * peer dependency, npm didn't sneak a second copy of mem-fs into the tree
 * to satisfy their peer range.
 *
 * Newer editors depend on mem-fs directly for `mem-fs/state` rather than as
 * a peer dependency, so npm may legitimately nest the editor's own mem-fs
 * copy when head is a newer major — the store still comes from the head
 * mem-fs tarball checked by the first test.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

const fixtureContent = fs.readFileSync(
  new URL('compat-fixture.json', import.meta.url),
  'utf8',
);
const parsedFixture: unknown = JSON.parse(fixtureContent);

function fixtureVersion(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'memFsVersion' in value) {
    const { memFsVersion } = value;
    if (typeof memFsVersion === 'string') {
      return memFsVersion;
    }
  }

  throw new Error('Invalid compat-fixture.json');
}

function manifestVersion(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'version' in value) {
    const { version } = value;
    if (typeof version === 'string') {
      return version;
    }
  }

  throw new Error('mem-fs manifest missing version');
}

function readPackageManifest(entryPath: string): unknown {
  let dir = path.dirname(entryPath);
  for (;;) {
    const manifestPath = path.join(dir, 'package.json');
    if (fs.existsSync(manifestPath)) {
      return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    }

    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Could not find package.json for ${entryPath}`);
    }

    dir = parent;
  }
}

function hasDirectMemFsDep(value: unknown): boolean {
  if (typeof value === 'object' && value !== null && 'dependencies' in value) {
    const { dependencies } = value;
    return (
      typeof dependencies === 'object' &&
      dependencies !== null &&
      'mem-fs' in dependencies
    );
  }

  return false;
}

describe('fixture integrity', () => {
  it('resolves the head mem-fs tarball', () => {
    const parsedManifest: unknown = require('mem-fs/package.json');

    expect(manifestVersion(parsedManifest)).toBe(fixtureVersion(parsedFixture));
  });

  it('resolves a single mem-fs copy when mem-fs-editor uses a peer dependency', () => {
    const editorEntry = require.resolve('mem-fs-editor');
    const editorManifest = readPackageManifest(editorEntry);
    const editorRequire = createRequire(editorEntry);
    const fromEditor = editorRequire.resolve('mem-fs/package.json');
    const fromTests = require.resolve('mem-fs/package.json');

    if (hasDirectMemFsDep(editorManifest)) {
      // Direct dependency: nested mem-fs is allowed across majors for mem-fs/state.
      expect(fs.existsSync(fromEditor)).toBe(true);
    } else {
      expect(fs.realpathSync(fromEditor)).toBe(fs.realpathSync(fromTests));
    }
  });
});
