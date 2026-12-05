/**
 * Release-please drift guard.
 *
 * Every file that carries a version must be listed in
 * `release-please-config.json`'s `extra-files`, or release-please silently
 * leaves it behind on the next release and the package ships advertising a
 * version it isn't. That has happened repeatedly in this fleet (resy-mcp
 * v0.2.0; opentable-mcp every release after v0.9.1), and it is invisible until
 * someone reads a manifest.
 *
 * So this test asserts the whole set at once: `package.json#version` is the
 * source of truth, and every other version literal in the repo — the
 * `x-release-please-version` marker in `src/`, plus each version-bearing
 * manifest — must equal it and be registered. Both halves are the fleet-shared
 * kit (`versionSyncTest`, `checkReleaseFiles`).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReleaseFiles, versionSyncTest } from '@chrischall/mcp-utils/test';
import { VERSION } from '../src/version.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(join(ROOT, relativePath), 'utf8')) as T;
}

const pkg = readJson<{ version: string }>('package.json');

describe('version sync', () => {
  it('has a semver version in package.json to compare against', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$/);
  });

  it('every `x-release-please-version` annotation in src/ matches package.json', () => {
    // Covers src/version.ts, the single source of truth every module imports.
    const mismatches = versionSyncTest({
      srcDir: join(ROOT, 'src'),
      pkgPath: join(ROOT, 'package.json'),
    });
    expect(mismatches, mismatches.join('\n')).toEqual([]);
  });

  it('exports the package version as VERSION — what the server reports to the host', () => {
    // src/index.ts advertises this value over MCP, so a drift here is what a
    // host would actually display.
    expect(VERSION).toBe(pkg.version);
  });

  it('src/version.ts carries the marker so release-please keeps bumping it', () => {
    const source = readFileSync(join(ROOT, 'src', 'version.ts'), 'utf8');
    expect(source).toMatch(/export const VERSION = '[^']+';\s*\/\/ x-release-please-version/);
  });

  it('every versioned manifest matches package.json and is registered in release-please extra-files', () => {
    // manifest.json, server.json (+ packages[*]), plugin.json and
    // marketplace.json (metadata + plugins[*]): miss one in extra-files and it
    // silently stops being bumped.
    expect(checkReleaseFiles({ root: ROOT, versionFiles: ['src/version.ts'] })).toEqual([]);
  });
});
