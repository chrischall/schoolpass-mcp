import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimitError } from '@chrischall/mcp-utils';
import { fakeJwt } from '@chrischall/mcp-utils/test';
import { SchoolPassClient } from '../src/client.js';
import { SchoolPassApiError, type FetchLike } from '../src/protocol.js';

const env = {
  SCHOOLPASS_SESSION_CACHE: 'false',
  SCHOOLPASS_EMAIL: 'parent@example.com',
  SCHOOLPASS_PASSWORD: 'secret',
  SCHOOLPASS_SCHOOL_CODE: '1183',
};

const token = () => fakeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });

/** Login always succeeds; data calls are answered by `onData`, one per call. */
function server(onData: (n: number) => Response) {
  const calls: { url: string; at: number }[] = [];
  let data = 0;
  let logins = 0;
  const fetchImpl: FetchLike = async (url) => {
    calls.push({ url, at: Date.now() });
    if (url.includes('Auth/users')) return new Response(JSON.stringify([{ userId: 5, userType: 3 }]), { status: 200 });
    if (url.includes('Auth/token/refresh')) {
      return new Response(JSON.stringify({ access_token: token(), refresh_token: 'r2' }), { status: 200 });
    }
    if (url.includes('Auth/token')) {
      logins += 1;
      return new Response(JSON.stringify({ access_token: token(), refresh_token: 'r1' }), { status: 200 });
    }
    data += 1;
    return onData(data);
  };
  return { fetchImpl, calls, dataCalls: () => data, logins: () => logins };
}

const tooMany = (retryAfter?: string) =>
  new Response('slow down', { status: 429, headers: retryAfter === undefined ? {} : { 'retry-after': retryAfter } });
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 });

describe('SchoolPassClient — rate-limit back-off', () => {
  it('waits out Retry-After on a 429 and then succeeds', async () => {
    const s = server((n) => (n === 1 ? tooMany('3') : ok()));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    await expect(client.get('parent/profile')).resolves.toEqual({ ok: true });
    expect(s.dataCalls()).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('uses a short default wait when the 429 names none', async () => {
    const s = server((n) => (n === 1 ? tooMany() : ok()));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    await client.get('parent/profile');
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('gives up after two retries with a rate-limit error', async () => {
    const s = server(() => tooMany('1'));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    const err = await client.get('parent/profile').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect((err as RateLimitError).retryAfterSeconds).toBe(1);
    expect(s.dataCalls()).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('does not wait at all when Retry-After is longer than a call can afford', async () => {
    const s = server(() => tooMany('120'));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    const err = await client.get('parent/profile').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect((err as RateLimitError).retryAfterSeconds).toBe(120);
    expect(s.dataCalls()).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'DELETE'] as const)('never re-sends a %s write refused with a 429', async (method) => {
    const s = server(() => tooMany('1'));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    const err = await client.request(method, 'studentchange', { body: { a: 1 } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(s.dataCalls()).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never retries a 403', async () => {
    const s = server(() => new Response(JSON.stringify({ message: 'no' }), { status: 403 }));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    await expect(client.get('admin/thing')).rejects.toBeInstanceOf(SchoolPassApiError);
    expect(s.dataCalls()).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('leaves a 401 to the one refresh-and-replay, with no back-off retries', async () => {
    const s = server(() => new Response('unauthorized', { status: 401 }));
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, sleep, minIntervalMs: 0 });
    await expect(client.get('parent/profile')).rejects.toBeInstanceOf(SchoolPassApiError);
    expect(s.dataCalls()).toBe(2);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never re-sends the password when the login is rate limited', async () => {
    let tokenPosts = 0;
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('Auth/users')) return new Response(JSON.stringify([{ userId: 5, userType: 3 }]), { status: 200 });
      if (url.includes('Auth/token')) {
        tokenPosts += 1;
        return tooMany('1');
      }
      return ok();
    };
    const sleep = vi.fn(async () => {});
    const client = new SchoolPassClient({ env, fetchImpl, sleep, minIntervalMs: 0 });
    await expect(client.get('parent/profile')).rejects.toThrow();
    expect(tokenPosts).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe('SchoolPassClient — request pacing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('spaces every request, login included, by about 250 ms by default', async () => {
    vi.useFakeTimers();
    const s = server(() => ok());
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl });
    const all = Promise.all([client.get('a'), client.get('b'), client.get('c')]);
    await vi.runAllTimersAsync();
    await all;
    // Auth/users, Auth/token, then three data reads.
    expect(s.calls).toHaveLength(5);
    for (let i = 1; i < s.calls.length; i += 1) {
      expect(s.calls[i]!.at - s.calls[i - 1]!.at).toBeGreaterThanOrEqual(250);
    }
  });

  it('really waits between a 429 and its retry when no sleep is injected', async () => {
    vi.useFakeTimers();
    const s = server((n) => (n === 1 ? tooMany('2') : ok()));
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, minIntervalMs: 0 });
    const run = client.get('parent/profile');
    await vi.runAllTimersAsync();
    await expect(run).resolves.toEqual({ ok: true });
    const data = s.calls.filter((c) => c.url.includes('parent/profile'));
    expect(data[1]!.at - data[0]!.at).toBeGreaterThanOrEqual(2000);
  });

  it('paces the healthcheck probe too', async () => {
    vi.useFakeTimers();
    const s = server(() => ok());
    const client = new SchoolPassClient({ env, fetchImpl: s.fetchImpl, minIntervalMs: 400 });
    const run = Promise.all([client.healthcheck(), client.get('a')]);
    await vi.runAllTimersAsync();
    await run;
    for (let i = 1; i < s.calls.length; i += 1) {
      expect(s.calls[i]!.at - s.calls[i - 1]!.at).toBeGreaterThanOrEqual(400);
    }
  });
});
