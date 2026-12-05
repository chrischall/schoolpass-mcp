/**
 * Packaging guards that otherwise only fail once a git tag exists.
 *
 * The fleet invariants — `repository.url` (or `npm publish --provenance`
 * E422s after release-please has tagged), `files` shipping `dist`/`skills`/
 * `mint.yaml`, one `bin`, plugin.json's `mcpServers`, `.mcp.json` launching via
 * npx, server.json's 100-char description and schema date, and the mcpb
 * manifest schema (`$schema`, `manifest_version`, node floor) — are
 * mcp-utils' `checkPackaging`. What is specific to this repo stays below.
 * The `manifest.json` tool roster is asserted in tests/index.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPackaging } from '@chrischall/mcp-utils/test';

const ROOT = join(import.meta.dirname, '..');
const readJson = <T>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T;

describe('packaging', () => {
  it('meets the fleet packaging invariants', () => {
    expect(checkPackaging({ root: ROOT, requireFiles: ['server.json', '.claude-plugin'] })).toEqual([]);
  });
});

describe('package.json publish shape', () => {
  const pkg = readJson<{
    repository?: { url?: string };
    bin?: Record<string, string>;
    dependencies?: Record<string, string>;
  }>('package.json');

  it('declares this repository (required for provenance publish)', () => {
    expect(pkg.repository?.url).toBe('git+https://github.com/chrischall/schoolpass-mcp.git');
  });

  it('ships no runtime dependency that nothing imports (dotenv)', () => {
    // Nothing in src/ imports dotenv (the dev script uses `node --env-file`),
    // yet as a production dependency every dependabot bump cut a no-op release.
    expect(pkg.dependencies ?? {}).not.toHaveProperty('dotenv');
  });

  it('bin points at the tsc entry point (dist/index.js)', () => {
    expect(pkg.bin?.['schoolpass-mcp']).toBe('dist/index.js');
  });
});

describe('manifest.json', () => {
  const manifest = readJson<{
    server: { entry_point: string };
    compatibility: { runtimes: { node: string } };
  }>('manifest.json');

  it('entry point is the self-contained bundle', () => {
    expect(manifest.server.entry_point).toBe('dist/bundle.js');
  });

  it('node runtime floor stays on an LTS (>=22.x), not 26', () => {
    expect(manifest.compatibility.runtimes.node).toMatch(/^>=22\./);
  });
});
