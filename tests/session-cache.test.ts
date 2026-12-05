import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createSessionCache,
  tokenView,
  onCacheWriteFailure,
  type CachedSession,
} from '../src/session-cache.js';
import type { SchoolPassConfig } from '../src/config.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'schoolpass-cache-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const config = (over: Partial<SchoolPassConfig> = {}): SchoolPassConfig =>
  ({
    email: 'parent@example.com',
    password: 'pw1',
    schoolCode: 1234,
    apiHost: 'busapi-east16-ss.school-pass.net',
    ...over,
  }) as SchoolPassConfig;

const on = (over: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  MCP_DATA_DIR: dir,
  SCHOOLPASS_SESSION_CACHE: 'true',
  ...over,
});

const session = (over: Partial<CachedSession> = {}): CachedSession => ({
  identity: { userId: 77, userType: 2 } as CachedSession['identity'],
  tokens: { accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 3_600_000 },
  ...over,
});

const cacheFile = (d: string): string => join(d, '.schoolpass-mcp', 'session.json');

describe('where the session is cached', () => {
  it('prefers MCP_DATA_DIR, the variable mcp-host injects', () => {
    createSessionCache(config(), on())!.save(session());
    expect(existsSync(cacheFile(dir))).toBe(true);
  });

  it('honours an explicit SCHOOLPASS_SESSION_FILE', () => {
    const file = join(dir, 'x.json');
    createSessionCache(config(), on({ SCHOOLPASS_SESSION_FILE: file }))!.save(session());
    expect(existsSync(file)).toBe(true);
    expect(existsSync(cacheFile(dir))).toBe(false);
  });

  it('ignores a sentinel override rather than making a relative ./null', () => {
    createSessionCache(config(), { SCHOOLPASS_SESSION_FILE: 'null', HOME: dir })!.save(session());
    expect(existsSync(cacheFile(dir))).toBe(true);
    expect(existsSync('null')).toBe(false);
  });
});

describe('createSessionCache', () => {
  it('round-trips a full session through a 0600 file', () => {
    const p = createSessionCache(config(), on())!;
    p.save(session());
    expect(statSync(cacheFile(dir)).mode & 0o777).toBe(0o600);
    const back = createSessionCache(config(), on())!.load();
    expect(back?.identity.userId).toBe(77);
    expect(back?.tokens.accessToken).toBe('AT');
  });

  it.each([
    ['a rotated password', config({ password: 'pw2' })],
    ['a different parent', config({ email: 'other@example.com' })],
    ['a different school', config({ schoolCode: 9999 })],
    ['a different API host', config({ apiHost: 'busapi-west1-ss.school-pass.net' })],
  ])('discards the cache on %s', (_label, changed) => {
    createSessionCache(config(), on())!.save(session());
    expect(createSessionCache(changed, on())!.load()).toBeNull();
  });

  it('matches the email case-insensitively', () => {
    createSessionCache(config(), on())!.save(session());
    const cased = config({ email: '  Parent@Example.COM ' });
    expect(createSessionCache(cased, on())!.load()).not.toBeNull();
  });

  it('is disabled by SCHOOLPASS_SESSION_CACHE=false, and writes nothing', () => {
    expect(createSessionCache(config(), on({ SCHOOLPASS_SESSION_CACHE: 'false' }))).toBeNull();
    expect(existsSync(join(dir, '.schoolpass-mcp'))).toBe(false);
  });

  it('writes no credential material to disk', () => {
    createSessionCache(config(), on())!.save(session());
    const body = readFileSync(cacheFile(dir), 'utf8');
    expect(body).not.toContain('pw1');
    expect(body).not.toContain('parent@example.com');
  });
});

describe('both halves are required', () => {
  it.each([
    ['null', null],
    ['a primitive', 'nope'],
    ['no tokens', { identity: { userId: 1, userType: 2 } }],
    ['no identity', { tokens: { accessToken: 'AT', expiresAt: 1 } }],
    [
      'an identity with no userId',
      { identity: { userType: 2 }, tokens: { accessToken: 'AT', expiresAt: 1 } },
    ],
    [
      'a non-numeric userId',
      { identity: { userId: 'x', userType: 2 }, tokens: { accessToken: 'AT', expiresAt: 1 } },
    ],
    [
      'an empty accessToken',
      { identity: { userId: 1, userType: 2 }, tokens: { accessToken: '', expiresAt: 1 } },
    ],
    [
      'a non-numeric expiry',
      { identity: { userId: 1, userType: 2 }, tokens: { accessToken: 'AT', expiresAt: 'soon' } },
    ],
    [
      'a non-string refreshToken',
      {
        identity: { userId: 1, userType: 2 },
        tokens: { accessToken: 'AT', refreshToken: 7, expiresAt: 1 },
      },
    ],
  ])('rejects %s rather than restoring half a session', (_label, body) => {
    // The identity half matters as much as the tokens: getMemberId() reads
    // identity!.userId behind a non-null assertion, so a token-only record would
    // skip the login and then crash rather than degrade.
    const p = createSessionCache(config(), on())!;
    p.save(session());
    // Swap only the STATE, keeping the envelope's salted binding intact —
    // overwriting the whole file would be rejected by the binding check before
    // the shape guard ever ran, which is the wrong reason to pass.
    const envelope = JSON.parse(readFileSync(cacheFile(dir), 'utf8')) as { state: unknown };
    envelope.state = body;
    writeFileSync(cacheFile(dir), JSON.stringify(envelope), { mode: 0o600 });
    expect(createSessionCache(config(), on())!.load()).toBeNull();
  });
});

describe('tokenView', () => {
  /** A mutable identity slot, standing in for the client's own field. */
  function slot(initial?: CachedSession['identity']) {
    let id = initial;
    return { get: () => id, set: (next: CachedSession['identity']) => (id = next), peek: () => id };
  }

  it('keeps the identity attached when the manager persists a refresh', () => {
    // TokenManager only knows about BearerTokens. Without the view re-attaching
    // the identity, a refresh would overwrite the file with half a session and
    // the NEXT restart would fall back to a full login for no reason.
    const cache = createSessionCache(config(), on())!;
    cache.save(session());
    const view = tokenView(cache, slot({ userId: 77, userType: 2 } as CachedSession['identity']))!;

    view.save({ accessToken: 'AT2', refreshToken: 'RT2', expiresAt: Date.now() + 7_200_000 });

    const back = createSessionCache(config(), on())!.load();
    expect(back?.tokens.accessToken).toBe('AT2');
    expect(back?.identity.userId).toBe(77);
  });

  it('reads back the token half and restores the identity half into the slot', () => {
    const cache = createSessionCache(config(), on())!;
    cache.save(session());
    const id = slot();
    const view = tokenView(cache, id)!;
    expect(view.load()).toEqual(expect.objectContaining({ accessToken: 'AT' }));
    expect(id.peek()).toEqual(session().identity);
  });

  it('refuses to write half a session when no identity is known yet', () => {
    const cache = createSessionCache(config(), on())!;
    const view = tokenView(cache, slot())!;
    expect(() =>
      view.save({ accessToken: 'AT2', refreshToken: 'RT2', expiresAt: Date.now() + 1000 }),
    ).toThrow(/identity/i);
    expect(cache.load()).toBeNull();
  });

  it('returns null on an empty cache, and clears through to the file', () => {
    const cache = createSessionCache(config(), on())!;
    const view = tokenView(cache, slot(session().identity))!;
    expect(view.load()).toBeNull();
    cache.save(session());
    view.clear!();
    expect(cache.load()).toBeNull();
  });

  it('is undefined when there is no cache to view', () => {
    expect(tokenView(null, slot(session().identity))).toBeUndefined();
  });
});

describe('onCacheWriteFailure', () => {
  it.each([
    ['an Error', new Error('EROFS'), 'EROFS'],
    ['a non-Error', 'disk gone', 'disk gone'],
  ])('names the cause for %s and stays on stderr', (_label, thrown, expected) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      onCacheWriteFailure(thrown);
      expect(err).toHaveBeenCalledWith(expect.stringMatching(/^\[schoolpass-mcp\] could not cache the session .*every restart will log in again/));
      expect(err).toHaveBeenCalledWith(expect.stringContaining(expected as string));
      // stdout is the JSON-RPC channel; a stray write there corrupts the stream.
      expect(out).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
      out.mockRestore();
    }
  });
});

describe('tokenView — only what a restore needs is persisted (fleet-audit#1106)', () => {
  /** A full Auth/users identity, with extra upstream fields in `raw`. Fake data. */
  const fullIdentity = {
    userId: 77,
    userType: 3,
    firstName: 'Pat',
    lastName: 'Example',
    email: 'parent@example.com',
    raw: { phone: '555-0100', address: '1 Example St', role: 'parent' },
  };

  it('writes the identity projection — no raw record, no email', () => {
    const cache = createSessionCache(config(), on())!;
    let id: CachedSession['identity'] | undefined = fullIdentity;
    const view = tokenView(cache, { get: () => id, set: (n) => (id = n) })!;
    view.save({ accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 1000 });

    const onDisk = readFileSync(cacheFile(dir), 'utf8');
    expect(onDisk).not.toContain('555-0100');
    expect(onDisk).not.toContain('Example St');
    expect(onDisk).not.toContain('"raw"');
    expect(onDisk).not.toContain('"email"');
    expect(createSessionCache(config(), on())!.load()?.identity).toEqual({
      userId: 77,
      userType: 3,
      firstName: 'Pat',
      lastName: 'Example',
    });
  });

  it('drops raw/email from a record written by an older version on restore', () => {
    const cache = createSessionCache(config(), on())!;
    cache.save(session({ identity: fullIdentity }));
    let id: CachedSession['identity'] | undefined;
    const view = tokenView(cache, { get: () => id, set: (n) => (id = n) })!;
    view.load();
    expect(id).toEqual({ userId: 77, userType: 3, firstName: 'Pat', lastName: 'Example' });
  });
});
